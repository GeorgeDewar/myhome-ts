import { useState, type ReactNode } from "react";
import "./Advanced.css";

/**
 * An item's id, folded away, for those who read the plan's file. It opens by itself to show what is wrong with it.
 */
export const Advanced = ({ failed, children }: { failed: boolean; children: ReactNode }) => {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="advanced"
      open={open || failed}
      onToggle={(event) => {
        if (!failed) setOpen(event.currentTarget.open);
      }}
    >
      <summary>Advanced</summary>
      {children}
      <p className="advanced-hint">
        The ID is what the plan's file uses to refer to this. Changing it updates everything that does.
      </p>
    </details>
  );
};
