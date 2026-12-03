import { useSyncExternalStore } from "react";

// Narrow screens, and phones held sideways
const query = "(max-width: 700px), (max-height: 500px) and (pointer: coarse)";

const subscribe = (onChange: () => void) => {
  const media = window.matchMedia?.(query);
  media?.addEventListener("change", onChange);
  return () => media?.removeEventListener("change", onChange);
};

/** Whether the screen is phone-sized. */
export const usePhoneLayout = () =>
  useSyncExternalStore(
    subscribe,
    () => !!window.matchMedia?.(query).matches,
    () => false,
  );
