const prefix = "qs-check:v1:";

// Separate records let modules share context without overwriting each other's drafts.
export function createStore(getStorage = () => globalThis.localStorage) {
  const cache = new Map();
  let available = false;
  try {
    available = Boolean(getStorage());
  } catch {
    // The same session can still calculate with an in-memory draft.
  }

  return {
    get available() { return available; },
    read(key) {
      if (cache.has(key)) return cache.get(key);
      try {
        const raw = getStorage().getItem(prefix + key);
        return raw === null ? null : JSON.parse(raw);
      } catch {
        return null;
      }
    },
    write(key, value) {
      try {
        getStorage().setItem(prefix + key, JSON.stringify(value));
        cache.delete(key);
        available = true;
      } catch {
        cache.set(key, value);
        available = false;
      }
      return available;
    },
    clear() {
      cache.clear();
      try {
        const storage = getStorage();
        for (let index = storage.length - 1; index >= 0; index--) {
          const key = storage.key(index);
          if (key?.startsWith(prefix)) storage.removeItem(key);
        }
        available = true;
      } catch {
        available = false;
      }
      return available;
    },
  };
}
