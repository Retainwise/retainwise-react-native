/**
 * @jest-environment node
 *
 * Against a running retainwise server. Skipped unless RETAINWISE_LIVE=1:
 *
 *   php -S 127.0.0.1:8351 -t public public/index.php          (from the repo root)
 *   RETAINWISE_LIVE=1 RETAINWISE_KEY=pk_test_… [RETAINWISE_API=http://127.0.0.1:8351] [RETAINWISE_SURVEY=<web survey key>]
 *     [RETAINWISE_MOBILE_SURVEY=<key of a survey with the mobile channel>]
 *     [RETAINWISE_VOICE_FILE=<an .m4a, sent with its first voice question>] npm run test:live
 *
 * RETAINWISE_LIVE_MOBILE=1 also checks the mobile eligibility fields (platform, screen…), which need a server with
 * the mobile changes from docs/SDK.md.
 */
declare const process: { env: Record<string, string | undefined> };

import { MemoryStorage, RetainwiseClient, type AnswerValue, type DeviceInfo, type Question, type SurveySession, voiceAnswer } from '../core';

const live = process.env.RETAINWISE_LIVE === '1';
const d = live ? describe : describe.skip;
const KEY = process.env.RETAINWISE_KEY || '';
const API = process.env.RETAINWISE_API || 'http://127.0.0.1:8351';

function recorder() {
  const seen: Array<{ path: string; status: number; body: any; json: any }> = [];
  const f = async (url: string, init: any) => {
    const r = await fetch(url, init);
    const text = await r.text();
    let json: any = {};
    try { json = JSON.parse(text); } catch (e) { json = { raw: text.slice(0, 200) }; }
    seen.push({ path: url.replace(/^.*\/api\/v1\//, ''), status: r.status, body: JSON.parse(init.body), json });
    return { ok: r.ok, status: r.status, json: async () => json };
  };
  return { seen, fetch: f };
}

async function drain(c: RetainwiseClient) {
  for (let i = 0; i < 4; i++) { await c.idle(); await new Promise<void>((r) => setTimeout(() => r(), 50)); }
}

function sample(q: Question): AnswerValue | undefined {
  switch (q.type) {
    case 'nps': return 9;
    case 'rating': return Math.max(3, Math.min(10, q.scale || 5));
    case 'stars': return 5;
    case 'ces': return 6;
    case 'single': return q.options && q.options[0] ? q.options[0].id : undefined;
    case 'multi': return q.options && q.options[0] ? [q.options[0].id] : undefined;
    case 'yesno': return 'yes';
    case 'contact': return { email: 'rn-live@example.com' };
    case 'button': return true;
    case 'message': return undefined;
    default: return 'Live test from @retainwise/react-native';
  }
}

d('live server', () => {
  beforeAll(() => {
    if (!/^pk_test_\w+$/.test(KEY)) throw new Error('Set RETAINWISE_KEY to the test site publishable key (php bin/keys.php show)');
  });

  const web: DeviceInfo = { platform: 'web', url: 'http://localhost/rn-sdk-live', languages: ['en'] };

  it('identify, track and group are accepted, with the client header', async () => {
    const r = recorder();
    const c = new RetainwiseClient({ fetch: r.fetch as any, storage: new MemoryStorage(), device: () => web });
    c.configure({ key: KEY, apiHost: API });
    c.identify('rn-live-user', { email: 'rn-live@example.com', name: 'RN Live', plan: 'pro' });
    c.track('rn_live_event', { source: 'jest' });
    c.group('rn-live-account', { name: 'RN Live Co' });
    await drain(c);
    for (const s of r.seen) expect([s.path, s.status]).toEqual([s.path, s.path === 'track' ? 202 : 200]);
    expect(r.seen.map((s) => s.path)).toEqual(expect.arrayContaining(['identify', 'track', 'group', 'surveys/eligible']));
    c.destroy();
  });

  async function answerFlow(key: string, device: DeviceInfo, screen?: string) {
    const r = recorder();
    const c = new RetainwiseClient({ fetch: r.fetch as any, storage: new MemoryStorage(), device: () => device });
    let session: SurveySession | null = null;
    c.attach((s) => { session = s; });
    c.configure({ key: KEY, apiHost: API });
    if (screen) c.screen(screen);
    await drain(c);
    c.close();
    c.show(key, { force: true });
    await drain(c);
    expect(session).not.toBeNull();
    const s = session as unknown as SurveySession;
    let i = s.first();
    let guard = 0;
    while (i >= 0 && !['thanks', 'redirect'].includes(s.questions[i].type) && guard++ < 30) {
      const res = c.answer(s, i, sample(s.questions[i]));
      i = res.next;
    }
    await drain(c);
    const writes = r.seen.filter((x) => x.path === 'displays' || x.path === 'responses');
    expect(writes.length).toBeGreaterThan(1);
    for (const w of writes) expect([w.path, w.status, w.json]).toEqual([w.path, w.path === 'displays' ? 201 : 200, expect.anything()]);
    const last = r.seen.filter((x) => x.path === 'responses').pop()!;
    expect(last.body.completed).toBe(true);
    expect(c.unsent).toBe(0);
    c.destroy();
    return r.seen;
  }

  it('a forced survey on the web channel: display, answers after each question, completed', async () => {
    const key = process.env.RETAINWISE_SURVEY;
    if (!key) { console.log('RETAINWISE_SURVEY not set: skipping'); return; }
    await answerFlow(key, web);
  });

  it('a forced survey in the iOS app: every write carries platform and screen', async () => {
    const key = process.env.RETAINWISE_MOBILE_SURVEY;
    if (!key) { console.log('RETAINWISE_MOBILE_SURVEY (a survey with the mobile channel) not set: skipping'); return; }
    const ios: DeviceInfo = { platform: 'ios', osVersion: '19.1', appVersion: '1.0.0', device: 'phone', languages: ['en-US'] };
    const seen = await answerFlow(key, ios, 'Settings');
    for (const x of seen) expect(x.body).toMatchObject({ platform: 'ios', screen: 'Settings' });
  });

  it('a voice note: the answer is saved, then the server takes its recording', async () => {
    const file = process.env.RETAINWISE_VOICE_FILE;
    const key = process.env.RETAINWISE_MOBILE_SURVEY;
    if (!file || !key) { console.log('RETAINWISE_VOICE_FILE and RETAINWISE_MOBILE_SURVEY not set: skipping'); return; }
    const sent: number[] = [];
    const removed: string[] = [];
    const ios: DeviceInfo = { platform: 'ios', osVersion: '19.1', appVersion: '1.0.0', device: 'phone', languages: ['en-US'] };
    const c = new RetainwiseClient({
      fetch: fetch as any, storage: new MemoryStorage(), device: () => ios,
      recordings: { // Node stands in for the phone's file upload
        send: async (url, headers, uri) => {
          const r = await fetch(url, { method: 'POST', headers, body: require('fs').readFileSync(uri) });
          sent.push(r.status);
          return { status: r.status, json: await r.json() };
        },
        remove: (uri) => { removed.push(uri); }
      }
    });
    let session: SurveySession | null = null;
    c.attach((s) => { session = s || session; });
    c.configure({ key: KEY, apiHost: API, voiceNotes: true });
    c.identify('rn-live-voice-' + Date.now(), { name: 'Dana Reyes' });
    c.show(key, { force: true });
    await drain(c);
    const s = session as unknown as SurveySession;
    for (let i = s.first(); i >= 0 && s.questions[i].type !== 'thanks';) {
      const q = s.questions[i];
      i = q.voice ? c.answer(s, i, voiceAnswer('Too slow', 6), { uri: file, peaks: [10, 60, 100, 40] }).next : c.answer(s, i, sample(q)).next;
    }
    await drain(c);
    for (let n = 0; n < 50 && c.unsentVoiceNotes; n++) await new Promise<void>((r) => setTimeout(() => r(), 100));
    expect(sent).toEqual([201]);
    expect(removed).toEqual([file]);
    expect(c.takesVoice).toBe(true);
    c.destroy();
  });

  const mobile = process.env.RETAINWISE_LIVE_MOBILE === '1' ? it : it.skip;
  mobile('in an app: eligibility, identify, track and group with platform, screen, app_version, os_version, device', async () => {
    const r = recorder();
    const ios: DeviceInfo = { platform: 'ios', osVersion: '19.1', appVersion: '1.0.0', device: 'phone', languages: ['en-US'] };
    const c = new RetainwiseClient({ fetch: r.fetch as any, storage: new MemoryStorage(), device: () => ios });
    c.configure({ key: KEY, apiHost: API });
    c.screen('Settings');
    c.identify('rn-live-ios', { plan: 'pro' });
    c.track('rn_live_ios_event');
    c.group('rn-live-account');
    await drain(c);
    for (const x of r.seen) {
      expect([x.path, x.status]).toEqual([x.path, x.path === 'track' ? 202 : 200]);
      expect(x.body).toMatchObject({ platform: 'ios', screen: 'Settings', app_version: '1.0.0', os_version: '19.1', device: 'phone' });
    }
    const checks = r.seen.filter((x) => x.path === 'surveys/eligible');
    expect(checks.length).toBeGreaterThan(0);
    for (const x of checks) { expect(x.status).toBe(200); expect('survey' in x.json).toBe(true); }
    c.destroy();
  });
});
