import { availableColours, colourChoiceName, colourHex, findColour } from "../model/builtInColours";
import { X } from "lucide-react";
import { Fragment, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Building } from "../model/Building";
import type { DefaultsOwner } from "../model/defaults";
import {
  countDefaults,
  defaultsFieldById,
  defaultsPage,
  defaultsPageSections,
  defaultsSectionNames,
  isRoomOwner,
  ownerFields,
  readDefault,
  resolveDefaultField,
  writeDefault,
  type DefaultsField,
  type DefaultsPage,
  type DefaultsSection,
  booleanOptions,
} from "../model/defaultsFields";
import { Point2D } from "../model/geom/Point2D";
import { soffitWouldCross } from "../model/geom/roofFinishes";
import { roofGeometry } from "../model/geom/roofGeometry";
import type { JsonDefaults } from "../model/json/Document";
import { Level } from "../model/Level";
import { trimHasLinings, type TrimElementName } from "../model/interiorTrim";
import { Opening, type Post, type Window } from "../model/Opening";
import { resolveSetting, settingById, windowShape, type SettingSource } from "../model/openingSettings";
import { Plan } from "../model/Plan";
import { Roof } from "../model/Roof";
import type { PlanEditor } from "../model/PlanEditor";
import { Wall } from "../model/Wall";
import type { FieldView } from "./openingDraft";
import { Card, FaceView, FieldError, SettingRow, SourceText } from "./OpeningEditor";
import { FieldIdPrefix, fieldId, sectionSummary } from "./openingFields";
import { OpeningSection } from "./OpeningSection";
import "./OpeningEditor.css";
import { PhoneDiagrams } from "./PhoneDiagrams";
import { usePhoneLayout } from "./usePhoneLayout";
import "./DefaultsDialog.css";

/** Where to open the defaults editor: a scope, and optionally a field to focus. */
export type DefaultsRequest = { owner: DefaultsOwner; field?: string };

// Distinct from the opening editor's, which can be open beneath with fields for the same settings
const ID_PREFIX = "defaults-field";

type Draft = Partial<Record<string, string>>;
type Errors = Partial<Record<string, string>> & { form?: string };
type WindowEntry = { opening: Opening; window: Window; label: string };

const capitalise = (text: string) => text[0].toUpperCase() + text.slice(1);
const ownerKind = (owner: DefaultsOwner) =>
  owner instanceof Plan
    ? "Plan"
    : owner instanceof Building
      ? "Building"
      : owner instanceof Level
        ? "Level"
        : owner instanceof Roof
          ? "Roof"
          : "Room";
const ownerName = (owner: DefaultsOwner) => owner.defaultsScopeNames()[0];

/** The levels whose windows a scope's defaults reach. */
const ownerLevels = (owner: DefaultsOwner): Level[] =>
  owner instanceof Plan
    ? owner.buildings.flatMap((building) => building.levels)
    : owner instanceof Building
      ? owner.levels
      : owner instanceof Level
        ? [owner]
        : [];

const postsIn = (owner: DefaultsOwner) =>
  ownerLevels(owner).flatMap((level) =>
    level.walls.flatMap((wall) =>
      wall.openings.flatMap((opening) =>
        opening.contents.filter((item): item is Post => item.type === "Post").map((item) => ({ opening, item })),
      ),
    ),
  );

const windowsIn = (owner: DefaultsOwner): WindowEntry[] =>
  ownerLevels(owner).flatMap((level) =>
    level.walls.flatMap((wall) =>
      wall.openings.flatMap((opening) =>
        opening.contents
          .filter((item): item is Window => item.type === "Window")
          .map((window) => ({
            opening,
            window,
            label: `${opening.id} · ${capitalise(window.windowType)} · ${level.name} › ${wall.id}`,
          })),
      ),
    ),
  );

// The window shown when a scope has none of its own
const sampleWindow = () => {
  const wall = new Wall("sample", Point2D.fromJson([0, 0]), Point2D.fromJson([3000, 0]));
  const opening = Opening.fromJson({
    id: "sample",
    width: 900,
    height: 1200,
    distanceAlongWall: 1500,
    contents: [{ type: "Window", windowType: "awning", lites: { columns: 2, rows: 1 } }],
  });
  opening.wall = wall;
  return { opening, window: opening.contents[0] as Window };
};

/**
 * A copy of a window and its opening that takes its settings only from the given scopes: its own settings and
 * lining are left out, so that it shows what the defaults produce.
 */
const previewWindow = (
  source: { opening: Opening; window: Window },
  plan: Plan,
  scopes: (JsonDefaults | undefined)[],
  names: string[],
  owners: DefaultsOwner[],
) => {
  const opening = Opening.fromJson(source.opening.toJson());
  opening.wall = source.opening.wall;
  opening.lining = undefined;
  opening.levelScopes = () => scopes;
  opening.levelScopeNames = () => names;
  opening.levelScopeOwners = () => owners;
  opening.colourValue = (id) => colourHex(plan.colours, id);
  const index = source.opening.contents.indexOf(source.window);
  for (const item of opening.contents) {
    if (item.type === "Post") {
      item.colour = undefined;
      item.depth = undefined;
      item.setback = undefined;
    }
    if (item.type !== "Window") continue;
    item.sash = undefined;
    item.sashColour = undefined;
    item.sashBevels = undefined;
    item.glazingBars = undefined;
    item.glazingBarColour = undefined;
  }
  return { opening, window: opening.contents[Math.max(index, 0)] as Window };
};

const optionName = (field: DefaultsField, value: string | number) =>
  field.options?.find(([option]) => option === value)?.[1];

const parse = (field: DefaultsField, text: string): { value?: string | number | boolean; error?: string } => {
  if (text.trim() === "") return {};
  if (field.options === booleanOptions) return { value: text === "true" };
  if (field.kind === "colour" || field.kind === "choice") return { value: text };
  const number = Number(text);
  if (field.kind === "lumens" || field.kind === "kelvin") {
    const unit = field.kind === "lumens" ? "lumens" : "kelvin";
    const { min, max } = field.range ?? { min: 0, max: Infinity };
    if (!Number.isFinite(number) || number <= 0 || number < min || number > max) {
      return {
        error: field.range
          ? `Enter a number of ${unit} from ${min} to ${max}, or leave it blank to inherit.`
          : `Enter a positive number of ${unit}, or leave it blank to inherit.`,
      };
    }
    return { value: number };
  }
  if (field.kind === "count") {
    return Number.isInteger(number) && number >= 0
      ? { value: number }
      : { error: "Enter a whole number from 0, or leave it blank to inherit." };
  }
  if (field.kind === "angle") {
    const maximum = field.maximumAngle ?? 180;
    const positive = field.minimum === "positive";
    return Number.isFinite(number) && (positive ? number > 0 : number >= 0) && number < maximum
      ? { value: number }
      : {
          error: `Enter an angle ${positive ? "over" : "from"} 0 up to, but not including, ${maximum} degrees, or leave it blank to inherit.`,
        };
  }
  if (!Number.isFinite(number) || (field.minimum === "zero" ? number < 0 : number <= 0)) {
    return {
      error:
        field.minimum === "zero"
          ? "Enter zero or a positive number of millimetres, or leave it blank to inherit."
          : "Enter a positive number of millimetres, or leave it blank to inherit.",
    };
  }
  return { value: number };
};

/** Lets the app show another scope in a dialog that is already open. */
export type DefaultsDialogHandle = { show: (request: DefaultsRequest) => void };

const levelOf = (owner: DefaultsOwner) =>
  owner instanceof Level ? owner : isRoomOwner(owner) || owner instanceof Roof ? owner.level : undefined;

/** A level's roofs, which are listed under it beside its rooms. */
const levelRoofs = (level: Level) => level.building?.roofs.filter((roof) => roof.level === level) ?? [];

export const DefaultsDialog = ({
  ref,
  plan,
  editor,
  request,
  onClose,
  onManageColours,
  onOpenItem,
}: {
  ref?: Ref<DefaultsDialogHandle>;
  plan: Plan;
  editor: PlanEditor;
  /** The scope and field to open at. */
  request: DefaultsRequest;
  onClose: () => void;
  onManageColours: () => void;
  /** Opens a window or post in the opening editor. */
  onOpenItem: (opening: Opening, item: Window | Post) => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const phone = usePhoneLayout();
  const [owner, setOwner] = useState<DefaultsOwner>(request.owner);
  const requestedField = request.field === undefined ? undefined : defaultsFieldById.get(request.field);
  const [page, setPage] = useState<DefaultsPage>(requestedField ? defaultsPage(requestedField) : "general");
  // The edits made here; `draft` adds what applying will also do
  const [edits, setDraft] = useState<Draft>({});
  const [errors, setErrors] = useState<Errors>({});
  const [hideInherited, setHideInherited] = useState(false);
  const [openSections, setOpenSections] = useState<ReadonlySet<DefaultsSection>>(
    () => new Set(["colours", "walls", "doors", "sash", ...(requestedField ? [requestedField.section] : [])]),
  );
  const [highlight, setHighlight] = useState<string[]>(request.field ? [request.field] : []);
  const [previewChoice, setPreviewChoice] = useState<Window>();
  const [expandedLevels, setExpandedLevels] = useState<ReadonlySet<Level>>(() => {
    const level = levelOf(request.owner);
    return new Set(level ? [level] : []);
  });
  const [shownNote, setShownNote] = useState<string>();
  const [openCards, setOpenCards] = useState<ReadonlySet<string>>(() => new Set(["face", "preview", "section"]));

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    if (request.field) focusElement(request.field);
    return () => dialog.close();
    // Only the field asked for when the dialog opened is focused here
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confirmDiscard = () => !dirty || window.confirm("Discard unapplied changes to these defaults?");
  const close = () => {
    if (confirmDiscard()) onClose();
  };

  const focusField = (id: string) => {
    const target = defaultsFieldById.get(id);
    if (target) {
      setPage(defaultsPage(target));
      setOpenSections((current) => new Set([...current, target.section]));
      setHighlight([id]);
    }
    focusElement(id);
  };

  const switchOwner = (next: DefaultsOwner, field?: string) => {
    if (next !== owner) {
      if (!confirmDiscard()) return false;
      setDraft({});
      setErrors({});
      setOwner(next);
      setShownNote(undefined);
      if (isRoomOwner(next) || next instanceof Roof) setPage("general");
      const level = levelOf(next);
      if (level) setExpandedLevels((current) => new Set([...current, level]));
    }
    if (field) focusField(field);
    return true;
  };

  // A later request, such as a link from the opening editor, switches scope and brings the dialog to the front
  useImperativeHandle(ref, () => ({
    show: (next: DefaultsRequest) => {
      if (!switchOwner(next.owner, next.field)) return;
      const dialog = dialogRef.current;
      if (dialog?.open) {
        dialog.close();
        dialog.showModal();
      }
    },
  }));

  // Scopes removed from the plan, such as a merged room, fall back to the plan's
  const ownerExists =
    owner === plan ||
    plan.buildings.some(
      (building) =>
        building === owner ||
        building.levels.some((level) => level === owner || level.rooms.some((room) => room === owner)) ||
        building.roofs.some((roof) => roof === owner),
    );
  if (!ownerExists) {
    setOwner(plan);
    setDraft({});
  }

  const fields = ownerFields(owner);
  const name = ownerName(owner);
  const parentScopes = owner.defaultsScopes().slice(1);
  const parentNames = owner.defaultsScopeNames().slice(1);
  const parentOwners = owner.defaultsOwners().slice(1);

  // The scope's defaults with the valid edits of a draft applied
  const pendingWith = (changes: Draft) => {
    let result: JsonDefaults | undefined = structuredClone(owner.defaults) as JsonDefaults | undefined;
    for (const [id, text] of Object.entries(changes)) {
      const target = defaultsFieldById.get(id);
      if (!target || text === undefined) continue;
      const parsed = parse(target, text);
      if (!parsed.error) result = writeDefault(result, target.path, parsed.value);
    }
    return result;
  };
  // In a room, skirting needs a wall lining and a cornice a ceiling lining too, as the edits leave them, or for a
  // cornice, an eaves soffit carried across the room in its place. Without them, their fields are hidden, and applying
  // removes any the room sets.
  const underSoffit =
    isRoomOwner(owner) &&
    (owner.level?.building?.roofs ?? []).some((roof) => {
      const geometry = roof.level === owner.level ? roofGeometry(roof) : undefined;
      return geometry !== undefined && soffitWouldCross(geometry, owner);
    });
  const missingTrim = isRoomOwner(owner)
    ? (["skirting", "cornice"] as const).filter((element) => {
        const scopes = [pendingWith(edits), ...owner.defaultsScopes().slice(1)];
        return !trimHasLinings(scopes, element) && !(underSoffit && trimHasLinings(scopes, "skirting"));
      })
    : [];
  const trimHidden = (target: DefaultsField) =>
    target.path[0] === "interiorTrim" && missingTrim.includes(target.path[1] as TrimElementName);
  const draft: Draft = Object.fromEntries([
    ...Object.entries(edits).filter(([id]) => {
      const target = defaultsFieldById.get(id);
      return !target || !trimHidden(target);
    }),
    ...ownerFields(owner)
      .filter((target) => trimHidden(target) && readDefault(owner.defaults, target.path) !== undefined)
      .map((target) => [target.id, ""]),
  ]);
  const dirty = Object.keys(draft).length > 0;
  const pending = pendingWith(draft);

  const storedText = (target: DefaultsField) => {
    const value = readDefault(owner.defaults, target.path);
    return value === undefined ? "" : String(value);
  };
  const colourName = (id: string | number | undefined) =>
    id === undefined ? undefined : (findColour(plan.colours, String(id))?.name ?? String(id));
  const effectiveNumber = (id: string): number | undefined => {
    const target = defaultsFieldById.get(id);
    if (!target) return undefined;
    const own = readDefault(pending, target.path);
    if (typeof own === "number") return own;
    const inherited = resolved(target).value;
    return typeof inherited === "number" ? inherited : undefined;
  };
  const resolved = (target: DefaultsField) =>
    resolveDefaultField(target, parentScopes, parentNames, parentOwners, effectiveNumber, {
      defaults: pending,
      name,
      owner,
    });
  const show = (target: DefaultsField, value: string | number | undefined, source: SettingSource) =>
    value === undefined
      ? source.kind === "builtIn"
        ? (source.name ?? "")
        : ""
      : target.kind === "colour"
        ? (colourName(value) ?? "")
        : target.kind === "choice"
          ? (optionName(target, value) ?? String(value))
          : String(value);

  const viewOf = (target: DefaultsField): FieldView => {
    const own = draft[target.id] ?? storedText(target);
    const inherited = resolved(target);
    const inheritedText = show(target, inherited.value, inherited.source);
    const ownText =
      target.kind === "colour"
        ? (colourName(own) ?? own)
        : target.kind === "choice"
          ? (optionName(target, own) ?? own)
          : own;
    return {
      value: own,
      valueText: ownText,
      placeholder: own === "" ? inheritedText : ownText,
      mixed: false,
      ownCount: own === "" ? 0 : 1,
      itemCount: 1,
      mixedValues: [],
      ...(own === "" ? { source: inherited.source } : {}),
      inherited: inheritedText,
    };
  };
  // Hidden skirting and cornices are none, whatever they inherit
  const views = new Map(
    fields.map((target) => {
      const view = viewOf(target);
      return [target.id, trimHidden(target) && target.path.at(-1) === "type" ? { ...view, placeholder: "None" } : view];
    }),
  );

  const setField = (id: string, value: string) => {
    const target = defaultsFieldById.get(id);
    if (!target) return;
    const { [id]: _previous, ...rest } = edits;
    setDraft(value === storedText(target) ? rest : { ...rest, [id]: value });
    if (errors[id] || errors.form) {
      const { [id]: _error, form: _form, ...remaining } = errors;
      setErrors(remaining);
    }
  };

  const apply = () => {
    const found: Errors = {};
    let next = structuredClone(owner.defaults) as JsonDefaults | undefined;
    for (const [id, text] of Object.entries(draft)) {
      const target = defaultsFieldById.get(id);
      if (!target || text === undefined) continue;
      const parsed = parse(target, text);
      if (parsed.error) found[id] = parsed.error;
      else next = writeDefault(next, target.path, parsed.value);
    }
    if (Object.keys(found).length > 0) {
      setErrors(found);
      const first = Object.keys(found)[0];
      focusField(first);
      return;
    }
    const result = editor.updateDefaults(owner, next);
    if (!result.ok) {
      setErrors({ form: result.error });
      return;
    }
    setDraft({});
    setErrors({});
  };

  // The preview window for the windows page
  const windows = windowsIn(owner);
  const typeCounts = new Map<string, number>();
  for (const { window } of windows) typeCounts.set(window.windowType, (typeCounts.get(window.windowType) ?? 0) + 1);
  const commonType = [...typeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const chosen =
    windows.find((entry) => entry.window === previewChoice) ??
    windows.find((entry) => entry.window.windowType === commonType);
  const preview = previewWindow(
    chosen ?? sampleWindow(),
    plan,
    [pending, ...parentScopes],
    [name, ...parentNames],
    [owner, ...parentOwners],
  );
  const sectionWindow = {
    shape: windowShape(preview.window),
    value: (id: string) => {
      const setting = settingById.get(id);
      const value = setting ? resolveSetting(setting, preview.opening, preview.window).value : undefined;
      return typeof value === "number" ? value : undefined;
    },
  };

  // The windows that set their own value for a field, which its default won't change
  // The windows or posts that set their own value for a field, which its default won't change
  const posts = postsIn(owner);
  const ownValues = (id: string): { opening: Opening; item: Window | Post }[] => {
    const windowItems = windows.map(({ opening, window }) => ({ opening, item: window }));
    if (id === "window.sash.colour") return windowItems.filter(({ item }) => item.sashColour !== undefined);
    if (id === "window.glazingBars.colour")
      return windowItems.filter(({ item }) => item.glazingBarColour !== undefined);
    if (id === "post.colour") return posts.filter(({ item }) => item.colour !== undefined);
    const setting = settingById.get(id);
    if (!setting) return [];
    return (setting.itemKind === "post" ? posts : windowItems).filter(({ item }) => setting.own(item) !== undefined);
  };
  const noteFor = (target: DefaultsField): ReactNode => {
    if (defaultsPage(target) !== "windows") return undefined;
    const own = ownValues(target.id);
    if (own.length === 0) return undefined;
    const what = target.label.toLowerCase();
    const noun = target.section === "post" ? "post" : "window";
    return (
      <>
        {own.length === 1 ? `1 ${noun} sets its` : `${own.length} ${noun}s set their`} own {what} ·{" "}
        <button type="button" onClick={() => setShownNote(shownNote === target.id ? undefined : target.id)}>
          {shownNote === target.id ? "hide" : "show"}
        </button>
        {shownNote === target.id && (
          <span className="defaults-dialog-window-list">
            {own.map((entry, index) => (
              <button key={index} type="button" onClick={() => onOpenItem(entry.opening, entry.item)}>
                {entry.opening.id}
              </button>
            ))}
          </span>
        )}
      </>
    );
  };

  const setCount = (candidate: DefaultsOwner) => countDefaults(candidate === owner ? pending : candidate.defaults);
  const roomScope = isRoomOwner(owner);
  const roofScope = owner instanceof Roof;
  const shownPage: DefaultsPage = roomScope || roofScope ? "general" : page;
  const pageSections = defaultsPageSections[shownPage];
  const overridden = fields.filter(
    (target) => pageSections.includes(target.section) && views.get(target.id)!.ownCount > 0,
  );
  const windowCount = windows.length;
  const context =
    owner instanceof Plan
      ? `Plan · applies everywhere unless a building, level or room sets its own`
      : roomScope
        ? `Room on ${owner.level?.building?.name ?? ""} › ${owner.level?.name ?? ""} · colours only, as rooms differ`
        : owner instanceof Roof
          ? `Roof on ${owner.level.building?.name ?? ""} › ${owner.level.name} · its own roofing and finishes`
          : `${ownerKind(owner)}${owner instanceof Level ? ` of ${owner.building?.name ?? ""}` : ""} · applies to ${windowCount} ${windowCount === 1 ? "window" : "windows"}`;

  const removedTrim = Object.keys(draft).some((id) => {
    const target = defaultsFieldById.get(id);
    return target !== undefined && trimHidden(target);
  });
  const trimNote =
    missingTrim.length === 0 ? undefined : (
      <p className="opening-editor-note">
        {missingTrim.length === 2
          ? "This room has no wall lining, so it has no skirting or cornice."
          : "This room has no ceiling lining, so it has no cornice."}
        {removedTrim && " Applying removes the settings it has for them."}
      </p>
    );

  const sections = (
    <SectionList
      sections={pageSections}
      fields={fields.filter((target) => !trimHidden(target))}
      notes={{ trim: trimNote }}
      views={views}
      errors={errors}
      hideInherited={hideInherited}
      openSections={openSections}
      onToggle={(section, open) =>
        setOpenSections((current) => {
          const next = new Set(current);
          if (open) next.add(section);
          else next.delete(section);
          return next;
        })
      }
      setField={setField}
      onFocusField={setHighlight}
      onOpenDefaults={(target, field) => switchOwner(target, field)}
      noteFor={noteFor}
      colours={availableColours(plan.colours)}
      onManageColours={onManageColours}
    />
  );

  const faceView = (
    <FaceView
      opening={preview.opening}
      selected={[]}
      highlight={highlight}
      onItemClick={() => {}}
      onSpaceClick={() => {}}
    />
  );
  const previewCard = (
    <Card
      title="Preview"
      summary={
        chosen
          ? "A window from this scope, drawn with these defaults and none of its own settings"
          : "There are no windows in this scope, so a sample window is shown"
      }
      open={openCards.has("preview")}
      onToggle={(open) => setOpenCards((current) => toggled(current, "preview", open))}
    >
      {chosen ? (
        <div className="opening-editor-essential defaults-dialog-preview">
          <label htmlFor="defaults-preview-window">Preview with</label>
          <div>
            <select
              id="defaults-preview-window"
              value={windows.indexOf(chosen)}
              onChange={(event) => setPreviewChoice(windows[Number(event.target.value)]?.window)}
            >
              {windows.map((entry, index) => (
                <option key={index} value={index}>
                  {entry.label}
                </option>
              ))}
            </select>
            {commonType && (
              <p className="opening-editor-description">
                Most windows in this scope are {commonType === "direct" ? "directly glazed" : `${commonType}s`}.
              </p>
            )}
          </div>
        </div>
      ) : (
        <p className="opening-editor-note">A 900 × 1200 awning window with two lites.</p>
      )}
    </Card>
  );
  const section = (
    <OpeningSection
      opening={preview.opening}
      window={sectionWindow}
      highlight={highlight}
      onPick={focusField}
      post={{ depth: effectiveNumber("post.depth") ?? 0, setback: effectiveNumber("post.setback") ?? 0 }}
      pickLining
    />
  );
  const inspector = (
    <>
      <p className="opening-editor-overrides">
        {overridden.length === 0 ? (
          `${name} don't set anything on this page; everything is inherited.`
        ) : (
          <>
            Set on this page:
            {overridden.map((target) => {
              const view = views.get(target.id)!;
              return (
                <button key={target.id} type="button" onClick={() => focusField(target.id)}>
                  {target.overrideLabel} {view.placeholder}
                </button>
              );
            })}
          </>
        )}
      </p>
      <div className="opening-editor-toolbar">
        <h3>{shownPage === "general" ? "General settings" : "Window and lining settings"}</h3>
        <label>
          <input type="checkbox" checked={hideInherited} onChange={(event) => setHideInherited(event.target.checked)} />
          Hide inherited settings
        </label>
      </div>
      {sections}
      {errors.form && (
        <p className="opening-editor-error" role="alert">
          {errors.form}
        </p>
      )}
    </>
  );

  return (
    <FieldIdPrefix value={ID_PREFIX}>
      <dialog
        ref={dialogRef}
        className="opening-editor defaults-dialog"
        aria-labelledby="defaults-dialog-title"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
      >
        <header className="opening-editor-header">
          <h2 id="defaults-dialog-title">{name}</h2>
          <span className="opening-editor-context">{context}</span>
          <button type="button" aria-label="Close defaults" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {phone && (
          <ScopeSelect
            plan={plan}
            owner={owner}
            showRooms={shownPage === "general"}
            setCount={setCount}
            onSelect={(next) => switchOwner(next)}
          />
        )}
        <div className="defaults-dialog-pages" role="group" aria-label="Defaults page">
          <div className="defaults-dialog-page-buttons">
            {(["general", "windows"] as const).map((candidate) => (
              <button
                key={candidate}
                type="button"
                aria-pressed={shownPage === candidate}
                disabled={roomScope && candidate === "windows"}
                title={roomScope && candidate === "windows" ? "Rooms can't set window or lining defaults" : undefined}
                onClick={() => setPage(candidate)}
              >
                {candidate === "general" ? "General" : "Windows and linings"}
              </button>
            ))}
          </div>
        </div>
        {phone ? (
          <div className="opening-editor-main defaults-dialog-main">
            {shownPage === "windows" && <PhoneDiagrams face={faceView} section={section} highlight={highlight} />}
            <section
              className="opening-editor-column opening-editor-overview opening-editor-inspector"
              aria-label="Settings"
            >
              {shownPage === "windows" && previewCard}
              {inspector}
            </section>
          </div>
        ) : (
          <div className={`opening-editor-main defaults-dialog-main is-${shownPage}`}>
            <ScopeTree
              plan={plan}
              owner={owner}
              showRooms={shownPage === "general"}
              expanded={expandedLevels}
              setCount={setCount}
              onSelect={(next) => switchOwner(next)}
              onExpand={(level, open) =>
                setExpandedLevels((current) => {
                  const next = new Set(current);
                  if (open) next.add(level);
                  else next.delete(level);
                  return next;
                })
              }
            />
            {shownPage === "windows" && (
              <section className="opening-editor-column opening-editor-overview" aria-label="Window preview">
                <Card
                  title="Face-on view"
                  summary="Hover a setting to see its part · click a part in the section to find its setting"
                  open={openCards.has("face")}
                  onToggle={(open) => setOpenCards((current) => toggled(current, "face", open))}
                >
                  {faceView}
                </Card>
                {previewCard}
                <Card
                  title="Section"
                  summary={`bottom rail of ${chosen ? chosen.opening.id : "the sample window"}`}
                  open={openCards.has("section")}
                  onToggle={(open) => setOpenCards((current) => toggled(current, "section", open))}
                >
                  {section}
                  <p className="opening-editor-note">To scale, with pending changes.</p>
                </Card>
              </section>
            )}
            <section className="opening-editor-column opening-editor-inspector" aria-label="Settings">
              {inspector}
            </section>
          </div>
        )}
        <footer className="opening-editor-footer">
          <span>
            {dirty
              ? `${Object.keys(draft).length} unapplied ${Object.keys(draft).length === 1 ? "change" : "changes"}`
              : "No unapplied changes"}
          </span>
          <button
            type="button"
            disabled={!dirty}
            onClick={() => {
              setDraft({});
              setErrors({});
            }}
          >
            Revert
          </button>
          <button type="button" className="opening-editor-primary" disabled={!dirty} onClick={apply}>
            Apply
          </button>
        </footer>
      </dialog>
    </FieldIdPrefix>
  );
};

// Focuses a field once the page and section holding it are showing
const focusElement = (id: string) =>
  setTimeout(() => {
    const element = document.getElementById(fieldId(id, ID_PREFIX));
    element?.focus();
    element?.scrollIntoView?.({ block: "nearest" });
  });

const toggled = <T,>(current: ReadonlySet<T>, value: T, open: boolean) => {
  const next = new Set(current);
  if (open) next.add(value);
  else next.delete(value);
  return next;
};

// The scopes as a drop-down, for a phone
const ScopeSelect = ({
  plan,
  owner,
  showRooms,
  setCount,
  onSelect,
}: {
  plan: Plan;
  owner: DefaultsOwner;
  showRooms: boolean;
  setCount: (owner: DefaultsOwner) => number;
  onSelect: (owner: DefaultsOwner) => void;
}) => {
  const scopes: { scope: DefaultsOwner; label: string }[] = [
    { scope: plan, label: "Plan" },
    ...plan.buildings.flatMap((building) => [
      { scope: building, label: building.name },
      ...building.levels.flatMap((level) => [
        { scope: level, label: `\u2003${level.name}` },
        ...(showRooms
          ? [...level.rooms, ...levelRoofs(level)].map((scope) => ({ scope, label: `\u2003\u2003${scope.name}` }))
          : []),
      ]),
    ]),
  ];
  return (
    <label className="defaults-dialog-scope-select">
      Defaults for
      <select
        value={scopes.findIndex(({ scope }) => scope === owner)}
        onChange={(event) => onSelect(scopes[Number(event.target.value)].scope)}
      >
        {scopes.map(({ scope, label }, index) => {
          const count = setCount(scope);
          return (
            <option key={index} value={index}>
              {label}
              {count > 0 ? ` (${count} set)` : ""}
            </option>
          );
        })}
      </select>
    </label>
  );
};

const ScopeTree = ({
  plan,
  owner,
  showRooms,
  expanded,
  setCount,
  onSelect,
  onExpand,
}: {
  plan: Plan;
  owner: DefaultsOwner;
  showRooms: boolean;
  expanded: ReadonlySet<Level>;
  setCount: (owner: DefaultsOwner) => number;
  onSelect: (owner: DefaultsOwner) => void;
  onExpand: (level: Level, open: boolean) => void;
}) => {
  const row = (candidate: DefaultsOwner, label: string, depth: number, toggle?: ReactNode) => {
    const count = setCount(candidate);
    return (
      <div
        key={label + depth}
        className={`defaults-dialog-scope${candidate === owner ? " is-current" : ""}`}
        style={{ paddingLeft: 8 + depth * 14 }}
      >
        <span className="defaults-dialog-scope-toggle">{toggle}</span>
        <button
          type="button"
          aria-current={candidate === owner ? "true" : undefined}
          onClick={() => onSelect(candidate)}
        >
          {label}
        </button>
        {count > 0 && <span className="opening-editor-count">{count} set</span>}
      </div>
    );
  };
  return (
    <nav className="defaults-dialog-scopes" aria-label="Defaults scopes">
      <div className="defaults-dialog-scopes-label">Defaults for</div>
      {row(plan, "Plan", 0)}
      {plan.buildings.map((building, buildingIndex) => (
        <div key={buildingIndex}>
          {row(building, building.name, 0)}
          {building.levels.map((level, levelIndex) => {
            const open = showRooms && expanded.has(level);
            return (
              <div key={levelIndex}>
                {row(
                  level,
                  level.name,
                  1,
                  showRooms && level.rooms.length + levelRoofs(level).length > 0 ? (
                    <button
                      type="button"
                      aria-label={`${open ? "Hide" : "Show"} rooms of ${level.name}`}
                      aria-expanded={open}
                      onClick={() => onExpand(level, !open)}
                    >
                      {open ? "▾" : "▸"}
                    </button>
                  ) : undefined,
                )}
                {open && level.rooms.map((room, roomIndex) => <div key={roomIndex}>{row(room, room.name, 2)}</div>)}
                {open &&
                  levelRoofs(level).map((roof, roofIndex) => (
                    <div key={`roof${roofIndex}`}>{row(roof, roof.name, 2)}</div>
                  ))}
              </div>
            );
          })}
        </div>
      ))}
      {!showRooms && (
        <p className="defaults-dialog-scopes-note">
          Rooms and roofs have no window or lining settings, so they're listed on the General page only.
        </p>
      )}
    </nav>
  );
};

// A summary of a section's values, shown beside its name
const summaryOf = (section: DefaultsSection, views: Map<string, FieldView>) => {
  const value = (id: string) => views.get(id)?.placeholder || "–";
  switch (section) {
    case "sash":
    case "glazingBars":
    case "profiles":
      return section === "glazingBars"
        ? `${value("glazingBar.barWidth")} × ${value("glazingBar.barDepth")}`
        : sectionSummary(section, views);
    case "post":
      return `${value("post.depth")} deep · setback ${value("post.setback")}`;
    case "lining":
      return `${value("openingLining.thickness")} thick · projection ${value("openingLining.interiorProjection")} in, ${value("openingLining.exteriorProjection")} out`;
    case "walls":
      return views.has("wall.width") ? `wall ${value("wall.width")} · ceiling ${value("ceiling.height")}` : "";
    case "floor": {
      const type = value("floor.structure.type");
      const structure =
        type === "Joists"
          ? `joists ${value("floor.structure.joists.depth")} × ${value("floor.structure.joists.width")} at ${value("floor.structure.joists.centreSpacing")} · ${value("floor.structure.joists.decking.type").toLowerCase()}`
          : type === "Concrete slab"
            ? `slab ${value("floor.structure.slab.thickness")}`
            : type.toLowerCase();
      const offset = views.has("floor.offset") ? value("floor.offset") : "0";
      return offset === "0" || offset === "–" ? structure : `${structure} · lowered ${offset}`;
    }
    case "trim":
      return (["skirting", "cornice"] as const)
        .map((element) => {
          const type = value(`interiorTrim.${element}.type`);
          const size = `${value(`interiorTrim.${element}.height`)} × ${value(`interiorTrim.${element}.${element === "skirting" ? "thickness" : "depth"}`)}`;
          return type === "None" ? `no ${element}` : `${element} ${size}`;
        })
        .join(" · ");
    case "doors":
      return `${value("door.thickness")} thick`;
    case "lights":
      return `${value("light.lumens")} lm · ${value("light.colourTemperature")} K · default lighting ${value("defaultLighting").toLowerCase()}`;
    case "colours":
      return "";
  }
};

const SectionList = ({
  sections,
  fields,
  views,
  errors,
  hideInherited,
  openSections,
  onToggle,
  setField,
  onFocusField,
  onOpenDefaults,
  noteFor,
  notes = {},
  colours,
  onManageColours,
}: {
  sections: DefaultsSection[];
  fields: readonly DefaultsField[];
  views: Map<string, FieldView>;
  errors: Errors;
  hideInherited: boolean;
  openSections: ReadonlySet<DefaultsSection>;
  onToggle: (section: DefaultsSection, open: boolean) => void;
  setField: (field: string, value: string) => void;
  onFocusField: (fields: string[]) => void;
  onOpenDefaults: (owner: DefaultsOwner, field?: string) => void;
  noteFor: (field: DefaultsField) => ReactNode;
  /** Shown at the top of a section, even when none of its fields are. */
  notes?: Partial<Record<DefaultsSection, ReactNode>>;
  colours: Plan["colours"];
  onManageColours: () => void;
}) => {
  const visible = (target: DefaultsField) =>
    !hideInherited || (views.get(target.id)?.ownCount ?? 0) > 0 || !!errors[target.id];
  const shown = sections
    .map((section) => ({ section, fields: fields.filter((target) => target.section === section) }))
    .filter((entry) => notes[entry.section] || (entry.fields.length > 0 && entry.fields.some(visible)));
  if (shown.length === 0) {
    return <p className="opening-editor-note">Nothing on this page is set here. Everything is inherited.</p>;
  }
  return (
    <>
      {shown.map(({ section, fields: sectionFields }) => {
        const count = sectionFields.filter((target) => (views.get(target.id)?.ownCount ?? 0) > 0).length;
        const rows: ReactNode[] = notes[section] ? [<Fragment key="note">{notes[section]}</Fragment>] : [];
        let group: string | undefined;
        for (const target of sectionFields.filter(visible)) {
          if (target.group !== group) {
            group = target.group;
            if (group) rows.push(<h4 key={`group-${group}`}>{group}</h4>);
          }
          const view = views.get(target.id)!;
          rows.push(
            target.kind === "colour" || target.kind === "choice" ? (
              <ColourRow
                key={target.id}
                field={target}
                view={view}
                error={errors[target.id]}
                colours={colours}
                setField={setField}
                onFocusField={onFocusField}
                onOpenDefaults={onOpenDefaults}
                note={noteFor(target)}
              />
            ) : (
              <SettingRow
                key={target.id}
                setting={{
                  id: target.id,
                  label: target.label,
                  description: target.description,
                  ...(target.kind === "angle" ||
                  target.kind === "count" ||
                  target.kind === "lumens" ||
                  target.kind === "kelvin"
                    ? { kind: target.kind }
                    : {}),
                }}
                view={view}
                error={errors[target.id]}
                multiple={false}
                setField={setField}
                onFocusField={onFocusField}
                onOpenDefaults={onOpenDefaults}
                note={noteFor(target)}
              />
            ),
          );
        }
        if (section === "colours") {
          rows.push(
            <p key="manage" className="defaults-dialog-manage">
              <button type="button" onClick={onManageColours}>
                Manage colours…
              </button>
            </p>,
          );
        }
        return (
          <details
            key={section}
            className="opening-editor-settings"
            open={openSections.has(section) || hideInherited}
            onToggle={(event) => {
              if (!hideInherited) onToggle(section, event.currentTarget.open);
            }}
          >
            <summary>
              <span className="opening-editor-settings-name">{defaultsSectionNames[section]}</span>
              <span className={`opening-editor-count${count === 0 ? " is-none" : ""}`}>
                {count === 0 ? "inherited" : `${count} set here`}
              </span>
              <span className="opening-editor-settings-summary">{summaryOf(section, views)}</span>
            </summary>
            <div className="opening-editor-settings-rows">{rows}</div>
          </details>
        );
      })}
    </>
  );
};

const ColourRow = ({
  field,
  view,
  error,
  colours,
  setField,
  onFocusField,
  onOpenDefaults,
  note,
}: {
  field: DefaultsField;
  view: FieldView;
  error?: string;
  colours: Plan["colours"];
  setField: (field: string, value: string) => void;
  onFocusField: (fields: string[]) => void;
  onOpenDefaults: (owner: DefaultsOwner, field?: string) => void;
  note?: ReactNode;
}) => {
  const own = view.value;
  const choice = field.kind === "choice";
  const options: readonly (readonly [string, string])[] =
    field.options ?? colours.map((colour) => [colour.id, colourChoiceName(colour)] as const);
  const swatch = choice
    ? undefined
    : colours.find((colour) => colour.id === own || (own === "" && colour.name === view.inherited))?.value;
  let status: ReactNode;
  if (error) status = <FieldError field={field.id} error={error} />;
  else if (view.ownCount > 0) {
    status = (
      <>
        <span className="opening-editor-own">● set here</span>
        <button type="button" onClick={() => setField(field.id, "")}>
          Reset to {view.inherited || "none"}
        </button>
      </>
    );
  } else status = <SourceText source={view.source} field={field.id} onOpenDefaults={onOpenDefaults} />;
  return (
    <div
      className="opening-editor-setting defaults-dialog-colour"
      onPointerEnter={(event) => event.pointerType === "mouse" && onFocusField([field.id])}
      onPointerLeave={(event) => event.pointerType === "mouse" && onFocusField([])}
    >
      <label htmlFor={fieldId(field.id, ID_PREFIX)}>
        {field.label}
        {field.description && <span className="opening-editor-setting-description">{field.description}</span>}
      </label>
      <span className="defaults-dialog-swatch-select">
        {!choice && (
          <span
            className={`defaults-dialog-swatch${swatch ? "" : " is-empty"}`}
            style={swatch && /^[0-9a-fA-F]{6}$/.test(swatch) ? { background: `#${swatch}` } : undefined}
            aria-hidden="true"
          />
        )}
        <select
          id={fieldId(field.id, ID_PREFIX)}
          className={own ? "is-own" : undefined}
          value={own}
          aria-invalid={!!error}
          onChange={(event) => setField(field.id, event.target.value)}
          onFocus={() => onFocusField([field.id])}
          onBlur={() => onFocusField([])}
        >
          <option value="">{view.inherited ? `${view.inherited} (inherited)` : "none (inherited)"}</option>
          {options.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
          {own !== "" && !options.some(([value]) => value === own) && <option value={own}>{own}</option>}
        </select>
      </span>
      <div className="opening-editor-source">{status}</div>
      {note && <div className="opening-editor-note-row">{note}</div>}
    </div>
  );
};
