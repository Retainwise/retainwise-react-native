/**
 * Where the SDK keeps its few values (anonymous id, user id, language/country, visit ages, unsent answers).
 * The shape matches AsyncStorage, so AsyncStorage, an MMKV wrapper or anything similar can be passed as is.
 */
export interface Storage {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
  removeItem(key: string): Promise<void> | void;
}

/** Keeps values for as long as the app runs. Used when no persistent storage is available. */
export class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.has(key) ? (this.data.get(key) as string) : null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
}

export const KEYS = {
  anon: 'retainwise_anon',
  user: 'retainwise_user',
  userHash: 'retainwise_user_hash',
  set: 'retainwise_set',
  session: 'retainwise_session',
  first: 'retainwise_first',
  outbox: 'retainwise_outbox',
  voice: 'retainwise_voice'
} as const;

/**
 * A synchronous view of the storage: everything is read once at configure, then reads come from memory and writes
 * go through in the background (a failed write is logged, never thrown).
 */
export class Store {
  private cache = new Map<string, string | null>();
  constructor(private backend: Storage, private log: (...a: unknown[]) => void) {}

  async load(keys: string[]): Promise<void> {
    await Promise.all(keys.map(async (k) => {
      try {
        const v = await this.backend.getItem(k);
        this.cache.set(k, v == null ? null : String(v));
      } catch (e) {
        this.log('storage read failed', k, e);
        this.cache.set(k, null);
      }
    }));
  }

  get(k: string): string | null { return this.cache.has(k) ? (this.cache.get(k) as string | null) : null; }

  set(k: string, v: string | null): void {
    this.cache.set(k, v);
    try {
      const p = v === null ? this.backend.removeItem(k) : this.backend.setItem(k, v);
      if (p && typeof (p as Promise<void>).then === 'function') (p as Promise<void>).then(undefined, (e) => this.log('storage write failed', k, e));
    } catch (e) {
      this.log('storage write failed', k, e);
    }
  }

  json<T>(k: string): T | null {
    try { const s = this.get(k); return s ? (JSON.parse(s) as T) : null; } catch (e) { return null; }
  }
}
