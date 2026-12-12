const store = new Map<string, unknown>();
const stamps = new Map<string, number>();

export const FRESH_MS = 120_000;

export const cache = {
  get: <T>(key: string) => store.get(key) as T | undefined,
  set: <T>(key: string, value: T) => { store.set(key, value); stamps.set(key, Date.now()); },
  isFresh: (key: string) => Date.now() - (stamps.get(key) ?? 0) < FRESH_MS,
  expireAll: () => { for (const key of stamps.keys()) stamps.set(key, 0); },
  dropPrefix: (prefix: string) => { for (const key of store.keys()) if (key.startsWith(prefix)) { store.delete(key); stamps.delete(key); } },
  clear: () => { store.clear(); stamps.clear(); }
};
