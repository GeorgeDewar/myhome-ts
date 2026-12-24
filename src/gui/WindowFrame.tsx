import { GripVertical, X } from "lucide-react";
import type { MouseEventHandler } from "react";
import "./WindowFrame.css";

/** The title bar of a window or dialog: what it is about, then what kind of thing that is and where. */
export const WindowHeader = ({
  id,
  title,
  context,
  closeLabel,
  onClose,
  onDragStart,
}: {
  /** The title's element id, for the window's label. */
  id?: string;
  title: string;
  context?: string;
  closeLabel: string;
  onClose: () => void;
  /** For a window that can be moved, called when a drag of its title bar starts. */
  onDragStart?: MouseEventHandler;
}) => (
  <header className={`window-header${onDragStart ? " is-movable" : ""}`} onMouseDown={onDragStart}>
    {onDragStart && <GripVertical size={16} aria-hidden="true" />}
    <h2 id={id}>{title}</h2>
    <span className="window-context">{context}</span>
    <button
      type="button"
      aria-label={closeLabel}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={() => onClose()}
    >
      <X size={18} />
    </button>
  </header>
);

/** The buttons of a window or dialog that edits a draft, with how much of it is unapplied. */
export const WindowFooter = ({
  changes,
  onRevert,
  onApply,
  onOk,
}: {
  changes: number;
  onRevert: () => void;
  onApply: () => void;
  /** Applies any changes and closes. Left out, OK submits the form it is in. */
  onOk?: () => void;
}) => (
  <footer className="window-footer">
    <span>
      {changes === 0 ? "No unapplied changes" : `${changes} unapplied ${changes === 1 ? "change" : "changes"}`}
    </span>
    <button type="button" className="button" disabled={changes === 0} onClick={onRevert}>
      Revert
    </button>
    <button type="button" className="button" disabled={changes === 0} onClick={onApply}>
      Apply
    </button>
    <button type={onOk ? "button" : "submit"} className="button is-primary" onClick={onOk}>
      OK
    </button>
  </footer>
);
