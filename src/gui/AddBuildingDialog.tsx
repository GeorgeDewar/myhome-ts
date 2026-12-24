import { useEffect, useRef, useState } from "react";
import type { Building } from "../model/Building";
import type { PlanEditor } from "../model/PlanEditor";
import "./AddBuildingDialog.css";

type Errors = { name?: string; levelName?: string; form?: string };

/** Asks for a new building's name and the name of its first level, then adds it. */
export const AddBuildingDialog = ({
  editor,
  onAdd,
  onClose,
}: {
  editor: PlanEditor;
  onAdd: (building: Building) => void;
  onClose: () => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [levelName, setLevelName] = useState("Ground");
  const [errors, setErrors] = useState<Errors>({});

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const add = () => {
    // Spaces around a name are almost certainly a mistake, so drop them
    const result = editor.addBuilding(name.trim(), levelName.trim());
    if (result.ok) onAdd(result.item);
    else setErrors({ [("field" in result && result.field) || "form"]: result.error });
  };

  return (
    <dialog
      ref={dialogRef}
      className="add-building-dialog"
      aria-labelledby="add-building-title"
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
        <h2 id="add-building-title">Add building</h2>
        <label>
          Name
          <input
            value={name}
            spellCheck={false}
            autoFocus
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "add-building-name-error" : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setErrors((current) => ({ ...current, name: undefined }));
            }}
          />
          {errors.name && (
            <span className="add-building-error" id="add-building-name-error" role="alert">
              {errors.name}
            </span>
          )}
        </label>
        <label>
          First floor
          <input
            value={levelName}
            spellCheck={false}
            aria-invalid={!!errors.levelName}
            aria-describedby={errors.levelName ? "add-building-level-error" : undefined}
            onChange={(event) => {
              setLevelName(event.target.value);
              setErrors((current) => ({ ...current, levelName: undefined }));
            }}
          />
          {errors.levelName && (
            <span className="add-building-error" id="add-building-level-error" role="alert">
              {errors.levelName}
            </span>
          )}
        </label>
        <p className="add-building-hint">The building becomes active, so walls you add go into it.</p>
        {errors.form && (
          <p className="add-building-error" role="alert">
            {errors.form}
          </p>
        )}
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
