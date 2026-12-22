import { MemoryStorage, RetainwiseClient, type ClientDeps, type DeviceInfo, type Survey } from '../core';

export interface Call { path: string; body: any; headers: Record<string, string> }
export type Responder = (path: string, body: any) => { status: number; json?: any } | 'network';

/** A fake fetch: records every call, answers with the responder (default: 200 {}; eligible: no survey). */
export function fakeFetch(responder?: Responder) {
  const calls: Call[] = [];
  let respond: Responder = responder || (() => ({ status: 200, json: {} }));
  const fetch = jest.fn(async (url: string, init: any) => {
    const path = url.replace(/^.*\/api\/v1\//, '');
    const body = JSON.parse(init.body);
    calls.push({ path, body, headers: init.headers });
    const r = respond(path, body);
    if (r === 'network') throw new TypeError('Network request failed');
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.json ?? {} };
  });
  return { fetch, calls, setResponder: (r: Responder) => { respond = r; }, paths: () => calls.map((c) => c.path) };
}

export const IOS: DeviceInfo = { platform: 'ios', osVersion: '19.1', appVersion: '2.4.0', device: 'phone', languages: ['de-DE', 'en-US'] };

const made: RetainwiseClient[] = [];
afterEach(() => { while (made.length) made.pop()!.destroy(); });

export function makeClient(deps: Partial<ClientDeps> & { storage?: MemoryStorage } = {}) {
  const f = fakeFetch();
  const storage = deps.storage || new MemoryStorage();
  let fg: (() => void) | null = null;
  const client = new RetainwiseClient({
    fetch: f.fetch as any,
    device: () => IOS,
    onForeground: (fn) => { fg = fn; return () => { fg = null; }; },
    ...deps,
    storage
  });
  made.push(client);
  return { client, storage, ...f, foreground: () => fg && fg() };
}

/** Let promise chains (storage load, the serial network chain) run. */
export async function settle(client?: RetainwiseClient): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    if (client) await client.idle();
    await new Promise<void>((r) => setTimeout(() => r(), 1));
  }
}

export const KEY = 'pk_test_abc123';

export function survey(over: Partial<Survey> = {}): Survey {
  return {
    id: '11111111-2222-4333-8444-555555555555',
    version: 3,
    locale: 'en',
    questions: [
      { id: 'q1', type: 'nps', text: 'How likely are you to recommend us, {{first_name | there}}?', required: true, labels: { low: 'Not likely', high: 'Very likely' } },
      { id: 'q2', type: 'text', text: 'Why?', required: false },
      { id: 'q3', type: 'thanks', text: 'Thanks!' }
    ],
    appearance: { position: 'bottom-right', color: '#2846EB', radius: 10, theme: 'light', powered_by: true },
    ui: {},
    delay_ms: 0,
    ...over
  };
}
