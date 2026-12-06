import { useSyncExternalStore } from "react";

// Spec 004: what the app keeps on this device (IndexedDB), and whether it can reach the server.
// Keys: "user" (the last signed-in user), "r|<user>|<path>" (a GET answer), "p|<user>" (pending
// expenses), "s|<user>" (time of the last sync). Storage can be missing (private mode); then every
// read is empty and every write is dropped, and the app works as before.

const DB_NAME = "spendship";
const STORE = "kv";

let opening: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return db().then(
    (d) =>
      new Promise<T | undefined>((resolve) => {
        if (!d) return resolve(undefined);
        try {
          const req = work(d.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

export const deviceGet = <T>(key: string) => run<unknown>("readonly", (s) => s.get(key)) as Promise<T | undefined>;
export const deviceSet = (key: string, value: unknown) => run("readwrite", (s) => s.put(value, key)).then(() => undefined);
export const deviceDelete = (key: string) => run("readwrite", (s) => s.delete(key)).then(() => undefined);

const prefixRange = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}￿`);

/** Every key that starts with `prefix`. */
export async function deviceKeys(prefix: string): Promise<string[]> {
  return ((await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys(prefixRange(prefix)))) ?? []).map(String);
}

/** Every entry whose key starts with `prefix`. */
export async function deviceEntries(prefix: string): Promise<[string, unknown][]> {
  const [keys, values] = await Promise.all([deviceKeys(prefix), run<unknown[]>("readonly", (s) => s.getAll(prefixRange(prefix)))]);
  if (!values) return [];
  return keys.map((k, i) => [k, values[i]]);
}

export async function deviceDeletePrefix(prefix: string): Promise<void> {
  await run("readwrite", (s) => s.delete(prefixRange(prefix)));
}

// Online state: offline when the browser says so or a request finds no connection; online again
// once a request gets an answer.
let offline = typeof navigator !== "undefined" && navigator.onLine === false;
const offlineListeners = new Set<() => void>();
const backOnline = new Set<() => void>();

export function setOffline(next: boolean) {
  if (next === offline) return;
  offline = next;
  for (const f of offlineListeners) f();
  if (!next) for (const f of backOnline) f();
}

/** Calls `f` each time the app finds the server again after being offline. */
export function onBackOnline(f: () => void) {
  backOnline.add(f);
}

export function useOffline(): boolean {
  return useSyncExternalStore(
    (f) => {
      offlineListeners.add(f);
      return () => offlineListeners.delete(f);
    },
    () => offline,
  );
}

if (typeof window !== "undefined") window.addEventListener("offline", () => setOffline(true));
