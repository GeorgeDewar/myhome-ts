import { afterEach, expect, it, vi } from "vitest";
import { claimPlan } from "./planLock";

/** Enough of the Web Locks API for one name at a time, shared by "tabs" in the same test. */
function fakeLocks() {
  const held = new Map<string, () => void>();
  return {
    request(name: string, options: { ifAvailable?: boolean; steal?: boolean }, callback: (lock: unknown) => unknown) {
      if (held.has(name) && options.ifAvailable) return Promise.resolve(callback(null));
      if (options.steal) held.get(name)?.();
      return new Promise((resolve, reject) => {
        held.set(name, () => reject(new DOMException("Stolen", "AbortError")));
        void Promise.resolve(callback({ name })).then((value) => {
          held.delete(name);
          resolve(value);
        });
      });
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

it("lets one tab have a plan, until another takes it over", async () => {
  vi.stubGlobal("navigator", { locks: fakeLocks() });
  const firstLost = vi.fn();
  const first = await claimPlan("owner/plan", { onLost: firstLost });
  expect(first).toBeDefined();
  expect(await claimPlan("owner/plan", { onLost: () => {} })).toBeUndefined();
  expect(await claimPlan("owner/other", { onLost: () => {} })).toBeDefined();

  const second = await claimPlan("owner/plan", { steal: true, onLost: () => {} });
  expect(second).toBeDefined();
  expect(firstLost).toHaveBeenCalledOnce();

  second!.release();
  await Promise.resolve();
  expect(await claimPlan("owner/plan", { onLost: () => {} })).toBeDefined();
});

it("doesn't report a plan given up as lost", async () => {
  vi.stubGlobal("navigator", { locks: fakeLocks() });
  const onLost = vi.fn();
  const lock = await claimPlan("owner/plan", { onLost });
  lock!.release();
  await new Promise((resolve) => setTimeout(resolve));
  expect(onLost).not.toHaveBeenCalled();
});

it("lets every tab have a plan where Web Locks aren't available", async () => {
  vi.stubGlobal("navigator", {});
  expect(await claimPlan("owner/plan", { onLost: () => {} })).toBeDefined();
  expect(await claimPlan("owner/plan", { onLost: () => {} })).toBeDefined();
});
