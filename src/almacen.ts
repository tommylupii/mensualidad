function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, mal) => {
    const r = indexedDB.open('mensualidad', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('archivos');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
}

async function operar<T>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const idb = await abrir();
  return new Promise((ok, mal) => {
    const t = idb.transaction('archivos', modo);
    const r = f(t.objectStore('archivos'));
    t.oncomplete = () => { idb.close(); ok(r.result); };
    t.onabort = t.onerror = () => { idb.close(); mal(t.error); };
  });
}

export const cargarArchivo = () => operar<Uint8Array | undefined>('readonly', (s) => s.get('db'));
export const guardarArchivo = (bytes: Uint8Array) => operar('readwrite', (s) => s.put(bytes, 'db'));
