import { Platform } from 'react-native';
import type { Recordings } from '../core/voice';

/** expo-file-system, when the app has it (Expo apps do: it comes with the expo package). */
function fileSystem(): any { try { return require('expo-file-system'); } catch (e) { return null; } }

/**
 * Deletes a recording. Without expo-file-system it stays in the app's cache folder until the system clears it.
 */
function remove(uri: string | null | undefined): void {
  if (!uri) return;
  if (Platform.OS === 'web') { try { (globalThis as any).URL.revokeObjectURL(uri); } catch (e) { /* ignore */ } return; }
  const fs = fileSystem();
  if (fs && typeof fs.File === 'function') { try { new fs.File(uri).delete(); return; } catch (e) { /* fall through */ } }
  if (fs && typeof fs.deleteAsync === 'function') { try { fs.deleteAsync(uri, { idempotent: true }).catch(() => undefined); } catch (e) { /* ignore */ } return; }
  try {
    const legacy = require('expo-file-system/legacy');
    if (legacy && typeof legacy.deleteAsync === 'function') legacy.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  } catch (e) { /* not installed */ }
}

/** Is the file certainly gone (the system cleared the cache)? Only expo-file-system can say; without it, no. */
function gone(uri: string): boolean {
  const fs = fileSystem();
  try { return !!fs && typeof fs.File === 'function' && new fs.File(uri).exists === false; } catch (e) { return false; }
}

export const recordings: Recordings = {
  remove,
  /**
   * React Native's own XMLHttpRequest takes { uri } as a body and sends the file itself, on iOS and Android, without
   * reading it into JavaScript. fetch can't: it turns an object into text. The timer is ours, because iOS never
   * reports a file it could not read.
   */
  send(url, headers, uri, timeoutMs) {
    if (Platform.OS === 'web') return sendBlob(url, headers, uri, timeoutMs);
    if (gone(uri)) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const timer = setTimeout(() => { reject(new Error('timeout')); try { xhr.abort(); } catch (e) { /* ignore */ } }, timeoutMs);
      const fail = () => { clearTimeout(timer); reject(new Error('Network request failed')); };
      xhr.onerror = fail;
      xhr.onabort = fail;
      xhr.onload = () => {
        if (!xhr.status) { fail(); return; }
        clearTimeout(timer);
        let json: any = {};
        try { json = JSON.parse(xhr.responseText); } catch (e) { /* not JSON */ }
        resolve({ status: xhr.status, json });
      };
      try {
        xhr.open('POST', url);
        for (const k of Object.keys(headers)) xhr.setRequestHeader(k, headers[k]);
        xhr.send({ uri } as any);
      } catch (e) { fail(); }
    });
  }
};

/** React Native Web: the recording is a blob: address, in the browser's own format. */
async function sendBlob(url: string, headers: Record<string, string>, uri: string, timeoutMs: number): Promise<{ status: number; json: any } | null> {
  const web: any = globalThis;
  let blob: any;
  try { blob = await (await web.fetch(uri)).blob(); } catch (e) { return null; } // the page was loaded again since
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const type = String(blob.type || 'audio/webm').split(';')[0];
    const r = await web.fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': type }, body: blob, signal: ctl.signal });
    let json: any = {};
    try { json = await r.json(); } catch (e) { /* not JSON */ }
    return { status: r.status, json };
  } finally { clearTimeout(timer); }
}
