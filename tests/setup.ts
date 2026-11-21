// Node 25 ships its own experimental localStorage global. It shadows the happy-dom one, has no working
// methods without --localstorage-file, and merely reading it prints a warning, so it is replaced
// unconditionally instead of probed.
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => { items.delete(key); },
    setItem: (key, value) => { items.set(key, String(value)); },
  };
}

Object.defineProperty(globalThis, 'localStorage', { value: memoryStorage(), configurable: true, writable: true });
