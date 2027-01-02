import { suggestionNames } from "./suggestions";
import { idError, idForName, idWithoutName, type Identified, type IdType } from "./ids";
import { itemPhrase, type NameableItem } from "./itemNames";
import { knownColourIds } from "./builtInColours";
import { Distance, isValidPositiveDistance, isValidPositionInMillimetres } from "./geom/Distance";
import { Point2D } from "./geom/Point2D";
import { mergeRoomWalls } from "./geom/mergeRoomWalls";
import { roofGeometry } from "./geom/roofGeometry";
import { polygonsOverlap, roomPolygon } from "./geom/roomPolygon";
import { renameColourReferences } from "./colourReferences";
import { removeMaterialReferences } from "./materials";
import type { DefaultsOwner } from "./defaults";
import { isRoomOwner } from "./defaultsFields";
import { defaultsProblems } from "./json/validatePlan";
import { applyLevelsMove } from "./geom/levelsMove";
import {
  applyLineChanges,
  lineChangesError,
  planLineMove,
  type LineChange,
  type LineItem,
  type LineMove,
  type LineMoveOptions,
} from "./geom/lineMove";
import { Fence } from "./Fence";
import { CeilingLight, COLOUR_TEMPERATURE_RANGE, WallLight, type FixedLight } from "./Light";
import type {
  CeilingLightMount,
  GlazedMaterial,
  JsonFloorCoveringBoundary,
  JsonFramePart,
  MeasurementMethod,
  WallType,
} from "./json/Document";
import { FramePart } from "./glazedFrame";
import type {
  DoorGlazingType,
  DoorPart,
  JsonColour,
  JsonMaterial,
  JsonDefaults,
  JsonGeoreference,
  JsonOpeningLining,
  JsonOpeningLiningSide,
  JsonPosition,
  JsonRoomLabel,
  JsonSuggestion,
  RoofEdgeType,
  LiningSide,
} from "./json/Document";
import { Building } from "./Building";
import { Level } from "./Level";
import {
  DEFAULT_OPENING_HEIGHT_METRES,
  Opening,
  Post,
  SlidingDoor,
  StandardDoor,
  Window,
  bevelFields,
  doorGlazingFields,
  doorParts,
  glazingBarFields,
  positiveSashFields,
  sashBevelFieldNames,
  sashFields,
  type BevelField,
  type DoorGlazingField,
  type GlazingBarField,
  type SashBevelFieldName,
  type OpeningItem,
  type SashField,
} from "./Opening";
import { fitMeasurement, fitWalls } from "./geom/crossChecks";
import { startCorner, type FitChoice, type StartCorner } from "./geom/measurements";
import { applyOpeningFigures, type EnteredFigure, type FigureKind, type FiguresFit } from "./geom/openingFigures";
import { applyOpeningChanges, fitOpeningMeasurement, type OpeningFitChoice } from "./geom/openingMeasurements";
import {
  defaultTolerance,
  isFloor,
  isOpeningSide,
  isWallSpan,
  Measurement,
  MeasurementRecord,
  OpeningMeasurement,
  wallOfEnd,
  type AnySpan,
  type MeasuredSpan,
  type PlanMeasurement,
} from "./Measurement";
import { applyOpeningMove, openingMoveError, type OpeningMove } from "./geom/openingMove";
import { placeOpeningOnWall } from "./geom/openingPlacement";
import {
  defaultItemRectangle,
  itemGeometry,
  itemRectangle,
  openingSize,
  type ItemGeometry,
  type ItemRectangle,
} from "./geom/openingArrangement";
import type { Plan } from "./Plan";
import { Roof, RoofEdge, withSoffitHeight } from "./Roof";
import { RoofEdgeWall } from "./RoofEdgeWall";
import { Room } from "./Room";
import { Wall, type WallFace } from "./Wall";
import { isWindowType, windowTypes } from "./windowTypes";
import {
  buildingName,
  change,
  defaultsOwnerName,
  defaultsOwnerShortName,
  describeEdit,
  inOpening,
  listNames,
  type Change,
  fenceName,
  levelName,
  onLevel,
  openingItemName,
  roofName,
  openingName,
  roomName,
  wallName,
  lightName,
  measurementName,
  type Rename,
} from "./changeDescriptions";

type WallUpdate = {
  id?: string;
  /** Blank or null for none. */
  name?: string | null;
  /** The framing width in millimetres, or null to inherit it from the defaults. */
  width?: number | null;
  /** The distance between stud centres in millimetres, or null to inherit it from the defaults. */
  studCentreSpacing?: number | null;
  /** The number of rows of blocking, or null to inherit it from the defaults. */
  blockingRows?: number | null;
  start?: JsonPosition;
  end?: JsonPosition;
  virtual?: boolean;
  attic?: boolean;
  /**
   * The wall's type. Changing it drops the settings the other type doesn't have: a timber-framed wall's framing
   * settings and openings, or a glazed wall's frame.
   */
  type?: WallType;
  /** A glazed wall's frame material, or null to inherit it from the defaults. */
  material?: GlazedMaterial | null;
  /** A glazed wall's frame member width in millimetres, or null to inherit it from the defaults. */
  memberWidth?: number | null;
  /** What a glazed wall's frame holds, or null for plain glass. */
  frame?: JsonFramePart | null;
};
/** For `updateRoof`: null clears a value, so it is inherited; `type` is for an edge alone. */
type RoofUpdate = {
  id?: string;
  name?: string;
  type?: RoofEdgeType;
  pitch?: number | null;
  overhang?: number | null;
  /** Millimetres above the level's floor; for the roof alone. */
  eavesHeight?: number | null;
  /** Of the eaves soffit's underside above the level's floor, in millimetres, set in the roof's own defaults. */
  soffitHeight?: number;
};

type RoomUpdate = {
  id?: string;
  name?: string;
  outdoor?: boolean;
  attic?: boolean;
  label?: { [K in keyof JsonRoomLabel]?: JsonRoomLabel[K] | null };
};
/** Changes to an opening's lining, for all sides and each side; null removes a value so that it is inherited. */
export type OpeningLiningUpdate = Partial<
  Record<LiningSide | "all", Partial<Record<keyof JsonOpeningLiningSide, number | string | null>>>
>;
type OpeningUpdate = {
  id?: string;
  /** Blank or null for none. */
  name?: string | null;
  shape?: NonNullable<Opening["shape"]>;
  width?: number;
  distanceAlongWall?: number;
  height?: number | null;
  distanceFromFloor?: number | null;
  lining?: OpeningLiningUpdate;
  /** The trim colour on each face; null removes it. */
  trim?: Partial<Record<WallFace, string | null>>;
  /** Where the floor covering changes; null returns the position to automatic, or the setback to none. */
  floorBoundary?: { position?: JsonFloorCoveringBoundary["position"] | null; setback?: number | null };
};
type DoorUpdate = {
  hingeSide?: StandardDoor["hingeSide"];
  swingDirection?: StandardDoor["swingDirection"];
  /** Null clears the door's own thickness, so that it takes the defaults. */
  thickness?: number | null;
  /** Null clears the door's own open angle. */
  openAngle?: number | null;
  /** The colour of the whole door; null clears it, so that each face takes the defaults for its side. */
  colour?: string | null;
  /** The colours of the door's faces and edges; null clears one, so that it takes the door's colour. */
  partColours?: Partial<Record<DoorPart, string | null>>;
  glazing?: DoorGlazingUpdate;
};
/** Changes to a door's glass and what frames it; null clears a value, so that it takes the defaults. */
export type DoorGlazingUpdate = {
  type?: DoorGlazingType | null;
  /** The widths of the stiles and rails, and the glass's inset, in millimetres. */
  dimensions?: Partial<Record<DoorGlazingField, number | null>>;
  /** Bevels along the edges of the door around the glass, in millimetres. */
  bevels?: Partial<Record<BevelField, number | null>>;
  liteColumns?: number;
  liteRows?: number;
  /** Height of the middle rail's underside above the bottom of the door, in millimetres; null removes the rail. */
  midRailHeight?: number | null;
  /** Width of the middle rail in millimetres, which only a door with one keeps. */
  midRailWidth?: number | null;
  glazingBars?: Partial<Record<GlazingBarField, number | null>>;
  glazingBarColour?: string | null;
};
type DoorGlazingErrorField =
  | "glazing.type"
  | `glazing.${DoorGlazingField | BevelField}`
  | `glazingBars.${GlazingBarField | "colour"}`
  | "liteColumns"
  | "liteRows"
  | "midRailHeight"
  | "midRailWidth";
type SlidingDoorUpdate = Pick<DoorUpdate, "thickness" | "colour" | "partColours" | "glazing">;

const doorPartNames: Record<DoorPart, string> = {
  faceA: "face A colour",
  faceB: "face B colour",
  edges: "edge colour",
};
type PostUpdate = { colour?: string | null; depth?: number | null; setback?: number | null };
type WindowUpdate = {
  windowType?: Window["windowType"];
  sash?: Partial<Record<SashField, number | null>>;
  /** Bevels along the sash's inner edges, in millimetres. */
  sashBevels?: Partial<Record<BevelField, number | null>>;
  liteColumns?: number;
  liteRows?: number;
  glazingBars?: Partial<Record<GlazingBarField, number | null>>;
  sashColour?: string | null;
  glazingBarColour?: string | null;
};
/** What a new room or roof is called; without an id, it gets one made from its name. */
export type NewIdentity = { name: string; id?: string };
type AddNamedResult<T> = AddResult<T> | { ok: false; error: string; field: "name" | "id" };

/** What was measured, as entered; null clears a value. */
export type MeasurementUpdate = {
  /** Whole millimetres. */
  distance?: number;
  method?: MeasurementMethod | null;
  /** Millimetres either way, or null for the method's. */
  tolerance?: number | null;
  /** Year-month-day. */
  date?: string | null;
  note?: string | null;
  surfaces?: { from: MeasuredSpan["from"]["surface"]; to: MeasuredSpan["to"]["surface"] };
};
export type MeasurementField = "distance" | "tolerance";
export type LightUpdate = {
  id?: string;
  /** Blank or null for none. */
  name?: string | null;
  lumens?: number | null;
  colourTemperature?: number | null;
  position?: JsonPosition;
  mount?: CeilingLightMount;
  drop?: number | null;
  face?: WallFace;
  distanceAlongWall?: number;
  distanceFromFloor?: number | null;
};
export type LightUpdateField =
  "id" | "lumens" | "colourTemperature" | "drop" | "distanceAlongWall" | "distanceFromFloor";
export type EditResult<Field extends string = never> = { ok: true } | { ok: false; error: string; field?: Field };
type AddResult<T> = { ok: true; item: T } | { ok: false; error: string };

// Whether a stored distance already matches an update in millimetres, where null means unset
const sameDistance = (current: Distance | undefined, update: number | null) =>
  update === null ? current === undefined : current?.metres === update / 1000;

// Distances with an update in millimetres applied, where null removes one; undefined when none are left
const updatedDistances = <F extends string>(
  current: Partial<Record<F, Distance>> | undefined,
  update: Partial<Record<F, number | null>> | undefined,
) => {
  const next: Partial<Record<F, Distance>> = { ...current };
  let changed = false;
  for (const [field, value] of Object.entries(update ?? {}) as [F, number | null | undefined][]) {
    if (value === undefined || sameDistance(next[field], value)) continue;
    if (value === null) delete next[field];
    else next[field] = Distance.fromJson(value);
    changed = true;
  }
  return { distances: Object.keys(next).length > 0 ? next : undefined, changed };
};

const BEVEL_ERROR = "Bevel dimensions must be zero or a positive, finite number of millimetres.";

const COLOUR_ERROR = "Choose one of the colours.";

const positiveDistanceError = (value: number, label: string) => {
  if (!Number.isFinite(value) || value <= 0) return `${label} must be a positive, finite number of millimetres.`;
  if (!isValidPositiveDistance(value)) return `${label} is too small to save.`;
};

const openingItemGeometryError = (opening: Opening, geometry: ItemGeometry): EditResult<keyof ItemRectangle> => {
  const effective = { ...defaultItemRectangle(opening) };
  for (const field of ["x", "y"] as const) {
    const value = geometry[field];
    if (value === undefined) continue;
    if (!isValidPositionInMillimetres(value) || value < 0) {
      return { ok: false, field, error: "Enter a non-negative integer number of millimetres." };
    }
    effective[field] = value;
  }
  for (const field of ["width", "height"] as const) {
    const value = geometry[field];
    if (value === undefined) continue;
    const error = positiveDistanceError(value, `Item ${field}`);
    if (error) return { ok: false, field, error };
    effective[field] = value;
  }
  const size = openingSize(opening);
  if (effective.x + effective.width > size.width || effective.y + effective.height > size.height) {
    return { ok: false, error: "The item must fit within the opening." };
  }
  return { ok: true };
};

const lineError = (start: JsonPosition, end: JsonPosition) => {
  if (![...start, ...end].every(isValidPositionInMillimetres)) {
    return "Positions must be accurately representable integer millimetres.";
  }
  const length = Math.hypot((end[0] - start[0]) / 1000, (end[1] - start[1]) / 1000);
  if (!Number.isFinite(length) || length === 0) return "Start and end must define a finite, non-zero line.";
};

const nameError = (name: string) => {
  if (name.trim() === "") return "Enter a name.";
  if (name !== name.trim()) return "A name can't start or end with a space.";
};

/** Whether a wall can bound a room on a level: one of its walls, or an edge of a roof below it. */
const canBound = (wall: Wall, level: Level) =>
  wall instanceof RoofEdgeWall
    ? wall.exists && wall.roof.building === level.building && wall.roof.level.number < level.number
    : level.walls.includes(wall);

/** A building's rooms bounded by edges its roofs no longer have. */
const roomsWithoutEdges = (building: Building) =>
  building.levels.flatMap((level) =>
    level.rooms.filter((room) => room.walls.some((wall) => wall instanceof RoofEdgeWall && !wall.exists)),
  );

/** Removes the rooms bounded by edges of roofs that have gone, and gives their names. */
const removeRoomsWithoutEdges = (building: Building): string[] =>
  roomsWithoutEdges(building).map((room) => {
    const level = room.level!;
    level.rooms = level.rooms.filter((other) => other !== room);
    room.level = undefined;
    return room.name;
  });

export class PlanEditor {
  constructor(
    private plan: Plan,
    /** Called after each change, with a description of it, such as "Move wall1". */
    private onChange: (change: Change) => void,
  ) {}

  saveColour(colour: JsonColour, existing?: JsonColour): EditResult<"name" | "id" | "value"> {
    if (existing && !this.plan.colours.includes(existing))
      return { ok: false, error: "This colour is no longer in the plan." };
    if (!colour.name.trim()) return { ok: false, field: "name", error: "Enter a colour name." };
    if (!colour.id.trim()) return { ok: false, field: "id", error: "Enter a colour ID." };
    if (!/^[0-9a-fA-F]{6}$/.test(colour.value)) {
      return { ok: false, field: "value", error: "Enter 6 hex digits (e.g. 2E5E4E)." };
    }
    if (this.plan.colours.some((item) => item !== existing && item.id === colour.id)) {
      return { ok: false, field: "id", error: "A colour with this ID already exists." };
    }
    if (existing) {
      if (
        existing.id === colour.id &&
        existing.name === colour.name &&
        existing.value === colour.value &&
        existing.description === colour.description
      )
        return { ok: true };
      const description =
        existing.name !== colour.name && existing.value === colour.value
          ? change(`Rename ${existing.name} to ${colour.name}`, `Rename colour ${existing.name} to ${colour.name}`)
          : change(`Edit ${colour.name}`, `Edit colour ${colour.name}`);
      if (existing.id !== colour.id) renameColourReferences(this.plan, existing.id, colour.id);
      Object.assign(existing, { id: colour.id, name: colour.name, value: colour.value });
      if (colour.description === undefined) delete existing.description;
      else existing.description = colour.description;
      this.onChange(description);
    } else {
      this.plan.colours.push({ ...colour });
      this.onChange(change(`Add colour: ${colour.name}`));
    }
    return { ok: true };
  }

  deleteColour(colour: JsonColour): EditResult {
    if (!this.plan.colours.includes(colour)) return { ok: false, error: "This colour is no longer in the plan." };
    this.plan.colours = this.plan.colours.filter((item) => item !== colour);
    this.onChange(change(`Delete ${colour.name}`, `Delete colour ${colour.name}`));
    return { ok: true };
  }

  /** Adds a material, or changes an existing one. Its texture, if new, must be held already, to be saved with it. */
  saveMaterial(material: JsonMaterial, existing?: JsonMaterial): EditResult<"name" | "width" | "height"> {
    if (existing && !this.plan.materials.includes(existing))
      return { ok: false, error: "This material is no longer in the plan." };
    const name = material.name.trim();
    if (!name) return { ok: false, field: "name", error: "Enter a name for the material." };
    for (const field of ["width", "height"] as const) {
      if (!Number.isFinite(material.texture[field]) || material.texture[field] <= 0) {
        return { ok: false, field, error: "Enter a positive number of millimetres." };
      }
    }
    if (this.plan.materials.some((item) => item !== existing && item.id === material.id)) {
      return { ok: false, error: "A material with this ID already exists." };
    }
    const next = structuredClone({ ...material, name });
    if (!existing) {
      this.plan.materials.push(next);
      this.onChange(change(`Add material: ${name}`));
      return { ok: true };
    }
    if (JSON.stringify(next) === JSON.stringify(existing)) return { ok: true };
    const renamed =
      existing.name !== name && JSON.stringify({ ...next, name: "" }) === JSON.stringify({ ...existing, name: "" });
    const description = renamed
      ? change(`Rename ${existing.name} to ${name}`, `Rename material ${existing.name} to ${name}`)
      : change(`Edit ${name}`, `Edit material ${name}`);
    this.plan.materials = this.plan.materials.map((item) => (item === existing ? next : item));
    this.onChange(description);
    return { ok: true };
  }

  /** Removes a material. Whatever uses it takes the look it would inherit instead. */
  deleteMaterial(material: JsonMaterial): EditResult {
    if (!this.plan.materials.includes(material)) return { ok: false, error: "This material is no longer in the plan." };
    removeMaterialReferences(this.plan, material);
    this.plan.materials = this.plan.materials.filter((item) => item !== material);
    this.onChange(change(`Delete ${material.name}`, `Delete material ${material.name}`));
    return { ok: true };
  }

  /** Replaces the defaults held by the plan, a building, a level, a room or a roof; undefined removes them. */
  updateDefaults(owner: DefaultsOwner, defaults: JsonDefaults | undefined): EditResult {
    const owned =
      owner === this.plan ||
      this.plan.buildings.includes(owner as Building) ||
      this.levels.includes(owner as Level) ||
      this.levels.some((level) => level.rooms.includes(owner as Room)) ||
      this.plan.buildings.some((building) => building.roofs.includes(owner as Roof));
    if (!owned) return { ok: false, error: "These defaults are no longer in the plan." };
    if (defaults !== undefined) {
      const known = {
        colours: knownColourIds(this.plan.colours),
        materials: new Map(this.plan.materials.map(({ id, type }) => [id, type])),
      };
      const scope =
        owner === this.plan ? "plan" : isRoomOwner(owner) ? "room" : owner instanceof Roof ? "roof" : "other";
      const problems = defaultsProblems(defaults, scope, known);
      if (problems.length > 0) return { ok: false, error: problems.join(" ") };
    }
    const next = defaults === undefined ? undefined : structuredClone(defaults);
    if (JSON.stringify(next) === JSON.stringify(owner.defaults)) return { ok: true };
    const verb = next === undefined ? "Remove" : owner.defaults === undefined ? "Set" : "Edit";
    // Refuse defaults that would leave a ceiling that doesn't fit, unless it already didn't
    const before = new Set(this.plan.structureProblems());
    const previous = owner.defaults;
    owner.defaults = next;
    const added = this.plan.structureProblems().filter((problem) => !before.has(problem));
    if (added.length > 0) {
      owner.defaults = previous;
      return { ok: false, error: added.join(" ") };
    }
    // A room's or a roof's are its own settings, edited in its properties
    this.onChange(
      isRoomOwner(owner) || owner instanceof Roof
        ? change(
            `Edit ${defaultsOwnerShortName(owner, this.plan)}`,
            `Edit the settings of ${defaultsOwnerName(owner, this.plan)}`,
          )
        : change(
            `${verb} defaults for ${defaultsOwnerShortName(owner, this.plan)}`,
            `${verb} defaults for ${defaultsOwnerName(owner, this.plan)}`,
          ),
    );
    return { ok: true };
  }

  updateGeoreference(reference: JsonGeoreference): EditResult {
    if (
      !Number.isFinite(reference.latitude) ||
      Math.abs(reference.latitude) > 85.05112878 ||
      !Number.isFinite(reference.longitude) ||
      Math.abs(reference.longitude) > 180 ||
      !Number.isFinite(reference.bearing) ||
      reference.bearing < 0 ||
      reference.bearing >= 360
    ) {
      return { ok: false, error: "Enter a valid latitude, longitude and bearing." };
    }
    if (JSON.stringify(this.plan.georeference) !== JSON.stringify(reference)) {
      this.plan.georeference = { ...reference };
      this.onChange(change("Set map location", "Set the plan's location on the map"));
    }
    return { ok: true };
  }

  /** Stops something being suggested for this plan. */
  skipSuggestion(id: JsonSuggestion): EditResult {
    if (this.plan.skippedSuggestions.includes(id)) return { ok: true };
    this.plan.skippedSuggestions.push(id);
    // Named in the summary too, as changes with the same one in quick succession are undone together
    this.onChange(change(`Skip: ${suggestionNames[id]}`, `Skip suggestion: ${suggestionNames[id]}`));
    return { ok: true };
  }

  /** Why a new item can't have an id, or undefined if it can. */
  newIdError(type: IdType, id: string) {
    return idError(this.plan, type, id);
  }

  /** The id a new item gets from its name. */
  idForName(type: IdType, name: string) {
    return idForName(this.plan, type, name);
  }

  /** Changes the id of a door, window or post in an opening, or of a measurement. */
  updateId(item: OpeningItem | PlanMeasurement, id: string): EditResult<"id"> {
    if (!this.contains(item)) return { ok: false, error: "This item is no longer in the plan." };
    const error = idError(this.plan, item instanceof MeasurementRecord ? "measurement" : "item", id, item);
    if (error) return { ok: false, field: "id", error };
    if (id === item.id) return { ok: true };
    const field = `ID (was ${item.id})`;
    item.id = id;
    this.onChange(
      item instanceof MeasurementRecord
        ? change("Edit measurement", `Edit ${measurementName(item)}: ${field}`)
        : this.#itemEdit(item, [field]),
    );
    return { ok: true };
  }

  /** Why an item can't take a new id, if one is given. */
  #idUpdateError(type: IdType, item: Identified, id: string | undefined) {
    const error = id === undefined ? undefined : idError(this.plan, type, id, item);
    return error === undefined ? undefined : ({ ok: false, field: "id", error } as const);
  }

  /** Sets an item's id if one is given that differs, returning how a description lists it. References follow it. */
  #setId(item: Identified, id: string | undefined): string[] {
    if (id === undefined || id === item.id) return [];
    const field = `ID (was ${item.id})`;
    item.id = id;
    return [field];
  }

  /** Sets the name of an item that needn't have one, blank or null for none, returning the change for a description. */
  #setName(item: NameableItem, name: string | null | undefined, suffix = ""): Rename | undefined {
    if (name === undefined) return undefined;
    const next = name?.trim() || undefined;
    if (next === item.name) return undefined;
    const from = itemPhrase(item);
    item.name = next;
    return { from, to: itemPhrase(item), suffix };
  }

  private get levels() {
    return this.plan.buildings.flatMap((building) => building.levels);
  }

  private ownsOpening(opening: Opening) {
    return this.levels.some((level) => level.walls.some((wall) => wall.openings.includes(opening)));
  }

  /** An edit of an item in an opening, summarised as an edit of the opening. */
  #itemEdit(item: OpeningItem, fields: readonly string[]) {
    const opening = this.openingOf(item);
    return inOpening(opening, `Edit ${openingItemName(item, opening)}: ${fields.join(", ")}`);
  }

  /** The opening holding an item. */
  private openingOf(item: OpeningItem) {
    return this.levels
      .flatMap((level) => level.walls)
      .flatMap((wall) => wall.openings)
      .find((candidate) => candidate.contents.includes(item));
  }

  private ownsOpeningItem(item: OpeningItem) {
    return this.levels.some((level) =>
      level.walls.some((wall) => wall.openings.some((opening) => opening.contents.includes(item))),
    );
  }

  contains(item: Building | Level | Room | Wall | Opening | OpeningItem | Fence | Roof | FixedLight | PlanMeasurement) {
    if (item instanceof MeasurementRecord) return this.plan.measurements.includes(item);
    if (item instanceof CeilingLight || item instanceof WallLight) return this.ownsLight(item);
    if (item instanceof Level) return this.levels.includes(item);
    if (item instanceof RoofEdgeWall) return item.exists;
    if (this.plan.fences.some((fence) => fence === item)) return true;
    if (this.plan.buildings.some((building) => building.roofs.some((roof) => roof === item))) return true;
    if (this.plan.buildings.some((building) => building === item)) return true;
    return this.levels.some(
      (level) =>
        level.rooms.some((room) => room === item) ||
        level.walls.some(
          (wall) =>
            wall === item ||
            wall.openings.some((opening) => opening === item || opening.contents.some((content) => content === item)),
        ),
    );
  }

  /** Adds a building with a single level, numbered 0. */
  addBuilding(
    name: string,
    levelName: string,
  ): AddResult<Building> | { ok: false; error: string; field: "name" | "levelName" } {
    const error = nameError(name);
    if (error) return { ok: false, field: "name", error };
    if (levelName.trim() === "") return { ok: false, field: "levelName", error: "Enter a name." };
    const building = new Building(name, this.plan, this.idForName("building", name));
    const level = new Level(0, levelName, undefined, this.idForName("level", levelName));
    level.building = building;
    building.levels.push(level);
    this.plan.buildings.push(building);
    this.onChange(change(`Add building: ${building.name}`));
    return { ok: true, item: building };
  }

  /** Renames a building, or sets its height above the ground in millimetres, where null means on the ground. */
  updateBuilding(
    building: Building,
    update: { id?: string; name?: string; heightAboveGround?: number | null },
  ): EditResult<"id" | "name" | "heightAboveGround"> {
    if (!this.plan.buildings.includes(building)) return { ok: false, error: "This building is no longer in the plan." };
    const rename = update.name !== undefined && update.name !== building.name ? update.name : undefined;
    const height =
      update.heightAboveGround !== undefined && !sameDistance(building.heightAboveGround, update.heightAboveGround)
        ? update.heightAboveGround
        : undefined;
    if (rename !== undefined) {
      const error = nameError(rename);
      if (error) return { ok: false, field: "name", error };
    }
    const idProblem = this.#idUpdateError("building", building, update.id);
    if (idProblem) return idProblem;
    if (height !== undefined && height !== null && !(Number.isFinite(height) && height >= 0)) {
      return { ok: false, field: "heightAboveGround", error: "Enter a number of millimetres, zero or more." };
    }
    const from = building.name;
    const fields = this.#setId(building, update.id);
    if (rename === undefined && height === undefined && fields.length === 0) return { ok: true };
    if (rename !== undefined) building.name = rename;
    if (height !== undefined) building.heightAboveGround = height ? Distance.fromJson(height) : undefined;
    if (height !== undefined) fields.push("height above ground");
    this.onChange(
      describeEdit(
        "building",
        building.name,
        buildingName(building),
        fields,
        rename === undefined ? undefined : { from, to: rename },
      ),
    );
    return { ok: true };
  }

  /** Adds an empty level above a building's top level, numbered one more than it. */
  addLevel(building: Building, name: string): AddResult<Level> | { ok: false; error: string; field: "name" } {
    if (!this.plan.buildings.includes(building)) return { ok: false, error: "This building is no longer in the plan." };
    const error = nameError(name);
    if (error) return { ok: false, field: "name", error };
    const top = Math.max(...building.levels.map((level) => level.number));
    const level = new Level(top + 1, name, undefined, this.idForName("level", name));
    level.building = building;
    building.levels.push(level);
    this.onChange(change(`Add ${name}`, `Add level ${levelName(level)}`));
    return { ok: true, item: level };
  }

  /** Renames a level or sets its total height, in millimetres; null clears the height, to work it out. */
  updateLevel(
    level: Level,
    update: { id?: string; name?: string; totalHeight?: number | null },
  ): EditResult<"id" | "name" | "totalHeight"> {
    if (!this.levels.includes(level)) return { ok: false, error: "This level is no longer in the plan." };
    const rename = update.name !== undefined && update.name !== level.name ? update.name : undefined;
    const height =
      update.totalHeight !== undefined && !sameDistance(level.totalHeight, update.totalHeight)
        ? update.totalHeight
        : undefined;
    if (rename !== undefined) {
      const error = nameError(rename);
      if (error) return { ok: false, field: "name", error };
    }
    const idProblem = this.#idUpdateError("level", level, update.id);
    if (idProblem) return idProblem;
    if (height !== undefined && height !== null) {
      const error = positiveDistanceError(height, "Total height");
      if (error) return { ok: false, field: "totalHeight", error };
    }
    // Refuse a height that would leave a ceiling that doesn't fit, unless it already didn't
    const before = new Set(this.plan.structureProblems());
    const previous = level.totalHeight;
    if (height !== undefined) level.totalHeight = height === null ? undefined : Distance.fromJson(height);
    const added = this.plan.structureProblems().filter((problem) => !before.has(problem));
    if (added.length > 0) {
      level.totalHeight = previous;
      return { ok: false, field: "totalHeight", error: added.join(" ") };
    }
    const fields = this.#setId(level, update.id);
    if (height !== undefined) fields.push("total height");
    if (rename === undefined && fields.length === 0) return { ok: true };
    const from = levelName(level);
    if (rename !== undefined) level.name = rename;
    this.onChange(
      describeEdit(
        "level",
        level.name,
        levelName(level),
        fields,
        rename === undefined ? undefined : { from, to: rename },
      ),
    );
    return { ok: true };
  }

  /**
   * Why a level can't be deleted, or undefined if it can: only a building's top level, with nothing on it. A roof sits on
   * its level's walls, so an empty level has no roofs.
   */
  levelDeleteError(level: Level): string | undefined {
    const building = level.building;
    if (!building || !this.levels.includes(level)) return "This level is no longer in the plan.";
    if (building.levels.length === 1) return "A building needs at least one level.";
    if (building.levels.some((other) => other.number > level.number)) return "Only the top level can be deleted.";
    if (level.walls.length || level.rooms.length || level.ceilingLights.length) {
      return "Only an empty level can be deleted. Delete its walls, rooms and lights first.";
    }
  }

  /** Deletes a building's top level, which must have nothing on it. */
  deleteLevel(level: Level): EditResult {
    const error = this.levelDeleteError(level);
    if (error) return { ok: false, error };
    const name = levelName(level);
    const building = level.building!;
    building.levels = building.levels.filter((other) => other !== level);
    this.onChange(change(`Delete ${level.name}`, `Delete level ${name}`));
    return { ok: true };
  }

  /** Moves a building, with all its levels, by an offset in millimetres. */
  moveBuilding(building: Building, delta: JsonPosition): EditResult {
    if (!this.plan.buildings.includes(building)) return { ok: false, error: "This building is no longer in the plan." };
    return this.moveLevels(building.levels, delta, "building", building.name, buildingName(building));
  }

  /** Moves a level, with all its walls and rooms, by an offset in millimetres. Other levels stay where they are. */
  moveLevel(level: Level, delta: JsonPosition): EditResult {
    if (!this.levels.includes(level)) return { ok: false, error: "This level is no longer in the plan." };
    return this.moveLevels([level], delta, "level", level.name, levelName(level));
  }

  private moveLevels(
    levels: readonly Level[],
    delta: JsonPosition,
    kind: "building" | "level",
    shortName: string,
    name: string,
  ): EditResult {
    if (!delta.every(Number.isInteger)) return { ok: false, error: `A ${kind} can only move by whole millimetres.` };
    if (delta[0] === 0 && delta[1] === 0) return { ok: true };
    const restore = applyLevelsMove(levels, delta);
    const positions = levels.flatMap((level) => [
      ...level.walls.flatMap((wall) => [...wall.from.toJson(), ...wall.to.toJson()]),
      ...level.rooms.flatMap((room) => room.label?.position ?? []),
      ...level.ceilingLights.flatMap((light) => [light.position.x.metres * 1000, light.position.y.metres * 1000]),
    ]);
    if (!positions.every(isValidPositionInMillimetres)) {
      restore();
      return { ok: false, error: `The ${kind} would move too far to store its positions accurately.` };
    }
    this.onChange(change(`Move ${shortName}`, `Move ${name}`));
    return { ok: true };
  }

  addWall(level: Level, start: JsonPosition, end: JsonPosition): AddResult<Wall> {
    if (!this.levels.includes(level)) return { ok: false, error: "This level is no longer in the plan." };
    const error = lineError(start, end);
    if (error) return { ok: false, error };
    const wall = new Wall(idWithoutName(this.plan, "wall"), Point2D.fromJson(start), Point2D.fromJson(end));
    wall.level = level;
    level.walls.push(wall);
    this.onChange(change("Add wall", `Add ${wallName(wall)}`));
    return { ok: true, item: wall };
  }

  addFence(start: JsonPosition, end: JsonPosition): AddResult<Fence> {
    const error = lineError(start, end);
    if (error) return { ok: false, error };
    const fence = new Fence(idWithoutName(this.plan, "fence"), Point2D.fromJson(start), Point2D.fromJson(end));
    fence.plan = this.plan;
    this.plan.fences.push(fence);
    this.onChange(change("Add fence"));
    return { ok: true, item: fence };
  }

  addOpening(
    wall: Wall,
    width: number,
    distanceAlongWall: number,
    height?: number,
    distanceFromFloor?: number,
  ): AddResult<Opening> {
    if (!this.levels.some((level) => level.walls.includes(wall))) {
      return { ok: false, error: "This wall is no longer in the plan." };
    }
    const error =
      positiveDistanceError(width, "Opening width") ??
      (height === undefined ? undefined : positiveDistanceError(height, "Opening height"));
    if (error) return { ok: false, error };
    if (
      !isValidPositionInMillimetres(distanceAlongWall) ||
      (distanceFromFloor !== undefined && !isValidPositionInMillimetres(distanceFromFloor))
    ) {
      return { ok: false, error: "Positions must be accurately representable integer millimetres." };
    }
    const opening = new Opening(
      idWithoutName(this.plan, "opening"),
      Distance.fromJson(width),
      Distance.fromJson(distanceAlongWall),
      height === undefined ? undefined : Distance.fromJson(height),
      distanceFromFloor === undefined ? undefined : Distance.fromJson(distanceFromFloor),
    );
    opening.wall = wall;
    wall.openings.push(opening);
    this.onChange(change("Add opening", `Add opening to ${wallName(wall)}`));
    return { ok: true, item: opening };
  }

  // Height and distance from floor are left unset so that their defaults apply.
  addOpeningAt(wall: Wall, distanceAlongWall: number): AddResult<Opening> {
    const placement = placeOpeningOnWall(wall, distanceAlongWall);
    if (!placement) return { ok: false, error: "There is no room for an opening there." };
    return this.addOpening(wall, placement.width, placement.distanceAlongWall);
  }

  /** Moves an opening along its wall or changes its width, fitting its doors, windows and posts to it. */
  moveOpening(opening: Opening, move: OpeningMove): EditResult {
    const { wall } = opening;
    if (!wall || !this.ownsOpening(opening)) return { ok: false, error: "This opening is no longer in the plan." };
    const error = positiveDistanceError(move.width, "Opening width");
    if (error) return { ok: false, error };
    if (!isValidPositionInMillimetres(move.distanceAlongWall)) {
      return { ok: false, error: "Openings are placed in whole millimetres along a wall." };
    }
    const resized = move.width !== opening.width.toJson();
    if (!resized && move.distanceAlongWall === opening.distanceAlongWall.toJson()) return { ok: true };
    const problem = openingMoveError(wall, opening, move);
    if (problem) return { ok: false, error: problem };
    const verb = resized ? "Resize" : "Move";
    // Named before it moves, as its name can depend on where it is
    const summary = change(`${verb} ${itemPhrase(opening)}`, `${verb} ${openingName(opening)}`);
    applyOpeningMove(opening, move);
    this.onChange(summary);
    return { ok: true };
  }

  addOpeningItem(opening: Opening, type: OpeningItem["type"], geometry?: ItemRectangle): AddResult<OpeningItem> {
    if (!this.ownsOpening(opening)) return { ok: false, error: "This opening is no longer in the plan." };
    if (geometry) {
      const result = openingItemGeometryError(opening, geometry);
      if (!result.ok) return result;
    }
    let item: OpeningItem;
    switch (type) {
      case "StandardDoor":
        item = new StandardDoor("left", "in");
        break;
      case "SlidingDoor":
        item = new SlidingDoor();
        break;
      case "Window":
        item = new Window("awning");
        break;
      case "Post":
        item = new Post();
        break;
      default:
        return { ok: false, error: "Select a valid opening item type." };
    }
    if (geometry) {
      const defaults = itemRectangle(opening, item);
      for (const field of ["x", "y", "width", "height"] as const) {
        if (geometry[field] !== defaults[field]) item[field] = Distance.fromJson(geometry[field]);
      }
    } else {
      const rightEdge = opening.contents.reduce((right, existing) => {
        const rectangle = itemRectangle(opening, existing);
        return Math.max(right, rectangle.x + rectangle.width);
      }, 0);
      const x = Math.ceil(rightEdge);
      const openingWidth = openingSize(opening).width;
      const width = openingWidth - x;
      if (
        x > 0 &&
        isValidPositionInMillimetres(x) &&
        isValidPositiveDistance(width) &&
        x + Distance.fromJson(width).toJson() <= openingWidth
      ) {
        item.x = Distance.fromJson(x);
        item.width = Distance.fromJson(width);
      }
    }
    opening.contents.push(item);
    this.onChange(inOpening(opening, `Add ${openingItemName(item, opening)}`));
    return { ok: true, item };
  }

  // Undefined fields are cleared so that the item fills the opening in that dimension.
  updateOpeningItemGeometry(
    opening: Opening,
    item: OpeningItem,
    geometry: ItemGeometry,
  ): EditResult<keyof ItemRectangle> {
    if (!this.ownsOpening(opening) || !opening.contents.includes(item)) {
      return { ok: false, error: "This opening item is no longer in the plan." };
    }
    const result = openingItemGeometryError(opening, geometry);
    if (!result.ok) return result;
    const current = itemGeometry(item);
    const fields = new Set<string>();
    for (const field of ["x", "y", "width", "height"] as const) {
      const value = geometry[field];
      if (value === current[field]) continue;
      item[field] = value === undefined ? undefined : Distance.fromJson(value);
      fields.add(field === "x" || field === "y" ? "position" : "size");
    }
    if (fields.size > 0) {
      this.onChange(inOpening(opening, `Edit ${openingItemName(item, opening)}: ${[...fields].join(", ")}`));
    }
    return { ok: true };
  }

  private ownsLight(light: FixedLight) {
    return light instanceof CeilingLight
      ? this.levels.some((level) => level.ceilingLights.includes(light))
      : this.levels.some((level) => level.walls.some((wall) => wall.lights.includes(light)));
  }

  /** Adds a light to the ceiling of a level, at a position in millimetres, with its other values left to defaults. */
  addCeilingLight(level: Level, position: JsonPosition, mount: CeilingLightMount = "surface"): AddResult<CeilingLight> {
    if (!this.levels.includes(level)) return { ok: false, error: "This level is no longer in the plan." };
    if (!position.every(isValidPositionInMillimetres)) {
      return { ok: false, error: "Positions must be accurately representable integer millimetres." };
    }
    const light = new CeilingLight(idWithoutName(this.plan, "light"), Point2D.fromJson(position), mount);
    light.level = level;
    level.ceilingLights.push(light);
    this.onChange(change("Add light", `Add ${lightName(light)}`));
    return { ok: true, item: light };
  }

  /** Adds a light to a face of a wall, at a distance along it in millimetres, at the default height. */
  addWallLight(wall: Wall, face: WallFace, distanceAlongWall: number): AddResult<WallLight> {
    if (!this.levels.some((level) => level.walls.includes(wall))) {
      return { ok: false, error: "This wall is no longer in the plan." };
    }
    if (!isValidPositionInMillimetres(distanceAlongWall)) {
      return { ok: false, error: "Positions must be accurately representable integer millimetres." };
    }
    const light = new WallLight(idWithoutName(this.plan, "light"), face, Distance.fromJson(distanceAlongWall));
    light.wall = wall;
    wall.lights.push(light);
    this.onChange(change("Add light", `Add ${lightName(light)}`));
    return { ok: true, item: light };
  }

  deleteLight(light: FixedLight): EditResult {
    if (!this.ownsLight(light)) return { ok: false, error: "This light is no longer in the plan." };
    const phrase = itemPhrase(light);
    const name = lightName(light);
    if (light instanceof CeilingLight) {
      if (light.level) light.level.ceilingLights = light.level.ceilingLights.filter((other) => other !== light);
    } else if (light.wall) light.wall.lights = light.wall.lights.filter((other) => other !== light);
    this.onChange(change(`Delete ${phrase}`, `Delete ${name}`));
    return { ok: true };
  }

  /**
   * Edits a light. Numbers are millimetres, lumens or kelvin; null takes the default. A ceiling light takes `position`,
   * `mount` and `drop`, and a wall light `face`, `distanceAlongWall` and `distanceFromFloor`.
   */
  updateLight(light: FixedLight, update: LightUpdate): EditResult<LightUpdateField> {
    if (!this.ownsLight(light)) return { ok: false, error: "This light is no longer in the plan." };
    const idProblem = this.#idUpdateError("light", light, update.id);
    if (idProblem) return idProblem;
    if (
      update.lumens !== undefined &&
      update.lumens !== null &&
      !(Number.isFinite(update.lumens) && update.lumens > 0)
    ) {
      return { ok: false, field: "lumens", error: "Brightness must be a positive number of lumens." };
    }
    const { min, max } = COLOUR_TEMPERATURE_RANGE;
    const temperature = update.colourTemperature;
    if (
      temperature !== undefined &&
      temperature !== null &&
      !(Number.isFinite(temperature) && temperature >= min && temperature <= max)
    ) {
      return { ok: false, field: "colourTemperature", error: `Colour temperature must be from ${min} to ${max} K.` };
    }
    if (update.drop !== undefined && update.drop !== null) {
      const error = positiveDistanceError(update.drop, "Drop");
      if (error) return { ok: false, field: "drop", error };
    }
    for (const field of ["distanceAlongWall", "distanceFromFloor"] as const) {
      const value = update[field];
      if (value !== undefined && value !== null && !isValidPositionInMillimetres(value)) {
        return { ok: false, field, error: "Enter a whole number of millimetres." };
      }
    }
    if (update.position !== undefined && !update.position.every(isValidPositionInMillimetres)) {
      return { ok: false, error: "Positions must be accurately representable integer millimetres." };
    }

    const fields = new Set<string>(this.#setId(light, update.id));
    const rename = this.#setName(light, update.name);
    if (update.lumens !== undefined && light.explicitLumens !== (update.lumens ?? undefined)) {
      light.explicitLumens = update.lumens ?? undefined;
      fields.add("brightness");
    }
    if (temperature !== undefined && light.explicitColourTemperature !== (temperature ?? undefined)) {
      light.explicitColourTemperature = temperature ?? undefined;
      fields.add("colour temperature");
    }
    if (light instanceof CeilingLight) {
      if (update.position !== undefined && !light.position.equals(Point2D.fromJson(update.position))) {
        light.position = Point2D.fromJson(update.position);
        fields.add("position");
      }
      if (update.mount !== undefined && light.mount !== update.mount) {
        light.mount = update.mount;
        fields.add("mount");
      }
      if (update.drop !== undefined && !sameDistance(light.explicitDrop, update.drop)) {
        light.explicitDrop = update.drop === null ? undefined : Distance.fromJson(update.drop);
        fields.add("drop");
      }
    } else {
      if (update.face !== undefined && light.face !== update.face) {
        light.face = update.face;
        fields.add("face");
      }
      if (
        update.distanceAlongWall !== undefined &&
        update.distanceAlongWall !== null &&
        !sameDistance(light.distanceAlongWall, update.distanceAlongWall)
      ) {
        light.distanceAlongWall = Distance.fromJson(update.distanceAlongWall);
        fields.add("position");
      }
      if (
        update.distanceFromFloor !== undefined &&
        !sameDistance(light.explicitDistanceFromFloor, update.distanceFromFloor)
      ) {
        light.explicitDistanceFromFloor =
          update.distanceFromFloor === null ? undefined : Distance.fromJson(update.distanceFromFloor);
        fields.add("height");
      }
    }
    if (rename || fields.size > 0)
      this.onChange(describeEdit("light", itemPhrase(light), lightName(light), [...fields], rename));
    return { ok: true };
  }

  deleteFence(fence: Fence): EditResult {
    if (!this.plan.fences.includes(fence)) return { ok: false, error: "This fence is no longer in the plan." };
    const phrase = itemPhrase(fence);
    const name = fenceName(fence);
    this.plan.fences = this.plan.fences.filter((candidate) => candidate !== fence);
    this.onChange(change(`Delete ${phrase}`, `Delete ${name}`));
    return { ok: true };
  }

  updateFence(
    fence: Fence,
    update: {
      id?: string;
      /** Blank or null for none. */
      name?: string | null;
      width?: number | null;
      height?: number | null;
      start?: JsonPosition;
      end?: JsonPosition;
      /** A colour id, or null to take the plan's default. */
      colour?: string | null;
    },
  ): EditResult<"id" | "width" | "height" | "colour"> {
    if (!this.plan.fences.includes(fence)) return { ok: false, error: "This fence is no longer in the plan." };
    if (typeof update.colour === "string" && !knownColourIds(this.plan.colours).has(update.colour)) {
      return { ok: false, field: "colour", error: COLOUR_ERROR };
    }
    const idProblem = this.#idUpdateError("fence", fence, update.id);
    if (idProblem) return idProblem;
    for (const [field, label, value] of [
      ["width", "Fence width", update.width],
      ["height", "Fence height", update.height],
    ] as const) {
      if (value !== undefined && value !== null) {
        const error = positiveDistanceError(value, label);
        if (error) return { ok: false, field, error };
      }
    }
    if (update.start !== undefined || update.end !== undefined) {
      const error = lineError(update.start ?? fence.from.toJson(), update.end ?? fence.to.toJson());
      if (error) return { ok: false, error };
    }
    const fields = new Set<string>(this.#setId(fence, update.id));
    const rename = this.#setName(fence, update.name);
    if (
      update.width !== undefined &&
      fence.explicitWidth?.metres !== (update.width === null ? undefined : update.width / 1000)
    ) {
      fence.explicitWidth = update.width === null ? undefined : Distance.fromJson(update.width);
      fields.add("width");
    }
    if (
      update.height !== undefined &&
      fence.height?.metres !== (update.height === null ? undefined : update.height / 1000)
    ) {
      fence.height = update.height === null ? undefined : Distance.fromJson(update.height);
      fields.add("height");
    }
    if (update.colour !== undefined && fence.explicitColour !== (update.colour ?? undefined)) {
      fence.explicitColour = update.colour ?? undefined;
      fields.add("colour");
    }
    if (update.start !== undefined && !fence.from.equals(Point2D.fromJson(update.start))) {
      fence.from = Point2D.fromJson(update.start);
      fields.add("position");
    }
    if (update.end !== undefined && !fence.to.equals(Point2D.fromJson(update.end))) {
      fence.to = Point2D.fromJson(update.end);
      fields.add("position");
    }
    if (rename || fields.size > 0)
      this.onChange(describeEdit("fence", itemPhrase(fence), fenceName(fence), [...fields], rename));
    return { ok: true };
  }

  /** The lines a wall or fence can be joined to: the walls on its level, or the fences. */
  private lineCandidates(item: LineItem): readonly LineItem[] | undefined {
    if (item instanceof Fence) return this.plan.fences.includes(item) ? this.plan.fences : undefined;
    return this.levels.find((level) => level.walls.includes(item))?.walls;
  }

  /** The changes a move would make, with an error if it can't be made. */
  previewLineMove(
    move: LineMove,
    options: LineMoveOptions = {},
  ): { ok: true; changes: LineChange[] } | { ok: false; error: string; changes: LineChange[] } {
    const candidates = this.lineCandidates(move.item);
    if (!candidates) return { ok: false, error: "This wall or fence is no longer in the plan.", changes: [] };
    const changes = planLineMove(candidates, move, options);
    const positions = changes.flatMap((change) => [...change.start, ...change.end]);
    if (!positions.every(isValidPositionInMillimetres)) {
      return { ok: false, error: "Positions must be accurately representable integer millimetres.", changes };
    }
    const level = move.item instanceof Fence ? undefined : this.levels.find((l) => l.walls.includes(move.item as Wall));
    const error = lineChangesError(changes, level?.rooms ?? []);
    return error ? { ok: false, error, changes } : { ok: true, changes };
  }

  /**
   * Moves an end of a wall or fence, or the whole of it, along with the ends of others joined to it and the openings
   * of the walls whose starts move.
   */
  moveLine(move: LineMove, options: LineMoveOptions = {}): EditResult {
    const preview = this.previewLineMove(move, options);
    if (!preview.ok) return { ok: false, error: preview.error };
    const changes = preview.changes.filter(
      (change) =>
        change.openings.length > 0 ||
        !change.item.from.equals(Point2D.fromJson(change.start)) ||
        !change.item.to.equals(Point2D.fromJson(change.end)),
    );
    if (changes.length === 0) return { ok: true };
    applyLineChanges(changes);
    const name = move.item instanceof Fence ? fenceName(move.item) : wallName(move.item);
    this.onChange(
      change(`Move ${itemPhrase(move.item)}`, move.kind === "end" ? `Move the ${move.end} of ${name}` : `Move ${name}`),
    );
    return { ok: true };
  }

  /**
   * Records a measurement on a level and, with `fit`, moves the walls at that end of it, or changes the wall's width, so
   * that the plan matches it exactly. Both are one change. One of its walls can be on another level of the building, and
   * then nothing moves to fit it. One of an opening moves or resizes openings instead, and never walls.
   */
  addMeasurement(
    level: Level,
    span: MeasuredSpan,
    values: MeasurementUpdate & { distance: number },
    fit?: FitChoice,
  ): AddResult<Measurement> | { ok: false; error: string; field: MeasurementField };
  addMeasurement(
    level: Level,
    span: AnySpan,
    values: MeasurementUpdate & { distance: number },
    fit?: FitChoice,
  ): AddResult<PlanMeasurement> | { ok: false; error: string; field: MeasurementField };
  addMeasurement(
    level: Level,
    span: AnySpan,
    values: MeasurementUpdate & { distance: number },
    fit?: FitChoice,
  ): AddResult<PlanMeasurement> | { ok: false; error: string; field: MeasurementField } {
    if (!this.levels.includes(level) || !this.#canMeasure(level, span)) {
      return { ok: false, error: "What was measured is no longer in the plan." };
    }
    if (!isWallSpan(span)) {
      const id = idWithoutName(this.plan, "measurement");
      const measurement = new OpeningMeasurement(id, { ...span.from }, { ...span.to }, values.distance);
      const result = this.#setMeasurement(level, measurement, values, fit);
      if (!result.ok) return result;
      this.plan.measurements.push(measurement);
      this.onChange(change("Add measurement", `Add ${measurementName(measurement)}${result.moved}`));
      return { ok: true, item: measurement };
    }
    const measurement = new Measurement(
      idWithoutName(this.plan, "measurement"),
      { ...span.from },
      { ...span.to },
      values.distance,
    );
    measurement.distanceAlongWall = span.distanceAlongWall;
    const start = measurement.level && startCorner(level);
    const result = this.#setMeasurement(level, measurement, values, fit);
    if (!result.ok) return result;
    this.plan.measurements.push(measurement);
    // Saved so that adding or moving walls doesn't change which corner is the top left
    if (measurement.level) level.measurementStart = start?.walls;
    this.onChange(change("Add measurement", `Add ${measurementName(measurement)}${result.moved}`));
    return { ok: true, item: measurement };
  }

  updateMeasurement(
    measurement: PlanMeasurement,
    update: MeasurementUpdate,
    fit?: FitChoice,
  ): EditResult<MeasurementField> {
    const level = measurement instanceof Measurement ? measurement.from.wall.level : measurement.level;
    if (!level || !this.contains(measurement) || !this.#canMeasure(level, measurement)) {
      return { ok: false, error: "This measurement is no longer in the plan." };
    }
    const before = JSON.stringify(measurement.toJson());
    const result = this.#setMeasurement(level, measurement, update, fit);
    if (!result.ok) return result;
    if (result.moved || JSON.stringify(measurement.toJson()) !== before) {
      this.onChange(change("Edit measurement", `Edit ${measurementName(measurement)}${result.moved}`));
    }
    return { ok: true };
  }

  /**
   * Whether both walls of a span are in the plan, one on the level given and the other on it or another in its building.
   * Openings are measured within a level.
   */
  #canMeasure(level: Level, span: AnySpan) {
    if (!isWallSpan(span)) {
      return (
        this.levels.includes(level) &&
        [span.from, span.to].every((end) =>
          isOpeningSide(end)
            ? level.walls.some((wall) => wall.openings.includes(end.opening))
            : isFloor(end) || level.walls.includes(end.wall),
        )
      );
    }
    const { from, to } = span;
    const levels = [from, to].map(({ wall }) => (wall.level?.walls.includes(wall) ? wall.level : undefined));
    return (
      levels.includes(level) &&
      levels.every((other) => other?.building === level.building && this.levels.includes(other!))
    );
  }

  /** Sets a measurement's values and fits the plan to it, or changes nothing if either can't be done. */
  #setMeasurement(
    level: Level,
    measurement: PlanMeasurement,
    update: MeasurementUpdate,
    fit: FitChoice | undefined,
  ):
    { ok: true; moved: string } | { ok: false; error: string; field: MeasurementField } | { ok: false; error: string } {
    const { distance = measurement.distance, tolerance } = update;
    if (!isValidPositionInMillimetres(distance) || distance <= 0) {
      return { ok: false, field: "distance", error: "Enter a whole number of millimetres above zero." };
    }
    if (tolerance !== undefined && tolerance !== null && !(Number.isFinite(tolerance) && tolerance >= 0)) {
      return { ok: false, field: "tolerance", error: "Enter zero or a positive number of millimetres." };
    }
    const surfaces = update.surfaces ?? { from: measurement.from.surface, to: measurement.to.surface };
    let moved = "";
    if (fit && measurement instanceof OpeningMeasurement) {
      const span = {
        from: { ...measurement.from, surface: surfaces.from },
        to: { ...measurement.to, surface: surfaces.to },
      };
      const result = fitOpeningMeasurement(span, distance, fit as OpeningFitChoice, measurement);
      if (!result.ok) return result;
      if (result.changes.length > 0) {
        moved = `, fitting ${listNames(result.changes.map(({ opening }) => itemPhrase(opening)))}`;
        applyOpeningChanges(result.changes);
      }
    } else if (fit && measurement instanceof Measurement) {
      if (!measurement.level) return { ok: false, error: "Walls on different levels don't move to fit a measurement." };
      const span = {
        from: { ...measurement.from, surface: surfaces.from },
        to: { ...measurement.to, surface: surfaces.to },
        distanceAlongWall: measurement.distanceAlongWall,
      };
      const method = update.method === undefined ? measurement.method : (update.method ?? undefined);
      const allowed =
        (tolerance === undefined ? measurement.explicitTolerance : tolerance) ?? defaultTolerance(level, method);
      const result = fitMeasurement(level, span, { distance, tolerance: allowed }, fit, measurement);
      if (!result.ok) return result;
      if (result.kind === "width") {
        if (result.width !== result.wall.width.toJson()) {
          result.wall.explicitWidth = Distance.fromJson(result.width);
          moved = `, changing the width of ${wallName(result.wall)}`;
        }
      } else if (result.changes.length > 0) {
        // Named before they move, as an opening's name can depend on where it is
        const moving = [...result.moving, ...result.adjusted.map(({ opening }) => opening)];
        moved = `, moving ${listNames(moving.map((item) => itemPhrase(item)))}`;
        applyLineChanges(result.changes);
      }
    }
    measurement.distance = distance;
    measurement.from.surface = surfaces.from;
    measurement.to.surface = surfaces.to;
    if (update.method !== undefined) measurement.method = update.method ?? undefined;
    if (tolerance !== undefined) measurement.explicitTolerance = tolerance ?? undefined;
    if (update.date !== undefined) measurement.date = update.date ?? undefined;
    if (update.note !== undefined) measurement.note = update.note?.trim() || undefined;
    return { ok: true, moved };
  }

  /**
   * Records what was measured of an opening together, and changes openings to fit it, as one change. Figures that they
   * can't be changed to fit are recorded too, and then disagree with the plan.
   */
  measureOpening(
    opening: Opening,
    entries: readonly EnteredFigure[],
    date: string,
  ): EditResult<FigureKind | "tolerance"> {
    const level = opening.wall?.level;
    if (!level || !this.levels.includes(level) || !this.ownsOpening(opening)) {
      return { ok: false, error: "This opening is no longer in the plan." };
    }
    for (const { figure, distance, tolerance } of entries) {
      if (!this.#canMeasure(level, figure.span) || (figure.measurement && !this.contains(figure.measurement))) {
        return { ok: false, field: figure.kind, error: "What was measured is no longer in the plan." };
      }
      if (distance !== undefined && (!isValidPositionInMillimetres(distance) || distance <= 0)) {
        return { ok: false, field: figure.kind, error: "Enter a whole number of millimetres above zero." };
      }
      if (tolerance !== undefined && !(Number.isFinite(tolerance) && tolerance >= 0)) {
        return { ok: false, field: "tolerance", error: "Enter zero or a positive number of millimetres." };
      }
    }
    const name = itemPhrase(opening);
    const saved = () => JSON.stringify(this.plan.measurements.map((measurement) => measurement.toJson()));
    const before = saved();
    const { changes } = applyOpeningFigures(this.plan, opening, entries, date);
    if (changes.length > 0 || saved() !== before) {
      const others = changes.filter((item) => item.opening !== opening).map((item) => itemPhrase(item.opening));
      const fitted =
        changes.length === 0 ? "" : `, fitting ${others.length > 0 ? `it and ${listNames(others)}` : "it"}`;
      this.onChange(change("Measure opening", `Measure ${name}${fitted}`));
    }
    return { ok: true };
  }

  /** What `measureOpening` would change in the plan, which stays as it is. */
  previewOpening(opening: Opening, entries: readonly EnteredFigure[], date: string): FiguresFit {
    const { changes, problems, updates, undo } = applyOpeningFigures(this.plan, opening, entries, date);
    undo();
    return { changes, problems, updates };
  }

  /** Moves where a measurement was taken along its walls, which leaves the walls where they are. */
  moveMeasurement(measurement: Measurement, distanceAlongWall: number): EditResult {
    if (!this.contains(measurement)) return { ok: false, error: "This measurement is no longer in the plan." };
    if (!isValidPositionInMillimetres(distanceAlongWall)) {
      return { ok: false, error: "Measurements are placed in whole millimetres along a wall." };
    }
    if (measurement.distanceAlongWall === distanceAlongWall) return { ok: true };
    measurement.distanceAlongWall = distanceAlongWall;
    this.onChange(change("Move measurement", `Move ${measurementName(measurement)} along its walls`));
    return { ok: true };
  }

  deleteMeasurement(measurement: PlanMeasurement): EditResult {
    if (!this.contains(measurement)) return { ok: false, error: "This measurement is no longer in the plan." };
    const name = measurementName(measurement);
    this.plan.measurements = this.plan.measurements.filter((candidate) => candidate !== measurement);
    this.onChange(change("Delete measurement", `Delete ${name}`));
    return { ok: true };
  }

  /** Moves all of a level's walls that are measured to fit its measurements as well as they can (`fitWalls`). */
  fitWalls(level: Level): EditResult {
    const result = fitWalls(level);
    if (!result.ok) return result;
    if (result.changes.length === 0) return { ok: true };
    applyLineChanges(result.changes);
    this.onChange(change("Fit walls to measurements", `Fit the walls of ${level.name} to its measurements`));
    return { ok: true };
  }

  /** Sets the corner that measuring a level starts from. */
  setMeasurementStart(level: Level, { walls }: StartCorner): EditResult {
    if (!this.levels.includes(level) || !walls.every((wall) => level.walls.includes(wall))) {
      return { ok: false, error: "These walls are no longer in the plan." };
    }
    if (level.measurementStart?.every((wall, index) => wall === walls[index])) return { ok: true };
    level.measurementStart = [...walls];
    this.onChange(change("Change start corner", `Measure ${level.name} from ${listNames(walls.map(itemPhrase))}`));
    return { ok: true };
  }

  /** The measurements taken to a wall or its openings, or to an opening, which are deleted with it. */
  measurementsTo(item: Wall | Opening): PlanMeasurement[] {
    return this.plan.measurements.filter(({ from, to }) =>
      [from, to].some((end) => (isOpeningSide(end) && end.opening === item) || wallOfEnd(end) === item),
    );
  }

  /** Deletes the measurements taken to openings that are going, and says so for the description of the change. */
  #deleteMeasurementsTo(openings: readonly Opening[]) {
    const removed = openings.flatMap((opening) => this.measurementsTo(opening));
    if (removed.length === 0) return "";
    this.plan.measurements = this.plan.measurements.filter((measurement) => !removed.includes(measurement));
    const count = new Set(removed).size;
    return count === 1 ? ", and a measurement to it" : `, and ${count} measurements to it`;
  }

  deleteWall(wall: Wall): EditResult {
    const level = this.levels.find((candidate) => candidate.walls.includes(wall));
    if (!level) return { ok: false, error: "This wall is no longer in the plan." };

    const name = wallName(wall);
    const phrase = itemPhrase(wall);
    const removedRooms: string[] = [];
    const removedMeasurements = this.measurementsTo(wall);
    const measurements =
      removedMeasurements.length === 0
        ? ""
        : removedMeasurements.length === 1
          ? ", and a measurement to it"
          : `, and ${removedMeasurements.length} measurements to it`;
    this.plan.measurements = this.plan.measurements.filter((measurement) => !removedMeasurements.includes(measurement));
    level.walls = level.walls.filter((candidate) => candidate !== wall);
    if (level.measurementStart?.includes(wall)) level.measurementStart = undefined;
    wall.level = undefined;
    level.rooms = level.rooms.filter((room) => {
      if (!room.walls.includes(wall)) return true;
      removedRooms.push(room.name);
      room.level = undefined;
      return false;
    });
    const building = level.building;
    const removedRoofs: string[] = [];
    if (building) {
      building.roofs = building.roofs.filter((roof) => {
        if (!roof.edges.some((edge) => edge.wall === wall)) return true;
        removedRoofs.push(roof.name);
        return false;
      });
      removedRooms.push(...removeRoomsWithoutEdges(building));
    }
    const rooms =
      removedRooms.length === 0 ? "" : `, and room${removedRooms.length === 1 ? "" : "s"} ${removedRooms.join(", ")}`;
    const roofs =
      removedRoofs.length === 0 ? "" : `, and roof${removedRoofs.length === 1 ? "" : "s"} ${removedRoofs.join(", ")}`;
    this.onChange(
      change(
        `Delete ${listNames([phrase, ...removedRooms, ...removedRoofs])}`,
        `Delete ${name}${rooms}${roofs}${measurements}`,
      ),
    );
    return { ok: true };
  }

  /** Why a new room or roof can't have a name or id, or undefined if it can. */
  #identityError(type: "room" | "roof", { name, id }: NewIdentity) {
    const problem = nameError(name);
    if (problem) return { ok: false, field: "name", error: problem } as const;
    const error = id === undefined ? undefined : this.newIdError(type, id);
    return error === undefined ? undefined : ({ ok: false, field: "id", error } as const);
  }

  /** Adds a room bounded by the given walls of a level, in order, as from `enclosedSpaces`. */
  addRoom(level: Level, walls: readonly Wall[], identity: NewIdentity): AddNamedResult<Room> {
    if (!this.levels.includes(level)) return { ok: false, error: "This level is no longer in the plan." };
    if (walls.some((wall) => !canBound(wall, level))) return { ok: false, error: "These walls have changed." };
    const problem = this.#identityError("room", identity);
    if (problem) return problem;
    const { name, id = this.idForName("room", name) } = identity;
    const room = new Room(name, [...walls], undefined, id);
    if (roomPolygon(room).length < 3) return { ok: false, error: "These walls don't enclose a room." };
    room.level = level;
    const polygon = roomPolygon(room);
    const overlapped = level.rooms.find((other) => polygonsOverlap(polygon, roomPolygon(other)));
    if (overlapped) return { ok: false, error: `This room would overlap ${overlapped.name}.` };
    level.rooms.push(room);
    this.onChange(change(`Add ${room.name}`, `Add ${roomName(room)}`));
    return { ok: true, item: room };
  }

  /**
   * Gives a room a new outline, over the given walls of its level in order, as from Change outline…, keeping everything
   * else about it. Fails if the walls don't enclose it, or it would overlap another room on the level.
   */
  setRoomOutline(room: Room, walls: readonly Wall[]): EditResult {
    const level = room.level;
    if (!level || !this.levels.includes(level) || !level.rooms.includes(room)) {
      return { ok: false, error: "This room is no longer in the plan." };
    }
    if (walls.some((wall) => !canBound(wall, level))) return { ok: false, error: "These walls have changed." };
    const before = room.walls;
    room.walls = [...walls];
    const polygon = roomPolygon(room);
    const error =
      polygon.length < 3
        ? "These walls don't enclose a room."
        : level.rooms.find((other) => other !== room && polygonsOverlap(polygon, roomPolygon(other)))?.name;
    if (error !== undefined) {
      room.walls = before;
      return { ok: false, error: polygon.length < 3 ? error : `This outline would overlap ${error}.` };
    }
    this.onChange(change(`Change ${room.name} outline`, `Change the outline of ${roomName(room)}`));
    return { ok: true };
  }

  /**
   * Adds a roof over the given walls of a level, in order round its outline, every edge sloped, as from the Roof tool.
   */
  addRoof(level: Level, walls: readonly Wall[], identity: NewIdentity): AddNamedResult<Roof> {
    const building = level.building;
    if (!building || !this.levels.includes(level)) return { ok: false, error: "This level is no longer in the plan." };
    if (walls.some((wall) => !level.walls.includes(wall))) return { ok: false, error: "These walls have changed." };
    const problem = this.#identityError("roof", identity);
    if (problem) return problem;
    const { name, id = this.idForName("roof", name) } = identity;
    const roof = new Roof(
      id,
      name,
      level,
      walls.map((wall) => new RoofEdge(wall)),
    );
    roof.building = building;
    if (!roofGeometry(roof)) return { ok: false, error: "These walls don't make a roof's outline." };
    building.roofs.push(roof);
    this.onChange(change(`Add ${roof.name}`, `Add ${roofName(roof)}`));
    return { ok: true, item: roof };
  }

  /**
   * Gives a roof a new outline, over the given walls of its level in order, as from the roof tool. Edges over walls it
   * had keep their settings; the others are sloped.
   */
  setRoofOutline(roof: Roof, walls: readonly Wall[]): EditResult {
    if (!this.plan.buildings.some((building) => building.roofs.includes(roof))) {
      return { ok: false, error: "This roof is no longer in the plan." };
    }
    if (walls.some((wall) => !roof.level.walls.includes(wall)))
      return { ok: false, error: "These walls have changed." };
    const unused = [...roof.edges];
    const edges = walls.map((wall) => {
      const index = unused.findIndex((edge) => edge.wall === wall);
      return index >= 0 ? unused.splice(index, 1)[0] : new RoofEdge(wall);
    });
    const before = roof.edges;
    roof.edges = edges;
    if (!roofGeometry(roof)) {
      roof.edges = before;
      return { ok: false, error: "These walls don't make a roof's outline." };
    }
    const unbounded = roof.building && roomsWithoutEdges(roof.building)[0];
    if (unbounded) {
      roof.edges = before;
      return {
        ok: false,
        error: `${unbounded.name} is bounded by an edge this would take away. Change its outline or delete it first.`,
      };
    }
    this.onChange(change(`Change ${roof.name} outline`, `Change the outline of ${roofName(roof)}`));
    return { ok: true };
  }

  deleteRoof(roof: Roof): EditResult {
    const building = this.plan.buildings.find((candidate) => candidate.roofs.includes(roof));
    if (!building) return { ok: false, error: "This roof is no longer in the plan." };
    const name = roofName(roof);
    building.roofs = building.roofs.filter((candidate) => candidate !== roof);
    const rooms = removeRoomsWithoutEdges(building);
    const also = rooms.length === 0 ? "" : `, and room${rooms.length === 1 ? "" : "s"} ${rooms.join(", ")}`;
    this.onChange(change(`Delete ${listNames([roof.name, ...rooms])}`, `Delete ${name}${also}`));
    return { ok: true };
  }

  /**
   * Changes a roof's name, and the pitch (degrees) and overhang (millimetres) its edges take when they don't set their
   * own; null clears them, so they come from the defaults. With `edge`, changes that edge's type, pitch and overhang.
   */
  updateRoof(
    roof: Roof,
    update: RoofUpdate,
    edge?: RoofEdge,
  ): EditResult<"id" | "name" | "pitch" | "overhang" | "eavesHeight"> {
    const building = this.plan.buildings.find((candidate) => candidate.roofs.includes(roof));
    if (!building) return { ok: false, error: "This roof is no longer in the plan." };
    if (edge && !roof.edges.includes(edge)) return { ok: false, error: "This edge is no longer in the roof." };
    if (update.name !== undefined && update.name !== roof.name) {
      const error = nameError(update.name);
      if (error) return { ok: false, field: "name", error };
    }
    const idProblem = this.#idUpdateError("roof", roof, update.id);
    if (idProblem) return idProblem;
    if (update.pitch !== undefined && update.pitch !== null && !(update.pitch > 0 && update.pitch < 90)) {
      return { ok: false, field: "pitch", error: "Enter a pitch of more than 0° and less than 90°." };
    }
    if (update.overhang !== undefined && update.overhang !== null) {
      if (!(Number.isFinite(update.overhang) && update.overhang >= 0)) {
        return { ok: false, field: "overhang", error: "Enter an overhang of 0mm or more." };
      }
      if (!isValidPositionInMillimetres(update.overhang)) {
        return { ok: false, field: "overhang", error: "Enter a whole number of millimetres." };
      }
    }
    if (update.eavesHeight !== undefined && update.eavesHeight !== null) {
      if (!(Number.isFinite(update.eavesHeight) && update.eavesHeight >= 0)) {
        return { ok: false, field: "eavesHeight", error: "Enter an eaves height of 0mm or more." };
      }
      if (!isValidPositionInMillimetres(update.eavesHeight)) {
        return { ok: false, field: "eavesHeight", error: "Enter a whole number of millimetres." };
      }
      const soffit = roof.soffit()?.height;
      const highest = soffit && Math.round(soffit.plus(roof.fascia().depth).metres * 1000);
      if (
        highest !== undefined &&
        update.eavesHeight > highest &&
        !sameDistance(roof.eavesHeight, update.eavesHeight)
      ) {
        return {
          ok: false,
          field: "eavesHeight",
          error: `Enter ${highest}mm or less, for the fascia to reach the soffit, whose height is set. Blank works it out.`,
        };
      }
    }
    if (update.soffitHeight !== undefined && !(update.soffitHeight > 0)) {
      return { ok: false, error: "Enter a soffit height of more than 0mm." };
    }
    const highestSoffit = roof.highestSoffit?.toJson();
    if (update.soffitHeight !== undefined && highestSoffit !== undefined && update.soffitHeight > highestSoffit) {
      return { ok: false, error: `Enter a soffit height of ${highestSoffit}mm or less, to fit below the trusses.` };
    }
    const fields = this.#setId(roof, update.id);
    let rename: Rename | undefined;
    if (update.name !== undefined && update.name !== roof.name) {
      rename = { from: roof.name, to: update.name };
      roof.name = update.name;
    }
    const holder = edge ?? roof;
    const label = edge ? `edge on ${itemPhrase(edge.wall)} ` : "";
    if (edge && update.type !== undefined && update.type !== edge.type) {
      edge.type = update.type;
      fields.push(`${label}type`);
    }
    if (update.pitch !== undefined && (update.pitch ?? undefined) !== holder.explicitPitch) {
      holder.explicitPitch = update.pitch ?? undefined;
      fields.push(`${label}pitch`);
    }
    if (update.overhang !== undefined && !sameDistance(holder.explicitOverhang, update.overhang)) {
      holder.explicitOverhang = update.overhang === null ? undefined : Distance.fromJson(update.overhang);
      fields.push(`${label}overhang`);
    }
    if (!edge && update.eavesHeight !== undefined && !sameDistance(roof.eavesHeight, update.eavesHeight)) {
      roof.eavesHeight = update.eavesHeight === null ? undefined : Distance.fromJson(update.eavesHeight);
      fields.push("eaves height");
    }
    if (!edge && update.soffitHeight !== undefined && !sameDistance(roof.soffit()?.height, update.soffitHeight)) {
      roof.defaults = withSoffitHeight(roof.defaults, update.soffitHeight);
      fields.push("soffit height");
    }
    if (rename || fields.length > 0) this.onChange(describeEdit("roof", roof.name, roofName(roof), fields, rename));
    return { ok: true };
  }

  deleteRoom(room: Room): EditResult {
    const level = this.levels.find((candidate) => candidate.rooms.includes(room));
    if (!level) return { ok: false, error: "This room is no longer in the plan." };

    const name = roomName(room);
    level.rooms = level.rooms.filter((candidate) => candidate !== room);
    room.level = undefined;
    this.onChange(change(`Delete ${room.name}`, `Delete ${name}`));
    return { ok: true };
  }

  private mergedRoomWalls(rooms: readonly Room[]) {
    if (rooms.length < 2 || new Set(rooms).size !== rooms.length) return;
    const level = this.levels.find((candidate) => rooms.every((room) => candidate.rooms.includes(room)));
    if (!level || rooms.some((room) => room.walls.some((wall) => !canBound(wall, level)))) return;
    return mergeRoomWalls(rooms);
  }

  canMergeRooms(rooms: readonly Room[]) {
    return this.mergedRoomWalls(rooms) !== undefined;
  }

  mergeRooms(rooms: readonly Room[], retainedRoom: Room): EditResult {
    if (!rooms.includes(retainedRoom)) return { ok: false, error: "Select the room to keep." };
    const walls = this.mergedRoomWalls(rooms);
    if (!walls) return { ok: false, error: "These rooms cannot be merged." };
    const level = this.levels.find((candidate) => candidate.rooms.includes(retainedRoom))!;
    const others = rooms.filter((room) => room !== retainedRoom).map((room) => room.name);
    const description = change(
      `Merge ${listNames(rooms.map((room) => room.name))}`,
      `Merge room${others.length === 1 ? "" : "s"} ${others.join(", ")} into ${roomName(retainedRoom)}`,
    );
    retainedRoom.walls = walls;
    level.rooms = level.rooms.filter((room) => {
      if (room === retainedRoom || !rooms.includes(room)) return true;
      room.level = undefined;
      return false;
    });
    this.onChange(description);
    return { ok: true };
  }

  private mergedOpeningBounds(openings: readonly Opening[]) {
    if (openings.length < 2 || new Set(openings).size !== openings.length) return;
    const wall = this.levels
      .flatMap((level) => level.walls)
      .find((candidate) =>
        openings.every((opening) => candidate.openings.includes(opening) && opening.wall === candidate),
      );
    if (!wall) return;
    const bounds = (opening: Opening) => {
      const centre = opening.distanceAlongWall.toJson();
      const bottom = opening.distanceFromFloor?.toJson() ?? 0;
      return {
        left: centre - opening.width.toJson() / 2,
        right: centre + opening.width.toJson() / 2,
        bottom,
        top: bottom + (opening.height?.toJson() ?? DEFAULT_OPENING_HEIGHT_METRES * 1000),
      };
    };
    const selected = openings.map(bounds);
    const left = Math.min(...selected.map((item) => item.left));
    const right = Math.max(...selected.map((item) => item.right));
    const bottom = Math.min(...selected.map((item) => item.bottom));
    const top = Math.max(...selected.map((item) => item.top));
    const centre = Math.round((left + right) / 2);
    const width = 2 * Math.max(centre - left, right - centre);
    const height = top - bottom;
    if (
      !isValidPositionInMillimetres(centre) ||
      !isValidPositionInMillimetres(bottom) ||
      !isValidPositiveDistance(width) ||
      !isValidPositiveDistance(height)
    )
      return;
    if (
      wall.openings.some((opening) => {
        if (openings.includes(opening)) return false;
        const other = bounds(opening);
        return (
          other.left < centre + width / 2 &&
          other.right > centre - width / 2 &&
          other.bottom < top &&
          other.top > bottom
        );
      })
    )
      return;
    return { wall, centre, width, bottom, height };
  }

  canMergeOpenings(openings: readonly Opening[]) {
    return this.mergedOpeningBounds(openings) !== undefined;
  }

  mergeOpenings(openings: readonly Opening[], retainedOpening: Opening): EditResult {
    if (!openings.includes(retainedOpening)) return { ok: false, error: "Select the opening to keep." };
    const merged = this.mergedOpeningBounds(openings);
    if (!merged) return { ok: false, error: "These openings cannot be merged." };
    const others = openings.filter((opening) => opening !== retainedOpening).map((opening) => itemPhrase(opening));
    const description = change(
      `Merge ${listNames(openings.map((opening) => itemPhrase(opening)))}`,
      `Merge opening${others.length === 1 ? "" : "s"} ${others.join(", ")} into ${openingName(retainedOpening)}`,
    );
    const ordered = [...openings].sort((a, b) => a.distanceAlongWall.metres - b.distanceAlongWall.metres);
    const contents = ordered.flatMap((opening) => opening.contents);
    retainedOpening.distanceAlongWall = Distance.fromJson(merged.centre);
    retainedOpening.width = Distance.fromJson(merged.width);
    retainedOpening.distanceFromFloor = Distance.fromJson(merged.bottom);
    retainedOpening.height = Distance.fromJson(merged.height);
    retainedOpening.shape = undefined;
    retainedOpening.contents = contents;
    this.#deleteMeasurementsTo(openings.filter((opening) => opening !== retainedOpening));
    merged.wall.openings = merged.wall.openings.filter((opening) => {
      if (opening === retainedOpening || !openings.includes(opening)) return true;
      opening.wall = undefined;
      opening.contents = [];
      return false;
    });
    this.onChange(description);
    return { ok: true };
  }

  deleteOpening(opening: Opening): EditResult {
    const wall = this.levels.flatMap((level) => level.walls).find((candidate) => candidate.openings.includes(opening));
    if (!wall) return { ok: false, error: "This opening is no longer in the plan." };

    const name = openingName(opening);
    const phrase = itemPhrase(opening);
    const measurements = this.#deleteMeasurementsTo([opening]);
    wall.openings = wall.openings.filter((candidate) => candidate !== opening);
    opening.wall = undefined;
    this.onChange(change(`Delete ${phrase}`, `Delete ${name}${measurements}`));
    return { ok: true };
  }

  deleteOpeningItem(item: OpeningItem): EditResult {
    const opening = this.openingOf(item);
    if (!opening) return { ok: false, error: "This opening item is no longer in the plan." };

    const name = openingItemName(item, opening);
    opening.contents = opening.contents.filter((candidate) => candidate !== item);
    this.onChange(inOpening(opening, `Delete ${name}`));
    return { ok: true };
  }

  updateWall(
    wall: Wall,
    update: WallUpdate,
  ): EditResult<"id" | "width" | "studCentreSpacing" | "blockingRows" | "memberWidth"> {
    const level = this.levels.find((candidate) => candidate.walls.includes(wall));
    if (!level) return { ok: false, error: "This wall is no longer in the plan." };

    const idProblem = this.#idUpdateError("wall", wall, update.id);
    if (idProblem) return idProblem;
    if (update.width !== undefined && update.width !== null) {
      const error = positiveDistanceError(update.width, "Framing width");
      if (error) return { ok: false, field: "width", error };
    }
    if (update.studCentreSpacing !== undefined && update.studCentreSpacing !== null) {
      const error = positiveDistanceError(update.studCentreSpacing, "Stud centres");
      if (error) return { ok: false, field: "studCentreSpacing", error };
    }
    if (update.memberWidth !== undefined && update.memberWidth !== null) {
      const error = positiveDistanceError(update.memberWidth, "Member width");
      if (error) return { ok: false, field: "memberWidth", error };
    }
    if (
      update.blockingRows !== undefined &&
      update.blockingRows !== null &&
      !(Number.isInteger(update.blockingRows) && update.blockingRows >= 0)
    ) {
      return { ok: false, field: "blockingRows", error: "Blocking rows must be a whole number from 0." };
    }
    if (update.start !== undefined || update.end !== undefined) {
      const error = lineError(update.start ?? wall.from.toJson(), update.end ?? wall.to.toJson());
      if (error) return { ok: false, error };
    }
    // Rooms refer to the wall itself, and take its new id when saved
    const fields = new Set<string>(this.#setId(wall, update.id));
    const rename = this.#setName(wall, update.name, onLevel(level));
    if (
      update.width !== undefined &&
      wall.explicitWidth?.metres !== (update.width === null ? undefined : update.width / 1000)
    ) {
      wall.explicitWidth = update.width === null ? undefined : Distance.fromJson(update.width);
      fields.add("width");
    }
    if (
      update.studCentreSpacing !== undefined &&
      wall.explicitStudCentreSpacing?.metres !==
        (update.studCentreSpacing === null ? undefined : update.studCentreSpacing / 1000)
    ) {
      wall.explicitStudCentreSpacing =
        update.studCentreSpacing === null ? undefined : Distance.fromJson(update.studCentreSpacing);
      fields.add("stud centres");
    }
    if (
      update.blockingRows !== undefined &&
      wall.explicitBlockingRows !== (update.blockingRows === null ? undefined : update.blockingRows)
    ) {
      wall.explicitBlockingRows = update.blockingRows === null ? undefined : update.blockingRows;
      fields.add("blocking rows");
    }
    if (update.start !== undefined && !wall.from.equals(Point2D.fromJson(update.start))) {
      wall.from = Point2D.fromJson(update.start);
      fields.add("position");
    }
    if (update.end !== undefined && !wall.to.equals(Point2D.fromJson(update.end))) {
      wall.to = Point2D.fromJson(update.end);
      fields.add("position");
    }
    if (update.type !== undefined && update.type !== wall.type) {
      wall.type = update.type;
      if (wall.glazed) {
        wall.explicitStudCentreSpacing = undefined;
        wall.explicitBlockingRows = undefined;
        this.#deleteMeasurementsTo(wall.openings);
        wall.openings = [];
      } else {
        wall.explicitMaterial = undefined;
        wall.explicitMemberWidth = undefined;
        wall.frame = undefined;
      }
      fields.add("type");
    }
    if (update.material !== undefined && wall.explicitMaterial !== (update.material ?? undefined)) {
      wall.explicitMaterial = update.material ?? undefined;
      fields.add("frame material");
    }
    if (
      update.memberWidth !== undefined &&
      wall.explicitMemberWidth?.metres !== (update.memberWidth === null ? undefined : update.memberWidth / 1000)
    ) {
      wall.explicitMemberWidth = update.memberWidth === null ? undefined : Distance.fromJson(update.memberWidth);
      fields.add("member width");
    }
    if (update.frame !== undefined) {
      const before = JSON.stringify(wall.frame?.toJson() ?? {});
      if (JSON.stringify(update.frame ?? {}) !== before) {
        wall.frame = update.frame === null ? undefined : FramePart.fromJson(update.frame);
        fields.add("frame");
      }
    }
    // Turning a flag off removes it, as false is the default.
    for (const flag of ["virtual", "attic"] as const) {
      const value = update[flag];
      if (value === undefined || (value || undefined) === wall[flag]) continue;
      wall[flag] = value || undefined;
      fields.add(flag);
    }

    if (rename || fields.size > 0)
      this.onChange(describeEdit("wall", itemPhrase(wall), wallName(wall), [...fields], rename));
    return { ok: true };
  }

  updateRoom(room: Room, update: RoomUpdate): EditResult<"id" | "name"> {
    if (!this.levels.some((level) => level.rooms.includes(room))) {
      return { ok: false, error: "This room is no longer in the plan." };
    }
    const nameProblem = update.name === undefined ? undefined : nameError(update.name);
    if (nameProblem) return { ok: false, field: "name", error: nameProblem };
    const idProblem = this.#idUpdateError("room", room, update.id);
    if (idProblem) return idProblem;
    const label = update.label;
    if (label?.position && !label.position.every(isValidPositionInMillimetres)) {
      return { ok: false, error: "Label position must be accurately representable integer millimetres." };
    }
    if (label?.fontSize !== undefined && label.fontSize !== null) {
      if (!Number.isInteger(label.fontSize)) {
        return { ok: false, error: "Label font size must be an integer number of millimetres." };
      }
      const error = positiveDistanceError(label.fontSize, "Label font size");
      if (error) return { ok: false, error };
    }
    if (label?.rotation !== undefined && label.rotation !== null && !Number.isFinite(label.rotation)) {
      return { ok: false, error: "Label rotation must be finite." };
    }
    const fields = this.#setId(room, update.id);
    let rename: Rename | undefined;
    if (update.name !== undefined && update.name !== room.name) {
      rename = { from: room.name, to: update.name, suffix: onLevel(room.level) };
      room.name = update.name;
    }
    // Turning the flag off removes it, as false is the default
    if (update.outdoor !== undefined && (update.outdoor || undefined) !== room.outdoor) {
      room.outdoor = update.outdoor || undefined;
      fields.push("outdoor");
    }
    if (update.attic !== undefined && (update.attic || undefined) !== room.attic) {
      room.attic = update.attic || undefined;
      fields.push("attic");
    }
    if (label) {
      const next = { ...room.label };
      for (const key of ["text", "position", "rotation", "fontSize"] as const) {
        const value = label[key];
        if (value === undefined) continue;
        if (key === "position") {
          if (value === null) delete next.position;
          else if (Array.isArray(value)) next.position = [...value];
        } else if (key === "text") {
          if (value === null) delete next.text;
          else if (typeof value === "string") next.text = value;
        } else if (key === "rotation" || key === "fontSize") {
          if (value === null) delete next[key];
          else if (typeof value === "number") next[key] = value;
        }
      }
      const newLabel = Object.keys(next).length ? next : undefined;
      for (const [key, name] of [
        ["text", "label text"],
        ["position", "label position"],
        ["rotation", "label rotation"],
        ["fontSize", "label size"],
      ] as const) {
        if (JSON.stringify(newLabel?.[key]) !== JSON.stringify(room.label?.[key])) fields.push(name);
      }
      room.label = newLabel;
    }
    if (rename || fields.length > 0) {
      const description = describeEdit("room", room.name, roomName(room), fields, rename);
      // Dragging a label moves it and nothing else
      if (!rename && fields.length === 1 && fields[0] === "label position")
        description.summary = `Move ${room.name} label`;
      this.onChange(description);
    }
    return { ok: true };
  }

  updateOpening(
    opening: Opening,
    update: OpeningUpdate,
  ): EditResult<"id" | "shape" | "width" | "height" | "distanceAlongWall" | "distanceFromFloor" | string> {
    if (!this.ownsOpening(opening)) return { ok: false, error: "This opening is no longer in the plan." };
    const colours = knownColourIds(this.plan.colours);
    for (const [side, values] of Object.entries(update.lining ?? {})) {
      const prefix = side === "all" ? "openingLining" : `openingLining.${side}`;
      for (const [property, value] of Object.entries(values ?? {})) {
        if (value === null || value === undefined) continue;
        if (property === "colour") {
          if (typeof value !== "string" || !colours.has(value)) {
            return { ok: false, field: `${prefix}.colour`, error: COLOUR_ERROR };
          }
        } else if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
          return {
            ok: false,
            field: `${prefix}.${property}`,
            error: "Enter zero or a positive, finite number of millimetres.",
          };
        }
      }
    }
    for (const [face, colour] of Object.entries(update.trim ?? {})) {
      if (colour !== null && colour !== undefined && !colours.has(colour)) {
        return { ok: false, field: `face${face}.trim.colour`, error: COLOUR_ERROR };
      }
    }

    const setback = update.floorBoundary?.setback;
    if (setback != null && !(Number.isFinite(setback) && setback >= 0)) {
      return {
        ok: false,
        field: "floorBoundarySetback",
        error: "Enter zero or a positive, finite number of millimetres.",
      };
    }

    const idProblem = this.#idUpdateError("opening", opening, update.id);
    if (idProblem) return idProblem;
    if (update.shape !== undefined && update.shape !== "rectangle" && update.shape !== "halfCircleArch") {
      return { ok: false, field: "shape", error: "Select a valid opening shape." };
    }
    if (update.width !== undefined) {
      const error = positiveDistanceError(update.width, "Opening width");
      if (error) return { ok: false, field: "width", error };
    }
    if (update.height !== undefined && update.height !== null) {
      const error = positiveDistanceError(update.height, "Opening height");
      if (error) return { ok: false, field: "height", error };
    }
    if (update.distanceAlongWall !== undefined && !Number.isFinite(update.distanceAlongWall)) {
      return { ok: false, field: "distanceAlongWall", error: "Enter a finite number of millimetres." };
    }
    if (update.distanceAlongWall !== undefined && !isValidPositionInMillimetres(update.distanceAlongWall)) {
      return {
        ok: false,
        field: "distanceAlongWall",
        error: "Position must be an accurately representable integer number of millimetres.",
      };
    }
    if (
      update.distanceFromFloor !== undefined &&
      update.distanceFromFloor !== null &&
      !isValidPositionInMillimetres(update.distanceFromFloor)
    ) {
      return {
        ok: false,
        field: "distanceFromFloor",
        error: "Position must be an accurately representable integer number of millimetres.",
      };
    }

    const width = update.width ?? opening.width.toJson();
    const height =
      update.height === undefined
        ? (opening.height?.toJson() ?? DEFAULT_OPENING_HEIGHT_METRES * 1000)
        : (update.height ?? DEFAULT_OPENING_HEIGHT_METRES * 1000);
    for (const item of opening.contents) {
      if (
        (item.x?.toJson() ?? 0) + (item.width?.toJson() ?? width) > width ||
        (item.y?.toJson() ?? 0) + (item.height?.toJson() ?? height) > height
      ) {
        return { ok: false, error: "Opening items must fit within the opening." };
      }
    }

    const fields = this.#setId(opening, update.id);
    const rename = this.#setName(opening, update.name, onLevel(opening.wall?.level));
    if (update.shape !== undefined) {
      const shape = update.shape === "rectangle" ? undefined : update.shape;
      if (shape !== opening.shape) {
        opening.shape = shape;
        fields.push("shape");
      }
    }
    if (update.width !== undefined && opening.width.metres !== update.width / 1000) {
      opening.width = Distance.fromJson(update.width);
      fields.push("width");
    }
    if (
      update.distanceAlongWall !== undefined &&
      opening.distanceAlongWall.metres !== update.distanceAlongWall / 1000
    ) {
      opening.distanceAlongWall = Distance.fromJson(update.distanceAlongWall);
      fields.push("position along the wall");
    }
    if (
      update.height !== undefined &&
      opening.height?.metres !== (update.height === null ? undefined : update.height / 1000)
    ) {
      opening.height = update.height === null ? undefined : Distance.fromJson(update.height);
      fields.push("height");
    }
    if (
      update.distanceFromFloor !== undefined &&
      opening.distanceFromFloor?.metres !==
        (update.distanceFromFloor === null ? undefined : update.distanceFromFloor / 1000)
    ) {
      opening.distanceFromFloor =
        update.distanceFromFloor === null ? undefined : Distance.fromJson(update.distanceFromFloor);
      fields.push("height above the floor");
    }
    if (update.lining && this.#updateOpeningLining(opening, update.lining)) fields.push("lining");
    if (update.trim) {
      for (const face of ["A", "B"] as const) {
        const colour = update.trim[face];
        if (colour === undefined) continue;
        const key = face === "A" ? "faceA" : "faceB";
        if ((opening[key]?.trim?.colour ?? null) === colour) continue;
        const { trim: _trim, ...rest } = opening[key] ?? {};
        const next = colour === null ? rest : { ...rest, trim: { ...opening[key]?.trim, colour } };
        opening[key] = Object.keys(next).length === 0 ? undefined : next;
        fields.push(`face ${face} trim`);
      }
    }
    if (update.floorBoundary) {
      const { position: oldPosition, setback: oldSetback } = opening.floorCoveringBoundary ?? {};
      const position = update.floorBoundary.position === undefined ? oldPosition : update.floorBoundary.position;
      const newSetback = setback === undefined ? oldSetback : setback;
      if ((position ?? undefined) !== oldPosition || (newSetback ?? undefined) !== oldSetback) {
        const next = {
          ...(position == null ? {} : { position }),
          ...(newSetback == null ? {} : { setback: newSetback }),
        };
        opening.floorCoveringBoundary = Object.keys(next).length === 0 ? undefined : next;
        fields.push("floor covering boundary");
      }
    }
    if (rename || fields.length > 0)
      this.onChange(describeEdit("opening", itemPhrase(opening), openingName(opening), fields, rename));
    return { ok: true };
  }

  // Applies changes to an opening's lining, dropping empty parts; returns whether anything changed
  #updateOpeningLining(opening: Opening, update: OpeningLiningUpdate) {
    const before = JSON.stringify(opening.lining ?? {});
    const lining: JsonOpeningLining = structuredClone(opening.lining ?? {});
    for (const [side, values] of Object.entries(update) as [LiningSide | "all", Record<string, unknown>][]) {
      const target: Record<string, unknown> = side === "all" ? lining : { ...lining[side] };
      for (const [property, value] of Object.entries(values ?? {})) {
        if (value === undefined) continue;
        if (value === null) delete target[property];
        else target[property] = value;
      }
      if (side !== "all") {
        if (Object.keys(target).length === 0) delete lining[side];
        else lining[side] = target as JsonOpeningLiningSide;
      }
    }
    opening.lining = Object.keys(lining).length === 0 ? undefined : lining;
    return JSON.stringify(opening.lining ?? {}) !== before;
  }

  #doorColourError(update: Pick<DoorUpdate, "colour" | "partColours">) {
    const known = knownColourIds(this.plan.colours);
    if (update.colour != null && !known.has(update.colour)) {
      return { ok: false as const, field: "colour" as const, error: COLOUR_ERROR };
    }
    for (const part of doorParts) {
      const colour = update.partColours?.[part];
      if (colour != null && !known.has(colour)) return { ok: false as const, field: part, error: COLOUR_ERROR };
    }
    return undefined;
  }

  // Sets or clears the colours of a door's faces and edges, noting each that changes
  #updateDoorPartColours(
    door: StandardDoor | SlidingDoor,
    update: Partial<Record<DoorPart, string | null>> | undefined,
    fields: string[],
  ) {
    for (const part of doorParts) {
      const colour = update?.[part];
      if (colour === undefined || (colour ?? undefined) === door.partColours?.[part]) continue;
      const { [part]: _previous, ...rest } = door.partColours ?? {};
      const next = colour === null ? rest : { ...rest, [part]: colour };
      door.partColours = Object.keys(next).length > 0 ? next : undefined;
      fields.push(doorPartNames[part]);
    }
  }

  #doorGlazingError(update: DoorGlazingUpdate | undefined) {
    if (update === undefined) return undefined;
    const error = (field: DoorGlazingErrorField, message: string) => ({ ok: false as const, field, error: message });
    if (update.type != null && update.type !== "none" && update.type !== "glazed") {
      return error("glazing.type", "Select whether the door is glazed.");
    }
    for (const field of doorGlazingFields) {
      const value = update.dimensions?.[field];
      const message = value == null ? undefined : positiveDistanceError(value, "Door glazing dimension");
      if (message) return error(`glazing.${field}`, message);
    }
    for (const field of bevelFields) {
      const value = update.bevels?.[field];
      if (value != null && (!Number.isFinite(value) || value < 0)) return error(`glazing.${field}`, BEVEL_ERROR);
    }
    for (const field of ["liteColumns", "liteRows"] as const) {
      const value = update[field];
      if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
        return error(field, "Lites must be a whole number of at least 1.");
      }
    }
    for (const field of ["midRailHeight", "midRailWidth"] as const) {
      const value = update[field];
      const message = value == null ? undefined : positiveDistanceError(value, "Middle rail dimension");
      if (message) return error(field, message);
    }
    for (const field of glazingBarFields) {
      const value = update.glazingBars?.[field];
      if (value == null) continue;
      if (field === "barWidth" || field === "barDepth") {
        const message = positiveDistanceError(value, "Glazing bar dimension");
        if (message) return error(`glazingBars.${field}`, message);
      } else if (!Number.isFinite(value) || value < 0) return error(`glazingBars.${field}`, BEVEL_ERROR);
    }
    if (update.glazingBarColour != null && !knownColourIds(this.plan.colours).has(update.glazingBarColour)) {
      return error("glazingBars.colour", COLOUR_ERROR);
    }
    return undefined;
  }

  // Applies checked changes to a door's glass, noting what changes
  #updateDoorGlazing(door: StandardDoor | SlidingDoor, update: DoorGlazingUpdate | undefined, fields: string[]) {
    if (update === undefined) return;
    if (update.type !== undefined && (update.type ?? undefined) !== door.glazingType) {
      door.glazingType = update.type ?? undefined;
      fields.push("glazing");
    }
    const dimensions = updatedDistances(door.glazing, update.dimensions);
    const bevels = updatedDistances(door.glazingBevels, update.bevels);
    door.glazing = dimensions.distances;
    door.glazingBevels = bevels.distances;
    if ((dimensions.changed || bevels.changed) && !fields.includes("glazing")) fields.push("glazing");
    for (const field of ["liteColumns", "liteRows"] as const) {
      const value = update[field];
      if (value !== undefined && value !== door[field]) {
        door[field] = value;
        if (!fields.includes("lites")) fields.push("lites");
      }
    }
    const { height, width } =
      updatedDistances<"height" | "width">(door.midRail, { height: update.midRailHeight, width: update.midRailWidth })
        .distances ?? {};
    if (height?.metres !== door.midRail?.height.metres || (height && width?.metres !== door.midRail?.width?.metres)) {
      door.midRail = height && { height, ...(width ? { width } : {}) };
      fields.push("middle rail");
    }
    const bars = updatedDistances(door.glazingBars, update.glazingBars);
    door.glazingBars = bars.distances;
    if (bars.changed) fields.push("glazing bars");
    if (update.glazingBarColour !== undefined && (update.glazingBarColour ?? undefined) !== door.glazingBarColour) {
      door.glazingBarColour = update.glazingBarColour ?? undefined;
      fields.push("glazing bar colour");
    }
    // A single pane has no bars, so any bar settings the door had would be hidden, as for a window
    if (
      door.liteColumns === 1 &&
      door.liteRows === 1 &&
      (door.glazingBars !== undefined || door.glazingBarColour !== undefined)
    ) {
      door.glazingBars = undefined;
      door.glazingBarColour = undefined;
      if (!fields.includes("glazing bars")) fields.push("glazing bars");
    }
  }

  updateDoor(
    door: StandardDoor,
    update: DoorUpdate,
  ): EditResult<
    "hingeSide" | "swingDirection" | "thickness" | "openAngle" | "colour" | DoorPart | DoorGlazingErrorField
  > {
    if (!this.ownsOpeningItem(door)) return { ok: false, error: "This door is no longer in the plan." };
    const colourError = this.#doorColourError(update) ?? this.#doorGlazingError(update.glazing);
    if (colourError) return colourError;

    if (
      update.openAngle !== undefined &&
      update.openAngle !== null &&
      (!Number.isFinite(update.openAngle) || update.openAngle < 0 || update.openAngle > 180)
    ) {
      return { ok: false, field: "openAngle", error: "Enter an angle between 0 and 180 degrees." };
    }
    if (update.hingeSide !== undefined && update.hingeSide !== "left" && update.hingeSide !== "right") {
      return { ok: false, field: "hingeSide", error: "Select a valid hinge side." };
    }
    if (update.swingDirection !== undefined && update.swingDirection !== "in" && update.swingDirection !== "out") {
      return { ok: false, field: "swingDirection", error: "Select a valid swing direction." };
    }
    if (update.thickness !== undefined && update.thickness !== null) {
      const error = positiveDistanceError(update.thickness, "Door leaf thickness");
      if (error) return { ok: false, field: "thickness", error };
    }

    const fields: string[] = [];
    if (update.hingeSide !== undefined && update.hingeSide !== door.hingeSide) {
      door.hingeSide = update.hingeSide;
      fields.push("hinge side");
    }
    if (update.swingDirection !== undefined && update.swingDirection !== door.swingDirection) {
      door.swingDirection = update.swingDirection;
      fields.push("swing");
    }
    if (update.thickness !== undefined && !sameDistance(door.thickness, update.thickness)) {
      door.thickness = update.thickness === null ? undefined : Distance.fromJson(update.thickness);
      fields.push("thickness");
    }
    if (update.openAngle !== undefined && (update.openAngle ?? undefined) !== door.openAngle) {
      door.openAngle = update.openAngle ?? undefined;
      fields.push("open angle");
    }
    if (update.colour !== undefined && (update.colour ?? undefined) !== door.colour) {
      door.colour = update.colour ?? undefined;
      fields.push("colour");
    }
    this.#updateDoorPartColours(door, update.partColours, fields);
    this.#updateDoorGlazing(door, update.glazing, fields);
    if (fields.length > 0) this.onChange(this.#itemEdit(door, fields));
    return { ok: true };
  }

  updateWindow(
    window: Window,
    update: WindowUpdate,
  ): EditResult<
    | "windowType"
    | SashField
    | SashBevelFieldName
    | "liteColumns"
    | "liteRows"
    | GlazingBarField
    | "sashColour"
    | "glazingBarColour"
  > {
    if (!this.ownsOpeningItem(window)) return { ok: false, error: "This window is no longer in the plan." };
    for (const field of ["sashColour", "glazingBarColour"] as const) {
      const colour = update[field];
      if (colour != null && !knownColourIds(this.plan.colours).has(colour)) {
        return { ok: false, field, error: COLOUR_ERROR };
      }
    }
    if (update.windowType !== undefined && !isWindowType(update.windowType)) {
      return { ok: false, field: "windowType", error: "Select a valid window type." };
    }
    const windowType = update.windowType ?? window.windowType;
    if (
      !windowTypes[windowType].sashRequired &&
      (sashFields.some((field) => update.sash?.[field] != null) ||
        bevelFields.some((field) => update.sashBevels?.[field] != null) ||
        update.sashColour != null)
    ) {
      return { ok: false, error: "Direct glazing cannot have a sash." };
    }
    for (const field of positiveSashFields) {
      const value = update.sash?.[field];
      if (value !== undefined && value !== null) {
        const error = positiveDistanceError(value, "Sash dimension");
        if (error) return { ok: false, field, error };
      }
    }
    const setback = update.sash?.setback;
    if (setback !== undefined && setback !== null && (!Number.isFinite(setback) || setback < 0)) {
      return {
        ok: false,
        field: "setback",
        error: "Sash setback must be zero or a positive, finite number of millimetres.",
      };
    }
    const bevelError = BEVEL_ERROR;
    for (const field of bevelFields) {
      const value = update.sashBevels?.[field];
      if (value !== undefined && value !== null && (!Number.isFinite(value) || value < 0)) {
        return { ok: false, field: sashBevelFieldNames[field], error: bevelError };
      }
    }
    for (const field of ["liteColumns", "liteRows"] as const) {
      const value = update[field];
      if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
        return { ok: false, field, error: "Lites must be a whole number of at least 1." };
      }
    }
    for (const field of glazingBarFields) {
      const value = update.glazingBars?.[field];
      if (value === undefined || value === null) continue;
      if (field === "barWidth" || field === "barDepth") {
        const error = positiveDistanceError(value, "Glazing bar dimension");
        if (error) return { ok: false, field, error };
      } else if (!Number.isFinite(value) || value < 0) {
        return { ok: false, field, error: bevelError };
      }
    }
    const fields = new Set<string>();
    if (update.windowType !== undefined && update.windowType !== window.windowType) {
      window.windowType = update.windowType;
      fields.add("type");
    }
    if (
      !windowTypes[windowType].sashRequired &&
      (window.sash !== undefined || window.sashColour !== undefined || window.sashBevels !== undefined)
    ) {
      window.sash = undefined;
      window.sashColour = undefined;
      window.sashBevels = undefined;
      fields.add("sash");
    }
    for (const field of sashFields) {
      const value = update.sash?.[field];
      if (value === undefined) continue;
      if (value === null) {
        if (window.sash?.[field] !== undefined) {
          delete window.sash[field];
          if (Object.keys(window.sash).length === 0) window.sash = undefined;
          fields.add("sash");
        }
      } else if (window.sash?.[field]?.metres !== value / 1000) {
        window.sash ??= {};
        window.sash[field] = Distance.fromJson(value);
        fields.add("sash");
      }
    }
    for (const field of bevelFields) {
      const value = update.sashBevels?.[field];
      if (value === undefined) continue;
      if (value === null) {
        if (window.sashBevels?.[field] !== undefined) {
          delete window.sashBevels[field];
          if (Object.keys(window.sashBevels).length === 0) window.sashBevels = undefined;
          fields.add("sash bevels");
        }
      } else if (window.sashBevels?.[field]?.metres !== value / 1000) {
        window.sashBevels ??= {};
        window.sashBevels[field] = Distance.fromJson(value);
        fields.add("sash bevels");
      }
    }
    for (const field of ["liteColumns", "liteRows"] as const) {
      const value = update[field];
      if (value !== undefined && value !== window[field]) {
        window[field] = value;
        fields.add("lites");
      }
    }
    for (const field of glazingBarFields) {
      const value = update.glazingBars?.[field];
      if (value === undefined) continue;
      if (value === null) {
        if (window.glazingBars?.[field] !== undefined) {
          delete window.glazingBars[field];
          if (Object.keys(window.glazingBars).length === 0) window.glazingBars = undefined;
          fields.add("glazing bars");
        }
      } else if (window.glazingBars?.[field]?.metres !== value / 1000) {
        window.glazingBars ??= {};
        window.glazingBars[field] = Distance.fromJson(value);
        fields.add("glazing bars");
      }
    }
    if (
      windowTypes[windowType].sashRequired &&
      update.sashColour !== undefined &&
      (update.sashColour ?? undefined) !== window.sashColour
    ) {
      window.sashColour = update.sashColour ?? undefined;
      fields.add("sash colour");
    }
    if (update.glazingBarColour !== undefined && (update.glazingBarColour ?? undefined) !== window.glazingBarColour) {
      window.glazingBarColour = update.glazingBarColour ?? undefined;
      fields.add("glazing bar colour");
    }
    // A single pane has no bars, so any bar settings the window had would be hidden
    if (
      window.liteColumns === 1 &&
      window.liteRows === 1 &&
      (window.glazingBars !== undefined || window.glazingBarColour !== undefined)
    ) {
      window.glazingBars = undefined;
      window.glazingBarColour = undefined;
      fields.add("glazing bars");
    }
    if (fields.size > 0) {
      this.onChange(this.#itemEdit(window, [...fields]));
    }
    return { ok: true };
  }

  updateSlidingDoor(
    door: SlidingDoor,
    update: SlidingDoorUpdate,
  ): EditResult<"thickness" | "colour" | DoorPart | DoorGlazingErrorField> {
    if (!this.ownsOpeningItem(door)) return { ok: false, error: "This sliding door is no longer in the plan." };
    const colourError = this.#doorColourError(update) ?? this.#doorGlazingError(update.glazing);
    if (colourError) return colourError;

    if (update.thickness !== undefined && update.thickness !== null) {
      const error = positiveDistanceError(update.thickness, "Door leaf thickness");
      if (error) return { ok: false, field: "thickness", error };
    }
    const fields: string[] = [];
    if (update.thickness !== undefined && !sameDistance(door.thickness, update.thickness)) {
      door.thickness = update.thickness === null ? undefined : Distance.fromJson(update.thickness);
      fields.push("thickness");
    }
    if (update.colour !== undefined && (update.colour ?? undefined) !== door.colour) {
      door.colour = update.colour ?? undefined;
      fields.push("colour");
    }
    this.#updateDoorPartColours(door, update.partColours, fields);
    this.#updateDoorGlazing(door, update.glazing, fields);
    if (fields.length > 0) this.onChange(this.#itemEdit(door, fields));
    return { ok: true };
  }

  /** Sets a post's colour, depth and setback; null removes a value so that it is inherited again. */
  updatePost(post: Post, update: PostUpdate): EditResult<"colour" | "depth" | "setback"> {
    if (!this.ownsOpeningItem(post)) return { ok: false, error: "This post is no longer in the plan." };
    if (
      update.colour !== undefined &&
      update.colour !== null &&
      !knownColourIds(this.plan.colours).has(update.colour)
    ) {
      return { ok: false, field: "colour", error: COLOUR_ERROR };
    }
    if (update.depth !== undefined && update.depth !== null) {
      const error = positiveDistanceError(update.depth, "Post depth");
      if (error) return { ok: false, field: "depth", error };
    }
    if (
      update.setback !== undefined &&
      update.setback !== null &&
      (!Number.isFinite(update.setback) || update.setback < 0)
    ) {
      return {
        ok: false,
        field: "setback",
        error: "Post setback must be zero or a positive, finite number of millimetres.",
      };
    }
    const fields: string[] = [];
    if (update.colour !== undefined && (update.colour ?? undefined) !== post.colour) {
      post.colour = update.colour ?? undefined;
      fields.push("colour");
    }
    for (const field of ["depth", "setback"] as const) {
      const value = update[field];
      if (value === undefined || sameDistance(post[field], value)) continue;
      post[field] = value === null ? undefined : Distance.fromJson(value);
      fields.push(field);
    }
    if (fields.length > 0) this.onChange(this.#itemEdit(post, fields));
    return { ok: true };
  }
}
