import { KEYS, MemoryStorage, RetainwiseClient, placeholder, type SurveySession, type VoiceClip } from '../core';
import { fakeFetch, IOS, KEY, settle, survey } from './helpers';

/** Voice notes: the recording follows its answer to the server, never holds anything up, and never stays on the phone. */

const LABEL = 'Voice note (0:12)';
const NPS = survey({ questions: [
  { id: 'score', type: 'nps', text: 'How likely?' },
  { id: 'why', type: 'text', text: 'Why?', voice: true },
  { id: 'end', type: 'thanks', text: 'Thanks!' }
] });

const made: RetainwiseClient[] = [];
afterEach(() => { while (made.length) made.pop()!.destroy(); jest.useRealTimers(); });

type Reply = { status: number; json?: any } | 'network' | 'gone';

/** One phone: its storage, its recordings, and the server it talks to. */
class Phone {
  storage = new MemoryStorage();
  files = new Set<string>();
  uploads: Array<{ url: URL; uri: string }> = [];
  online = true;
  tokens = true;
  save: { status: number; json?: any } | null = null;
  upload: Reply = { status: 201 };
  hold: Promise<void> | null = null;
  clock = 1_700_000_000_000;
  net = fakeFetch((path, body) => {
    if (!this.online) return 'network';
    if (path === 'surveys/eligible') return { status: 200, json: { survey: NPS } };
    if (path !== 'responses') return { status: 200, json: {} };
    if (this.save) return this.save;
    const voice: Record<string, string> = {};
    if (this.tokens) for (const k of Object.keys(body.answers)) if (/Voice note \(/.test(body.answers[k])) voice[k] = '1700000000.tok_en-';
    return { status: 200, json: Object.keys(voice).length ? { voice } : {} };
  });
  session: SurveySession | null = null;

  async launch(): Promise<RetainwiseClient> {
    const c = new RetainwiseClient({
      fetch: this.net.fetch as any, device: () => IOS, storage: this.storage, now: () => this.clock,
      recordings: {
        send: async (url, _headers, uri) => {
          this.uploads.push({ url: new URL(url), uri });
          if (this.hold) await this.hold;
          if (this.upload === 'network') throw new Error('offline');
          return this.upload === 'gone' ? null : { status: this.upload.status, json: this.upload.json || {} };
        },
        remove: (uri) => { this.files.delete(uri); }
      }
    });
    made.push(c);
    this.session = null;
    c.attach((s) => { if (s) this.session = s; });
    c.configure({ key: KEY, voiceNotes: true });
    await settle(c);
    return c;
  }

  recording(): VoiceClip { this.files.add('file:///rec.m4a'); return { uri: 'file:///rec.m4a', peaks: [0, 50, 100, 300, -4] }; }
  stored(): string | null { return this.storage.getItem(KEYS.voice); }
}

describe('sending recordings', () => {
  it('goes once its answer is saved, to the voice endpoint with the token, then is deleted', async () => {
    const p = new Phone();
    const c = await p.launch();
    const s = p.session!;
    c.answer(s, 0, 4);
    c.answer(s, 1, LABEL, p.recording());
    expect(p.uploads).toHaveLength(0);
    expect(c.unsentVoiceNotes).toBe(1);
    await settle(c);
    expect(p.uploads).toHaveLength(1);
    const u = p.uploads[0].url;
    expect(u.origin + u.pathname).toBe('https://api.retainwise.io/api/v1/responses/voice');
    expect(Object.fromEntries(u.searchParams)).toEqual({ response: s.responseId, question: 'why', token: '1700000000.tok_en-', peaks: '0,50,100,100,0' });
    expect(p.files.size).toBe(0);
    expect(p.stored()).toBeNull();
    expect(c.takesVoice).toBe(true);
  });

  it('a slow upload holds up no answer, check or closing', async () => {
    const p = new Phone();
    const c = await p.launch();
    let done = () => {};
    p.hold = new Promise((r) => { done = r; });
    c.answer(p.session!, 1, LABEL, p.recording());
    c.closeSurvey(true);
    c.track('went_on');
    await settle(c);
    expect(p.net.paths()).toContain('track');
    expect(c.unsent).toBe(0);
    expect(c.unsentVoiceNotes).toBe(1);
    done();
    await settle(c);
    expect(c.unsentVoiceNotes).toBe(0);
  });

  it('offline: waits for its answer, even when the app is killed and opened again', async () => {
    const p = new Phone();
    const c = await p.launch();
    const s = p.session!;
    p.online = false;
    c.answer(s, 0, 4);
    c.answer(s, 1, LABEL, p.recording());
    await settle(c);
    expect(c.unsent).toBe(1);
    expect(p.uploads).toHaveLength(0);
    expect(p.files.size).toBe(1);
    c.destroy();
    p.online = true;
    const next = await p.launch();
    await settle(next);
    expect(next.unsent).toBe(0);
    expect(p.uploads).toHaveLength(1);
    expect(p.uploads[0].url.searchParams.get('response')).toBe(s.responseId);
    expect(p.files.size).toBe(0);
  });

  it('an earlier save still on its way (no token for this question) does not drop the recording', async () => {
    const p = new Phone();
    const c = await p.launch();
    c.answer(p.session!, 0, 4);
    await Promise.resolve(); // the first save has left
    c.answer(p.session!, 1, LABEL, p.recording());
    await settle(c);
    expect(p.net.calls.filter((x) => x.path === 'responses')).toHaveLength(2);
    expect(p.uploads).toHaveLength(1);
    expect(c.takesVoice).toBe(true);
  });

  it.each([['no network', 'network'], ['503', { status: 503 }], ['429', { status: 429 }]] as Array<[string, Reply]>)('%s: tried again after 3 s, then 15 s, and sent', async (_n, failure) => {
    const p = new Phone();
    const c = await p.launch();
    p.upload = failure;
    const timers = jest.spyOn(globalThis, 'setTimeout');
    c.answer(p.session!, 1, LABEL, p.recording());
    await settle(c);
    expect(c.unsent).toBe(0); // the answer itself is safe
    expect(p.uploads).toHaveLength(1);
    expect(timers.mock.calls.map((x) => x[1])).toContain(3000);
    c.flush(); // as when the app opens again
    await settle(c);
    expect(p.uploads).toHaveLength(2);
    expect(timers.mock.calls.map((x) => x[1])).toContain(15000);
    expect(p.files.size).toBe(1);
    timers.mockRestore();
    p.upload = { status: 201 };
    c.flush();
    await settle(c);
    expect(c.unsentVoiceNotes).toBe(0);
    expect(p.files.size).toBe(0);
  });

  it('gives up after an hour and deletes the recording; the text stays saved', async () => {
    const p = new Phone();
    const c = await p.launch();
    p.upload = { status: 503 };
    c.answer(p.session!, 1, LABEL, p.recording());
    await settle(c);
    p.clock += 3_700_000;
    c.flush();
    await settle(c);
    expect(p.uploads).toHaveLength(1);
    expect(p.files.size).toBe(0);
    expect(p.stored()).toBeNull();
    expect(c.unsent).toBe(0);
  });

  it.each([[403, true], [409, true], [413, false], [415, false]])('refused with %i: deleted, not tried again (still offered: %s)', async (status, offered) => {
    const p = new Phone();
    const c = await p.launch();
    p.upload = { status };
    c.answer(p.session!, 1, LABEL, p.recording());
    await settle(c);
    c.flush();
    await settle(c);
    expect(p.uploads).toHaveLength(1);
    expect(p.files.size).toBe(0);
    expect(c.takesVoice).toBe(offered);
  });

  it('a server that takes no recordings (no token in its reply): deleted, and people type from then on', async () => {
    const p = new Phone();
    p.tokens = false;
    const c = await p.launch();
    c.answer(p.session!, 0, 4);
    await settle(c);
    expect(c.takesVoice).toBe(true);
    c.answer(p.session!, 1, LABEL, p.recording());
    await settle(c);
    expect(p.uploads).toHaveLength(0);
    expect(p.files.size).toBe(0);
    expect(c.takesVoice).toBe(false);
  });

  it('a refused answer takes its recording with it', async () => {
    const p = new Phone();
    const c = await p.launch();
    p.save = { status: 422, json: { error: { code: 'validation_failed' } } };
    c.answer(p.session!, 1, LABEL, p.recording());
    await settle(c);
    expect(p.uploads).toHaveLength(0);
    expect(p.files.size).toBe(0);
    expect(c.takesVoice).toBe(true);
  });

  it('a preview, or a file the system already cleared, sends nothing', async () => {
    const p = new Phone();
    const c = await p.launch();
    p.upload = 'gone';
    c.answer(p.session!, 1, LABEL, p.recording());
    await settle(c);
    expect(c.unsentVoiceNotes).toBe(0);
    p.uploads = [];
    c.preview(NPS);
    c.answer(p.session!, 1, LABEL, p.recording());
    await settle(c);
    expect(p.uploads).toHaveLength(0);
    expect(p.files.size).toBe(0);
  });

  it('a recording whose answer never got away (the app was killed at that moment) goes at the next launch', async () => {
    const p = new Phone();
    p.recording();
    p.storage.setItem(KEYS.voice, JSON.stringify([{ response: 'lost', question: 'why', uri: 'file:///rec.m4a', peaks: [], host: 'https://api.retainwise.io', key: KEY, at: p.clock }]));
    const c = await p.launch();
    expect(c.unsentVoiceNotes).toBe(0);
    expect(p.files.size).toBe(0);
  });

  it('a placeholder never promises a voice note that can\'t be left', () => {
    const own = 'Type, or record a voice note';
    expect(placeholder(own, true, 'Type your answer')).toBe(own);
    expect(placeholder(own, false, 'Type your answer')).toBe('Type your answer');
    expect(placeholder('A sentence or two', false, 'Type your answer')).toBe('A sentence or two');
    expect(placeholder(undefined, true, 'Type your answer')).toBe('Type your answer');
  });
});
