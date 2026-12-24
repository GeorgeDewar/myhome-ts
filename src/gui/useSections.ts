import { useState } from "react";

/**
 * Which section is shown, and on a phone, which are open. `show` does both, as for a setting that a diagram or another
 * window leads to.
 */
export const useSections = (initial: string, alsoOpen: readonly string[] = []) => {
  const [state, setState] = useState<{ active: string; open: ReadonlySet<string> }>(() => ({
    active: initial,
    open: new Set([initial, ...alsoOpen]),
  }));
  return {
    ...state,
    show: (id: string) => setState((current) => ({ active: id, open: new Set([...current.open, id]) })),
    toggle: (id: string, open: boolean) =>
      setState((current) => {
        if (current.open.has(id) === open) return current;
        const next = new Set(current.open);
        if (open) next.add(id);
        else next.delete(id);
        return { ...current, open: next };
      }),
  };
};
