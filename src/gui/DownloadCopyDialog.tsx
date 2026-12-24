import { useEffect, useRef, useState } from "react";
import "./AddBuildingDialog.css";
import "./PlanChooser.css";

/** Downloads a copy of the plan that's open, with or without its history. */
export const DownloadCopyDialog = ({
  hasHistory,
  namesUser,
  onDownload,
  onClose,
}: {
  /** Whether this tab has the plan's history to include. */
  hasHistory: boolean;
  /** Whether the history says who made each change, as on GitHub. */
  namesUser: boolean;
  onDownload: (withHistory: boolean) => void;
  onClose: () => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [leaveOut, setLeaveOut] = useState(false);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={dialogRef}
      className="add-building-dialog plan-dialog"
      aria-labelledby="download-copy-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onDownload(hasHistory && !leaveOut);
        }}
      >
        <h2 id="download-copy-title">Download a copy</h2>
        <p className="plan-dialog-text">
          Saves the plan as it is now in a .myhome file, to keep as a backup or give to someone. Later changes aren't
          added to it.
        </p>
        {hasHistory ? (
          <>
            <p className="plan-dialog-text">
              {`Includes the plan's history, so whoever you give it to can see earlier versions, including things you've removed${
                namesUser ? ", and the name on your GitHub account" : ""
              }.`}
            </p>
            <label className="plan-dialog-check">
              <input type="checkbox" checked={leaveOut} onChange={(event) => setLeaveOut(event.target.checked)} />
              Leave out the history
            </label>
          </>
        ) : (
          <p className="plan-dialog-text">The plan's history isn't included, as it can't be read here just now.</p>
        )}
        <footer>
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button is-primary">
            Download
          </button>
        </footer>
      </form>
    </dialog>
  );
};
