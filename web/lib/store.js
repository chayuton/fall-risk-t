// เก็บไฟล์ข้อมูลและโมเดลไว้ในเบราว์เซอร์ (IndexedDB) แทนโฟลเดอร์ data/ และ assets/
// โฟลเดอร์: "raw" (data/raw), "clean" (data/clean), "reports" (data/*.csv), "live" (live_collected_data.csv)

const DB_NAME = "fall-detection";
const DB_VERSION = 1;
let dbPromise;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("files")) d.createObjectStore("files", { keyPath: "path" });
        if (!d.objectStoreNames.contains("models")) d.createObjectStore("models", { keyPath: "name" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function tx(storeName, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(storeName, mode);
    const store = t.objectStore(storeName);
    const result = fn(store);
    t.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
    t.onerror = () => reject(t.error);
  });
}

export const files = {
  async put(folder, name, text) {
    return tx("files", "readwrite", (s) => s.put({ path: `${folder}/${name}`, folder, name, text, updated: Date.now() }));
  },
  async get(folder, name) {
    return tx("files", "readonly", (s) => s.get(`${folder}/${name}`));
  },
  async remove(folder, name) {
    return tx("files", "readwrite", (s) => s.delete(`${folder}/${name}`));
  },
  async list(folder) {
    const all = await tx("files", "readonly", (s) => s.getAll());
    return all
      .filter((f) => !folder || f.folder === folder)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
};

export const models = {
  async put(name, spec) {
    return tx("models", "readwrite", (s) => s.put({ name, spec, updated: Date.now() }));
  },
  async get(name) {
    return tx("models", "readonly", (s) => s.get(name));
  },
  async remove(name) {
    return tx("models", "readwrite", (s) => s.delete(name));
  },
};
