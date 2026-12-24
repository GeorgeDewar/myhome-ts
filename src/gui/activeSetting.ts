import { createContext, useMemo, useState } from "react";

/**
 * The setting being pointed at or edited, which its window describes at the bottom and highlights in its diagrams. The
 * description stays after the setting loses the focus, so that what it holds can be read and clicked.
 */
export type ActiveSetting = {
  /** The setting to describe. */
  described?: string;
  hover: (field: string | undefined) => void;
  focus: (field: string) => void;
  blur: () => void;
  /** Where to put the description; without it, as on a phone, each setting shows its own. */
  host: HTMLElement | null;
};

export const ActiveSettingContext = createContext<ActiveSetting>({
  hover: () => {},
  focus: () => {},
  blur: () => {},
  host: null,
});

export const useActiveSetting = (initial?: string) => {
  const [hovered, setHovered] = useState<string>();
  const [focused, setFocused] = useState(initial);
  const [last, setLast] = useState(initial);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const active = useMemo<ActiveSetting>(
    () => ({
      described: hovered ?? last,
      hover: setHovered,
      focus: (field) => {
        setFocused(field);
        setLast(field);
      },
      blur: () => setFocused(undefined),
      host,
    }),
    [hovered, last, host],
  );
  return { active, highlighted: hovered ?? focused, setHost };
};
