/* Úložiště v prohlížeči (IndexedDB). Data zůstávají jen v tomto zařízení. */
(function (root) {
  'use strict';
  const NAME = 'opravovani', VER = 1;
  const STORES = ['classes', 'tests', 'scans', 'images', 'sheets', 'kv'];
  let dbp = null;
  const mem = Object.fromEntries(STORES.map((s) => [s, new Map()]));
  let memory = false;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve) => {
      let req;
      try { req = indexedDB.open(NAME, VER); } catch (e) { memory = true; resolve(null); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { memory = true; resolve(null); };
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const db = await open();
    if (!db) return fn(null);
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      Promise.resolve(fn(s)).then((v) => { out = v; });
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }
  const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

  const DB = {
    get isMemory() { return memory; },
    async get(store, key) {
      const db = await open();
      if (!db) return mem[store].get(key);
      return wrap(db.transaction(store).objectStore(store).get(key));
    },
    async put(store, key, val) {
      const db = await open();
      if (!db) { mem[store].set(key, val); return; }
      return tx(store, 'readwrite', (s) => { s.put(val, key); });
    },
    async del(store, key) {
      const db = await open();
      if (!db) { mem[store].delete(key); return; }
      return tx(store, 'readwrite', (s) => { s.delete(key); });
    },
    async all(store, prefix) {
      const db = await open();
      if (!db) return [...mem[store].entries()].filter(([k]) => !prefix || String(k).startsWith(prefix)).map(([, v]) => v);
      const os = db.transaction(store).objectStore(store);
      if (prefix) return wrap(os.getAll(IDBKeyRange.bound(prefix, prefix + '￿')));
      return wrap(os.getAll());
    },
    async keys(store, prefix) {
      const db = await open();
      if (!db) return [...mem[store].keys()].filter((k) => !prefix || String(k).startsWith(prefix));
      const os = db.transaction(store).objectStore(store);
      if (prefix) return wrap(os.getAllKeys(IDBKeyRange.bound(prefix, prefix + '￿')));
      return wrap(os.getAllKeys());
    },
    async delPrefix(store, prefix) {
      const ks = await DB.keys(store, prefix);
      for (const k of ks) await DB.del(store, k);
    },
  };
  root.DB = DB;
})(self);
