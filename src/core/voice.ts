import { RetainwiseHttpError, upload } from './http';
import { KEYS, type Store } from './storage';

/** A voice note the person sent with an answer: the recording's file, and its waveform (up to 64 numbers, 0 to 100). */
export interface VoiceClip { uri: string; peaks: number[] }

/** Sends and deletes recording files. The React Native layer has one; without it no voice notes are offered. */
export interface Recordings {
  /** POST the file as it is. Rejects when there was no answer (offline, timeout). null: the file is gone. */
  send(url: string, headers: Record<string, string>, uri: string, timeoutMs: number): Promise<{ status: number; json: any } | null>;
  remove(uri: string): void;
}

interface Item {
  /** response id */
  response: string;
  question: string;
  uri: string;
  peaks: number[];
  /** Only to the host and key it was recorded for: never to another region's host. */
  host: string;
  key: string;
  /** created (ms) */
  at: number;
  token?: string;
  /** when the token came (ms) */
  tokenAt?: number;
}

/** Seconds before each new try; the last one repeats. */
const DELAYS = [3, 15, 60, 300];
/** The server's tokens live an hour. */
const TOKEN_LIFE = 3600 * 1000;
/** Without a token a recording goes with its answer, which is kept for a week. */
const MAX_AGE = 7 * 24 * 3600 * 1000;

/**
 * Sends the recordings of voice notes: POST /api/v1/responses/voice, the same endpoint and rules as the browser widget
 * (docs/SDK.md, Voice notes). Outside the client's queue, so a slow upload never holds up an answer or a check.
 *
 * A recording waits for its answer to be saved: the reply carries a token for it. Then it is sent, and tried again
 * after 3, 15 and 60 seconds, then every 5 minutes and whenever the app opens, until the token runs out (an hour).
 * The file is deleted once the server has it, has refused it, or the time is up; the text answer stays either way.
 */
export class VoiceUploads {
  /** False once the server has said it takes no recordings: people type instead, until the app starts again. */
  takesVoice = true;
  private items: Item[] = [];
  private sending: Promise<void> | null = null;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private o: {
    store: Store; files: Recordings; now: () => number; log: (...a: unknown[]) => void;
    /** The host and key in use now. */
    to: () => { host: string; key: string };
    /** Is this answer still waiting to be saved? */
    waiting: (response: string) => boolean;
  }) {
    const list = o.store.json<Item[]>(KEYS.voice);
    for (const i of Array.isArray(list) ? list : []) {
      if (!i || typeof i.uri !== 'string' || typeof i.response !== 'string') continue;
      this.items.push(i);
      // An answer neither saved nor waiting to be sent never gets a token.
      if (!i.token && !o.waiting(i.response)) this.drop(i, 'its answer is gone');
    }
  }

  /** How many recordings are still on the phone, waiting to be sent. */
  get count(): number { return this.items.length; }

  /** The person sent this recording. Call before its answer is saved. */
  add(clip: VoiceClip, response: string, question: string): void {
    const peaks = (clip.peaks || []).slice(0, 64).map((p) => Math.max(0, Math.min(100, Math.round(p) || 0)));
    for (const i of this.items.filter((x) => x.response === response && x.question === question)) this.drop(i, 'recorded again');
    this.items.push({ response, question, uri: clip.uri, peaks, ...this.o.to(), at: this.o.now() });
    this.persist();
  }

  /**
   * The server took a save (reply), or refused it for good (null). The reply has a token for each recording it takes.
   * A save from an earlier question says nothing about a later one's recording, so only the questions in it count.
   */
  answered(response: string, body: Record<string, unknown>, reply: any): void {
    if (!this.items.length) return;
    const answers = (body.answers || {}) as Record<string, unknown>;
    const tokens = (reply && reply.voice) || {};
    for (const i of this.items.filter((x) => x.response === response && answers[x.question] !== undefined)) {
      const token = tokens[i.question];
      if (typeof token === 'string') { i.token = token; i.tokenAt = this.o.now(); continue; }
      if (reply) this.takesVoice = false; // the answer is saved, but this server takes no recordings
      this.drop(i, reply ? 'the server takes no recordings' : 'its answer was refused');
    }
    this.persist();
    if (reply) this.send();
  }

  /** Send what is waiting now. Safe to call at any time. */
  send(): void {
    if (this.sending || !this.items.length) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.sending = this.work().catch((e) => this.o.log('voice note failed', e)).then(() => { this.sending = null; });
  }

  /** Resolves when nothing is being sent (tests). */
  idle(): Promise<void> { return this.sending || Promise.resolve(); }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private next(): Item | undefined {
    const now = this.o.now();
    for (const i of this.items.slice()) if (i.token ? now - (i.tokenAt || 0) > TOKEN_LIFE : now - i.at > MAX_AGE) this.drop(i, 'too old');
    const to = this.o.to();
    return this.items.find((i) => i.token && i.host === to.host && i.key === to.key);
  }

  private async work(): Promise<void> {
    for (let i = this.next(); i; i = this.next()) {
      const path = 'responses/voice?response=' + i.response + '&question=' + encodeURIComponent(i.question)
        + '&token=' + encodeURIComponent(i.token as string) + '&peaks=' + i.peaks.join(',');
      try {
        const there = await upload(this.o.files.send, i.host, i.key, path, i.uri);
        this.failures = 0;
        this.drop(i, there ? 'sent' : 'the file is gone');
      } catch (e) {
        const status = e instanceof RetainwiseHttpError ? e.status : 0;
        if (status === 0 || status === 429 || status >= 500) {
          const wait = DELAYS[Math.min(this.failures, DELAYS.length - 1)];
          this.failures++;
          this.o.log('voice note not sent, trying again in ' + wait + ' s', e);
          this.timer = setTimeout(() => { this.timer = null; this.send(); }, wait * 1000);
          return;
        }
        if (status === 413 || status === 415) this.takesVoice = false; // not a recording this server takes
        this.drop(i, 'refused ' + status);
      }
    }
  }

  private drop(i: Item, why: string): void {
    this.items = this.items.filter((x) => x !== i);
    this.persist();
    try { this.o.files.remove(i.uri); } catch (e) { this.o.log(e); }
    this.o.log('voice note:', why);
  }

  private persist(): void { this.o.store.set(KEYS.voice, this.items.length ? JSON.stringify(this.items) : null); }
}
