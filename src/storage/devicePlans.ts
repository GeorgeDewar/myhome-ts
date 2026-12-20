import { forgetHandle, idOfFile, loadHandle, nameOfFile, type PlanFileHandle } from "./file/fileHandles";
import { claimPlan } from "./planLock";
import type { Author, PlanRepository } from "./PlanRepository";
import { planAddress, type PlanRef } from "./recentPlans";

export type BrowserPlan = PlanRef & { place: "browser" };
export type FilePlan = PlanRef & { place: "file" };
/** A plan kept on this device, without an account. */
export type DevicePlan = BrowserPlan | FilePlan;

// Plans kept in the browser aren't signed in to anything, and may be given to others, so changes name nobody
const AUTHOR: Author = { name: "MyHome", email: "" };

// Not randomUUID, which pages served over plain HTTP don't have
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("");

export const newBrowserPlan = (name: string): BrowserPlan => ({ place: "browser", id: newId(), name });

/** The plan in a file the user has chosen: the one it was before, if it has been opened here already. */
export async function planInFile(handle: PlanFileHandle): Promise<FilePlan> {
  return { place: "file", id: (await idOfFile(handle)) ?? newId(), name: nameOfFile(handle.name) };
}

/** The repository of a plan kept on this device. Loads git, which is large. */
export async function deviceRepository(plan: DevicePlan): Promise<PlanRepository> {
  const { PlanRepository } = await import("./PlanRepository");
  const options = { fullName: planAddress(plan), branch: "main", author: () => Promise.resolve(AUTHOR) };
  if (plan.place === "browser") return new PlanRepository(options);
  const handle = await loadHandle(plan.id);
  if (!handle) throw new Error("this browser no longer has access to the file. Open it again with From a file.");
  const { PlanFileRemote } = await import("./file/PlanFileRemote");
  return new PlanRepository({ ...options, remote: new PlanFileRemote(handle) });
}

/** Asks the browser not to clear its storage to make room. Browsers may refuse, and some ask the user. */
export const keepStorage = () => void navigator.storage?.persist?.().catch(() => false);

const deleteDatabase = (name: string) =>
  new Promise<void>((resolve, reject) => {
    // Waits for the file system to close the database, which it does when it hasn't been used for a moment
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("The browser couldn't delete it."));
  });

/**
 * Deletes what this browser holds of a plan: all of it, or for a file, the copy here but not the file. Returns
 * false if it is open in another tab or window.
 */
export async function deleteDevicePlan(plan: DevicePlan): Promise<boolean> {
  const address = planAddress(plan);
  const lock = await claimPlan(address, { onLost: () => {} });
  if (!lock) return false;
  try {
    const { planDatabases } = await import("./PlanRepository");
    for (const name of planDatabases(address)) await deleteDatabase(name);
    if (plan.place === "file") await forgetHandle(plan.id);
    return true;
  } finally {
    lock.release();
  }
}
