import { ArrowLeft, GripVertical, X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { uniqueColourId } from "../model/colourId";
import { availableColours, builtInColour, isBuiltInColour } from "../model/builtInColours";
import { colourUses } from "../model/colourReferences";
import type { JsonColour } from "../model/json/Document";
import type { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
import { usePhoneLayout } from "./usePhoneLayout";
import "./ColoursDialog.css";

type Draft = { name: string; id: string; description: string; value: string };
type Errors = { name?: string; id?: string; value?: string; form?: string };

const isHex = (value: string) => /^[0-9a-fA-F]{6}$/.test(value);
const draftFor = (colour?: JsonColour): Draft => ({
  name: colour?.name ?? "",
  id: colour?.id ?? "",
  description: colour?.description ?? "",
  value: colour?.value ?? "",
});

export const ColoursDialog = ({ plan, editor, onClose }: { plan: Plan; editor: PlanEditor; onClose: () => void }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const phone = usePhoneLayout();
  // On a phone, the list and the selected colour's details are separate pages
  const [detailShown, setDetailShown] = useState(false);
  const dragCleanup = useRef<() => void>(() => {});
  const [selected, setSelected] = useState<JsonColour | "new" | undefined>(() => plan.colours[0]);
  const [draft, setDraft] = useState<Draft>(() => draftFor(plan.colours[0]));
  const [autoId, setAutoId] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => {
      dragCleanup.current();
      dialog.close();
    };
  }, []);

  const existing = selected === "new" ? undefined : selected;
  // A built-in colour the plan doesn't replace, which is shown but not edited
  const builtIn = existing !== undefined && isBuiltInColour(existing);
  const builtIns = availableColours(plan.colours).filter(isBuiltInColour);
  const initial = draftFor(existing);
  const dirty =
    selected !== undefined && (Object.keys(initial) as (keyof Draft)[]).some((key) => draft[key] !== initial[key]);
  // New colours don't take built-in colours' ids, which would replace them
  const takenIds = availableColours(plan.colours)
    .filter((colour) => colour !== existing)
    .map((colour) => colour.id);
  const generatedId = uniqueColourId(draft.name, takenIds);
  const trimmedName = draft.name.trim().toLowerCase();
  const duplicateName =
    trimmedName !== "" &&
    plan.colours.some((colour) => colour !== existing && colour.name.trim().toLowerCase() === trimmedName);
  const validHex = isHex(draft.value);
  const uses = existing ? colourUses(plan, existing.id) : [];
  const usesView =
    uses.length === 0 ? (
      <p className="colours-dialog-hint">Not used by anything in the plan.</p>
    ) : (
      <div className="colours-dialog-uses">
        <span className="colours-dialog-hint">Used by</span>
        <ul aria-label="Used by">
          {uses.map((use) => (
            <li key={use}>{use}</li>
          ))}
        </ul>
      </div>
    );

  const confirmDiscard = () => !dirty || window.confirm("Discard unapplied colour changes?");
  const show = (next: JsonColour | "new" | undefined) => {
    setSelected(next);
    setDraft(draftFor(next === "new" ? undefined : next));
    setAutoId(next === "new");
    setErrors({});
  };
  const select = (next: JsonColour | "new") => {
    if (next !== selected) {
      if (!confirmDiscard()) return;
      show(next);
    }
    setDetailShown(true);
  };
  const close = () => {
    if (confirmDiscard()) onClose();
  };
  const back = () => {
    if (!confirmDiscard()) return;
    show(existing);
    setDetailShown(false);
  };
  const change = (values: Partial<Draft>, field?: keyof Errors) => {
    setDraft({ ...draft, ...values });
    if (field) setErrors({ ...errors, [field]: undefined });
  };

  const apply = () => {
    if (selected === undefined) return;
    const result = editor.saveColour(
      {
        id: draft.id.trim(),
        name: draft.name.trim(),
        ...(draft.description.trim() === "" ? {} : { description: draft.description }),
        value: draft.value,
      },
      existing,
    );
    if (!result.ok) {
      setErrors(result.field ? { [result.field]: result.error } : { form: result.error });
      return;
    }
    show(existing ?? plan.colours.at(-1));
  };

  const replaced = existing === undefined || builtIn ? undefined : builtInColour(existing.id);

  const remove = () => {
    const message = replaced
      ? `Remove colour "${existing!.name}"? The built-in ${replaced.name} will be used instead.`
      : `Remove colour "${existing?.name}"?`;
    if (!existing || !window.confirm(message)) return;
    const index = plan.colours.indexOf(existing);
    const result = editor.deleteColour(existing);
    if (!result.ok) {
      setErrors({ form: result.error });
      return;
    }
    if (replaced) {
      show(replaced);
      return;
    }
    show(plan.colours[Math.min(index, plan.colours.length - 1)]);
    setDetailShown(false);
  };

  // Adds a copy of a built-in colour to the plan, with its id, so that it can be changed for this plan
  const customise = () => {
    if (!existing || !builtIn) return;
    const result = editor.saveColour({ ...existing });
    if (!result.ok) {
      setErrors({ form: result.error });
      return;
    }
    show(plan.colours.at(-1));
  };

  const startDrag = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const drag = (move: globalThis.MouseEvent) =>
      setOffset({ x: offset.x + move.clientX - startX, y: offset.y + move.clientY - startY });
    const stop = () => {
      window.removeEventListener("mousemove", drag);
      window.removeEventListener("mouseup", stop);
      dragCleanup.current = () => {};
    };
    dragCleanup.current();
    window.addEventListener("mousemove", drag);
    window.addEventListener("mouseup", stop);
    dragCleanup.current = stop;
  };

  const idDiffers = generatedId !== "" && draft.id !== generatedId;

  return (
    <dialog
      ref={dialogRef}
      className={`colours-dialog${phone ? (detailShown ? " is-detail" : " is-list") : ""}`}
      aria-labelledby="colours-title"
      style={phone ? undefined : { transform: `translate(${offset.x}px, ${offset.y}px)` }}
      onCancel={(event) => {
        event.preventDefault();
        if (phone && detailShown) back();
        else close();
      }}
    >
      <header className="colours-dialog-header" onMouseDown={phone ? undefined : startDrag}>
        {phone ? (
          detailShown && (
            <button type="button" aria-label="Back to colours" onClick={back}>
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
          )
        ) : (
          <GripVertical size={16} aria-hidden="true" />
        )}
        <h2 id="colours-title">Manage colours</h2>
        <button type="button" aria-label="Close colours" onClick={close}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="colours-dialog-layout">
        <aside className="colours-dialog-list">
          <div className="colours-dialog-lists">
            <ul aria-label="Colours">
              {plan.colours.map((colour) => (
                <li key={colour.id}>
                  <button
                    type="button"
                    aria-pressed={phone ? undefined : selected === colour}
                    onClick={() => select(colour)}
                  >
                    <span
                      className="colour-swatch"
                      aria-hidden="true"
                      style={{ backgroundColor: isHex(colour.value) ? `#${colour.value}` : "transparent" }}
                    />
                    <span>
                      <strong>{colour.name}</strong>
                      <small>
                        #{colour.value} · {colour.id}
                        {builtInColour(colour.id) && " · replaces built-in"}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {builtIns.length > 0 && (
              <>
                <h3 className="colours-dialog-group">Built-in</h3>
                <ul aria-label="Built-in colours">
                  {builtIns.map((colour) => (
                    <li key={colour.id}>
                      <button
                        type="button"
                        aria-pressed={phone ? undefined : selected === colour}
                        onClick={() => select(colour)}
                      >
                        <span
                          className="colour-swatch"
                          aria-hidden="true"
                          style={{ backgroundColor: `#${colour.value}` }}
                        />
                        <span>
                          <strong>{colour.name}</strong>
                          <small>
                            #{colour.value} · {colour.id}
                          </small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <button type="button" className="colours-dialog-add" onClick={() => select("new")}>
            + Add colour
          </button>
        </aside>
        <section className="colours-dialog-detail">
          {builtIn ? (
            <div className="colours-dialog-built-in">
              <h3>{existing.name}</h3>
              <div className="colours-dialog-preview" style={{ backgroundColor: `#${existing.value}` }}>
                <span>#{existing.value}</span>
              </div>
              {existing.description && <p>{existing.description}</p>}
              <p className="colours-dialog-hint">
                Built in to MyHome, with the ID “{existing.id}”. Customise it to change it for this plan.
              </p>
              {usesView}
              {errors.form && (
                <p className="colours-dialog-error" role="alert">
                  {errors.form}
                </p>
              )}
              <footer>
                <span />
                <button type="button" className="button is-primary" onClick={customise}>
                  Customise
                </button>
              </footer>
            </div>
          ) : selected === undefined ? (
            <p className="colours-dialog-empty">
              {plan.colours.length === 0 ? "No colours defined yet." : "Select a colour to edit it."}
            </p>
          ) : (
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                apply();
              }}
            >
              <h3>
                {draft.name.trim() || (selected === "new" ? "New colour" : "Unnamed colour")}
                {dirty && <span className="colours-dialog-dirty">Unsaved changes</span>}
              </h3>
              <div
                className={`colours-dialog-preview${validHex ? "" : " is-invalid"}`}
                style={validHex ? { backgroundColor: `#${draft.value}` } : undefined}
              >
                <span>{validHex ? `#${draft.value}` : "No valid colour"}</span>
              </div>
              <label>
                Name
                <input
                  aria-label="Name"
                  value={draft.name}
                  aria-invalid={!!errors.name}
                  onChange={(event) =>
                    change(
                      {
                        name: event.target.value,
                        ...(autoId ? { id: uniqueColourId(event.target.value, takenIds) } : {}),
                      },
                      "name",
                    )
                  }
                />
                {errors.name && (
                  <span className="colours-dialog-error" role="alert">
                    {errors.name}
                  </span>
                )}
                {duplicateName && (
                  <span className="colours-dialog-warning">
                    Another colour is already called “{draft.name.trim()}”. Names don’t have to be unique, but it can be
                    confusing.
                  </span>
                )}
              </label>
              <div className="colours-dialog-row">
                <div className="colours-dialog-field">
                  <span className="colours-dialog-labelrow">
                    <span>ID</span>
                    {selected === "new" ? (
                      <button
                        type="button"
                        className="colours-dialog-badge"
                        onClick={() => {
                          setAutoId(!autoId);
                          if (!autoId) setDraft({ ...draft, id: generatedId });
                        }}
                      >
                        {autoId ? "Auto · Edit" : "Custom · Reset to auto"}
                      </button>
                    ) : (
                      idDiffers && <span className="colours-dialog-badge">Custom</span>
                    )}
                  </span>
                  <input
                    aria-label="ID"
                    value={draft.id}
                    aria-invalid={!!errors.id}
                    readOnly={autoId}
                    onChange={(event) => change({ id: event.target.value }, "id")}
                  />
                  {errors.id ? (
                    <span className="colours-dialog-error" role="alert">
                      {errors.id}
                    </span>
                  ) : autoId ? (
                    <span className="colours-dialog-hint">
                      Generated from the name. Used internally to reference this colour.
                    </span>
                  ) : existing && idDiffers ? (
                    <span className="colours-dialog-hint">
                      Renaming doesn’t change the ID.{" "}
                      <button
                        type="button"
                        className="colours-dialog-link"
                        onClick={() => change({ id: generatedId }, "id")}
                      >
                        Generate from name
                      </button>{" "}
                      → {generatedId}
                    </span>
                  ) : (
                    <span className="colours-dialog-hint">
                      Used internally to reference this colour. Must be unique.
                    </span>
                  )}
                </div>
                <div className="colours-dialog-field">
                  <span className="colours-dialog-labelrow">
                    <span>Colour</span>
                  </span>
                  <span className="colours-dialog-hexrow">
                    <input
                      type="color"
                      aria-label="Colour picker"
                      value={validHex ? `#${draft.value.toLowerCase()}` : "#000000"}
                      onChange={(event) => change({ value: event.target.value.slice(1).toUpperCase() }, "value")}
                    />
                    <span aria-hidden="true">#</span>
                    <input
                      aria-label="Hex value"
                      value={draft.value}
                      aria-invalid={!!errors.value}
                      maxLength={7}
                      onChange={(event) => change({ value: event.target.value.trim().replace(/^#/, "") }, "value")}
                    />
                  </span>
                  {errors.value ? (
                    <span className="colours-dialog-error" role="alert">
                      {errors.value}
                    </span>
                  ) : (
                    <span className="colours-dialog-hint">Six hex digits, e.g. 2E5E4E.</span>
                  )}
                </div>
              </div>
              <label>
                <span>
                  Description <span className="colours-dialog-hint">(optional)</span>
                </span>
                <textarea
                  aria-label="Description"
                  rows={2}
                  value={draft.description}
                  onChange={(event) => change({ description: event.target.value })}
                />
              </label>
              {usesView}
              {replaced && (
                <p className="colours-dialog-hint">
                  Replaces the built-in {replaced.name}. Remove it to use the built-in colour again.
                </p>
              )}
              {errors.form && (
                <p className="colours-dialog-error" role="alert">
                  {errors.form}
                </p>
              )}
              <footer>
                <button
                  type="button"
                  className="button colours-dialog-danger"
                  disabled={selected === "new"}
                  onClick={remove}
                >
                  Remove…
                </button>
                <span />
                <button type="button" className="button" disabled={!dirty} onClick={() => show(selected)}>
                  Revert
                </button>
                <button type="submit" className="button is-primary" disabled={!dirty}>
                  Apply
                </button>
              </footer>
            </form>
          )}
        </section>
      </div>
      <div className="colours-dialog-footer">
        <span>
          {plan.colours.length} {plan.colours.length === 1 ? "colour" : "colours"}, {builtIns.length} built-in
        </span>
        <button type="button" className="button" onClick={close}>
          Close
        </button>
      </div>
    </dialog>
  );
};
