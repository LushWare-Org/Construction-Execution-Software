const store = new Map<string, unknown>();

export const cache = {
  get: <T>(key: string) => store.get(key) as T | undefined,
  set: <T>(key: string, value: T) => { store.set(key, value); },
  dropPrefix: (prefix: string) => { for (const key of store.keys()) if (key.startsWith(prefix)) store.delete(key); },
  clear: () => store.clear()
};
