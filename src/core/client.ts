import type {
  AnswerValue, EligibleResponse, EventPayload, Listener, RetainwiseEvent, Subscription, Survey, Traits
} from './types';
import { KEYS, MemoryStorage, Store, type Storage } from './storage';
import { post, RetainwiseHttpError, type FetchLike } from './http';
import { SurveySession, type AnswerResult } from './session';
import { anonId, flat } from './util';
import { VoiceUploads, type Recordings, type VoiceClip } from './voice';

export const DEFAULT_API_HOST = 'https://api.retainwise.io';

export interface RetainwiseConfig {
  /** Your publishable key (pk_live_… or pk_test_…). Safe to ship in an app. */
  key: string;
  /**
   * Your data region's API host, from your install code: https://api.retainwise.io (US, default),
   * https://api.eu.retainwise.io (EU) or https://api.in.retainwise.io (India).
   */
  apiHost?: string;
  /** Log what the SDK does to the console. */
  debug?: boolean;
  /** Language override (e.g. "de"); otherwise the device's languages are used. */
  locale?: string;
  /** Your app's version, for targeting. Read from expo-application when installed and not given. */
  appVersion?: string;
  /**
   * Offer "Record a voice note" on open questions that allow it. Needs expo-audio and a declared microphone
   * permission (iOS NSMicrophoneUsageDescription, Android RECORD_AUDIO). Off by default: on iOS, asking for the
   * microphone without the declaration ends the app, and that can't be detected from JavaScript.
   */
  voiceNotes?: boolean;
  /** Where to keep the anonymous id, user id and unsent answers. Default: AsyncStorage when installed, else memory. */
  storage?: Storage;
}

/** What the platform tells the eligibility check. */
export interface DeviceInfo {
  /** ios | android | web (React Native Web) | other */
  platform: string;
  osVersion?: string;
  appVersion?: string;
  device?: 'phone' | 'tablet' | 'desktop';
  /** Preferred languages, most preferred first (BCP 47). */
  languages?: string[];
  /** React Native Web only: origin + path of the page. */
  url?: string;
}

export interface ClientDeps {
  /** A storage, or a function that returns one (called once, at configure). */
  storage?: Storage | (() => Storage);
  device?: () => DeviceInfo;
  fetch?: FetchLike;
  /** Calls fn whenever the app comes back to the foreground; returns an unsubscribe function. */
  onForeground?: (fn: () => void) => () => void;
  /** Sends and deletes recordings. Without it no voice notes are offered. */
  recordings?: Recordings;
  now?: () => number;
  logger?: (...args: unknown[]) => void;
}

export interface ShowOptions { force?: boolean }

interface OutboxEntry {
  /** response id */
  id: string;
  body: Record<string, unknown>;
  /** created (ms) */
  at: number;
  /** attempts so far */
  n: number;
  seq: number;
}

interface Active {
  survey: Survey;
  session: SurveySession | null;
}

const BACKOFF = [2, 5, 15, 30, 60, 120, 300];
const OUTBOX_MAX_AGE = 7 * 24 * 3600 * 1000;
const OUTBOX_MAX_TRIES = 50;
const OUTBOX_MAX = 50;
const SESSION_GAP = 30 * 60 * 1000;
const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i;

/**
 * The retainwise client: framework-free (no React, no React Native), so it runs and is tested in Node.
 * The React Native layer gives it storage, device facts and an app-state hook, and renders the surveys it shows.
 *
 * Every public method is safe to call at any time: before configure (queued and replayed in order), after a
 * failure, many times. Nothing here throws into the app; failures are logged only with debug on.
 */
export class RetainwiseClient {
  private deps: Required<Omit<ClientDeps, 'onForeground' | 'recordings' | 'logger'>> & Pick<ClientDeps, 'onForeground' | 'recordings' | 'logger'>;
  private cfg: (RetainwiseConfig & { apiHost: string }) | null = null;
  private store: Store | null = null;
  private ready = false;
  private loading = false;
  private off = false;
  private pending: Array<() => void> = [];
  private chain: Promise<unknown> = Promise.resolve();

  private anon: string | null = null;
  private user: string | null = null;
  private userHash: string | null = null;
  private traits: Traits = {};
  private who: { language?: string; country?: string } = {};
  private screenName: string | null = null;

  private active: Active | null = null;
  private again: ReturnType<typeof setTimeout> | null = null;
  private hosts = new Set<(s: SurveySession | null) => void>();
  private listeners = new Map<RetainwiseEvent, Set<Listener>>();

  private outbox: OutboxEntry[] = [];
  private seq = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryStep = 0;
  private failedDisplays = new Set<string>();
  private unForeground: (() => void) | null = null;
  private voice: VoiceUploads | null = null;

  constructor(deps: ClientDeps = {}) {
    const g: any = typeof globalThis !== 'undefined' ? globalThis : {};
    this.deps = {
      storage: deps.storage || new MemoryStorage(),
      device: deps.device || (() => ({ platform: 'unknown' })),
      fetch: deps.fetch || ((url, init) => g.fetch(url, init)),
      onForeground: deps.onForeground,
      recordings: deps.recordings,
      now: deps.now || (() => Date.now()),
      logger: deps.logger
    };
  }

  // ------------------------------------------------------------------ public API

  /** Start the SDK. Calls made before this are queued and run, in order, once it is ready. */
  configure(config: RetainwiseConfig): void {
    try {
      const o = config || ({} as RetainwiseConfig);
      if (!/^pk_(live|test)_\w+$/.test(o.key || '')) {
        this.warn('configure needs your publishable key (pk_live_… or pk_test_…)');
        return;
      }
      const apiHost = String(o.apiHost || DEFAULT_API_HOST).replace(/\/+$/, '');
      if (!/^https?:\/\/[^\s/]+$/i.test(apiHost)) {
        this.warn('apiHost must be like https://api.retainwise.io');
        return;
      }
      if (this.cfg) {
        // Configured already (the provider re-rendered, or a second call): keep the identity, take the new options.
        if (this.cfg.key !== o.key || this.cfg.apiHost !== apiHost) this.log('configure called again with another key or host');
        this.cfg = { ...o, apiHost };
        return;
      }
      this.cfg = { ...o, apiHost };
      this.start();
    } catch (e) {
      this.log('configure failed', e);
    }
  }

  /**
   * Log in: the customer's own user id, optional traits (email and name are kept as contact fields, the rest as
   * attributes) and the user hash made on your server (HMAC-SHA256 of the user id with your identity secret).
   */
  identify(userId: string | number | null | undefined, traits?: Traits | null, userHash?: string | null): void {
    this.run(() => {
      const t = flat(traits || {});
      const body: Record<string, any> = { attributes: {} };
      this.traits = t; // in memory only, for personal text like {{first_name | there}}
      for (const k of Object.keys(t)) {
        if (k === 'id' || k === 'user_id' || k === 'user_hash' || k === 'userHash') continue;
        if (k === 'email' || k === 'name') body[k] = t[k]; else body.attributes[k] = t[k];
      }
      if (userId != null && userId !== '') {
        const next = String(userId).slice(0, 128);
        const h = userHash != null ? userHash : (t.userHash ?? t.user_hash);
        this.user = next;
        this.userHash = typeof h === 'string' && /^[0-9a-f]{64}$/i.test(h) ? h : null;
        this.store!.set(KEYS.user, this.user);
        this.store!.set(KEYS.userHash, this.userHash);
      }
      this.send('identify', body);
    });
  }

  /** Record an event; surveys triggered by it may show. */
  track(name: string, properties?: Record<string, unknown> | null): void {
    this.run(() => {
      if (typeof name !== 'string' || !name) return;
      const p = flat(properties || {});
      const body: Record<string, unknown> = { event: name.slice(0, 64), properties: p };
      const url = this.deps.device().url;
      if (url) body.url = url;
      this.send('track', body);
      this.check(name.slice(0, 64), p);
    });
  }

  /** The person opened a screen: surveys targeted at it (or at any screen) may show. */
  screen(name: string): void {
    this.run(() => {
      if (typeof name !== 'string' || !name.trim()) return;
      this.screenName = name.trim().slice(0, 200);
      this.check();
    });
  }

  /** Put this person in a company (account). */
  group(id: string | number, traits?: Traits | null): void {
    this.run(() => {
      if (id == null || id === '') return;
      const t = flat(traits || {});
      delete t.id;
      this.send('group', { account_id: String(id).slice(0, 128), traits: t });
    });
  }

  /** Facts the app knows better than the device: { language: 'de', country: 'DE' }. Pass null to clear one. */
  set(facts: { language?: string | null; country?: string | null }): void {
    this.run(() => {
      const o = facts || {};
      if ('country' in o) this.who.country = typeof o.country === 'string' && /^[a-z]{2}$/i.test(o.country) ? o.country.toUpperCase() : undefined;
      if ('language' in o) this.who.language = typeof o.language === 'string' && /^[a-z]{2,3}([_-]\w{2,8})?$/i.test(o.language) ? o.language.replace('_', '-') : undefined;
      this.store!.set(KEYS.set, JSON.stringify(this.who));
    });
  }

  /**
   * Open a survey from code by its key (its trigger and delay are skipped; who it's for and how often still apply).
   * { force: true } skips every rule: on the test key or in development only.
   */
  show(survey: string, options?: ShowOptions): void {
    this.run(() => {
      if (typeof survey !== 'string' || !survey || this.active) return;
      this.check(undefined, undefined, { key: survey.slice(0, 64), force: !!(options && options.force) });
    });
  }

  /** Close the open survey without counting it as dismissed by the person. */
  close(): void {
    try { this.closeSurvey(true); } catch (e) { this.log('close failed', e); }
  }

  /** Log out: closes any survey, forgets the user and starts a new anonymous visitor. */
  reset(): void {
    this.run(() => {
      this.closeSurvey(false);
      this.user = null;
      this.userHash = null;
      this.traits = {};
      this.anon = anonId();
      const s = this.store!;
      s.set(KEYS.user, null);
      s.set(KEYS.userHash, null);
      s.set(KEYS.anon, this.anon);
      s.set(KEYS.first, null);
      s.set(KEYS.session, null);
    });
  }

  /** Listen to 'shown' | 'answered' | 'completed' | 'closed' | 'thanks'. */
  addListener(event: RetainwiseEvent, fn: Listener): Subscription {
    let set = this.listeners.get(event);
    if (!set) { set = new Set(); this.listeners.set(event, set); }
    if (typeof fn === 'function') set.add(fn);
    return { remove: () => { set!.delete(fn); } };
  }

  /** Render a survey payload without saving anything (for previews and tests). Needs a mounted provider. */
  preview(survey: Survey): void {
    try {
      this.closeSurvey(false);
      this.present(survey, true);
    } catch (e) { this.log('preview failed', e); }
  }

  /** Send answers kept from an earlier failure now (also happens on launch and when the app returns). */
  flush(): void {
    this.run(() => { this.retryStep = 0; this.deliverOutbox(); if (this.voice) this.voice.send(); });
  }

  // ------------------------------------------------------------------ for the UI layer and tests

  /** The UI registers here to be told which survey to render (null = none). Returns a detach function. */
  attach(fn: (s: SurveySession | null) => void): () => void {
    this.hosts.add(fn);
    try { fn(this.active && this.active.session); } catch (e) { this.log(e); }
    return () => { this.hosts.delete(fn); };
  }

  get configured(): boolean { return !!this.cfg; }
  get apiHost(): string { return (this.cfg && this.cfg.apiHost) || DEFAULT_API_HOST; }
  get voiceNotes(): boolean { return !!(this.cfg && this.cfg.voiceNotes); }
  /** Offer voice notes now: switched on, and the server takes recordings (once it says no, people type instead). */
  get takesVoice(): boolean { return this.voiceNotes && !!this.deps.recordings && (!this.voice || this.voice.takesVoice); }
  get debug(): boolean { return !!(this.cfg && this.cfg.debug); }
  /** The current anonymous id and user id (null before configure has loaded). */
  get identity(): { anonymousId: string | null; userId: string | null } { return { anonymousId: this.anon, userId: this.user }; }
  /** Answers waiting to be sent (after a network error or 5xx). */
  get unsent(): number { return this.outbox.length; }
  /** Voice notes still on the phone, waiting to be sent. */
  get unsentVoiceNotes(): number { return this.voice ? this.voice.count : 0; }
  /** Resolves when every network call queued so far has finished. */
  idle(): Promise<void> { return this.chain.then(() => undefined, () => undefined); }

  /**
   * The person answered question i of the open survey (undefined = skipped). clip: the recording of a voice note, when
   * the answer has its label (voiceAnswer). It is sent once the answer is saved, never before, then deleted.
   */
  answer(session: SurveySession, i: number, value: AnswerValue | undefined, clip?: VoiceClip | null): AnswerResult {
    const res = session.answer(i, value);
    try {
      const q = session.questions[i];
      if (clip) {
        if (this.voice && !session.preview && !this.off) this.voice.add(clip, session.responseId, q.id); // before the save, whose reply says how to send it
        else if (this.deps.recordings) this.deps.recordings.remove(clip.uri);
      }
      if (!session.preview) this.saveResponse(session, res.completed);
      this.emit(res.completed ? 'completed' : 'answered', { surveyId: session.survey.id, responseId: session.responseId, questionId: q && q.id });
      if (res.next < 0) this.closeSurvey(true, session);
    } catch (e) { this.log('answer failed', e); }
    return res;
  }

  /** The thank-you step is on screen. */
  thanks(session: SurveySession): void { this.emit('thanks', { surveyId: session.survey.id }); }

  /** The person closed the survey (the close button, Android back). Counts as dismissed when unfinished. */
  dismiss(session?: SurveySession): void { this.closeSurvey(false, session); }

  /** Close (finished: true for an ending or Retainwise.close(), so no dismissal is recorded). */
  closeSurvey(finished: boolean, only?: SurveySession): void {
    const a = this.active;
    if (!a) return;
    if (only && a.session !== only) return;
    this.active = null;
    const s = a.session;
    if (!s) return; // still waiting for its delay: nothing was shown
    if (!finished && !s.done && !s.preview) this.send('displays/dismiss', { id: s.displayId });
    this.notify(null);
    this.emit('closed', { surveyId: s.survey.id, completed: s.done });
  }

  // ------------------------------------------------------------------ internals

  private start(): void {
    if (this.loading) return;
    this.loading = true;
    let backend: Storage = new MemoryStorage();
    try {
      const d = this.deps.storage;
      backend = (this.cfg && this.cfg.storage) || (typeof d === 'function' ? d() : d) || backend;
    } catch (e) { this.log('storage unavailable', e); }
    const store = new Store(backend, (...a) => this.log(...a));
    this.store = store;
    store.load(Object.values(KEYS)).then(() => {
      this.anon = store.get(KEYS.anon);
      if (!this.anon || !/^[A-Za-z0-9_-]{8,64}$/.test(this.anon)) { this.anon = anonId(); store.set(KEYS.anon, this.anon); }
      this.user = store.get(KEYS.user);
      this.userHash = this.user ? store.get(KEYS.userHash) : null;
      this.who = store.json<{ language?: string; country?: string }>(KEYS.set) || {};
      const box = store.json<OutboxEntry[]>(KEYS.outbox);
      this.outbox = Array.isArray(box) ? box.filter((e) => e && typeof e.id === 'string' && e.body && typeof e.body === 'object') : [];
      if (this.deps.recordings) {
        this.voice = new VoiceUploads({
          store, files: this.deps.recordings, now: this.deps.now, to: () => ({ host: this.apiHost, key: this.cfg!.key }),
          log: (...a) => this.log(...a), waiting: (id) => this.outbox.some((e) => e.id === id)
        });
      }
      this.ready = true;
      const queued = this.pending;
      this.pending = [];
      for (const fn of queued) this.safely(fn);
      if (this.outbox.length) this.deliverOutbox();
      if (this.voice) this.voice.send();
      try {
        if (this.deps.onForeground) this.unForeground = this.deps.onForeground(() => this.foreground());
      } catch (e) { this.log(e); }
      // After the queued calls (identify, track…) so they reach the server first.
      if (!this.off) this.check();
    }).catch((e) => this.log('start failed', e));
  }

  private foreground(): void {
    if (!this.ready || this.off) return;
    this.retryStep = 0;
    if (this.outbox.length) this.deliverOutbox();
    if (this.voice) this.voice.send();
  }

  private run(fn: () => void): void {
    if (this.off) return;
    if (!this.ready) { this.pending.push(fn); return; }
    this.safely(fn);
  }

  private safely(fn: () => void): void {
    try { fn(); } catch (e) { this.log('error', e); }
  }

  private later<T>(fn: () => Promise<T> | T): Promise<unknown> {
    this.chain = this.chain.then(fn).catch((e) => this.log('failed', e));
    return this.chain;
  }

  /**
   * Who is asking, and from where, is stamped now, when the call is made, so a later reset(), identify() or
   * screen() can't re-attribute it. In an app every collect call carries the app facts (platform, the current
   * screen, app and OS version, phone or tablet): the server labels displays and answers from them, and for
   * react-native/… clients it would otherwise guess the platform from the user agent.
   */
  private stamp(body: Record<string, unknown>): Record<string, unknown> {
    body.anonymous_id = this.anon;
    if (this.user) body.user_id = this.user;
    if (this.user && this.userHash) body.user_hash = this.userHash;
    Object.assign(body, this.appFacts());
    return body;
  }

  /** platform, screen, app_version, os_version, device: iOS and Android only (React Native Web sends a url instead). */
  private appFacts(): Record<string, string> {
    const out: Record<string, string> = {};
    let dev: DeviceInfo;
    try { dev = this.deps.device(); } catch (e) { return out; }
    if (dev.platform !== 'ios' && dev.platform !== 'android') return out;
    out.platform = dev.platform;
    if (this.screenName) out.screen = this.screenName;
    const appVersion = (this.cfg && this.cfg.appVersion) || dev.appVersion;
    if (appVersion) out.app_version = String(appVersion).slice(0, 32);
    if (dev.osVersion) out.os_version = String(dev.osVersion).slice(0, 32);
    if (dev.device === 'phone' || dev.device === 'tablet' || dev.device === 'desktop') out.device = dev.device;
    return out;
  }

  private send(path: string, body: Record<string, unknown>, then?: (j: any) => void, failed?: (e: unknown) => void): void {
    if (this.off || !this.cfg) return;
    this.stamp(body);
    const cfg = this.cfg;
    this.later(() => this.call(cfg.apiHost, cfg.key, path, body).then(then, (e) => {
      if (failed) failed(e);
      throw e;
    }));
  }

  private async call(apiHost: string, key: string, path: string, body: unknown): Promise<any> {
    if (this.off) throw new Error('off');
    try {
      return await post(this.deps.fetch, apiHost, key, path, body);
    } catch (e) {
      if (e instanceof RetainwiseHttpError) {
        // The key's workspace lives in another region (install code pointing at the wrong host): stop sending.
        if (e.status === 421 && e.code === 'wrong_region') { this.off = true; this.warn(e.message); }
        this.log(path, e.status, e.code, e.message);
      }
      throw e;
    }
  }

  /** Seconds since a visit / the first launch (for "show after N seconds" targeting). */
  private age(k: string, gap?: number): number {
    const now = this.deps.now();
    let v = this.store!.json<{ s: number; l: number }>(k);
    if (!v || typeof v.s !== 'number' || (gap && now - v.l > gap)) v = { s: now, l: now };
    v.l = now;
    this.store!.set(k, JSON.stringify(v));
    return Math.max(0, Math.round((now - v.s) / 1000));
  }

  private languages(dev: DeviceInfo): string[] {
    const list = this.who.language ? [this.who.language] : (dev.languages || []);
    return list.map((l) => String(l).split('-u-')[0]).filter((l) => LANG_RE.test(l) && l.length <= 16).slice(0, 5);
  }

  private check(event?: string, properties?: Record<string, unknown>, want?: { key: string; force: boolean }): void {
    if (this.off || !this.cfg) return;
    const dev = this.deps.device();
    const langs = this.languages(dev);
    const locale = String(this.who.language || this.cfg.locale || langs[0] || 'en').split('-u-')[0].slice(0, 16);
    const body: Record<string, unknown> = {
      locale: LANG_RE.test(locale) ? locale : 'en',
      languages: langs,
      session_age: this.age(KEYS.session, SESSION_GAP),
      first_seen_age: this.age(KEYS.first)
    };
    if (dev.platform === 'ios' || dev.platform === 'android') {
      // platform, screen, app_version, os_version, device: added to every call by stamp()
    } else if (dev.url) {
      body.url = dev.url; // React Native Web: the page, like the browser widget
    } else {
      this.log('eligibility needs iOS or Android (or a page url on the web)');
      return;
    }
    if (this.who.country) body.country = this.who.country;
    if (event) { body.event = event; body.properties = properties || {}; }
    if (want) { body.show = want.key; if (want.force) body.force = true; }
    this.send('surveys/eligible', body, (j: EligibleResponse) => this.eligible(j));
  }

  private eligible(j: EligibleResponse): void {
    if (!j || typeof j !== 'object') return;
    if (j.debug) this.log('eligible', j.debug);
    // A survey waiting for its delay: ask again when it's due (a newer check, e.g. another screen, replaces this).
    if (this.again) { clearTimeout(this.again); this.again = null; }
    if (!j.survey && typeof j.recheck_in === 'number' && j.recheck_in > 0 && j.recheck_in <= 3600) {
      this.again = setTimeout(() => { this.again = null; this.safely(() => this.check()); }, j.recheck_in * 1000 + 250);
    }
    const s = j.survey;
    if (!s || this.active) return;
    if (!s.id || !Array.isArray(s.questions)) return;
    const mine: Active = { survey: s, session: null };
    this.active = mine;
    const delay = Math.max(0, Math.min(3600000, Number(s.delay_ms) || 0));
    setTimeout(() => {
      if (this.active !== mine) return;
      this.active = null;
      this.safely(() => this.present(s, false));
    }, delay);
  }

  /** Hand a survey to the UI, record the display. */
  private present(s: Survey, preview: boolean): void {
    if (!this.hosts.size) {
      this.log('a survey is ready but nothing renders it: wrap your app in <RetainwiseProvider> or mount <RetainwiseSurveys />');
      return;
    }
    if (this.active) return;
    const session = new SurveySession(s, this.traits, preview);
    if (session.first() < 0) return; // nothing to show for this person
    this.active = { survey: s, session };
    this.notify(session);
    if (!preview) {
      this.send('displays', { id: session.displayId, survey_id: s.id, version: s.version }, undefined, (e) => {
        if (!(e instanceof RetainwiseHttpError) || e.retryable) this.displayFailed(session.displayId);
      });
    }
    this.emit('shown', { surveyId: s.id, preview });
  }

  private notify(s: SurveySession | null): void {
    for (const fn of Array.from(this.hosts)) { try { fn(s); } catch (e) { this.log(e); } }
  }

  private emit(name: RetainwiseEvent, payload: EventPayload): void {
    const set = this.listeners.get(name);
    if (!set) return;
    for (const fn of Array.from(set)) { try { fn(payload); } catch (e) { this.log('listener failed', e); } }
  }

  // ------------------------------------------------------------------ answers and the outbox

  /**
   * Save-as-you-go: the whole answer set with the same response id after each question. Answers go through the
   * outbox (memory plus storage) first, so a network error, a 5xx or the app being killed loses nothing; they are
   * retried with backoff, on the next launch and when the app returns to the foreground. 4xx is never retried.
   */
  private saveResponse(session: SurveySession, completed: boolean): void {
    if (this.off || !this.cfg) return;
    const s = session.survey;
    const body: Record<string, unknown> = {
      id: session.responseId, survey_id: s.id, version: s.version,
      answers: { ...session.answers }, completed
    };
    if (!this.failedDisplays.has(session.displayId)) body.display_id = session.displayId;
    if (s.locale) body.locale = s.locale;
    this.stamp(body);
    const entry: OutboxEntry = { id: session.responseId, body, at: this.deps.now(), n: 0, seq: ++this.seq };
    const at = this.outbox.findIndex((e) => e.id === entry.id);
    if (at >= 0) { entry.at = this.outbox[at].at; this.outbox[at] = entry; } else this.outbox.push(entry);
    if (this.outbox.length > OUTBOX_MAX) this.outbox.splice(0, this.outbox.length - OUTBOX_MAX);
    this.persistOutbox();
    this.deliverOutbox();
  }

  /** The display was never recorded: answers are sent without it (the server would refuse an unknown display). */
  private displayFailed(displayId: string): void {
    this.failedDisplays.add(displayId);
    let changed = false;
    for (const e of this.outbox) if (e.body.display_id === displayId) { delete e.body.display_id; changed = true; }
    if (changed) this.persistOutbox();
  }

  private persistOutbox(): void {
    if (!this.store) return;
    this.store.set(KEYS.outbox, this.outbox.length ? JSON.stringify(this.outbox.map(({ id, body, at, n }) => ({ id, body, at, n, seq: 0 }))) : null);
  }

  private deliverOutbox(): void {
    if (!this.cfg) return;
    const cfg = this.cfg;
    this.later(async () => {
      while (this.outbox.length && !this.off) {
        const e = this.outbox[0];
        const now = this.deps.now();
        if (now - e.at > OUTBOX_MAX_AGE || e.n >= OUTBOX_MAX_TRIES) { this.drop(e, 'too old'); continue; }
        const seq = e.seq;
        try {
          const reply = await this.call(cfg.apiHost, cfg.key, 'responses', e.body);
          this.retryStep = 0;
          this.settle(e.id, seq);
          if (this.voice) this.voice.answered(e.id, e.body, reply);
        } catch (err) {
          if (err instanceof RetainwiseHttpError && !err.retryable) {
            if (err.status === 422 && err.field === 'display_id' && e.body.display_id) {
              // The display never reached the server (e.g. the app was closed before it was sent): send without it.
              delete e.body.display_id;
              this.persistOutbox();
              continue;
            }
            this.drop(e, err.status + ' ' + err.code);
            continue;
          }
          e.n++;
          this.persistOutbox();
          this.scheduleRetry();
          return;
        }
      }
    });
  }

  /** Delivered: remove it, unless a newer save for the same response replaced it meanwhile. */
  private settle(id: string, seq: number): void {
    const i = this.outbox.findIndex((x) => x.id === id);
    if (i >= 0 && this.outbox[i].seq === seq) { this.outbox.splice(i, 1); this.persistOutbox(); }
  }

  private drop(e: OutboxEntry, why: string): void {
    const i = this.outbox.indexOf(e);
    if (i >= 0) this.outbox.splice(i, 1);
    this.persistOutbox();
    if (this.voice) this.voice.answered(e.id, e.body, null);
    this.log('answers dropped:', why);
  }

  private scheduleRetry(): void {
    if (this.retryTimer) return;
    const wait = BACKOFF[Math.min(this.retryStep, BACKOFF.length - 1)] * 1000;
    this.retryStep++;
    this.retryTimer = setTimeout(() => { this.retryTimer = null; this.deliverOutbox(); }, wait);
  }

  /** Stop timers and listeners (tests; an app never needs this). */
  destroy(): void {
    if (this.again) clearTimeout(this.again);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.again = null;
    this.retryTimer = null;
    if (this.unForeground) { try { this.unForeground(); } catch (e) { /* ignore */ } }
    this.unForeground = null;
    if (this.voice) this.voice.stop();
    this.hosts.clear();
    this.listeners.clear();
  }

  private log(...args: unknown[]): void {
    if (!this.cfg || !this.cfg.debug) return;
    try { (this.deps.logger || console.log)('[retainwise]', ...args); } catch (e) { /* ignore */ }
  }

  private warn(msg: string): void {
    try { (this.deps.logger || console.warn)('[retainwise] ' + msg); } catch (e) { /* ignore */ }
  }
}
