import type { Game } from "./api";

export type ScanDefaults = { game?: Game; scan_binder?: string; copy_limit?: number };
export type PendingSheet = ScanDefaults & {
  owner: string; key: string; file: File; savedAt: number; cards: number; guide?: boolean;
  targetDeck?: string; collect?: boolean; sealed: boolean;
};
type StoredSheet = Omit<PendingSheet, "file"> & { bytes: ArrayBuffer; filename: string };
export type PendingPhoto = ScanDefaults & {
  owner: string; file: Blob; filename: string; savedAt: number;
  targetDeck?: string; collect?: boolean;
  // Set for a continuous-scan card sheet (see continuousScan.ts).
  layout?: "card-sheet-v1";
};
type StoredPendingPhoto = Omit<PendingPhoto, "file"> & {
  file: ArrayBuffer | Blob;
  mimeType?: string;
};

const databaseName = "paktrak-pending-photos";
const maxAge = 7 * 24 * 60 * 60 * 1000;
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error("Photo recovery is unavailable.")); return; }
    const open = indexedDB.open(databaseName, 2);
    open.onupgradeneeded = (event) => {
      if (!event.oldVersion) open.result.createObjectStore("photos", { keyPath: "owner" });
      open.result.createObjectStore("sheets", { keyPath: ["owner", "key"] }).createIndex("owner", "owner");
    };
    open.onsuccess = () => { open.result.onversionchange = () => open.result.close(); resolve(open.result); };
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error("Photo recovery storage is busy."));
  });
}

export async function savePendingPhoto(value: PendingPhoto): Promise<boolean> {
  let db: IDBDatabase | undefined;
  try {
    // WebKit private contexts cannot put Blob/File values in IndexedDB.
    // Read the bytes before opening the transaction so it stays active.
    const stored: StoredPendingPhoto = { ...value, file: await value.file.arrayBuffer(), mimeType: value.file.type };
    db = await database();
    await new Promise<void>((resolve, reject) => {
      const transaction = db!.transaction("photos", "readwrite");
      transaction.objectStore("photos").put(stored);
      transaction.oncomplete = () => resolve();
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
    return true;
  } catch { return false; }
  finally { db?.close(); }
}

export async function readPendingPhoto(owner: string): Promise<PendingPhoto | null> {
  let db: IDBDatabase | undefined;
  try {
    db = await database();
    const value = await new Promise<StoredPendingPhoto | undefined>((resolve, reject) => {
      const request = db!.transaction("photos").objectStore("photos").get(owner);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!value || value.owner !== owner || typeof value.filename !== "string") return null;
    const { file: storedFile, mimeType, ...metadata } = value;
    // Keep older recovery photos readable without changing the database schema.
    const file = storedFile instanceof Blob ? storedFile : storedFile instanceof ArrayBuffer && typeof mimeType === "string" ? new Blob([storedFile], { type: mimeType }) : null;
    if (!file) return null;
    if (!Number.isFinite(value.savedAt) || Date.now() - value.savedAt > maxAge) {
      db.close(); db = undefined; await removePendingPhoto(owner, value.savedAt); return null;
    }
    return { ...metadata, file };
  } catch { return null; }
  finally { db?.close(); }
}

export async function removePendingPhoto(owner: string, expectedSavedAt?: number): Promise<void> {
  let db: IDBDatabase | undefined;
  try {
    db = await database();
    await new Promise<void>((resolve, reject) => {
      const transaction = db!.transaction("photos", "readwrite");
      const photos = transaction.objectStore("photos");
      const current = photos.get(owner);
      current.onsuccess = () => {
        if (expectedSavedAt === undefined || current.result?.savedAt === expectedSavedAt) photos.delete(owner);
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  } catch { /* A storage failure must not imply that server acceptance failed. */ }
  finally { db?.close(); }
}

/** Removes every account's unfinished photo from this device, as on sign out. */
export async function clearPendingPhotos(): Promise<void> {
  let db: IDBDatabase | undefined;
  try {
    db = await database();
    await new Promise<void>((resolve, reject) => {
      const transaction = db!.transaction(["photos", "sheets"], "readwrite");
      transaction.objectStore("photos").clear();
      transaction.objectStore("sheets").clear();
      transaction.oncomplete = () => resolve();
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  } catch { /* Blocked storage holds no photo to remove. */ }
  finally { db?.close(); }
}

async function sheets<T>(work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("sheets", "readwrite");
      const query = work(tx.objectStore("sheets"));
      tx.oncomplete = () => resolve(query.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

// A partial sheet replaces its previous snapshot. Sealing freezes both bytes and request key.
export async function checkpointSheet({ file, ...metadata }: PendingSheet) {
  try {
    const record: StoredSheet = { ...metadata, bytes: await file.arrayBuffer(), filename: file.name };
    await sheets(store => store.put(record));
    return true;
  } catch { return false; }
}

export async function forgetSheet(owner: string, key: string) {
  try { await sheets(store => store.delete([owner, key])); return true; }
  catch { return false; }
}

export async function pendingSheets(owner: string): Promise<PendingSheet[]> {
  const items: StoredSheet[] = await sheets(store => store.index("owner").getAll(owner));
  const active: PendingSheet[] = [];
  for (const { bytes, filename, ...metadata } of items) {
    if (Date.now() - metadata.savedAt > maxAge) await forgetSheet(owner, metadata.key);
    else active.push({ ...metadata, file: new File([bytes], filename, { type: "image/jpeg" }) });
  }
  return active.sort((a, b) => a.savedAt - b.savedAt);
}
