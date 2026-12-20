import { PLAN_FILE_EXTENSION, PLAN_FILE_TYPE } from "./planFile";

type Permission = { mode: "read" | "readwrite" };
// Not in TypeScript's types, as only Chrome and Edge have them
export type PlanFileHandle = FileSystemFileHandle & {
  queryPermission(descriptor: Permission): Promise<PermissionState>;
  requestPermission(descriptor: Permission): Promise<PermissionState>;
};
type Picker = (options: object) => Promise<unknown>;
const pickers = () => window as unknown as { showSaveFilePicker?: Picker; showOpenFilePicker?: Picker };

/**
 * Whether plans can be saved to files on this computer. Chrome on Android has the pickers too, but hasn't been
 * tried, so there files are opened and downloaded as copies.
 */
export const canSaveToFiles = () =>
  !!pickers().showSaveFilePicker && !!pickers().showOpenFilePicker && !/Android/.test(navigator.userAgent);

const types = [{ description: "MyHome plan", accept: { [PLAN_FILE_TYPE]: [PLAN_FILE_EXTENSION] } }];

/** Undefined if the user changes their mind. */
const picked = async <T>(choosing: Promise<T>) => {
  try {
    return await choosing;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return undefined;
    throw error;
  }
};

/** Asks where to save a plan. A file that's already there is emptied. Must be called from a click. */
export const chooseNewFile = (name: string) =>
  picked(pickers().showSaveFilePicker!({ id: "plans", types, suggestedName: name + PLAN_FILE_EXTENSION })) as Promise<
    PlanFileHandle | undefined
  >;

/** Asks which plan file to open. Must be called from a click. */
export const chooseFile = async () =>
  ((await picked(pickers().showOpenFilePicker!({ id: "plans", types }))) as PlanFileHandle[] | undefined)?.[0];

/** Asks to save to a file, if that isn't allowed already. Must be called from a click. */
export const allowSaving = async (handle: PlanFileHandle) =>
  (await handle.queryPermission({ mode: "readwrite" })) === "granted" ||
  (await handle.requestPermission({ mode: "readwrite" })) === "granted";

/** A plan's name, from its file's. */
export const nameOfFile = (file: string) =>
  file.toLowerCase().endsWith(PLAN_FILE_EXTENSION) ? file.slice(0, -PLAN_FILE_EXTENSION.length) : file;

// The browser's handles on files can be kept only in IndexedDB, by the plan's ID
const STORE = "handles";
const withHandles = async <T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("myhome-files", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
};

export const loadHandle = (id: string) =>
  withHandles<PlanFileHandle | undefined>(
    "readonly",
    (store) => store.get(id) as IDBRequest<PlanFileHandle | undefined>,
  );
export const saveHandle = (id: string, handle: PlanFileHandle) =>
  withHandles("readwrite", (store) => store.put(handle, id));
export const forgetHandle = (id: string) => withHandles("readwrite", (store) => store.delete(id));

/** The ID a file is already kept under, if it has been used before. */
export async function idOfFile(handle: PlanFileHandle): Promise<string | undefined> {
  for (const id of await withHandles("readonly", (store) => store.getAllKeys())) {
    const known = await loadHandle(String(id));
    if (known && (await known.isSameEntry(handle))) return String(id);
  }
  return undefined;
}
