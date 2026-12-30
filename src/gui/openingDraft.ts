import { nameWithoutOwn } from "../model/itemNames";
import type { DoorGlazingUpdate, OpeningLiningUpdate, PlanEditor } from "../model/PlanEditor";
import {
  bevelFields,
  doorParts,
  sashBevelFieldNames,
  type BevelField,
  type GlazingBarField,
  type Opening,
  type OpeningItem,
  type Post,
  type SashField,
  type SlidingDoor,
  type StandardDoor,
  type Window,
} from "../model/Opening";
import { itemGeometry, itemRectangle, openingSize, type ItemGeometry } from "../model/geom/openingArrangement";
import { findColour } from "../model/builtInColours";
import {
  inheritedSettings,
  inheritedSettingValue,
  settingApplies,
  settingById,
  settingTarget,
  windowShape,
  type InheritedSetting,
  type ResolvedSetting,
  type SettingItem,
  type SettingSource,
  type SettingTarget,
  type SettingValue,
  type DoorShape,
  type ItemShape,
  type WindowShape,
} from "../model/openingSettings";
import type { DoorGlazingType, DoorPart } from "../model/json/Document";
import type { WallFace } from "../model/Wall";
import { isWindowType, windowTypes } from "../model/windowTypes";

/** What the opening editor is editing: the opening itself, or one or more items of the same kind. */
export type OpeningSelection =
  | { kind: "opening" }
  | { kind: "window"; items: Window[] }
  | { kind: "door"; items: StandardDoor[] }
  | { kind: "slidingDoor"; items: SlidingDoor[] }
  | { kind: "post"; items: Post[] };

export type SelectionKind = OpeningSelection["kind"];

export const selectionKindOf = (item: OpeningItem): Exclude<SelectionKind, "opening"> =>
  item.type === "Window"
    ? "window"
    : item.type === "StandardDoor"
      ? "door"
      : item.type === "SlidingDoor"
        ? "slidingDoor"
        : "post";

export const selectItems = (items: OpeningItem[]): OpeningSelection => {
  const kind = selectionKindOf(items[0]);
  if (items.some((item) => selectionKindOf(item) !== kind)) throw new Error("Selected items must be of one kind");
  return { kind, items } as OpeningSelection;
};

export const selectedItems = (selection: OpeningSelection): OpeningItem[] =>
  selection.kind === "opening" ? [] : selection.items;

/** Fields that are never inherited, shown together at the top of the editor. */
export const geometryFields = ["x", "y", "width", "height"] as const;
export const openingFields = ["distanceAlongWall", "distanceFromFloor", "openingWidth", "openingHeight"] as const;
export type EssentialField =
  | "windowType"
  | "liteColumns"
  | "liteRows"
  | "midRailHeight"
  | "midRailWidth"
  | "hingeSide"
  | "swingDirection"
  | "openAngle"
  | "shape"
  | "openingId"
  | "openingName"
  | "floorBoundaryPosition"
  | "floorBoundarySetback"
  | "itemId"
  | (typeof geometryFields)[number]
  | (typeof openingFields)[number];

/**
 * Pending edits by field: an essential field or an inherited setting's id. A field that is absent is unchanged, and
 * an empty string clears the stored value (so that a setting inherits again). Edits apply to every selected item.
 */
export type OpeningDraft = Partial<Record<string, string>>;
export type OpeningDraftErrors = Partial<Record<string, string>> & { form?: string };

const text = (value: number | string | undefined) => (value === undefined ? undefined : String(value));

// The stored and effective text of an essential field for one item or the opening
const essentialValues = (opening: Opening, item: OpeningItem | undefined, field: EssentialField) => {
  const size = openingSize(opening);
  switch (field) {
    case "shape":
      return { own: opening.shape ?? "rectangle", value: opening.shape ?? "rectangle" };
    case "openingId":
      return { own: opening.id, value: opening.id };
    case "openingName":
      return { own: opening.name, value: nameWithoutOwn(opening) };
    case "itemId":
      return { own: item?.id, value: item?.id };
    case "openingWidth":
      return { own: text(opening.width.toJson()), value: text(opening.width.toJson()) };
    case "distanceAlongWall":
      return { own: text(opening.distanceAlongWall.toJson()), value: text(opening.distanceAlongWall.toJson()) };
    case "openingHeight":
      return { own: text(opening.height?.toJson()), value: text(size.height) };
    case "distanceFromFloor":
      return { own: text(opening.distanceFromFloor?.toPositionJson()), value: "0" };
    case "floorBoundaryPosition":
      return { own: opening.floorCoveringBoundary?.position, value: "" };
    case "floorBoundarySetback":
      return { own: text(opening.floorCoveringBoundary?.setback), value: "0" };
  }
  if (item === undefined) return { own: undefined, value: undefined };
  switch (field) {
    case "x":
    case "y":
    case "width":
    case "height":
      return { own: text(itemGeometry(item)[field]), value: text(itemRectangle(opening, item)[field]) };
    case "windowType":
      return item.type === "Window" ? { own: item.windowType, value: item.windowType } : {};
    case "liteColumns":
    case "liteRows":
      return item.type === "Post"
        ? {}
        : { own: item[field] === 1 ? undefined : text(item[field]), value: text(item[field]) };
    case "midRailHeight":
      return item.type === "StandardDoor" || item.type === "SlidingDoor"
        ? { own: text(item.midRail?.height.toJson()), value: text(item.midRail?.height.toJson()) }
        : {};
    case "midRailWidth":
      return item.type === "StandardDoor" || item.type === "SlidingDoor"
        ? { own: text(item.midRail?.width?.toJson()), value: text(opening.doorMidRailWidth(item)) }
        : {};
    case "hingeSide":
    case "swingDirection":
      return item.type === "StandardDoor" ? { own: item[field], value: item[field] } : {};
    case "openAngle":
      return item.type === "StandardDoor" ? { own: text(item.openAngle), value: text(item.effectiveOpenAngle) } : {};
  }
};

export type FieldView = {
  /** The text to show in the field: a pending edit, or the stored value when every item has the same one. */
  value: string;
  /** How to show `value` away from its field, such as a colour's name for its id. */
  valueText: string;
  /** What the field means when it is blank: the inherited or effective value, or "mixed". */
  placeholder: string;
  mixed: boolean;
  /** How many selected items store their own value, once pending edits are applied. */
  ownCount: number;
  itemCount: number;
  /** Each different effective value and how many items have it, when they differ. */
  mixedValues: [string, number][];
  /** Where the value comes from, for an inherited setting that every item inherits from the same place. */
  source?: SettingSource;
  /** The value a reset would restore, for an inherited setting. */
  inherited?: string;
  /** The same as it is stored, such as a colour's id, where a field needs it. */
  inheritedValue?: string;
};

const sameSource = (a: SettingSource, b: SettingSource) =>
  a.kind === b.kind && (a.kind !== "defaults" || (b.kind === "defaults" && a.name === b.name));

const countValues = (values: string[]) => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()];
};

const planColours = (opening: Opening) => opening.wall?.level?.building?.plan?.colours ?? [];

// A setting's value as text: a colour's or choice's name, or a number
const valueText = (opening: Opening, setting: InheritedSetting, value: SettingValue) =>
  setting.kind === "colour"
    ? (findColour(planColours(opening), String(value))?.name ?? String(value))
    : setting.kind === "choice"
      ? (setting.options?.find(([id]) => id === value)?.[1] ?? String(value))
      : String(value);

const show = (opening: Opening, setting: InheritedSetting, resolved: ResolvedSetting) =>
  resolved.value === undefined
    ? (resolved.text ?? (resolved.source.kind === "builtIn" ? (resolved.source.name ?? "") : ""))
    : valueText(opening, setting, resolved.value);

/** The targets of the selection's settings: the selected items, or the opening itself. */
export const selectionTargets = (opening: Opening, selection: OpeningSelection): SettingTarget[] =>
  selection.kind === "opening" ? [opening] : (selection.items as SettingItem[]);

const validValue = (value: string | undefined, setting: InheritedSetting): SettingValue | undefined =>
  setting.kind === "length" ? validNumber(value, setting) : value?.trim() ? value : undefined;

/** A setting's own value for its target once pending edits are applied, ignoring edits that aren't valid. */
const pendingOwn = (target: SettingTarget, draft: OpeningDraft, id: string): SettingValue | undefined => {
  const setting = settingById.get(id);
  if (!setting) return undefined;
  const pending = draft[id];
  if (pending === undefined) return setting.own(target);
  if (pending.trim() === "") return undefined;
  return validValue(pending, setting) ?? setting.own(target);
};

/** Another setting's own value once pending edits are applied, from what holds it: the item, or the opening. */
const pendingOwnFor = (opening: Opening, item: SettingTarget, draft: OpeningDraft, id: string) => {
  const setting = settingById.get(id);
  return setting === undefined ? undefined : pendingOwn(settingTarget(setting, opening, item), draft, id);
};

/** How a field should be presented for the current selection and pending edits. */
export const fieldView = (
  opening: Opening,
  selection: OpeningSelection,
  draft: OpeningDraft,
  field: string,
): FieldView => {
  const pending = draft[field];
  const setting = settingById.get(field);
  if (setting) {
    const items = selectionTargets(opening, selection);
    const inherited = items.map((item) =>
      inheritedSettingValue(
        setting,
        opening,
        (id) => effectiveSetting(opening, item, draft, id),
        (id) => pendingOwnFor(opening, item, draft, id),
      ),
    );
    // The inherited value follows pending edits to other settings, such as the lining's value for all sides
    const resolved = items.map((item, index): ResolvedSetting | undefined => {
      if (pending === "") return inherited[index];
      if (pending !== undefined) return undefined;
      const own = setting.own(item);
      return own === undefined ? inherited[index] : { value: own, source: { kind: "own" } };
    });
    const owns = items.map((item) => setting.own(item));
    const shown = resolved.map((r) =>
      r === undefined ? valueText(opening, setting, pending ?? "") : show(opening, setting, r),
    );
    const mixedValues = pending === undefined ? countValues(shown) : [];
    const mixed = mixedValues.length > 1;
    const ownCount =
      pending === undefined ? owns.filter((own) => own !== undefined).length : pending === "" ? 0 : items.length;
    const inheritedTexts = countValues(inherited.map((r) => show(opening, setting, r)));
    const firstResolved = resolved[0];
    const allSameSource =
      firstResolved !== undefined &&
      resolved.every((r) => r !== undefined && sameSource(r.source, firstResolved.source));
    const value =
      pending ?? (owns[0] !== undefined && owns.every((own) => own === owns[0]) && !mixed ? String(owns[0]) : "");
    return {
      value,
      valueText: value === "" ? "" : valueText(opening, setting, value),
      placeholder: mixed ? "mixed" : ((pending === "" || ownCount === 0 ? inheritedTexts[0]?.[0] : shown[0]) ?? ""),
      mixed,
      ownCount,
      itemCount: items.length,
      mixedValues: mixed ? mixedValues : [],
      ...(allSameSource && !mixed && ownCount === 0 ? { source: firstResolved.source } : {}),
      ...(inheritedTexts.length === 1 ? { inherited: inheritedTexts[0][0] } : {}),
    };
  }
  const targets = selection.kind === "opening" ? [undefined] : selection.items;
  const values = targets.map((item) => essentialValues(opening, item, field as EssentialField));
  const effective = countValues(values.map((v) => v.value ?? ""));
  const mixed = pending === undefined && effective.length > 1;
  const owns = values.map((v) => v.own);
  const ownCount = owns.filter((own) => own !== undefined).length;
  const value = pending ?? (owns[0] !== undefined && owns.every((own) => own === owns[0]) ? owns[0] : "");
  return {
    value,
    valueText: value,
    placeholder: mixed ? "mixed" : (effective[0]?.[0] ?? ""),
    mixed,
    ownCount,
    itemCount: targets.length,
    mixedValues: mixed ? effective : [],
  };
};

const parseCount = (value: string | undefined) => {
  if (value === undefined) return undefined;
  const count = value.trim() === "" ? 1 : Number(value);
  return Number.isInteger(count) && count >= 1 ? count : undefined;
};

/** The window's type and lites once pending edits are applied, ignoring edits that aren't valid. */
export const effectiveWindowShape = (window: Window, draft: OpeningDraft): WindowShape => {
  const shape = windowShape(window);
  const windowType = draft.windowType;
  return {
    windowType: windowType !== undefined && isWindowType(windowType) ? windowType : shape.windowType,
    liteColumns: parseCount(draft.liteColumns) ?? shape.liteColumns,
    liteRows: parseCount(draft.liteRows) ?? shape.liteRows,
  };
};

/** Whether a door has glass, and its lites, once pending edits are applied, ignoring edits that aren't valid. */
export const effectiveDoorShape = (
  opening: Opening,
  door: StandardDoor | SlidingDoor,
  draft: OpeningDraft,
): DoorShape => ({
  glazed: effectiveSetting(opening, door, draft, "door.glazing.type") === "glazed",
  liteColumns: parseCount(draft.liteColumns) ?? door.liteColumns,
  liteRows: parseCount(draft.liteRows) ?? door.liteRows,
});

const validNumber = (value: string | undefined, setting: InheritedSetting) => {
  if (value === undefined || value.trim() === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) && (setting.minimum === "zero" ? number >= 0 : number > 0) ? number : undefined;
};

/**
 * A setting's value for an item (or the opening) once pending edits are applied, ignoring edits that aren't valid:
 * a number of millimetres or a colour id.
 */
export const effectiveSetting = (
  opening: Opening,
  item: SettingTarget,
  draft: OpeningDraft,
  id: string,
): SettingValue | undefined => {
  const setting = settingById.get(id);
  if (!setting) return undefined;
  const own = pendingOwn(settingTarget(setting, opening, item), draft, id);
  if (own !== undefined) return own;
  return inheritedSettingValue(
    setting,
    opening,
    (other) => effectiveSetting(opening, item, draft, other),
    (other) => pendingOwnFor(opening, item, draft, other),
  ).value;
};

/** A length setting's value once pending edits are applied, as for `effectiveSetting`. */
export const effectiveLength = (opening: Opening, item: SettingTarget, draft: OpeningDraft, id: string) => {
  const value = effectiveSetting(opening, item, draft, id);
  return typeof value === "number" ? value : undefined;
};

// The parts of an item that decide which settings it has, once pending edits are applied
const effectiveShape = (opening: Opening, item: SettingItem, draft: OpeningDraft): ItemShape | undefined =>
  item.type === "Window"
    ? effectiveWindowShape(item, draft)
    : item.type === "Post"
      ? undefined
      : effectiveDoorShape(opening, item, draft);

/** The inherited settings that apply to every selected item (or the opening), once pending edits are applied. */
export const applicableSettings = (
  opening: Opening,
  selection: OpeningSelection,
  draft: OpeningDraft,
): InheritedSetting[] => {
  if (selection.kind === "opening") return inheritedSettings.filter((setting) => setting.itemKind === "opening");
  const items = selection.items as SettingItem[];
  const shapes = items.map((item) => effectiveShape(opening, item, draft));
  return inheritedSettings.filter((setting) =>
    items.every((item, index) => settingApplies(setting, item, shapes[index])),
  );
};

const essentialMessages = {
  count: "Enter a whole number of at least 1.",
  angle: "Enter an angle between 0 and 180 degrees.",
  position: "Enter a whole number of millimetres, or leave it blank.",
  size: "Enter a positive number of millimetres, or leave it blank.",
  setback: "Enter zero or a positive number of millimetres, or leave it blank.",
  required: "Enter a positive number of millimetres.",
  requiredPosition: "Enter a whole number of millimetres.",
};

const settingMessage = (setting: InheritedSetting) =>
  setting.minimum === "zero"
    ? "Enter zero or a positive number of millimetres, or leave it blank to inherit."
    : "Enter a positive number of millimetres, or leave it blank to inherit.";

// Number from a field that may be blank; NaN means invalid
const optionalNumber = (value: string) => (value.trim() === "" ? null : Number(value));

/** Checks pending edits without applying them. */
export const validateOpeningDraft = (
  opening: Opening,
  selection: OpeningSelection,
  draft: OpeningDraft,
): OpeningDraftErrors => {
  const errors: OpeningDraftErrors = {};
  const applicable = new Set(applicableSettings(opening, selection, draft).map((setting) => setting.id));
  for (const [field, value] of Object.entries(draft)) {
    if (value === undefined) continue;
    const setting = settingById.get(field);
    if (setting) {
      if (
        applicable.has(field) &&
        setting.kind === "length" &&
        value.trim() !== "" &&
        validNumber(value, setting) === undefined
      ) {
        errors[field] = settingMessage(setting);
      }
      continue;
    }
    if (field === "openingId" || field === "itemId") {
      if (value.trim() === "") errors[field] = "Enter an ID.";
      continue;
    }
    const number = optionalNumber(value);
    switch (field as EssentialField) {
      case "liteColumns":
      case "liteRows":
        if (parseCount(value) === undefined) errors[field] = essentialMessages.count;
        break;
      case "openAngle":
        if (number !== null && !(Number.isFinite(number) && number >= 0 && number <= 180)) {
          errors[field] = essentialMessages.angle;
        }
        break;
      case "x":
      case "y":
      case "distanceFromFloor":
        if (number !== null && !(Number.isInteger(number) && (field === "distanceFromFloor" || number >= 0))) {
          errors[field] = essentialMessages.position;
        }
        break;
      case "width":
      case "height":
      case "openingHeight":
      case "midRailHeight":
      case "midRailWidth":
        if (number !== null && !(Number.isFinite(number) && number > 0)) errors[field] = essentialMessages.size;
        break;
      case "floorBoundarySetback":
        if (number !== null && !(Number.isFinite(number) && number >= 0)) errors[field] = essentialMessages.setback;
        break;
      case "openingWidth":
        if (number === null || !(Number.isFinite(number) && number > 0)) errors[field] = essentialMessages.required;
        break;
      case "distanceAlongWall":
        if (number === null || !Number.isInteger(number)) errors[field] = essentialMessages.requiredPosition;
        break;
    }
  }
  return errors;
};

const settingValue = (value: string) => (value.trim() === "" ? null : Number(value));
const colourValue = (value: string) => (value.trim() === "" ? null : value);

// Maps the fields that PlanEditor reports back to the editor's fields
const editorField = (field: string | undefined, kind: SelectionKind) => {
  if (field === undefined) return "form";
  if (field === "id" && kind !== "opening") return "itemId";
  if (kind === "opening") {
    if (field === "id") return "openingId";
    if (settingById.has(field)) return field;
    if (field === "width") return "openingWidth";
    if (field === "height") return "openingHeight";
    return field;
  }
  if (kind === "door" || kind === "slidingDoor") {
    if (["liteColumns", "liteRows", "midRailHeight", "midRailWidth"].includes(field)) return field;
    return doorParts.some((part) => part === field) ? `door.${field}.colour` : `door.${field}`;
  }
  if (kind === "post" && field === "colour") return "post.colour";
  if (kind === "post" && (field === "depth" || field === "setback")) return `post.${field}`;
  const sashBevel = bevelFields.find((bevel) => sashBevelFieldNames[bevel] === field);
  if (sashBevel) return `sashBevel.${sashBevel}`;
  if (settingById.has(`sash.${field}`)) return `sash.${field}`;
  if (settingById.has(`glazingBar.${field}`)) return `glazingBar.${field}`;
  if (field === "sashColour") return "window.sash.colour";
  if (field === "glazingBarColour") return "window.glazingBars.colour";
  return field;
};

/**
 * Applies pending edits to every selected item, after checking them all. Each item stops at its first error, which
 * is reported against its field.
 */
export const applyOpeningDraft = (
  opening: Opening,
  selection: OpeningSelection,
  draft: OpeningDraft,
  editPlan: PlanEditor,
): OpeningDraftErrors => {
  const errors = validateOpeningDraft(opening, selection, draft);
  if (Object.keys(errors).length > 0) return errors;
  const has = (field: string) => draft[field] !== undefined;
  const value = (field: string) => draft[field] ?? "";
  const report = (result: { ok: true } | { ok: false; error: string; field?: string }, prefix = "") => {
    if (result.ok) return true;
    errors[editorField(result.field, selection.kind)] = `${prefix}${result.error}`;
    return false;
  };

  if (selection.kind === "opening") {
    const number = (field: string) => (has(field) ? optionalNumber(value(field)) : undefined);
    const shape = draft.shape;
    const boundary = draft.floorBoundaryPosition;
    const lining: OpeningLiningUpdate = {};
    const trim: Partial<Record<WallFace, string | null>> = {};
    for (const setting of applicableSettings(opening, selection, draft).filter((setting) => has(setting.id))) {
      const { storage } = setting;
      const stored = setting.kind === "colour" ? colourValue(value(setting.id)) : settingValue(value(setting.id));
      if (storage.kind === "openingLining") {
        const side = storage.side ?? "all";
        lining[side] = { ...lining[side], [storage.property]: stored };
      } else if (storage.kind === "trim") trim[storage.face] = stored as string | null;
    }
    report(
      editPlan.updateOpening(opening, {
        lining,
        trim,
        // Spaces around an ID are almost certainly a mistake, so drop them
        id: has("openingId") ? value("openingId").trim() : undefined,
        name: has("openingName") ? value("openingName") : undefined,
        shape: shape === "rectangle" || shape === "halfCircleArch" ? shape : undefined,
        width: number("openingWidth") ?? undefined,
        distanceAlongWall: number("distanceAlongWall") ?? undefined,
        height: number("openingHeight"),
        distanceFromFloor: number("distanceFromFloor"),
        floorBoundary: {
          position:
            boundary === "faceA" || boundary === "middle" || boundary === "faceB"
              ? boundary
              : boundary === ""
                ? null
                : undefined,
          setback: number("floorBoundarySetback"),
        },
      }),
    );
    return errors;
  }

  const applicable = applicableSettings(opening, selection, draft).filter((setting) => has(setting.id));
  const multiple = selection.items.length > 1;
  for (const item of selection.items) {
    const prefix = multiple ? `Item ${opening.contents.indexOf(item) + 1}: ` : "";
    let ok = true;
    if (has("itemId") && !multiple && !report(editPlan.updateId(item, value("itemId").trim()))) continue;
    if (item.type === "Window") {
      const sash: Partial<Record<SashField, number | null>> = {};
      const sashBevels: Partial<Record<BevelField, number | null>> = {};
      const glazingBars: Partial<Record<GlazingBarField, number | null>> = {};
      let sashColour: string | null | undefined;
      let glazingBarColour: string | null | undefined;
      for (const setting of applicable) {
        const number = settingValue(value(setting.id));
        const { storage } = setting;
        if (storage.kind === "colour" && storage.part === "sash") sashColour = colourValue(value(setting.id));
        else if (storage.kind === "colour" && storage.part === "glazingBars") {
          glazingBarColour = colourValue(value(setting.id));
        } else if (storage.kind === "sash") sash[storage.field] = number;
        else if (storage.kind === "sashBevel") sashBevels[storage.field] = number;
        else if (storage.kind === "glazingBar") glazingBars[storage.field] = number;
      }
      const windowType = draft.windowType;
      ok = report(
        editPlan.updateWindow(item, {
          windowType: windowType !== undefined && isWindowType(windowType) ? windowType : undefined,
          sash,
          sashBevels,
          glazingBars,
          sashColour,
          glazingBarColour,
          liteColumns: parseCount(draft.liteColumns),
          liteRows: parseCount(draft.liteRows),
        }),
        prefix,
      );
    } else if (item.type === "StandardDoor" || item.type === "SlidingDoor") {
      const thickness = has("door.thickness") ? settingValue(value("door.thickness")) : undefined;
      const colour = has("door.colour") ? colourValue(value("door.colour")) : undefined;
      const partColours: Partial<Record<DoorPart, string | null>> = {};
      const glazing: DoorGlazingUpdate = {
        dimensions: {},
        bevels: {},
        glazingBars: {},
        liteColumns: parseCount(draft.liteColumns),
        liteRows: parseCount(draft.liteRows),
        midRailHeight: has("midRailHeight") ? optionalNumber(value("midRailHeight")) : undefined,
        midRailWidth: has("midRailWidth") ? optionalNumber(value("midRailWidth")) : undefined,
      };
      for (const setting of applicable) {
        const { storage } = setting;
        const number = settingValue(value(setting.id));
        if (storage.kind === "doorPartColour") partColours[storage.part] = colourValue(value(setting.id));
        else if (storage.kind === "doorGlazingType") {
          glazing.type = colourValue(value(setting.id)) as DoorGlazingType | null;
        } else if (storage.kind === "doorGlazing") glazing.dimensions![storage.field] = number;
        else if (storage.kind === "doorGlazingBevel") glazing.bevels![storage.field] = number;
        else if (storage.kind === "doorGlazingBar") glazing.glazingBars![storage.field] = number;
        else if (storage.kind === "colour" && storage.part === "doorGlazingBars") {
          glazing.glazingBarColour = colourValue(value(setting.id));
        }
      }
      if (item.type === "StandardDoor") {
        const hingeSide = draft.hingeSide;
        const swingDirection = draft.swingDirection;
        ok = report(
          editPlan.updateDoor(item, {
            hingeSide: hingeSide === "left" || hingeSide === "right" ? hingeSide : undefined,
            swingDirection: swingDirection === "in" || swingDirection === "out" ? swingDirection : undefined,
            thickness,
            colour,
            partColours,
            glazing,
            openAngle: has("openAngle") ? optionalNumber(value("openAngle")) : undefined,
          }),
          prefix,
        );
      } else {
        ok = report(editPlan.updateSlidingDoor(item, { thickness, colour, partColours, glazing }), prefix);
      }
    } else if (item.type === "Post") {
      const number = (field: string) => (has(field) ? settingValue(value(field)) : undefined);
      ok = report(
        editPlan.updatePost(item, {
          colour: has("post.colour") ? colourValue(value("post.colour")) : undefined,
          depth: number("post.depth"),
          setback: number("post.setback"),
        }),
        prefix,
      );
    }
    if (ok && geometryFields.some(has)) {
      const geometry: ItemGeometry = { ...itemGeometry(item) };
      for (const field of geometryFields) {
        if (has(field)) geometry[field] = optionalNumber(value(field)) ?? undefined;
      }
      report(editPlan.updateOpeningItemGeometry(opening, item, geometry), prefix);
    }
  }
  return errors;
};

/** Whether applying the draft would switch a window with sash settings to direct glazing, which discards them. */
export const discardsSash = (selection: OpeningSelection, draft: OpeningDraft) =>
  selection.kind === "window" &&
  draft.windowType !== undefined &&
  isWindowType(draft.windowType) &&
  !windowTypes[draft.windowType].sashRequired &&
  selection.items.some(
    (item) =>
      windowTypes[item.windowType].sashRequired &&
      (item.sash !== undefined || item.sashBevels !== undefined || item.sashColour !== undefined),
  );

/**
 * The opening as it would be with the pending edits to its lining and trim, and to its items' colours, for the
 * diagrams. It shares the opening's items, so that they can still be selected in it.
 */
export const previewOpening = (opening: Opening, selection: OpeningSelection, draft: OpeningDraft): Opening => {
  if (!applicableSettings(opening, selection, draft).some((setting) => draft[setting.id] !== undefined)) return opening;
  const preview = Object.create(opening) as Opening;
  if (selection.kind === "opening") {
    const lining = structuredClone(opening.lining ?? {}) as Record<string, unknown>;
    for (const setting of applicableSettings(opening, selection, draft)) {
      const { storage } = setting;
      if (storage.kind !== "openingLining" || draft[setting.id] === undefined) continue;
      const target = (storage.side ? ((lining[storage.side] ??= {}) as Record<string, unknown>) : lining) as Record<
        string,
        unknown
      >;
      const own = pendingOwn(opening, draft, setting.id);
      if (own === undefined) delete target[storage.property];
      else target[storage.property] = own;
    }
    preview.lining = lining;
    return preview;
  }
  // The registry resolves colours as the model does, so it can stand in for it with the edits applied
  const colour = (item: SettingItem, id: string) => String(effectiveSetting(opening, item, draft, id));
  preview.sashColour = (window) => colour(window, "window.sash.colour");
  preview.glazingBarColour = (window) => colour(window, "window.glazingBars.colour");
  preview.postColour = (post) => colour(post, "post.colour");
  preview.doorColour = (door, face) => colour(door, `door.face${face}.colour`);
  preview.doorEdgeColour = (door) => colour(door, "door.edges.colour");
  // Without a colour of their own, a door's glazing bars take the colour of its face on each side
  preview.doorGlazingBarColour = (door, face) => {
    const own = effectiveSetting(opening, door, draft, "door.glazingBars.colour");
    return own === undefined ? preview.doorColour(door, face) : String(own);
  };
  return preview;
};
