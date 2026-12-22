import { AppState, Dimensions, Platform, type AppStateStatus } from 'react-native';
import type { DeviceInfo } from '../core/client';
import { MemoryStorage, type Storage } from '../core/storage';

/*
 * Optional packages are loaded with require inside try/catch: Metro treats these as optional dependencies, so an
 * app without them still builds, and the SDK falls back (memory storage, no app version, no voice notes).
 */

let storage: Storage | null = null;
/** AsyncStorage when the app has it, else memory (ids then last only while the app runs). */
export function defaultStorage(): Storage {
  if (storage) return storage;
  try {
    const m = require('@react-native-async-storage/async-storage');
    const s = m && (m.default || m);
    if (s && typeof s.getItem === 'function' && typeof s.setItem === 'function' && typeof s.removeItem === 'function') storage = s as Storage;
  } catch (e) { /* not installed */ }
  return storage || (storage = new MemoryStorage());
}

let appVersion: string | null | undefined;
function readAppVersion(): string | undefined {
  if (appVersion !== undefined) return appVersion || undefined;
  appVersion = null;
  try {
    const m = require('expo-application');
    const v = m && (m.nativeApplicationVersion || (m.default && m.default.nativeApplicationVersion));
    if (typeof v === 'string' && v) appVersion = v;
  } catch (e) { /* not installed */ }
  return appVersion || undefined;
}

let langs: string[] | null = null;
function readLanguages(): string[] {
  if (langs) return langs;
  const out: string[] = [];
  try {
    const m = require('expo-localization');
    const list = m && typeof m.getLocales === 'function' ? m.getLocales() : [];
    for (const l of list || []) if (l && typeof l.languageTag === 'string') out.push(l.languageTag);
  } catch (e) { /* not installed */ }
  if (!out.length) {
    try {
      const l = Intl.DateTimeFormat().resolvedOptions().locale;
      if (l) out.push(l);
    } catch (e) { /* no Intl */ }
  }
  langs = out.length ? out : ['en'];
  return langs;
}

/** The facts sent with each eligibility check. */
export function deviceInfo(): DeviceInfo {
  const os = Platform.OS;
  const info: DeviceInfo = { platform: os, languages: readLanguages() };
  if (os === 'ios' || os === 'android') {
    const c: any = (Platform as any).constants || {};
    info.osVersion = os === 'android' ? String(c.Release || Platform.Version) : String(Platform.Version);
    const { width, height } = Dimensions.get('window');
    const tablet = os === 'ios' ? !!(Platform as any).isPad : Math.min(width, height) >= 600;
    info.device = tablet ? 'tablet' : 'phone';
    info.appVersion = readAppVersion();
  } else if (os === 'web') {
    try {
      const loc = (globalThis as any).location;
      if (loc && loc.origin) info.url = loc.origin + loc.pathname; // never the query string
    } catch (e) { /* no location */ }
  }
  return info;
}

/** Calls fn when the app returns to the foreground. */
export function onForeground(fn: () => void): () => void {
  let last = AppState.currentState as AppStateStatus | null;
  const sub = AppState.addEventListener('change', (next) => {
    if (next === 'active' && last !== 'active') fn();
    last = next;
  });
  return () => { try { sub.remove(); } catch (e) { /* ignore */ } };
}
