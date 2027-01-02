import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { MeasurementMethod } from "../model/json/Document";

export const measurementMethods: readonly [MeasurementMethod, string][] = [
  ["tape", "Tape"],
  ["laser", "Laser"],
];

/** Today's date, as year-month-day. */
export const today = () => {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
};

export const numberFrom = (text: string) => (text.trim() === "" ? NaN : Number(text));

const TYPING_PAUSE_MS = 700;

/** Calls `onPause` once typing stops for a moment, while `text` is the start of what is being typed, if it is given. */
export const useTypingPause = (text: string | undefined, onPause: () => void) => {
  const latest = useRef(onPause);
  useEffect(() => {
    latest.current = onPause;
  });
  useEffect(() => {
    if (text === undefined) return;
    const timer = setTimeout(() => latest.current(), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
};

/** On a phone, where a measuring panel covers the bottom of the plan, tells `onSheetTop` where its top is. */
export const useSheetTop = (
  panel: RefObject<HTMLElement | null>,
  phone: boolean,
  onSheetTop: (top: number | undefined) => void,
) => {
  useLayoutEffect(() => {
    const element = panel.current;
    if (!phone || !element) return;
    const report = () => {
      const { top, width } = element.getBoundingClientRect();
      onSheetTop(width >= window.innerWidth ? top : undefined);
    };
    const observer = new ResizeObserver(report);
    observer.observe(element);
    // The keyboard moves the sheet
    const viewport = window.visualViewport;
    const reportMoved = () => requestAnimationFrame(report);
    viewport?.addEventListener("resize", reportMoved);
    return () => {
      viewport?.removeEventListener("resize", reportMoved);
      observer.disconnect();
      onSheetTop(undefined);
    };
  }, [panel, phone, onSheetTop]);
};
