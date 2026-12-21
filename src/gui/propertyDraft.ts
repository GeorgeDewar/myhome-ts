import { defaultsFieldById, resolveDefaultField } from "../model/defaultsFields";
import { DEFAULT_FENCE_WIDTH_MM } from "../model/Fence";
import type { SettingSource } from "../model/openingSettings";
import type { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
import type { RoofEdgeType } from "../model/json/Document";
import type { SelectionTarget } from "./selection";

/** The targets edited in the property window; openings and their items have the opening editor. */
export type PropertyTarget = Extract<
  SelectionTarget,
  { kind: "building" | "room" | "roomLabel" | "wall" | "fence" | "roof" }
>;

/** A roof edge's settings in the property window; blank pitch and overhang inherit. */
export type RoofEdgeValues = { type: RoofEdgeType; pitch: string; overhang: string };

type PropertyValues = {
  id?: string;
  name?: string;
  labelText?: string;
  fontSize?: string;
  rotation?: string;
  virtual?: boolean;
  attic?: boolean;
  outdoor?: boolean;
  width?: string;
  /** A wall's stud centres in millimetres, or blank to inherit. */
  studCentreSpacing?: string;
  /** A wall's rows of blocking, or blank to inherit. */
  blockingRows?: string;
  height?: string;
  heightAboveGround?: string;
  /** A fence's colour id, or blank to inherit. */
  colour?: string;
  startX?: string;
  startY?: string;
  endX?: string;
  endY?: string;
  /** A roof's pitch in degrees, or blank to inherit. */
  pitch?: string;
  /** A roof's overhang in millimetres, or blank to inherit. */
  overhang?: string;
  /** A roof's eaves height in millimetres, or blank for the level above's floor. */
  eavesHeight?: string;
  edges?: RoofEdgeValues[];
};

export type PropertyDraft = { target: PropertyTarget; values: PropertyValues; initialValues: PropertyValues };

export type DistanceField =
  "width" | "studCentreSpacing" | "height" | "heightAboveGround" | "startX" | "startY" | "endX" | "endY";
export type PropertyErrors = Partial<
  Record<
    | DistanceField
    | "id"
    | "name"
    | "fontSize"
    | "rotation"
    | "colour"
    | "blockingRows"
    | "pitch"
    | "overhang"
    | "eavesHeight"
    | "form",
    string
  >
>;

/** The framing settings a wall can override, with their defaults fields. */
export type WallFramingField = "studCentreSpacing" | "blockingRows";

/** A framing setting a wall has when it doesn't set its own, and where that comes from. */
export const inheritedWallSetting = (
  target: Extract<PropertyTarget, { kind: "wall" }>,
  field: WallFramingField,
): { value: number; source: SettingSource } => {
  const level = target.item.level;
  const resolved = resolveDefaultField(
    defaultsFieldById.get(`wall.${target.item.type}.${field}`)!,
    level?.defaultsScopes() ?? [],
    level?.defaultsScopeNames() ?? [],
    level?.defaultsOwners() ?? [],
    () => undefined,
  );
  return { value: Number(resolved.value), source: resolved.source };
};

/** The width a wall or fence has when it doesn't set its own, and where that comes from. */
export const inheritedWidth = (
  target: Extract<PropertyTarget, { kind: "wall" | "fence" }>,
): { value: number; source: SettingSource } => {
  if (target.kind === "fence") return { value: DEFAULT_FENCE_WIDTH_MM, source: { kind: "builtIn" } };
  const level = target.item.level;
  const resolved = resolveDefaultField(
    defaultsFieldById.get(`wall.${target.item.type}.width`)!,
    level?.defaultsScopes() ?? [],
    level?.defaultsScopeNames() ?? [],
    level?.defaultsOwners() ?? [],
    () => undefined,
  );
  return { value: Number(resolved.value), source: resolved.source };
};

/** The colour a fence takes when it doesn't set its own, and where that comes from. */
export const inheritedFenceColour = (plan: Plan): { value: string; source: SettingSource } => {
  const resolved = resolveDefaultField(
    defaultsFieldById.get("fence.colour")!,
    plan.defaultsScopes(),
    plan.defaultsScopeNames(),
    plan.defaultsOwners(),
    () => undefined,
  );
  return { value: String(resolved.value), source: resolved.source };
};

export const createPropertyDraft = (target: PropertyTarget): PropertyDraft => {
  let values: PropertyValues;
  switch (target.kind) {
    case "building":
      values = {
        name: target.item.name,
        // Blank is on the ground
        heightAboveGround:
          target.item.heightAboveGround === undefined ? "" : String(target.item.heightAboveGround.toJson()),
      };
      break;
    case "roof":
      values = {
        name: target.item.name,
        pitch: target.item.explicitPitch === undefined ? "" : String(target.item.explicitPitch),
        overhang: target.item.explicitOverhang === undefined ? "" : String(target.item.explicitOverhang.toJson()),
        eavesHeight: target.item.eavesHeight === undefined ? "" : String(target.item.eavesHeight.toJson()),
        edges: target.item.edges.map((edge) => ({
          type: edge.type,
          pitch: edge.explicitPitch === undefined ? "" : String(edge.explicitPitch),
          overhang: edge.explicitOverhang === undefined ? "" : String(edge.explicitOverhang.toJson()),
        })),
      };
      break;
    case "room":
      values = { name: target.item.name, outdoor: target.item.outdoor ?? false, attic: target.item.attic ?? false };
      break;
    case "roomLabel":
      values = {
        labelText: target.item.label?.text ?? "",
        fontSize: target.item.label?.fontSize?.toString() ?? "",
        rotation: target.item.label?.rotation?.toString() ?? "",
      };
      break;
    case "wall":
    case "fence":
      values = {
        id: target.item.id,
        // Blank inherits the width
        width: target.item.explicitWidth === undefined ? "" : String(target.item.explicitWidth.toJson()),
        ...(target.kind === "fence"
          ? {
              height: target.item.height === undefined ? "" : String(target.item.height.toJson()),
              colour: target.item.explicitColour ?? "",
            }
          : {
              virtual: target.item.virtual ?? false,
              attic: target.item.attic ?? false,
              // Blank inherits these too
              studCentreSpacing:
                target.item.explicitStudCentreSpacing === undefined
                  ? ""
                  : String(target.item.explicitStudCentreSpacing.toJson()),
              blockingRows:
                target.item.explicitBlockingRows === undefined ? "" : String(target.item.explicitBlockingRows),
            }),
        startX: String(target.item.from.x.toPositionJson()),
        startY: String(target.item.from.y.toPositionJson()),
        endX: String(target.item.to.x.toPositionJson()),
        endY: String(target.item.to.y.toPositionJson()),
      };
      break;
  }
  return { target, values, initialValues: values };
};

export const applyPropertyDraft = (draft: PropertyDraft, editPlan: PlanEditor): PropertyErrors => {
  const { target, values, initialValues } = draft;
  const errors: PropertyErrors = {};
  const parseDistance = (field: DistanceField) => {
    const text = values[field] ?? initialValues[field] ?? "";
    const value = Number(text);
    if (text.trim() === "" || !Number.isFinite(value) || !Number.isFinite(value / 1000)) {
      errors[field] = "Enter a finite number of millimetres.";
      return undefined;
    }
    return value;
  };
  const optionalDistance = (field: "width" | "studCentreSpacing" | "height" | "heightAboveGround") => {
    if (values[field] === undefined || values[field] === initialValues[field]) return undefined;
    return values[field].trim() === "" ? null : parseDistance(field);
  };
  const point = (xField: "startX" | "endX", yField: "startY" | "endY"): [number, number] | undefined => {
    if (
      (values[xField] === undefined || values[xField] === initialValues[xField]) &&
      (values[yField] === undefined || values[yField] === initialValues[yField])
    )
      return undefined;
    const x = parseDistance(xField);
    const y = parseDistance(yField);
    return x === undefined || y === undefined ? undefined : [x, y];
  };
  // Spaces around an ID are almost certainly a mistake, so drop them
  const id = values.id !== undefined && values.id !== initialValues.id ? values.id.trim() : undefined;
  const report = (
    result: { ok: true } | { ok: false; error: string; field?: Exclude<keyof PropertyErrors, "form"> },
  ) => {
    if (result.ok) return;
    errors[result.field ?? "form"] = result.error;
  };

  switch (target.kind) {
    case "building":
      // Spaces around a name are almost certainly a mistake too
      {
        const heightAboveGround = optionalDistance("heightAboveGround");
        if (Object.keys(errors).length > 0) break;
        report(
          editPlan.updateBuilding(target.item, {
            name: values.name !== initialValues.name ? values.name?.trim() : undefined,
            heightAboveGround,
          }),
        );
      }
      break;
    case "roof": {
      // Blank clears a value; a number that won't parse is left for the editor to refuse
      const optional = (text: string | undefined, initial: string | undefined) =>
        text === undefined || text === initial ? undefined : text.trim() === "" ? null : Number(text);
      report(
        editPlan.updateRoof(target.item, {
          name: values.name !== initialValues.name ? values.name?.trim() : undefined,
          pitch: optional(values.pitch, initialValues.pitch),
          overhang: optional(values.overhang, initialValues.overhang),
          eavesHeight: optional(values.eavesHeight, initialValues.eavesHeight),
        }),
      );
      if (Object.keys(errors).length > 0) break;
      target.item.edges.forEach((edge, index) => {
        const value = values.edges?.[index];
        const initial = initialValues.edges?.[index];
        if (!value || !initial || errors.form) return;
        const result = editPlan.updateRoof(
          target.item,
          {
            type: value.type !== initial.type ? value.type : undefined,
            pitch: optional(value.pitch, initial.pitch),
            overhang: optional(value.overhang, initial.overhang),
          },
          edge,
        );
        if (!result.ok) errors.form = `Edge on ${edge.wall.id}: ${result.error}`;
      });
      break;
    }
    case "room":
      report(
        editPlan.updateRoom(target.item, {
          name: values.name !== initialValues.name ? values.name : undefined,
          outdoor: values.outdoor !== initialValues.outdoor ? values.outdoor : undefined,
          attic: values.attic !== initialValues.attic ? values.attic : undefined,
        }),
      );
      break;
    case "roomLabel": {
      const fontSizeText = values.fontSize ?? initialValues.fontSize ?? "";
      const rotationText = values.rotation ?? initialValues.rotation ?? "";
      const fontSize = fontSizeText.trim() === "" ? null : Number(fontSizeText);
      const rotation = rotationText.trim() === "" ? null : Number(rotationText);
      if (fontSize !== null && (!Number.isInteger(fontSize) || fontSize <= 0)) {
        errors.fontSize = "Enter a positive integer number of millimetres.";
      }
      if (rotation !== null && !Number.isFinite(rotation)) errors.rotation = "Enter a finite angle.";
      if (Object.keys(errors).length > 0) break;
      report(
        editPlan.updateRoom(target.item, {
          label: {
            text:
              values.labelText !== undefined && values.labelText !== initialValues.labelText
                ? values.labelText === ""
                  ? null
                  : values.labelText
                : undefined,
            fontSize: fontSizeText !== initialValues.fontSize ? fontSize : undefined,
            rotation: rotationText !== initialValues.rotation ? rotation : undefined,
          },
        }),
      );
      break;
    }
    case "wall": {
      const width = optionalDistance("width");
      const studCentreSpacing = optionalDistance("studCentreSpacing");
      let blockingRows: number | null | undefined;
      if (values.blockingRows !== undefined && values.blockingRows !== initialValues.blockingRows) {
        const text = values.blockingRows.trim();
        blockingRows = text === "" ? null : Number(text);
        if (blockingRows !== null && !(Number.isInteger(blockingRows) && blockingRows >= 0)) {
          errors.blockingRows = "Enter a whole number from 0.";
        }
      }
      const start = point("startX", "startY");
      const end = point("endX", "endY");
      const virtual = values.virtual !== initialValues.virtual ? values.virtual : undefined;
      const attic = values.attic !== initialValues.attic ? values.attic : undefined;
      if (
        Object.keys(errors).length === 0 &&
        (width !== undefined ||
          studCentreSpacing !== undefined ||
          blockingRows !== undefined ||
          start !== undefined ||
          end !== undefined ||
          virtual !== undefined ||
          attic !== undefined ||
          id !== undefined)
      ) {
        report(
          editPlan.updateWall(target.item, { id, width, studCentreSpacing, blockingRows, start, end, virtual, attic }),
        );
      }
      break;
    }
    case "fence": {
      const width = optionalDistance("width");
      const height = optionalDistance("height");
      const start = point("startX", "startY");
      const end = point("endX", "endY");
      const colour = values.colour === initialValues.colour ? undefined : values.colour || null;
      if (Object.keys(errors).length === 0)
        report(editPlan.updateFence(target.item, { id, width, height, start, end, colour }));
      break;
    }
  }
  return errors;
};
