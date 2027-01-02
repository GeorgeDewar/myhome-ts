import { defaultsFieldById, resolveDefaultField } from "../model/defaultsFields";
import { DEFAULT_FENCE_WIDTH_MM } from "../model/Fence";
import type { SettingSource } from "../model/openingSettings";
import type { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
import type { CeilingLightMount, GlazedMaterial, JsonFramePart, RoofEdgeType, WallType } from "../model/json/Document";
import { BUILT_IN_MEMBER_WIDTH_MM } from "../model/glazedFrame";
import { itemPhrase } from "../model/itemNames";
import { CeilingLight, type FixedLight } from "../model/Light";
import type { WallFace } from "../model/Wall";
import type { SelectionTarget } from "./selection";

/** The targets edited in the property window; openings and their items have the opening editor. */
export type PropertyTarget = Extract<
  SelectionTarget,
  { kind: "building" | "level" | "room" | "roomLabel" | "wall" | "fence" | "roof" | "roofEdge" | "light" }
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
  /** A wall's type. */
  wallType?: WallType;
  /** A glazed wall's frame material, or blank to inherit. */
  material?: "" | GlazedMaterial;
  /** A glazed wall's frame member width in millimetres, or blank to inherit. */
  memberWidth?: string;
  /** What a glazed wall's frame holds; an empty part is plain glass. */
  frame?: JsonFramePart;
  height?: string;
  heightAboveGround?: string;
  /** A level's total height in millimetres, or blank to work it out. */
  totalHeight?: string;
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
  /** A ceiling light's mounting, and for a pendant its drop in millimetres, or blank for the default. */
  mount?: CeilingLightMount;
  drop?: string;
  /** A light's lumens and colour temperature in kelvin, or blank to inherit. */
  lumens?: string;
  colourTemperature?: string;
  /** A ceiling light's position, in millimetres. */
  positionX?: string;
  positionY?: string;
  /** A wall light's face, and its position along the wall and height, in millimetres, the height blank for default. */
  face?: WallFace;
  distanceAlongWall?: string;
  distanceFromFloor?: string;
};

export type PropertyDraft = { target: PropertyTarget; values: PropertyValues; initialValues: PropertyValues };

export type DistanceField =
  | "width"
  | "studCentreSpacing"
  | "height"
  | "heightAboveGround"
  | "totalHeight"
  | "startX"
  | "startY"
  | "endX"
  | "endY"
  | "drop"
  | "positionX"
  | "positionY"
  | "distanceAlongWall"
  | "distanceFromFloor"
  | "memberWidth";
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
    | "lumens"
    | "colourTemperature"
    | "form",
    string
  >
>;

/** The framing settings a wall can override, with their defaults fields. */
export type WallFramingField = "studCentreSpacing" | "blockingRows" | "memberWidth";

/**
 * A framing setting a wall has when it doesn't set its own, and where that comes from, for the type and frame material
 * being edited.
 */
export const inheritedWallSetting = (
  target: Extract<PropertyTarget, { kind: "wall" }>,
  field: WallFramingField,
  type: WallType = target.item.type,
  material: GlazedMaterial = target.item.material,
): { value: number; source: SettingSource } => {
  const level = target.item.level;
  const resolved = resolveDefaultField(
    defaultsFieldById.get(`wall.${type}.${field}`)!,
    level?.defaultsScopes() ?? [],
    level?.defaultsScopeNames() ?? [],
    level?.defaultsOwners() ?? [],
    () => undefined,
  );
  // A glazed frame's built-in member width is its material's
  if (field === "memberWidth" && resolved.source.kind === "builtIn")
    return { value: BUILT_IN_MEMBER_WIDTH_MM[material], source: resolved.source };
  return { value: Number(resolved.value), source: resolved.source };
};

/** The frame material a glazed wall has when it doesn't set its own, and where that comes from. */
export const inheritedMaterial = (
  target: Extract<PropertyTarget, { kind: "wall" }>,
): { value: GlazedMaterial; source: SettingSource } => {
  const level = target.item.level;
  const resolved = resolveDefaultField(
    defaultsFieldById.get("wall.glazed.material")!,
    level?.defaultsScopes() ?? [],
    level?.defaultsScopeNames() ?? [],
    level?.defaultsOwners() ?? [],
    () => undefined,
  );
  return {
    value: resolved.source.kind === "builtIn" ? "aluminium" : (resolved.value as GlazedMaterial),
    source: resolved.source,
  };
};

/** The width a wall or fence has when it doesn't set its own, and where that comes from, for a wall of `type`. */
export const inheritedWidth = (
  target: Extract<PropertyTarget, { kind: "wall" | "fence" }>,
  type: WallType = target.kind === "wall" ? target.item.type : "timberFramed",
): { value: number; source: SettingSource } => {
  if (target.kind === "fence") return { value: DEFAULT_FENCE_WIDTH_MM, source: { kind: "builtIn" } };
  const level = target.item.level;
  const resolved = resolveDefaultField(
    defaultsFieldById.get(`wall.${type}.width`)!,
    level?.defaultsScopes() ?? [],
    level?.defaultsScopeNames() ?? [],
    level?.defaultsOwners() ?? [],
    () => undefined,
  );
  return { value: Number(resolved.value), source: resolved.source };
};

/** A light's lumens or colour temperature when it doesn't set its own, and where that comes from. */
export const inheritedLightSetting = (
  light: FixedLight,
  field: "lumens" | "colourTemperature",
): { value: number; source: SettingSource } => {
  const room = light.room;
  const level = light instanceof CeilingLight ? light.level : light.wall?.level;
  const owner = room ?? level;
  const resolved = resolveDefaultField(
    defaultsFieldById.get(`light.${field}`)!,
    owner?.defaultsScopes() ?? [],
    owner?.defaultsScopeNames() ?? [],
    owner?.defaultsOwners() ?? [],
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
        id: target.item.id,
        name: target.item.name,
        // Blank is on the ground
        heightAboveGround:
          target.item.heightAboveGround === undefined ? "" : String(target.item.heightAboveGround.toJson()),
      };
      break;
    case "level":
      values = {
        id: target.item.id,
        name: target.item.name,
        totalHeight: target.item.totalHeight === undefined ? "" : String(target.item.totalHeight.toJson()),
      };
      break;
    case "roof":
      values = {
        id: target.item.id,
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
      values = {
        id: target.item.id,
        name: target.item.name,
        outdoor: target.item.outdoor ?? false,
        attic: target.item.attic ?? false,
      };
      break;
    case "roofEdge":
      // It follows its roof, so there is nothing of its own to edit
      values = {};
      break;
    case "roomLabel":
      values = {
        labelText: target.item.label?.text ?? "",
        fontSize: target.item.label?.fontSize?.toString() ?? "",
        rotation: target.item.label?.rotation?.toString() ?? "",
      };
      break;
    case "light": {
      const light = target.item;
      const shared = {
        id: light.id,
        name: light.name ?? "",
        lumens: light.explicitLumens === undefined ? "" : String(light.explicitLumens),
        colourTemperature: light.explicitColourTemperature === undefined ? "" : String(light.explicitColourTemperature),
      };
      values =
        light instanceof CeilingLight
          ? {
              ...shared,
              mount: light.mount,
              drop: light.explicitDrop === undefined ? "" : String(light.explicitDrop.toJson()),
              positionX: String(light.position.x.toPositionJson()),
              positionY: String(light.position.y.toPositionJson()),
            }
          : {
              ...shared,
              face: light.face,
              distanceAlongWall: String(light.distanceAlongWall.toPositionJson()),
              distanceFromFloor:
                light.explicitDistanceFromFloor === undefined
                  ? ""
                  : String(light.explicitDistanceFromFloor.toPositionJson()),
            };
      break;
    }
    case "wall":
    case "fence":
      values = {
        id: target.item.id,
        name: target.item.name ?? "",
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
              wallType: target.item.type,
              material: target.item.explicitMaterial ?? "",
              memberWidth:
                target.item.explicitMemberWidth === undefined ? "" : String(target.item.explicitMemberWidth.toJson()),
              frame: target.item.frame?.toJson() ?? {},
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

/** Whether the draft's frame differs from the wall's. */
const frameChanged = ({ values, initialValues }: PropertyDraft) =>
  JSON.stringify(values.frame ?? {}) !== JSON.stringify(initialValues.frame ?? {});

/** The fields edited since the draft was started, which closing the window would lose. */
export const changedValues = ({ values, initialValues }: PropertyDraft) =>
  (Object.keys(values) as (keyof PropertyValues)[]).filter(
    (field) => JSON.stringify(values[field]) !== JSON.stringify(initialValues[field]),
  );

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
  const optionalDistance = (
    field:
      "width" | "studCentreSpacing" | "height" | "heightAboveGround" | "drop" | "distanceFromFloor" | "memberWidth",
  ) => {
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
  // Spaces around an ID or a name are almost certainly a mistake, so drop them
  const id = values.id !== undefined && values.id !== initialValues.id ? values.id.trim() : undefined;
  const name = values.name !== undefined && values.name !== initialValues.name ? values.name.trim() : undefined;
  const report = (
    result: { ok: true } | { ok: false; error: string; field?: Exclude<keyof PropertyErrors, "form"> },
  ) => {
    if (result.ok) return;
    errors[result.field ?? "form"] = result.error;
  };

  switch (target.kind) {
    case "building":
      {
        const heightAboveGround = optionalDistance("heightAboveGround");
        if (Object.keys(errors).length > 0) break;
        report(editPlan.updateBuilding(target.item, { id, name, heightAboveGround }));
      }
      break;
    case "level": {
      const text = values.totalHeight ?? "";
      const totalHeight =
        text === (initialValues.totalHeight ?? "") ? undefined : text.trim() === "" ? null : Number(text);
      report(editPlan.updateLevel(target.item, { id, name, totalHeight }));
      break;
    }
    case "roof": {
      // Blank clears a value; a number that won't parse is left for the editor to refuse
      const optional = (text: string | undefined, initial: string | undefined) =>
        text === undefined || text === initial ? undefined : text.trim() === "" ? null : Number(text);
      report(
        editPlan.updateRoof(target.item, {
          id,
          name,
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
        if (!result.ok) errors.form = `Edge on ${itemPhrase(edge.wall)}: ${result.error}`;
      });
      break;
    }
    case "room":
      report(
        editPlan.updateRoom(target.item, {
          id,
          name,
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
      const type = values.wallType !== initialValues.wallType ? values.wallType : undefined;
      const material =
        values.material !== undefined && values.material !== initialValues.material
          ? values.material === ""
            ? null
            : values.material
          : undefined;
      const memberWidth = optionalDistance("memberWidth");
      // Only a glazed wall has a frame, and one with nothing in it is plain glass
      const frame =
        values.wallType === "glazed" && frameChanged(draft)
          ? values.frame && (values.frame.rows || values.frame.columns || values.frame.item)
            ? values.frame
            : null
          : undefined;
      if (
        Object.keys(errors).length === 0 &&
        (type !== undefined ||
          material !== undefined ||
          memberWidth !== undefined ||
          frame !== undefined ||
          width !== undefined ||
          studCentreSpacing !== undefined ||
          blockingRows !== undefined ||
          start !== undefined ||
          end !== undefined ||
          virtual !== undefined ||
          attic !== undefined ||
          name !== undefined ||
          id !== undefined)
      ) {
        report(
          editPlan.updateWall(target.item, {
            id,
            name,
            width,
            studCentreSpacing,
            blockingRows,
            start,
            end,
            virtual,
            attic,
            type,
            material,
            memberWidth,
            frame,
          }),
        );
      }
      break;
    }
    case "light": {
      const changed = (field: keyof PropertyValues) =>
        values[field] !== undefined && values[field] !== initialValues[field];
      const optionalNumber = (field: "lumens" | "colourTemperature") => {
        if (!changed(field)) return undefined;
        const text = (values[field] ?? "").trim();
        if (text === "") return null;
        const value = Number(text);
        if (!Number.isFinite(value)) errors[field] = "Enter a number, or leave it blank to inherit.";
        return value;
      };
      const whole = (field: "positionX" | "positionY" | "distanceAlongWall") =>
        changed(field) ? parseDistance(field) : undefined;
      const lumens = optionalNumber("lumens");
      const colourTemperature = optionalNumber("colourTemperature");
      const drop = optionalDistance("drop");
      const distanceFromFloor = optionalDistance("distanceFromFloor");
      const distanceAlongWall = whole("distanceAlongWall");
      const x = whole("positionX");
      const y = whole("positionY");
      const position: [number, number] | undefined =
        x === undefined && y === undefined
          ? undefined
          : [x ?? Number(initialValues.positionX), y ?? Number(initialValues.positionY)];
      if (Object.keys(errors).length > 0) break;
      report(
        editPlan.updateLight(target.item, {
          id,
          name,
          lumens,
          colourTemperature,
          drop,
          distanceFromFloor,
          distanceAlongWall,
          position,
          mount: changed("mount") ? values.mount : undefined,
          face: changed("face") ? values.face : undefined,
        }),
      );
      break;
    }
    case "fence": {
      const width = optionalDistance("width");
      const height = optionalDistance("height");
      const start = point("startX", "startY");
      const end = point("endX", "endY");
      const colour = values.colour === initialValues.colour ? undefined : values.colour || null;
      if (Object.keys(errors).length === 0)
        report(editPlan.updateFence(target.item, { id, name, width, height, start, end, colour }));
      break;
    }
  }
  return errors;
};
