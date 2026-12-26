import { Delete } from "lucide-react";
import type { RefObject } from "react";
import "./NumberKeypad.css";

const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "Backspace"];

/**
 * Number keys for a text field, in much less room than a phone's own keyboard, whose size a page can't change. Give the
 * field `inputMode="none"`, so that its keyboard stays closed.
 */
export const NumberKeypad = ({ field, decimal }: { field: RefObject<HTMLInputElement | null>; decimal: boolean }) => {
  const press = (key: string) => {
    const input = field.current;
    if (!input) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    // Backspace takes what is selected, or else the character before the cursor
    if (key === "Backspace") input.setRangeText("", start === end ? Math.max(0, start - 1) : start, end, "end");
    else input.setRangeText(key, start, end, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  };
  return (
    <div
      className="number-keypad"
      role="group"
      aria-label="Number keys"
      // The field keeps the focus, and with it the cursor
      onMouseDown={(event) => event.preventDefault()}
    >
      {keys.map((key) => (
        <button
          key={key}
          type="button"
          disabled={key === "." && !decimal}
          aria-label={key === "Backspace" ? key : undefined}
          onClick={() => press(key)}
        >
          {key === "Backspace" ? <Delete size={20} aria-hidden="true" /> : key}
        </button>
      ))}
    </div>
  );
};
