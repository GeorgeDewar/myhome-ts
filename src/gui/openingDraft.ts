import type { PlanEditor } from "../model/PlanEditor";
import {
  bevelFields,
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
import {
  inheritedSettings,
  inheritedSettingValue,
  resolveSetting,
  settingApplies,
  settingById,
  windowShape,
  type InheritedSetting,
  type SettingItem,
  type SettingSource,
  type WindowShape,
} from "../model/openingSettings";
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
  | "hingeSide"
  | "swingDirection"
  | "openAngle"
  | "shape"
  | "openingId"
  | "postColour"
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
    case "openingWidth":
      return { own: text(opening.width.toJson()), value: text(opening.width.toJson()) };
    case "distanceAlongWall":
      return { own: text(opening.distanceAlongWall.toJson()), value: text(opening.distanceAlongWall.toJson()) };
    case "openingHeight":
      return { own: text(opening.height?.toJson()), value: text(size.height) };
    case "distanceFromFloor":
      return { own: text(opening.distanceFromFloor?.toPositionJson()), value: "0" };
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
      return item.type === "Window"
        ? { own: item[field] === 1 ? undefined : text(item[field]), value: text(item[field]) }
        : {};
    case "hingeSide":
    case "swingDirection":
      return item.type === "StandardDoor" ? { own: item[field], value: item[field] } : {};
    case "openAngle":
      return item.type === "StandardDoor" ? { own: text(item.openAngle), value: text(item.effectiveOpenAngle) } : {};
    case "postColour":
      return item.type === "Post" ? { own: item.colour, value: item.colour ?? "" } : {};
  }
};

export type FieldView = {
  /** The text to show in the field: a pending edit, or the stored value when every item has the same one. */
  value: string;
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
};

const sameSource = (a: SettingSource, b: SettingSource) =>
  a.kind === b.kind && (a.kind !== "defaults" || (b.kind === "defaults" && a.name === b.name));

const countValues = (values: string[]) => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()];
};

const show = (value: number | undefined, source: SettingSource) =>
  value === undefined ? (source.kind === "builtIn" ? (source.name ?? "") : "") : String(value);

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
    const items = selectedItems(selection) as SettingItem[];
    const inherited = items.map((item) =>
      inheritedSettingValue(setting, opening, (id) => effectiveSetting(opening, item, draft, id)),
    );
    const resolved = items.map((item, index) =>
      pending === undefined ? resolveSetting(setting, opening, item) : pending === "" ? inherited[index] : undefined,
    );
    const owns = items.map((item) => setting.own(item));
    const shown = resolved.map((r, index) =>
      r === undefined ? (pending ?? "") : show(r.value, inherited[index].source),
    );
    const mixedValues = pending === undefined ? countValues(shown) : [];
    const mixed = mixedValues.length > 1;
    const ownCount =
      pending === undefined ? owns.filter((own) => own !== undefined).length : pending === "" ? 0 : items.length;
    const inheritedTexts = countValues(inherited.map((r) => show(r.value, r.source)));
    const firstResolved = resolved[0];
    const allSameSource =
      firstResolved !== undefined &&
      resolved.every((r) => r !== undefined && sameSource(r.source, firstResolved.source));
    return {
      value:
        pending ?? (owns[0] !== undefined && owns.every((own) => own === owns[0]) && !mixed ? String(owns[0]) : ""),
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
  return {
    value: pending ?? (owns[0] !== undefined && owns.every((own) => own === owns[0]) ? owns[0] : ""),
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

const validNumber = (value: string | undefined, setting: InheritedSetting) => {
  if (value === undefined || value.trim() === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) && (setting.minimum === "zero" ? number >= 0 : number > 0) ? number : undefined;
};

/** A setting's value for an item once pending edits are applied, ignoring edits that aren't valid. */
export const effectiveSetting = (
  opening: Opening,
  item: SettingItem,
  draft: OpeningDraft,
  id: string,
): number | undefined => {
  const setting = settingById.get(id);
  if (!setting) return undefined;
  const pending = draft[id];
  const lookup = (other: string) => effectiveSetting(opening, item, draft, other);
  if (pending !== undefined) {
    if (pending.trim() === "") return inheritedSettingValue(setting, opening, lookup).value;
    return validNumber(pending, setting) ?? resolveSetting(setting, opening, item).value;
  }
  const own = setting.own(item);
  return own ?? inheritedSettingValue(setting, opening, lookup).value;
};

/** The inherited settings that apply to every selected item, once pending edits are applied. */
export const applicableSettings = (selection: OpeningSelection, draft: OpeningDraft): InheritedSetting[] => {
  if (selection.kind === "opening") return [];
  const items = selection.items as SettingItem[];
  return inheritedSettings.filter((setting) =>
    items.every((item) =>
      settingApplies(setting, item, item.type === "Window" ? effectiveWindowShape(item, draft) : undefined),
    ),
  );
};

const essentialMessages = {
  count: "Enter a whole number of at least 1.",
  angle: "Enter an angle between 0 and 180 degrees.",
  position: "Enter a whole number of millimetres, or leave it blank.",
  size: "Enter a positive number of millimetres, or leave it blank.",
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
export const validateOpeningDraft = (selection: OpeningSelection, draft: OpeningDraft): OpeningDraftErrors => {
  const errors: OpeningDraftErrors = {};
  const applicable = new Set(applicableSettings(selection, draft).map((setting) => setting.id));
  for (const [field, value] of Object.entries(draft)) {
    if (value === undefined) continue;
    const setting = settingById.get(field);
    if (setting) {
      if (applicable.has(field) && value.trim() !== "" && validNumber(value, setting) === undefined) {
        errors[field] = settingMessage(setting);
      }
      continue;
    }
    if (field === "openingId") {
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
        if (number !== null && !(Number.isFinite(number) && number > 0)) errors[field] = essentialMessages.size;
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

// Maps the fields that PlanEditor reports back to the editor's fields
const editorField = (field: string | undefined, kind: SelectionKind) => {
  if (field === undefined) return "form";
  if (kind === "opening") {
    if (field === "id") return "openingId";
    if (field === "width") return "openingWidth";
    if (field === "height") return "openingHeight";
    return field;
  }
  if (kind === "door" || kind === "slidingDoor") return field === "thickness" ? "door.thickness" : field;
  if (kind === "post" && field === "colour") return "postColour";
  if (kind === "post" && (field === "depth" || field === "setback")) return `post.${field}`;
  const sashBevel = bevelFields.find((bevel) => sashBevelFieldNames[bevel] === field);
  if (sashBevel) return `sashBevel.${sashBevel}`;
  if (settingById.has(`sash.${field}`)) return `sash.${field}`;
  if (settingById.has(`glazingBar.${field}`)) return `glazingBar.${field}`;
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
  const errors = validateOpeningDraft(selection, draft);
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
    report(
      editPlan.updateOpening(opening, {
        // Spaces around an ID are almost certainly a mistake, so drop them
        id: has("openingId") ? value("openingId").trim() : undefined,
        shape: shape === "rectangle" || shape === "halfCircleArch" ? shape : undefined,
        width: number("openingWidth") ?? undefined,
        distanceAlongWall: number("distanceAlongWall") ?? undefined,
        height: number("openingHeight"),
        distanceFromFloor: number("distanceFromFloor"),
      }),
    );
    return errors;
  }

  const applicable = applicableSettings(selection, draft).filter((setting) => has(setting.id));
  const multiple = selection.items.length > 1;
  for (const item of selection.items) {
    const prefix = multiple ? `Item ${opening.contents.indexOf(item) + 1}: ` : "";
    let ok = true;
    if (item.type === "Window") {
      const sash: Partial<Record<SashField, number | null>> = {};
      const sashBevels: Partial<Record<BevelField, number | null>> = {};
      const glazingBars: Partial<Record<GlazingBarField, number | null>> = {};
      for (const setting of applicable) {
        const number = settingValue(value(setting.id));
        const { storage } = setting;
        if (storage.kind === "sash") sash[storage.field] = number;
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
          liteColumns: parseCount(draft.liteColumns),
          liteRows: parseCount(draft.liteRows),
        }),
        prefix,
      );
    } else if (item.type === "StandardDoor" || item.type === "SlidingDoor") {
      const thickness = has("door.thickness") ? settingValue(value("door.thickness")) : undefined;
      if (item.type === "StandardDoor") {
        const hingeSide = draft.hingeSide;
        const swingDirection = draft.swingDirection;
        ok = report(
          editPlan.updateDoor(item, {
            hingeSide: hingeSide === "left" || hingeSide === "right" ? hingeSide : undefined,
            swingDirection: swingDirection === "in" || swingDirection === "out" ? swingDirection : undefined,
            thickness,
            openAngle: has("openAngle") ? optionalNumber(value("openAngle")) : undefined,
          }),
          prefix,
        );
      } else {
        ok = report(editPlan.updateSlidingDoor(item, { thickness }), prefix);
      }
    } else if (item.type === "Post") {
      const number = (field: string) => (has(field) ? settingValue(value(field)) : undefined);
      ok = report(
        editPlan.updatePost(item, {
          colour: has("postColour") ? value("postColour") || null : undefined,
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
