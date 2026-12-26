import { recordings } from '../native/recordings';

/** The one part that talks to the phone: React Native's XMLHttpRequest sends the file itself when the body is { uri }. */
class FakeXhr {
  static last: FakeXhr;
  status = 0;
  responseText = '';
  headers: Record<string, string> = {};
  opened: string[] = [];
  body: unknown;
  aborted = false;
  onload = () => {};
  onerror = () => {};
  onabort = () => {};
  constructor() { FakeXhr.last = this; }
  open(m: string, u: string) { this.opened = [m, u]; }
  setRequestHeader(k: string, v: string) { this.headers[k] = v; }
  send(b: unknown) { this.body = b; }
  abort() { this.aborted = true; this.onabort(); }
}

describe('recording files', () => {
  const real = (globalThis as any).XMLHttpRequest;
  beforeAll(() => { (globalThis as any).XMLHttpRequest = FakeXhr; });
  afterAll(() => { (globalThis as any).XMLHttpRequest = real; });
  afterEach(() => { jest.useRealTimers(); });
  const go = () => recordings.send('https://api.retainwise.io/api/v1/responses/voice?response=x', { 'Content-Type': 'audio/mp4' }, 'file:///cache/rec.m4a', 60000);

  it('sends the file as the body and gives back the answer', async () => {
    const p = go();
    const x = FakeXhr.last;
    expect(x.opened).toEqual(['POST', 'https://api.retainwise.io/api/v1/responses/voice?response=x']);
    expect(x.headers).toEqual({ 'Content-Type': 'audio/mp4' });
    expect(x.body).toEqual({ uri: 'file:///cache/rec.m4a' });
    x.status = 201;
    x.responseText = '{"status":"pending"}';
    x.onload();
    expect(await p).toEqual({ status: 201, json: { status: 'pending' } });
  });

  it('no network, or no answer within the limit, rejects', async () => {
    const a = go();
    FakeXhr.last.onerror();
    await expect(a).rejects.toThrow('Network request failed');
    jest.useFakeTimers();
    const b = go();
    const caught = expect(b).rejects.toThrow('timeout');
    jest.advanceTimersByTime(60000);
    await caught;
    expect(FakeXhr.last.aborted).toBe(true);
  });
});
