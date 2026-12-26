export const SDK_VERSION = '0.2.0';
export const CLIENT_HEADER = 'react-native/' + SDK_VERSION;

export interface ApiErrorBody { code?: string; message?: string; field?: string; request_id?: string }

/** A failed call. retryable: a network error, a timeout or a 5xx (4xx never is). */
export class RetainwiseHttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field?: string;
  readonly retryable: boolean;
  constructor(status: number, body: ApiErrorBody | null, fallback: string) {
    super((body && body.message) || fallback);
    this.name = 'RetainwiseHttpError';
    this.status = status;
    this.code = (body && body.code) || (status === 0 ? 'network_error' : 'http_' + status);
    this.field = body && body.field ? body.field : undefined;
    this.retryable = status === 0 || status >= 500;
  }
}

export type FetchLike = (url: string, init: {
  method: string; headers: Record<string, string>; body: string; signal?: unknown;
}) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text?(): Promise<string> }>;

export const TIMEOUT_MS = 10000;

/**
 * POST {apiHost}/api/v1/{path} with the publishable key. A slow or dead API must never hold up the queue
 * (answers wait behind it): give up after 10 seconds.
 */
export async function post(fetchFn: FetchLike, apiHost: string, key: string, path: string, body: unknown): Promise<any> {
  let ctl: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    if (typeof AbortController === 'function') {
      ctl = new AbortController();
      timer = setTimeout(() => { try { ctl && ctl.abort(); } catch (e) { /* ignore */ } }, TIMEOUT_MS);
    }
    let r;
    try {
      r = await fetchFn(apiHost.replace(/\/+$/, '') + '/api/v1/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Retainwise-Key': key, 'X-Retainwise-Client': CLIENT_HEADER },
        body: JSON.stringify(body),
        signal: ctl ? ctl.signal : undefined
      });
    } catch (e) {
      throw new RetainwiseHttpError(0, null, 'Network error: ' + (e instanceof Error ? e.message : String(e)));
    }
    let j: any = {};
    try { j = await r.json(); } catch (e) { j = {}; }
    if (!r.ok) throw new RetainwiseHttpError(r.status, (j && j.error) || null, 'HTTP ' + r.status);
    return j || {};
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Recordings go up outside the queue, so a slow line may take longer (as in the browser widget). */
export const UPLOAD_TIMEOUT_MS = 60000;

/** POST a recording's file as it is (path has its facts in the query). false: the file is gone. Throws like post(). */
export async function upload(
  send: (url: string, headers: Record<string, string>, uri: string, timeoutMs: number) => Promise<{ status: number; json: any } | null>,
  apiHost: string, key: string, path: string, uri: string
): Promise<boolean> {
  let r;
  try {
    r = await send(apiHost + '/api/v1/' + path, {
      'Content-Type': 'audio/mp4', Accept: 'application/json', 'X-Retainwise-Key': key, 'X-Retainwise-Client': CLIENT_HEADER
    }, uri, UPLOAD_TIMEOUT_MS);
  } catch (e) {
    throw new RetainwiseHttpError(0, null, 'Network error: ' + (e instanceof Error ? e.message : String(e)));
  }
  if (!r) return false;
  if (r.status < 200 || r.status > 299) throw new RetainwiseHttpError(r.status, (r.json && r.json.error) || null, 'HTTP ' + r.status);
  return true;
}
