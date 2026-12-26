import { useEffect, useRef, useState } from "react";
import type { NewIdentity, PlanEditor } from "../model/PlanEditor";
import "./AddBuildingDialog.css";
import "./NameDialog.css";

/** Asks what a new room or roof is called, with an id made from its name unless another is typed. */
export const NameDialog = ({
  type,
  editor,
  onAdd,
  onClose,
}: {
  type: "room" | "roof";
  editor: PlanEditor;
  /** Adds it, returning why it can't be added if it can't. */
  onAdd: (identity: NewIdentity) => { error: string; field?: "name" | "id" } | undefined;
  onClose: () => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  // Undefined while the id follows the name
  const [ownId, setOwnId] = useState<string>();
  const [error, setError] = useState<{ error: string; field?: "name" | "id" }>();
  const id = ownId ?? (name.trim() ? editor.idForName(type, name) : "");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const message = (field: "name" | "id" | undefined) =>
    error &&
    error.field === field && (
      <span className="add-building-error" id={`name-dialog-${field ?? "form"}-error`} role="alert">
        {error.error}
      </span>
    );

  return (
    <dialog
      ref={dialogRef}
      className="add-building-dialog"
      aria-labelledby="name-dialog-title"
      // Keys are for the dialog, not also for the tool in use
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          // Spaces around a name or an id are almost certainly a mistake, so drop them
          setError(onAdd({ name: name.trim(), id: id.trim() }));
        }}
      >
        <h2 id="name-dialog-title">Add {type}</h2>
        <label>
          Name
          <input
            value={name}
            autoComplete="off"
            autoFocus
            aria-invalid={error?.field === "name"}
            aria-describedby={error?.field === "name" ? "name-dialog-name-error" : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setError(undefined);
            }}
          />
          {message("name")}
        </label>
        <div className="name-dialog-id">
          <label htmlFor="name-dialog-id">ID</label>
          <button
            type="button"
            className="name-dialog-auto"
            onClick={() => {
              setOwnId(ownId === undefined ? id : undefined);
              setError(undefined);
            }}
          >
            {ownId === undefined ? "Auto · Edit" : "Custom · Reset to auto"}
          </button>
          <input
            id="name-dialog-id"
            value={id}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            readOnly={ownId === undefined}
            aria-invalid={error?.field === "id"}
            aria-describedby={error?.field === "id" ? "name-dialog-id-error" : undefined}
            onChange={(event) => {
              setOwnId(event.target.value);
              setError(undefined);
            }}
          />
          {message("id")}
        </div>
        <p className="add-building-hint">
          The ID is what the plan's file uses. It stays the same if you change the name.
        </p>
        {message(undefined)}
        <footer>
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button is-primary" disabled={!name.trim()}>
            Add
          </button>
        </footer>
      </form>
    </dialog>
  );
};
