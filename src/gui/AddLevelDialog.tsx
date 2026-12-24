import { useEffect, useRef, useState } from "react";
import type { Building } from "../model/Building";
import type { Level } from "../model/Level";
import type { PlanEditor } from "../model/PlanEditor";
import "./AddBuildingDialog.css";

/** Asks for the name of a new level above a building's top level, then adds it. */
export const AddLevelDialog = ({
  editor,
  building,
  onAdd,
  onClose,
}: {
  editor: PlanEditor;
  building: Building;
  onAdd: (level: Level) => void;
  onClose: () => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const number = Math.max(...building.levels.map((level) => level.number)) + 1;
  const [name, setName] = useState(`Level ${number}`);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const add = () => {
    // Spaces around a name are almost certainly a mistake, so drop them
    const result = editor.addLevel(building, name.trim());
    if (result.ok) onAdd(result.item);
    else setError(result.error);
  };

  return (
    <dialog
      ref={dialogRef}
      className="add-building-dialog"
      aria-labelledby="add-level-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <h2 id="add-level-title">Add level to {building.name}</h2>
        <label>
          Name
          <input
            value={name}
            spellCheck={false}
            autoFocus
            onFocus={(event) => event.target.select()}
            aria-invalid={!!error}
            aria-describedby={error ? "add-level-name-error" : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setError(undefined);
            }}
          />
          {error && (
            <span className="add-building-error" id="add-level-name-error" role="alert">
              {error}
            </span>
          )}
        </label>
        <p className="add-building-hint">It goes above the top level, and becomes active, so walls you add go on it.</p>
        <footer>
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button is-primary">
            Add
          </button>
        </footer>
      </form>
    </dialog>
  );
};
