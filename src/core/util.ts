import type { Traits } from './types';

/** uuid v4. crypto.randomUUID / getRandomValues when the runtime has them (Hermes on RN 0.74+ may not), else Math.random. */
export function uuid(): string {
  const g: any = typeof globalThis !== 'undefined' ? globalThis : {};
  try {
    if (g.crypto && typeof g.crypto.randomUUID === 'function') return g.crypto.randomUUID();
  } catch (e) { /* fall through */ }
  const b = new Uint8Array(16);
  let filled = false;
  try {
    if (g.crypto && typeof g.crypto.getRandomValues === 'function') { g.crypto.getRandomValues(b); filled = true; }
  } catch (e) { /* fall through */ }
  if (!filled) for (let i = 0; i < 16; i++) b[i] = (Math.random() * 256) | 0;
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = Array.prototype.map.call(b, (x: number) => (x + 256).toString(16).slice(1)).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}

/** Anonymous visitor id: a_ + 32 lowercase hex. */
export function anonId(): string {
  return 'a_' + uuid().replace(/-/g, '').toLowerCase();
}

/** Only flat, plain values travel: functions, nested objects and the like are dropped; strings are cut at 500. */
export function flat(o: unknown): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  if (!o || typeof o !== 'object') return out;
  for (const k of Object.keys(o as object)) {
    let v: unknown = (o as Record<string, unknown>)[k];
    if (v instanceof Date) v = isNaN(v.getTime()) ? null : v.toISOString();
    if (v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && isFinite(v))) {
      out[k] = typeof v === 'string' ? v.slice(0, 500) : (v as number | boolean | null);
    }
  }
  return out;
}

/** 0:12 */
export function clock(s: number): string {
  s = Math.max(0, Math.round(s));
  return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
}

/** {{first_name | there}}: a trait from identify, else the fallback. The result is shown as plain text only. */
export function personal(str: string | undefined | null, traits: Traits): string {
  return String(str == null ? '' : str).replace(/\{\{\s*([a-z][a-z0-9_]*)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g, (m, k: string, fb?: string) => {
    let v: unknown = traits[k];
    if ((v == null || v === '') && k === 'first_name' && typeof traits.name === 'string') v = traits.name.trim().split(' ')[0];
    return v != null && v !== '' && typeof v !== 'object' ? String(v) : fb || '';
  });
}

/** Black or white text on a brand colour (same formula as the widget). */
export function onColor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? '#0B0D12' : '#fff';
}

/** Links a survey may open: https://… (or http://), or a /path on the customer's site. */
export function linkOk(u: unknown): u is string {
  return typeof u === 'string' && /^(https?:\/\/[^\s"'<>\\]+|\/(?!\/)[^\s"'<>\\]*)$/i.test(u);
}

/** Only absolute links can be opened from an app (a /path has no site to belong to). */
export function openable(u: unknown): u is string {
  return linkOk(u) && /^https?:\/\//i.test(u);
}

/** The answer box's placeholder. One that talks about voice is not used when no voice note can be left. */
export function placeholder(own: string | undefined, voice: boolean, fallback: string): string {
  return !own || (!voice && /voice|vocal|sprach|voz/i.test(own)) ? fallback : own;
}

/** The text saved for a voice answer: what they typed, then "Voice note (0:12)". Fixed English on purpose: the app reads it. */
export function voiceAnswer(typed: string | undefined | null, seconds: number): string {
  const t = String(typed || '').trim();
  if (!(seconds > 0)) return t.slice(0, 5000);
  const label = 'Voice note (' + clock(Math.max(1, Math.round(seconds))) + ')';
  return t ? t.slice(0, 4980) + '\n\n' + label : label;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The server's phone rule: digits, spaces and ()-. with an optional +, at least 5 digits. */
export function phoneOk(x: string): boolean {
  return /^\+?[0-9()\-.\s]{5,30}$/.test(x) && (x.match(/\d/g) || []).length >= 5;
}
