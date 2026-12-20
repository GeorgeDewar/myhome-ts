import { claimPlan } from "./planLock";
import type { Author, PlanRepository } from "./PlanRepository";
import { planAddress, type PlanRef } from "./recentPlans";

export type BrowserPlan = PlanRef & { place: "browser" };

// Plans kept in the browser aren't signed in to anything, and may be given to others, so changes name nobody
const AUTHOR: Author = { name: "MyHome", email: "" };

export const newBrowserPlan = (name: string): BrowserPlan => ({
  place: "browser",
  // Not randomUUID, which pages served over plain HTTP don't have
  id: Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  name,
});

/** The repository of a plan kept only in this browser. Loads git, which is large. */
export async function browserRepository(plan: BrowserPlan): Promise<PlanRepository> {
  const { PlanRepository } = await import("./PlanRepository");
  return new PlanRepository({ fullName: planAddress(plan), branch: "main", author: () => Promise.resolve(AUTHOR) });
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

/** Deletes a plan kept in this browser, returning false if it is open in another tab or window. */
export async function deleteBrowserPlan(plan: BrowserPlan): Promise<boolean> {
  const address = planAddress(plan);
  const lock = await claimPlan(address, { onLost: () => {} });
  if (!lock) return false;
  try {
    const { planDatabases } = await import("./PlanRepository");
    for (const name of planDatabases(address)) await deleteDatabase(name);
    return true;
  } finally {
    lock.release();
  }
}
