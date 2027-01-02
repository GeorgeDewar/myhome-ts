/**
 * The ids by which rooms on levels above refer to a roof's edges: the roof's id, a dot and the id of the wall under the
 * edge, with .2 and so on for a wall's later edges. An item's own id can't have a dot, so they never clash with a wall's.
 */
export const roofEdgeIds = (roofId: string, wallIds: readonly string[]): string[] => {
  const counts = new Map<string, number>();
  return wallIds.map((wallId) => {
    const count = (counts.get(wallId) ?? 0) + 1;
    counts.set(wallId, count);
    return `${roofId}.${wallId}${count > 1 ? `.${count}` : ""}`;
  });
};

/** Whether a room's reference is to a roof's edge, rather than to a wall. */
export const isRoofEdgeId = (ref: string) => ref.includes(".");
