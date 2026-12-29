import { createContext, useMemo, useState } from "react";

/** The setting being pointed at or edited, which its window highlights in its diagrams. */
export type ActiveSetting = {
  hover: (field: string | undefined) => void;
  focus: (field: string) => void;
  blur: () => void;
};

export const ActiveSettingContext = createContext<ActiveSetting>({ hover: () => {}, focus: () => {}, blur: () => {} });

export const useActiveSetting = (initial?: string) => {
  const [hovered, setHovered] = useState<string>();
  const [focused, setFocused] = useState(initial);
  const active = useMemo<ActiveSetting>(
    () => ({ hover: setHovered, focus: setFocused, blur: () => setFocused(undefined) }),
    [],
  );
  return { active, highlighted: hovered ?? focused };
};
