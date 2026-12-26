const store = new Map();

export const getCache = (key) => {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value;
};

export const setCache = (key, value, ttlMs = 60000) => {
  store.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
};

export const invalidateCache = (prefix = '') => {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
};

