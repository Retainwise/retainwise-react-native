import { KEYS, MemoryStorage, RetainwiseClient, type SurveySession } from '../core';
import { IOS, KEY, makeClient, settle, survey } from './helpers';

describe('configure and the queue', () => {
  it('ignores a missing or secret key', async () => {
    const warn = jest.fn();
    const { client, calls } = makeClient({ logger: warn });
    client.configure({ key: 'sk_live_nope' });
    await settle(client);
    expect(client.configured).toBe(false);
    expect(calls).toHaveLength(0);
    expect(warn).toHaveBeenCalled();
  });

  it('replays calls made before configure, in order, before the first eligibility check', async () => {
    const { client, calls } = makeClient();
    client.identify('u_42', { email: 'ana@example.com', name: 'Ana Ruiz', plan: 'pro' }, 'a'.repeat(64));
    client.track('Upgraded', { plan: 'pro', nested: { no: 1 } });
    client.group('acc_1', { name: 'Orbitly' });
    expect(calls).toHaveLength(0);
    client.configure({ key: KEY, apiHost: 'https://api.eu.retainwise.io/' });
    await settle(client);
    expect(calls.map((c) => c.path)).toEqual(['identify', 'track', 'surveys/eligible', 'group', 'surveys/eligible']);
    const id = calls[0].body;
    expect(id).toMatchObject({ user_id: 'u_42', user_hash: 'a'.repeat(64), email: 'ana@example.com', name: 'Ana Ruiz', attributes: { plan: 'pro' } });
    expect(id.anonymous_id).toMatch(/^a_[0-9a-f]{32}$/);
    expect(calls[1].body).toMatchObject({ event: 'Upgraded', properties: { plan: 'pro' } });
    expect(calls[1].body.properties.nested).toBeUndefined();
    expect(calls[2].body).toMatchObject({ event: 'Upgraded', properties: { plan: 'pro' } });
    expect(calls[3].body).toMatchObject({ account_id: 'acc_1', traits: { name: 'Orbitly' } });
  });

  it('sends the key and client headers to the configured host', async () => {
    const { client, fetch } = makeClient();
    client.configure({ key: KEY, apiHost: 'https://api.in.retainwise.io' });
    await settle(client);
    const [url, init] = (fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.in.retainwise.io/api/v1/surveys/eligible');
    expect(init.method).toBe('POST');
    expect(init.headers['X-Retainwise-Key']).toBe(KEY);
    expect(init.headers['X-Retainwise-Client']).toBe('react-native/0.1.0');
  });

  it('defaults to the US host', async () => {
    const { client, fetch } = makeClient();
    client.configure({ key: KEY });
    await settle(client);
    expect((fetch as jest.Mock).mock.calls[0][0]).toBe('https://api.retainwise.io/api/v1/surveys/eligible');
  });

  it('keeps the anonymous id across launches and stores the user', async () => {
    const storage = new MemoryStorage();
    const a = makeClient({ storage });
    a.client.configure({ key: KEY });
    a.client.identify('u_1');
    await settle(a.client);
    const anon = a.client.identity.anonymousId;
    expect(storage.getItem(KEYS.anon)).toBe(anon);
    expect(storage.getItem(KEYS.user)).toBe('u_1');

    const b = makeClient({ storage });
    b.client.configure({ key: KEY });
    await settle(b.client);
    expect(b.client.identity).toEqual({ anonymousId: anon, userId: 'u_1' });
    expect(b.calls[0].body).toMatchObject({ anonymous_id: anon, user_id: 'u_1' });
  });

  it('drops a malformed user hash', async () => {
    const { client, calls } = makeClient();
    client.configure({ key: KEY });
    client.identify(7, { userHash: 'not-a-hash' });
    await settle(client);
    const id = calls.find((c) => c.path === 'identify')!.body;
    expect(id.user_id).toBe('7');
    expect(id.user_hash).toBeUndefined();
  });
});

describe('eligibility', () => {
  it('sends mobile fields, never a url', async () => {
    const { client, calls } = makeClient();
    client.configure({ key: KEY, appVersion: '3.0.1' });
    client.screen('Settings');
    await settle(client);
    const checks = calls.filter((c) => c.path === 'surveys/eligible');
    expect(checks[0].body.screen).toBe('Settings'); // the queued screen() ran before the launch check
    expect(checks[0].body).toMatchObject({
      platform: 'ios', screen: 'Settings', app_version: '3.0.1', os_version: '19.1', device: 'phone',
      locale: 'de-DE', languages: ['de-DE', 'en-US'], session_age: 0, first_seen_age: 0
    });
    expect(checks[0].body.url).toBeUndefined();
  });

  it('every collect call carries the app facts, stamped with the screen at call time', async () => {
    const h = makeClient();
    h.setResponder((p) => (p === 'surveys/eligible' ? { status: 200, json: { survey: survey() } } : { status: 200, json: {} }));
    let session: SurveySession | null = null;
    h.client.attach((x) => { session = x; });
    h.client.configure({ key: KEY });
    h.client.screen('Home');
    h.client.identify('u_1', { plan: 'pro' });
    h.client.track('Opened');
    h.client.group('acc_1');
    await settle(h.client);
    h.client.answer(session!, 0, 8);
    h.client.screen('Billing');
    h.client.dismiss(session!);
    await settle(h.client);
    const facts = { platform: 'ios', os_version: '19.1', app_version: '2.4.0', device: 'phone' };
    const paths = ['identify', 'track', 'group', 'surveys/eligible', 'displays', 'responses', 'displays/dismiss'];
    for (const p of paths) {
      const c = h.calls.find((x) => x.path === p);
      expect([p, c && c.body]).toEqual([p, expect.objectContaining(facts)]);
      expect(c!.body.url).toBeUndefined();
    }
    expect(h.calls.find((x) => x.path === 'responses')!.body.screen).toBe('Home');
    expect(h.calls.find((x) => x.path === 'displays/dismiss')!.body.screen).toBe('Billing');
  });

  it('uses set() for language and country', async () => {
    const { client, calls } = makeClient();
    client.configure({ key: KEY });
    client.set({ language: 'fr', country: 'ca' });
    client.screen('Home');
    await settle(client);
    const last = calls.filter((c) => c.path === 'surveys/eligible').pop()!.body;
    expect(last).toMatchObject({ locale: 'fr', languages: ['fr'], country: 'CA' });
  });

  it('show() asks for one survey by key, with force', async () => {
    const { client, calls } = makeClient();
    client.configure({ key: KEY });
    client.show('nps', { force: true });
    await settle(client);
    expect(calls.find((c) => c.body.show)!.body).toMatchObject({ show: 'nps', force: true });
  });

  it('asks again after recheck_in', async () => {
    jest.useFakeTimers();
    try {
      const { client, calls, setResponder } = makeClient();
      setResponder((p) => (p === 'surveys/eligible' ? { status: 200, json: { survey: null, recheck_in: 5 } } : { status: 200 }));
      client.configure({ key: KEY });
      await jest.advanceTimersByTimeAsync(0);
      await client.idle();
      expect(calls.filter((c) => c.path === 'surveys/eligible')).toHaveLength(1);
      setResponder(() => ({ status: 200, json: { survey: null } }));
      await jest.advanceTimersByTimeAsync(5300);
      await client.idle();
      expect(calls.filter((c) => c.path === 'surveys/eligible')).toHaveLength(2);
      client.destroy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('waits delay_ms before showing, and needs a mounted UI', async () => {
    jest.useFakeTimers();
    try {
      const { client, setResponder, calls } = makeClient();
      setResponder((p) => (p === 'surveys/eligible' ? { status: 200, json: { survey: survey({ delay_ms: 3000 }) } } : { status: 201, json: {} }));
      const seen: Array<SurveySession | null> = [];
      client.attach((s) => seen.push(s));
      client.configure({ key: KEY });
      await jest.advanceTimersByTimeAsync(10);
      await client.idle();
      expect(seen.filter(Boolean)).toHaveLength(0);
      await jest.advanceTimersByTimeAsync(3000);
      await client.idle();
      expect(seen.filter(Boolean)).toHaveLength(1);
      expect(calls.find((c) => c.path === 'displays')!.body).toMatchObject({ survey_id: survey().id, version: 3 });
      client.destroy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not show (or record a display) when nothing renders surveys', async () => {
    const { client, setResponder, calls } = makeClient();
    setResponder((p) => (p === 'surveys/eligible' ? { status: 200, json: { survey: survey() } } : { status: 200 }));
    client.configure({ key: KEY });
    await settle(client);
    expect(calls.map((c) => c.path)).toEqual(['surveys/eligible']);
  });

  it('stops sending after a wrong_region answer', async () => {
    const { client, calls, setResponder } = makeClient();
    setResponder(() => ({ status: 421, json: { error: { code: 'wrong_region', message: 'Use the EU host' } } }));
    client.configure({ key: KEY, debug: false });
    await settle(client);
    client.track('x');
    client.screen('Home');
    await settle(client);
    expect(calls).toHaveLength(1);
  });

  it('does not send platform fields from React Native Web; uses the page url', async () => {
    const { client, calls } = makeClient({ device: () => ({ platform: 'web', url: 'https://app.example.com/home', languages: ['en'] }) });
    client.configure({ key: KEY });
    await settle(client);
    expect(calls[0].body.url).toBe('https://app.example.com/home');
    expect(calls[0].body.platform).toBeUndefined();
  });
});

async function shown(opts: { s?: ReturnType<typeof survey>; storage?: MemoryStorage } = {}) {
  const h = makeClient({ storage: opts.storage });
  const s = opts.s || survey();
  h.setResponder((p) => (p === 'surveys/eligible' ? { status: 200, json: { survey: s } } : { status: 200, json: {} }));
  let session: SurveySession | null = null;
  h.client.attach((x) => { session = x; });
  const events: string[] = [];
  for (const e of ['shown', 'answered', 'completed', 'closed', 'thanks'] as const) h.client.addListener(e, () => events.push(e));
  h.client.configure({ key: KEY });
  await settle(h.client);
  h.setResponder(() => ({ status: 200, json: {} }));
  return { ...h, session: () => session as SurveySession | null, events };
}

describe('displays, answers, dismiss', () => {
  it('records the display, saves after each question with one response id, then completes', async () => {
    const h = await shown();
    const s = h.session()!;
    expect(s).not.toBeNull();
    expect(h.events).toEqual(['shown']);
    const display = h.calls.find((c) => c.path === 'displays')!.body;
    expect(display.id).toBe(s.displayId);

    const r1 = h.client.answer(s, 0, 9);
    expect(r1).toEqual({ next: 1, completed: false });
    await settle(h.client);
    const r2 = h.client.answer(s, 1, 'Fast support');
    expect(r2).toEqual({ next: 2, completed: true });
    await settle(h.client);
    const saves = h.calls.filter((c) => c.path === 'responses').map((c) => c.body);
    expect(saves).toHaveLength(2);
    expect(saves[0]).toMatchObject({ id: s.responseId, survey_id: s.survey.id, version: 3, display_id: s.displayId, answers: { q1: 9 }, completed: false, locale: 'en' });
    expect(saves[1]).toMatchObject({ id: s.responseId, answers: { q1: 9, q2: 'Fast support' }, completed: true });
    expect(saves[0].anonymous_id).toMatch(/^a_/);
    expect(h.events).toEqual(['shown', 'answered', 'completed']);
    expect(h.client.unsent).toBe(0);

    // The thank-you step closes as finished: no dismissal.
    h.client.closeSurvey(true);
    await settle(h.client);
    expect(h.paths()).not.toContain('displays/dismiss');
    expect(h.events).toEqual(['shown', 'answered', 'completed', 'closed']);
  });

  it('a save made while the previous one is still waiting replaces it (same response id, more answers)', async () => {
    const h = await shown();
    const s = h.session()!;
    h.client.answer(s, 0, 6);
    h.client.answer(s, 1, 'Slow');
    await settle(h.client);
    const saves = h.calls.filter((c) => c.path === 'responses');
    expect(saves).toHaveLength(1);
    expect(saves[0].body).toMatchObject({ answers: { q1: 6, q2: 'Slow' }, completed: true });
  });

  it('counts closing an unfinished survey as dismissed', async () => {
    const h = await shown();
    const s = h.session()!;
    h.client.dismiss(s);
    await settle(h.client);
    expect(h.calls.find((c) => c.path === 'displays/dismiss')!.body).toMatchObject({ id: s.displayId });
    expect(h.session()).toBeNull();
  });

  it('Retainwise.close() closes without a dismissal', async () => {
    const h = await shown();
    h.client.close();
    await settle(h.client);
    expect(h.paths()).not.toContain('displays/dismiss');
    expect(h.session()).toBeNull();
  });

  it('reset() dismisses with the old identity, then starts a new visitor', async () => {
    const h = await shown();
    h.client.identify('u_9');
    await settle(h.client);
    const before = h.client.identity.anonymousId;
    h.client.reset();
    await settle(h.client);
    const dismiss = h.calls.find((c) => c.path === 'displays/dismiss')!.body;
    expect(dismiss).toMatchObject({ anonymous_id: before, user_id: 'u_9' });
    expect(h.client.identity.userId).toBeNull();
    expect(h.client.identity.anonymousId).not.toBe(before);
    expect(h.storage.getItem(KEYS.user)).toBeNull();
  });

  it('a preview saves nothing', async () => {
    const { client, calls } = makeClient();
    let session: SurveySession | null = null;
    client.attach((x) => { session = x; });
    client.preview(survey());
    expect(session).not.toBeNull();
    client.answer(session!, 0, 10);
    client.dismiss();
    await settle(client);
    expect(calls).toHaveLength(0);
  });
});

describe('offline answers', () => {
  it('keeps answers that fail with a network error and sends them when the app returns', async () => {
    const h = await shown();
    const s = h.session()!;
    h.setResponder(() => 'network');
    h.client.answer(s, 0, 3);
    await settle(h.client);
    expect(h.client.unsent).toBe(1);
    expect(JSON.parse(h.storage.getItem(KEYS.outbox)!)[0].body).toMatchObject({ id: s.responseId, answers: { q1: 3 } });

    h.setResponder(() => ({ status: 200, json: {} }));
    h.foreground();
    await settle(h.client);
    expect(h.client.unsent).toBe(0);
    expect(h.storage.getItem(KEYS.outbox)).toBeNull();
    const saves = h.calls.filter((c) => c.path === 'responses');
    expect(saves.length).toBe(2);
    expect(saves[1].body.id).toBe(s.responseId);
    h.client.destroy();
  });

  it('retries 5xx with backoff, never 4xx', async () => {
    jest.useFakeTimers();
    try {
      const h = makeClient();
      const s = survey();
      h.setResponder((p) => (p === 'surveys/eligible' ? { status: 200, json: { survey: s } } : { status: 200, json: {} }));
      let session: SurveySession | null = null;
      h.client.attach((x) => { session = x; });
      h.client.configure({ key: KEY });
      await jest.advanceTimersByTimeAsync(10);
      await h.client.idle();
      await jest.advanceTimersByTimeAsync(10);

      h.setResponder(() => ({ status: 503, json: { error: { code: 'unavailable' } } }));
      h.client.answer(session!, 0, 8);
      await jest.advanceTimersByTimeAsync(10);
      await h.client.idle();
      expect(h.client.unsent).toBe(1);
      const n = () => h.calls.filter((c) => c.path === 'responses').length;
      expect(n()).toBe(1);
      await jest.advanceTimersByTimeAsync(2100); // first backoff: 2 s
      await h.client.idle();
      expect(n()).toBe(2);
      h.setResponder(() => ({ status: 422, json: { error: { code: 'validation_failed', field: 'answers.q1' } } }));
      await jest.advanceTimersByTimeAsync(5100); // second backoff: 5 s
      await h.client.idle();
      expect(n()).toBe(3);
      expect(h.client.unsent).toBe(0); // 4xx: dropped, not retried
      await jest.advanceTimersByTimeAsync(60000);
      expect(n()).toBe(3);
      h.client.destroy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('sends kept answers on the next launch, with the identity they were made under', async () => {
    const storage = new MemoryStorage();
    const h = await shown({ storage });
    const s = h.session()!;
    h.client.identify('u_5');
    await settle(h.client);
    h.setResponder(() => 'network');
    h.client.answer(s, 0, 10);
    h.client.answer(s, 1, 'Great');
    await settle(h.client);
    expect(h.client.unsent).toBe(1); // the second save replaced the first: same response id
    h.client.destroy();

    const next = makeClient({ storage });
    next.client.configure({ key: KEY });
    await settle(next.client);
    const sent = next.calls.find((c) => c.path === 'responses')!.body;
    expect(sent).toMatchObject({ id: s.responseId, user_id: 'u_5', answers: { q1: 10, q2: 'Great' }, completed: true });
    expect(next.client.unsent).toBe(0);
  });

  it('answers whose display never arrived are sent without it', async () => {
    const h = makeClient();
    h.setResponder((p) => (p === 'surveys/eligible' ? { status: 200, json: { survey: survey() } } : p === 'displays' ? 'network' : { status: 200, json: {} }));
    let session: SurveySession | null = null;
    h.client.attach((x) => { session = x; });
    h.client.configure({ key: KEY });
    await settle(h.client);
    h.client.answer(session!, 0, 7);
    await settle(h.client);
    const body = h.calls.find((c) => c.path === 'responses')!.body;
    expect(body.display_id).toBeUndefined();
  });

  it('resends once without display_id when the server does not know the display', async () => {
    const h = await shown();
    const s = h.session()!;
    h.setResponder((p, b) => (p === 'responses' && b.display_id ? { status: 422, json: { error: { code: 'validation_failed', field: 'display_id' } } } : { status: 200, json: {} }));
    h.client.answer(s, 0, 7);
    await settle(h.client);
    const saves = h.calls.filter((c) => c.path === 'responses');
    expect(saves).toHaveLength(2);
    expect(saves[1].body.display_id).toBeUndefined();
    expect(h.client.unsent).toBe(0);
  });
});

describe('events and safety', () => {
  it('a throwing listener never breaks the SDK', async () => {
    const h = makeClient();
    h.client.addListener('shown', () => { throw new Error('app bug'); });
    let session: SurveySession | null = null;
    h.client.attach((x) => { session = x; });
    h.client.preview(survey());
    expect(session).not.toBeNull();
  });

  it('removes listeners', () => {
    const c = new RetainwiseClient({ device: () => IOS });
    const fn = jest.fn();
    const sub = c.addListener('shown', fn);
    sub.remove();
    c.attach(() => undefined);
    c.preview(survey());
    expect(fn).not.toHaveBeenCalled();
  });
});
