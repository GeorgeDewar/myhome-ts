import { ArrowLeft, X } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import type { JsonMaterial } from "../model/json/Document";
import { materialUses } from "../model/materials";
import type { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
import { canTakePhoto, materialTypeNames, NewMaterialContext } from "./newMaterial";
import { usePhoneLayout } from "./usePhoneLayout";
import { useTextureUrl } from "./useTextureUrl";
import "./ColoursDialog.css";
import "./MaterialsDialog.css";

type Draft = { name: string; description: string; width: string; height: string };
type Errors = { name?: string; width?: string; height?: string; form?: string };

const draftFor = (material?: JsonMaterial): Draft => ({
  name: material?.name ?? "",
  description: material?.description ?? "",
  width: String(material?.texture.width ?? ""),
  height: String(material?.texture.height ?? ""),
});

const Thumbnail = ({ material }: { material: JsonMaterial }) => {
  const url = useTextureUrl(material.texture.file);
  return (
    <span
      className="material-thumbnail"
      style={{ background: `#${material.plainColour} ${url ? `url(${url}) center / cover` : ""}` }}
      aria-hidden="true"
    />
  );
};

/** The texture repeated over 2.2 m of floor, or two repeats of a larger one. */
const Repeated = ({ material, width }: { material: JsonMaterial; width: number }) => {
  const url = useTextureUrl(material.texture.file);
  const across = Math.max(2200, width * 2);
  return (
    <div
      className="colours-dialog-preview"
      style={{
        backgroundColor: `#${material.plainColour}`,
        backgroundImage: url && `url(${url})`,
        // The image's own shape gives its height, near enough for a preview
        backgroundSize: `${(width / across) * 100}% auto`,
      }}
    />
  );
};

/** Lists the plan's materials, to change or remove them, or make more from photos. */
export const MaterialsDialog = ({ plan, editor, onClose }: { plan: Plan; editor: PlanEditor; onClose: () => void }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const phone = usePhoneLayout();
  const newMaterial = useContext(NewMaterialContext);
  // On a phone, the list and the selected material's details are separate pages
  const [detailShown, setDetailShown] = useState(false);
  const [selectedId, setSelectedId] = useState<string | undefined>(plan.materials[0]?.id);
  const [draft, setDraft] = useState<Draft>(() => draftFor(plan.materials[0]));
  const [errors, setErrors] = useState<Errors>({});

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const existing = plan.materials.find(({ id }) => id === selectedId);
  const initial = draftFor(existing);
  const dirty =
    existing !== undefined && (Object.keys(initial) as (keyof Draft)[]).some((key) => draft[key] !== initial[key]);
  const uses = existing ? materialUses(plan, existing) : [];

  const confirmDiscard = () => !dirty || window.confirm("Discard unapplied material changes?");
  const show = (material: JsonMaterial | undefined) => {
    setSelectedId(material?.id);
    setDraft(draftFor(material));
    setErrors({});
  };
  const select = (material: JsonMaterial) => {
    if (material !== existing) {
      if (!confirmDiscard()) return;
      show(material);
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
  const change = (field: keyof Draft, value: string) => {
    setDraft({ ...draft, [field]: value });
    setErrors({ ...errors, [field]: undefined, form: undefined });
  };

  const apply = () => {
    if (!existing) return;
    const { description: _description, ...rest } = existing;
    const description = draft.description.trim();
    const next: JsonMaterial = {
      ...rest,
      name: draft.name.trim(),
      ...(description ? { description } : {}),
      texture: { ...existing.texture, width: Number(draft.width), height: Number(draft.height) },
    };
    const result = editor.saveMaterial(next, existing);
    if (!result.ok) {
      setErrors(result.field ? { [result.field]: result.error } : { form: result.error });
      return;
    }
    show(plan.materials.find(({ id }) => id === existing.id));
  };

  const remove = () => {
    if (!existing) return;
    const message =
      uses.length > 0
        ? `Remove material "${existing.name}"? What uses it (${uses.join(", ")}) will inherit its look instead.`
        : `Remove material "${existing.name}"?`;
    if (!window.confirm(message)) return;
    const index = plan.materials.indexOf(existing);
    const result = editor.deleteMaterial(existing);
    if (!result.ok) {
      setErrors({ form: result.error });
      return;
    }
    show(plan.materials[Math.min(index, plan.materials.length - 1)]);
    setDetailShown(false);
  };

  /** Makes a material from a photo, or gives the one shown a new texture. */
  const fromPhoto = (camera: boolean, replacing?: JsonMaterial) => {
    if (!confirmDiscard()) return;
    show(existing);
    newMaterial?.({
      camera,
      replacing,
      onAdd: (material) => {
        show(material);
        setDetailShown(true);
      },
    });
  };

  const errorText = (text: string | undefined) =>
    text && (
      <span className="colours-dialog-error" role="alert">
        {text}
      </span>
    );

  return (
    <dialog
      ref={dialogRef}
      className={`colours-dialog materials-dialog${phone ? (detailShown ? " is-detail" : " is-list") : ""}`}
      aria-labelledby="materials-title"
      onCancel={(event) => {
        event.preventDefault();
        if (phone && detailShown) back();
        else close();
      }}
    >
      <header className="colours-dialog-header">
        {phone && detailShown && (
          <button type="button" aria-label="Back to materials" onClick={back}>
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
        )}
        <h2 id="materials-title">Manage materials</h2>
        <button type="button" aria-label="Close materials" onClick={close}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="colours-dialog-layout">
        <aside className="colours-dialog-list">
          <div className="colours-dialog-lists">
            {plan.materials.length === 0 && <p className="colours-dialog-hint">No materials yet.</p>}
            <ul aria-label="Materials">
              {plan.materials.map((material) => (
                <li key={material.id}>
                  <button
                    type="button"
                    aria-pressed={phone ? undefined : material === existing}
                    onClick={() => select(material)}
                  >
                    <Thumbnail material={material} />
                    <span>
                      <strong>{material.name}</strong>
                      <small>
                        {materialTypeNames[material.type]} · {material.texture.width} × {material.texture.height} mm
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {canTakePhoto() && (
            <button type="button" className="colours-dialog-add" onClick={() => fromPhoto(true)}>
              + Take a photo…
            </button>
          )}
          <button type="button" className="colours-dialog-add" onClick={() => fromPhoto(false)}>
            {canTakePhoto() ? "+ Choose a photo…" : "+ New from photo…"}
          </button>
        </aside>
        <section className="colours-dialog-detail">
          {!existing ? (
            <p className="colours-dialog-empty">
              Make a material from a photo of a carpet or vinyl, then use it for the floor of any room.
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
                {draft.name.trim() || "Unnamed material"}
                {dirty && <span className="colours-dialog-dirty">Unsaved changes</span>}
              </h3>
              <Repeated
                material={existing}
                width={Number(draft.width) > 0 ? Number(draft.width) : existing.texture.width}
              />
              <div className="materials-dialog-photo">
                {canTakePhoto() && (
                  <button type="button" className="button" onClick={() => fromPhoto(true, existing)}>
                    Retake photo…
                  </button>
                )}
                <button type="button" className="button" onClick={() => fromPhoto(false, existing)}>
                  Replace photo…
                </button>
              </div>
              <label>
                Name
                <input
                  aria-label="Name"
                  value={draft.name}
                  aria-invalid={!!errors.name}
                  onChange={(event) => change("name", event.target.value)}
                />
                {errorText(errors.name)}
              </label>
              <div className="colours-dialog-row">
                <label>
                  Type
                  <input aria-label="Type" value={materialTypeNames[existing.type]} readOnly />
                </label>
                {(["width", "height"] as const).map((side) => {
                  const label = side === "width" ? "Repeat width" : "Repeat length";
                  return (
                    <label key={side}>
                      {label}, mm
                      <input
                        type="number"
                        step="any"
                        aria-label={label}
                        value={draft[side]}
                        aria-invalid={!!errors[side]}
                        onChange={(event) => change(side, event.target.value)}
                      />
                      {errorText(errors[side])}
                    </label>
                  );
                })}
              </div>
              <label>
                <span>
                  Description <span className="colours-dialog-hint">(optional)</span>
                </span>
                <textarea
                  aria-label="Description"
                  rows={2}
                  value={draft.description}
                  onChange={(event) => change("description", event.target.value)}
                />
              </label>
              {uses.length === 0 ? (
                <p className="colours-dialog-hint">Not used by anything in the plan.</p>
              ) : (
                <div className="colours-dialog-uses">
                  <span className="colours-dialog-hint">Used by</span>
                  <ul aria-label="Used by">
                    {uses.map((use, index) => (
                      <li key={index}>{use}</li>
                    ))}
                  </ul>
                </div>
              )}
              {errorText(errors.form)}
              <footer>
                <button type="button" className="button colours-dialog-danger" onClick={remove}>
                  Remove…
                </button>
                <span />
                <button type="button" className="button" disabled={!dirty} onClick={() => show(existing)}>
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
          {plan.materials.length} {plan.materials.length === 1 ? "material" : "materials"}
        </span>
        <button type="button" className="button" onClick={close}>
          Close
        </button>
      </div>
    </dialog>
  );
};
