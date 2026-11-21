import type { KVLike } from '../../src/engine/limits';

export function memoryKv(): KVLike & {
  writes: number; failPuts: boolean; store: Map<string, string>; ttls: Map<string, number | undefined>;
} {
  const store = new Map<string, string>();
  const ttls = new Map<string, number | undefined>();
  return {
    store,
    ttls,
    writes: 0,
    failPuts: false,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, value: string, opts?: { expirationTtl?: number }) {
      if (this.failPuts) throw new Error('KV put limit exceeded');
      this.writes++;
      store.set(key, value);
      ttls.set(key, opts?.expirationTtl);
    },
  };
}
