/** This tab's claim on a plan, so that only one tab or window syncs it. */
export type PlanLock = {
  readonly name: string;
  /** Gives the claim up, resolving once it can be claimed again. */
  release(): Promise<void>;
};

/**
 * Claims a plan for this tab, with a Web Lock named after it, and resolves to the claim, or to undefined if
 * another tab or window has it. `steal` takes it from that tab instead, which then hears `onLost`. Where Web
 * Locks aren't available (pages not served over HTTPS or from localhost), every claim succeeds.
 */
export function claimPlan(
  name: string,
  { steal = false, onLost }: { steal?: boolean; onLost: () => void },
): Promise<PlanLock | undefined> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) return Promise.resolve({ name, release: () => Promise.resolve() });
  return new Promise((resolve, reject) => {
    let granted = false;
    let released = false;
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    let ended = Promise.resolve();
    ended = locks
      .request(`myhome-plan:${name}`, steal ? { steal: true } : { ifAvailable: true }, (lock) => {
        granted = true;
        if (!lock) {
          resolve(undefined);
          return;
        }
        resolve({
          name,
          release: () => {
            released = true;
            release();
            return ended;
          },
        });
        // Held until released, or taken by another tab
        return held;
      })
      .catch((error: unknown) => {
        if (!granted) reject(error);
        else if (!released) onLost();
      })
      .then(() => undefined);
  });
}
