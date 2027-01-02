import { BUILT_IN_COLOURS } from "../builtInColours";
import Ajv2020 from "ajv/dist/2020.js";
import type { ErrorObject, ValidateFunction } from "ajv";
import schema from "../../../schema.json";
import { isRoofEdgeId, roofEdgeIds } from "../roofEdgeIds";
import { isValidPositiveDistance, isValidPositionInMillimetres } from "../geom/Distance";
import { Point2D } from "../geom/Point2D";
import { DEFAULT_OPENING_HEIGHT_METRES, doorGlazingFields, positiveSashFields } from "../Opening";
import type {
  JsonBuilding,
  JsonColour,
  JsonDefaults,
  JsonFence,
  JsonGeoreference,
  JsonMeasuredFace,
  JsonMeasuredOpeningSide,
  JsonMeasuredPlace,
  JsonMeasurement,
  JsonMeasurementStart,
  JsonLevel,
  JsonMaterial,
  JsonOpening,
  JsonOpeningItem,
  JsonPlan,
  JsonRoof,
  JsonRoofDefaults,
  JsonRoom,
  JsonRoomDefaults,
  JsonSuggestion,
  JsonWall,
  JsonCeilingLight,
  JsonWallLight,
  MaterialType,
} from "./Document";

type PlanShell = Omit<
  JsonPlan,
  "buildings" | "fences" | "georeference" | "colours" | "materials" | "defaults" | "measurements" | "skippedSuggestions"
> & {
  skippedSuggestions?: unknown[];
  measurements?: unknown[];
  buildings?: unknown[];
  fences?: unknown[];
  colours?: unknown[];
  materials?: unknown[];
  georeference?: unknown;
  defaults?: unknown;
};
type BuildingShell = Omit<JsonBuilding, "levels" | "roofs" | "defaults"> & {
  levels: unknown[];
  roofs?: unknown[];
  defaults?: unknown;
};
type LevelShell = Omit<JsonLevel, "walls" | "rooms" | "defaults" | "ceilingLights" | "measurementStart"> & {
  walls?: unknown[];
  rooms?: unknown[];
  ceilingLights?: unknown[];
  measurementStart?: unknown;
  defaults?: unknown;
};
type WallShell = Omit<JsonWall, "openings" | "lights"> & { openings?: unknown[]; lights?: unknown[] };
type OpeningShell = Omit<JsonOpening, "contents"> & { contents?: unknown[] };
type RoomShell = Omit<JsonRoom, "defaults"> & { defaults?: unknown };

const buildingSchema = schema.properties.buildings.items;
const levelSchema = buildingSchema.properties.levels.items;
const wallSchema = schema.$defs.wall;
const roomSchema = schema.$defs.room;
const openingSchema = wallSchema.properties.openings.items;
const ajv = new Ajv2020({ strict: false, strictNumbers: true, allErrors: true });
// Children and defaults are validated separately so that a problem in one doesn't discard the whole parent
const shallowSchema = <T extends { properties: object }>(source: T, children: string[]) => {
  const properties: Record<string, unknown> = { ...source.properties };
  for (const child of children) properties[child] = { type: "array" };
  if ("defaults" in properties) properties.defaults = {};
  return { ...source, properties, $defs: schema.$defs };
};

const validatePlan = ajv.compile<PlanShell>({
  ...shallowSchema(schema, ["fences", "buildings", "colours", "materials", "measurements"]),
  properties: {
    ...schema.properties,
    fences: { type: "array" },
    buildings: { type: "array" },
    colours: { type: "array" },
    materials: { type: "array" },
    measurements: { type: "array" },
    skippedSuggestions: { type: "array" },
    georeference: {},
    defaults: {},
  },
});
const validateDefaults = ajv.compile<JsonDefaults>({ ...schema.$defs.defaults, $defs: schema.$defs });
const validatePlanDefaults = ajv.compile<JsonDefaults>({ ...schema.$defs.planDefaults, $defs: schema.$defs });
const validateRoomDefaults = ajv.compile<JsonRoomDefaults>({ ...schema.$defs.roomDefaults, $defs: schema.$defs });
const validateGeoreference = ajv.compile<JsonGeoreference>(schema.properties.georeference);
const validateSuggestion = ajv.compile<JsonSuggestion>(schema.properties.skippedSuggestions.items);
const validateColour = ajv.compile<JsonColour>(schema.properties.colours.items);
const validateMaterial = ajv.compile<JsonMaterial>({ ...schema.$defs.material, $defs: schema.$defs });
const validateFence = ajv.compile<JsonFence>({ ...schema.properties.fences.items, $defs: schema.$defs });
const validateBuilding = ajv.compile<BuildingShell>(shallowSchema(buildingSchema, ["levels", "roofs"]));
// A roof's defaults are checked on their own, as a room's are, so that a mistake in them doesn't lose the roof
const validateRoof = ajv.compile<JsonRoof>({
  ...schema.$defs.roof,
  properties: { ...schema.$defs.roof.properties, defaults: {} },
  $defs: schema.$defs,
});
const validateRoofDefaults = ajv.compile<JsonRoofDefaults>({ ...schema.$defs.roofDefaults, $defs: schema.$defs });
const validateLevel = ajv.compile<LevelShell>(
  shallowSchema({ ...levelSchema, properties: { ...levelSchema.properties, measurementStart: {} } }, [
    "walls",
    "rooms",
    "ceilingLights",
  ]),
);
const validateWall = ajv.compile<WallShell>(shallowSchema(wallSchema, ["openings", "lights"]));
const validateCeilingLight = ajv.compile<JsonCeilingLight>({ ...schema.$defs.ceilingLight, $defs: schema.$defs });
// What each end was taken to is checked on its own, as it says what kind it is by its properties
const validateMeasurement = ajv.compile<Omit<JsonMeasurement, "from" | "to"> & { from: object; to: object }>({
  ...schema.$defs.measurement,
  properties: { ...schema.$defs.measurement.properties, from: { type: "object" }, to: { type: "object" } },
  $defs: schema.$defs,
});
const placeValidator = (
  kind:
    | "measuredFace"
    | "measuredWallEnd"
    | "measuredFenceFace"
    | "measuredFenceEnd"
    | "measuredCorner"
    | "measuredOpeningSide"
    | "measuredFloor",
) => ajv.compile<JsonMeasuredPlace>({ ...schema.$defs[kind], $defs: schema.$defs });
const placeValidators = {
  wall: { face: placeValidator("measuredFace"), end: placeValidator("measuredWallEnd") },
  fence: { face: placeValidator("measuredFenceFace"), end: placeValidator("measuredFenceEnd") },
  corner: placeValidator("measuredCorner"),
  opening: placeValidator("measuredOpeningSide"),
  floor: placeValidator("measuredFloor"),
};
const validatorOfPlace = (place: object) =>
  "corner" in place
    ? placeValidators.corner
    : "opening" in place
      ? placeValidators.opening
      : "floor" in place
        ? placeValidators.floor
        : placeValidators["fence" in place ? "fence" : "wall"]["end" in place ? "end" : "face"];
const isWallFace = (place: JsonMeasuredPlace): place is JsonMeasuredFace => "wall" in place && "face" in place;
const isOpeningSide = (place: JsonMeasuredPlace): place is JsonMeasuredOpeningSide => "opening" in place;
const validateMeasurementStart = ajv.compile<JsonMeasurementStart>({
  ...schema.$defs.measurementStart,
  $defs: schema.$defs,
});
const validateWallLight = ajv.compile<JsonWallLight>({ ...schema.$defs.wallLight, $defs: schema.$defs });
const validateRoom = ajv.compile<RoomShell>(shallowSchema(roomSchema, []));
const validateOpening = ajv.compile<OpeningShell>(shallowSchema(openingSchema, ["contents"]));
const openingItemSchemas = openingSchema.properties.contents.items.anyOf;
const openingItemValidators = {
  StandardDoor: ajv.compile<JsonOpeningItem>({ ...openingItemSchemas[0], $defs: schema.$defs }),
  SlidingDoor: ajv.compile<JsonOpeningItem>({ ...openingItemSchemas[1], $defs: schema.$defs }),
  Window: ajv.compile<JsonOpeningItem>({ ...openingItemSchemas[2], $defs: schema.$defs }),
  Post: ajv.compile<JsonOpeningItem>({ ...openingItemSchemas[3], $defs: schema.$defs }),
};

const describeError = (error: ErrorObject | undefined) => {
  if (!error) return "invalid value";
  if (error.keyword === "required") return `missing required property '${error.params.missingProperty}'`;
  if (error.keyword === "unevaluatedProperties") return `unexpected property '${error.params.unevaluatedProperty}'`;
  if (error.keyword === "additionalProperties") return `unexpected property '${error.params.additionalProperty}'`;
  return `${error.instancePath || "value"} ${error.message ?? "is invalid"}`;
};

const isValid = <T>(validator: ValidateFunction<T>, value: unknown, path: string, warnings: string[]): value is T => {
  if (validator(value)) return true;
  const errors = validator.errors ?? [];
  const invalid = errors.find(
    (error) => error.keyword !== "unevaluatedProperties" && error.keyword !== "additionalProperties",
  );
  if (invalid || errors.length === 0) {
    warnings.push(`${path}: ${describeError(invalid)}; ignored.`);
    return false;
  }
  for (const error of errors) {
    warnings.push(`${path}${error.instancePath}: ${describeError(error)}; property ignored.`);
  }
  return true;
};

const validDimensions = (values: Record<string, number | undefined>, path: string, warnings: string[]) => {
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && !isValidPositiveDistance(value)) {
      warnings.push(`${path}: ${name} is too small to save as a positive distance; ignored.`);
      return false;
    }
  }
  return true;
};

const validLine = (start: JsonFence["start"], end: JsonFence["end"], path: string, warnings: string[]) => {
  if (![...start, ...end].every(isValidPositionInMillimetres)) {
    warnings.push(`${path}: position cannot be accurately represented in integer millimetres; ignored.`);
    return false;
  }
  const from = Point2D.fromJson(start);
  const to = Point2D.fromJson(end);
  const dx = to.x.metres - from.x.metres;
  const dy = to.y.metres - from.y.metres;
  const length = Math.sqrt(dx * dx + dy * dy);
  if (!Number.isFinite(length) || length === 0) {
    warnings.push(`${path}: start and end must define a finite, non-zero line; ignored.`);
    return false;
  }
  return true;
};

const duplicate = <T>(seen: Set<T>, value: T, label: string, path: string, warnings: string[]) => {
  if (seen.has(value)) {
    warnings.push(`${path}: duplicate ${label} '${value}'; ignored.`);
    return true;
  }
  seen.add(value);
  return false;
};

const COLOUR_KEYS = new Set(["colour"]);

// Returns a copy without references to colours that aren't defined in the plan. Arrays are left alone, as the
// objects within them are checked as they are validated.
const withKnownColours = <T>(value: T, path: string, colourIds: ReadonlySet<string>, warnings: string[]): T => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (COLOUR_KEYS.has(key) && typeof child === "string" && !colourIds.has(child)) {
      warnings.push(`${path}.${key}: unknown colour '${child}'; ignored.`);
    } else {
      result[key] = withKnownColours(child, `${path}.${key}`, colourIds, warnings);
    }
  }
  return result as T;
};

/** What defaults can refer to: the ids of colours, and of materials with their types. */
export type KnownReferences = { colours: ReadonlySet<string>; materials: ReadonlyMap<string, MaterialType> };

// Returns a copy without materials for floor coverings that aren't defined in the plan, or are of another type
const withKnownMaterials = <T extends JsonDefaults>(
  value: T,
  path: string,
  materials: KnownReferences["materials"],
  warnings: string[],
): T => {
  const covering = value.floor?.covering;
  if (!covering) return value;
  const kept = { ...covering };
  for (const type of ["carpet", "vinyl"] as const) {
    const { material, ...rest } = covering[type] ?? {};
    if (material === undefined || materials.get(material) === type) continue;
    const problem = materials.has(material) ? `material '${material}' isn't ${type}` : `unknown material '${material}'`;
    warnings.push(`${path}.floor.covering.${type}.material: ${problem}; ignored.`);
    kept[type] = rest;
  }
  return { ...value, floor: { ...value.floor, covering: kept } };
};

// Unknown properties are warned about by isValid; they must not be carried into the model, which writes them back out
const withoutUnknownProperties = <T>(value: T, errors: readonly ErrorObject[] | null | undefined): T => {
  const copy = structuredClone(value);
  for (const error of errors ?? []) {
    if (error.keyword !== "unevaluatedProperties") continue;
    const parent = error.instancePath
      .split("/")
      .slice(1)
      .reduce<unknown>((object, key) => (object as Record<string, unknown> | undefined)?.[key], copy);
    if (parent !== null && typeof parent === "object")
      delete (parent as Record<string, unknown>)[error.params.unevaluatedProperty];
  }
  return copy;
};

// Removing unknown properties and colours can leave empty groups behind, which carry no information
const withoutEmptyObjects = <T extends object>(value: T): T | undefined => {
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const kept = child !== null && typeof child === "object" ? withoutEmptyObjects(child) : child;
    if (kept !== undefined) result[key] = kept;
  }
  return Object.keys(result).length === 0 ? undefined : (result as T);
};

const validDefaults = <T extends JsonDefaults>(
  validator: ValidateFunction<T>,
  input: unknown,
  path: string,
  known: KnownReferences,
  warnings: string[],
): T | undefined => {
  if (input === undefined) return undefined;
  if (!isValid(validator, input, path, warnings)) return undefined;
  const value = withoutUnknownProperties(input, validator.errors);
  const dimensions: Record<string, number | undefined> = {
    "wall.timberFramed.width": value.wall?.timberFramed?.width,
    "wall.timberFramed.studCentreSpacing": value.wall?.timberFramed?.studCentreSpacing,
    "interiorWall.lining.plasterboard.thickness": value.interiorWall?.lining?.plasterboard?.thickness,
    "ceiling.height": value.ceiling?.height,
    "door.thickness": value.door?.thickness,
    "post.depth": value.post?.depth,
    ...Object.fromEntries(positiveSashFields.map((field) => [`window.sash.${field}`, value.window?.sash?.[field]])),
    "window.glazingBars.width": value.window?.glazingBars?.width,
    "window.glazingBars.depth": value.window?.glazingBars?.depth,
    ...Object.fromEntries(doorGlazingFields.map((field) => [`door.glazing.${field}`, value.door?.glazing?.[field]])),
    "door.glazing.glazingBars.width": value.door?.glazing?.glazingBars?.width,
    "door.glazing.glazingBars.depth": value.door?.glazing?.glazingBars?.depth,
  };
  return validDimensions(dimensions, path, warnings)
    ? withoutEmptyObjects(
        withKnownMaterials(withKnownColours(value, path, known.colours, warnings), path, known.materials, warnings),
      )
    : undefined;
};

/**
 * Checks defaults being saved from the editor, as when loading: returns the reasons they can't be saved, which are
 * empty when they can.
 */
export const defaultsProblems = (
  input: object,
  scope: "plan" | "room" | "roof" | "other",
  known: KnownReferences,
): string[] => {
  const warnings: string[] = [];
  const validator: ValidateFunction<JsonDefaults> =
    scope === "plan"
      ? validatePlanDefaults
      : scope === "room"
        ? validateRoomDefaults
        : scope === "roof"
          ? (validateRoofDefaults as ValidateFunction<JsonDefaults>)
          : validateDefaults;
  const valid = validDefaults(validator, input, "defaults", known, warnings);
  return valid === undefined && warnings.length === 0 ? ["These defaults can't be saved."] : warnings;
};

const withoutRoofs = ({ roofs: _unvalidated, ...rest }: BuildingShell) => rest;

const withDefaults = <T extends object>(shell: T & { defaults?: unknown }, defaults: object | undefined) => {
  const { defaults: _unvalidated, ...rest } = shell;
  return { ...rest, ...(defaults === undefined ? {} : { defaults }) };
};

export const validatePlanJson = (input: unknown): { document: JsonPlan; warnings: string[] } => {
  const warnings: string[] = [];
  if (!isValid(validatePlan, input, "plan", warnings)) return { document: {}, warnings };
  const georeference =
    input.georeference !== undefined && isValid(validateGeoreference, input.georeference, "georeference", warnings)
      ? input.georeference
      : undefined;

  // Checked one by one, so that one from a newer version of the app doesn't lose the plan
  const skippedSuggestions: JsonSuggestion[] = [];
  (input.skippedSuggestions ?? []).forEach((value, index) => {
    if (!isValid(validateSuggestion, value, `skippedSuggestions[${index}]`, warnings)) return;
    if (!skippedSuggestions.includes(value)) skippedSuggestions.push(value);
  });

  const colours: JsonColour[] = [];
  const colourIds = new Set<string>();
  (input.colours ?? []).forEach((value, index) => {
    const path = `colours[${index}]`;
    if (!isValid(validateColour, value, path, warnings)) return;
    if (duplicate(colourIds, value.id, "colour id", path, warnings)) return;
    colours.push({
      id: value.id,
      name: value.name,
      ...(value.description === undefined ? {} : { description: value.description }),
      value: value.value,
    });
  });

  // References can also name built-in colours
  for (const builtIn of BUILT_IN_COLOURS) colourIds.add(builtIn.id);

  const materials: JsonMaterial[] = [];
  const materialIds = new Set<string>();
  (input.materials ?? []).forEach((value, index) => {
    const path = `materials[${index}]`;
    if (!isValid(validateMaterial, value, path, warnings)) return;
    if (duplicate(materialIds, value.id, "material id", path, warnings)) return;
    materials.push(withoutUnknownProperties(value, validateMaterial.errors));
  });
  const known: KnownReferences = {
    colours: colourIds,
    materials: new Map(materials.map(({ id, type }) => [id, type])),
  };

  // Ids are unique for each type of item across the plan
  const buildingIds = new Set<string>();
  const levelIds = new Set<string>();
  const roomIds = new Set<string>();
  const roomPaths = new Map<JsonRoom, string>();
  const roofIds = new Set<string>();
  const wallIds = new Set<string>();
  const openingIds = new Set<string>();
  const itemIds = new Set<string>();
  const fenceIds = new Set<string>();
  const lightIds = new Set<string>();
  const measurementIds = new Set<string>();

  const fences: JsonFence[] = [];
  (input.fences ?? []).forEach((value, index) => {
    const path = `fences[${index}]`;
    if (!isValid(validateFence, value, path, warnings)) return;
    if (!validDimensions({ width: value.width, height: value.height }, path, warnings)) return;
    if (!validLine(value.start, value.end, path, warnings)) return;
    if (duplicate(fenceIds, value.id, "fence id", path, warnings)) return;
    fences.push(withKnownColours(value, path, colourIds, warnings));
  });

  const buildings: JsonBuilding[] = [];
  (input.buildings ?? []).forEach((buildingValue, buildingIndex) => {
    const buildingPath = `buildings[${buildingIndex}]`;
    if (!isValid(validateBuilding, buildingValue, buildingPath, warnings)) return;
    if (duplicate(buildingIds, buildingValue.id, "building id", buildingPath, warnings)) return;
    const levels: JsonLevel[] = [];
    const levelNumbers = new Set<number>();
    buildingValue.levels.forEach((levelValue, levelIndex) => {
      const levelPath = `${buildingPath}.levels[${levelIndex}]`;
      if (!isValid(validateLevel, levelValue, levelPath, warnings)) return;
      if (!validDimensions({ totalHeight: levelValue.totalHeight }, levelPath, warnings)) return;
      if (duplicate(levelNumbers, levelValue.number, "level number", levelPath, warnings)) return;
      if (duplicate(levelIds, levelValue.id, "level id", levelPath, warnings)) return;

      const walls: JsonWall[] = [];
      const isOnLevel = (id: string) => walls.some((wall) => wall.id === id);
      (levelValue.walls ?? []).forEach((wallValue, wallIndex) => {
        const wallPath = `${levelPath}.walls[${wallIndex}]`;
        if (!isValid(validateWall, wallValue, wallPath, warnings)) return;
        if (
          !validDimensions(
            { width: wallValue.width, studCentreSpacing: wallValue.studCentreSpacing },
            wallPath,
            warnings,
          )
        )
          return;
        if (!validLine(wallValue.start, wallValue.end, wallPath, warnings)) return;
        if (duplicate(wallIds, wallValue.id, "wall id", wallPath, warnings)) return;

        const openings: JsonOpening[] = [];
        (wallValue.openings ?? []).forEach((openingValue, openingIndex) => {
          const openingPath = `${wallPath}.openings[${openingIndex}]`;
          if (!isValid(validateOpening, openingValue, openingPath, warnings)) return;
          if (!validDimensions({ width: openingValue.width, height: openingValue.height }, openingPath, warnings))
            return;
          if (
            !isValidPositionInMillimetres(openingValue.distanceAlongWall) ||
            (openingValue.distanceFromFloor !== undefined &&
              !isValidPositionInMillimetres(openingValue.distanceFromFloor))
          ) {
            warnings.push(`${openingPath}: position cannot be accurately represented in integer millimetres; ignored.`);
            return;
          }
          if (duplicate(openingIds, openingValue.id, "opening id", openingPath, warnings)) return;
          const contents: JsonOpeningItem[] = [];
          (openingValue.contents ?? []).forEach((item, itemIndex) => {
            const itemPath = `${openingPath}.contents[${itemIndex}]`;
            const type = item !== null && typeof item === "object" && "type" in item ? item.type : undefined;
            if (type !== "StandardDoor" && type !== "SlidingDoor" && type !== "Window" && type !== "Post") {
              const reason =
                typeof type === "string"
                  ? `unknown opening item type '${type}'`
                  : "missing or invalid opening item type";
              warnings.push(`${itemPath}: ${reason}; ignored.`);
              return;
            }
            if (!isValid(openingItemValidators[type], item, itemPath, warnings)) return;
            if (
              !validDimensions(
                {
                  width: item.width,
                  height: item.height,
                  ...(item.type === "StandardDoor" || item.type === "SlidingDoor"
                    ? {
                        thickness: item.thickness,
                        ...Object.fromEntries(
                          doorGlazingFields.map((field) => [`glazing.${field}`, item.glazing?.[field]]),
                        ),
                        "glazing.midRail.height": item.glazing?.midRail?.height,
                        "glazing.midRail.width": item.glazing?.midRail?.width,
                        "glazing.glazingBars.width": item.glazing?.glazingBars?.width,
                        "glazing.glazingBars.depth": item.glazing?.glazingBars?.depth,
                      }
                    : {}),
                  ...(item.type === "Post" ? { depth: item.depth } : {}),
                },
                itemPath,
                warnings,
              )
            )
              return;
            if (
              item.type === "Window" &&
              item.sash &&
              !validDimensions(
                Object.fromEntries(positiveSashFields.map((field) => [field, item.sash?.[field]])),
                `${itemPath}.sash`,
                warnings,
              )
            )
              return;
            if (
              item.type === "Window" &&
              item.glazingBars &&
              !validDimensions(
                { width: item.glazingBars.width, depth: item.glazingBars.depth },
                `${itemPath}.glazingBars`,
                warnings,
              )
            )
              return;
            if (
              (item.x !== undefined && !isValidPositionInMillimetres(item.x)) ||
              (item.y !== undefined && !isValidPositionInMillimetres(item.y))
            ) {
              warnings.push(`${itemPath}: position cannot be accurately represented in integer millimetres; ignored.`);
              return;
            }
            const height = openingValue.height ?? DEFAULT_OPENING_HEIGHT_METRES * 1000;
            if (
              (item.x ?? 0) + (item.width ?? openingValue.width) > openingValue.width ||
              (item.y ?? 0) + (item.height ?? height) > height
            ) {
              warnings.push(`${itemPath}: item extends outside the opening; ignored.`);
              return;
            }
            if (duplicate(itemIds, item.id, "door, window or post id", itemPath, warnings)) return;
            contents.push(withKnownColours(item, itemPath, colourIds, warnings));
          });
          openings.push({ ...withKnownColours(openingValue, openingPath, colourIds, warnings), contents });
        });
        const lights: JsonWallLight[] = [];
        (wallValue.lights ?? []).forEach((lightValue, lightIndex) => {
          const lightPath = `${wallPath}.lights[${lightIndex}]`;
          if (!isValid(validateWallLight, lightValue, lightPath, warnings)) return;
          if (
            !isValidPositionInMillimetres(lightValue.distanceAlongWall) ||
            (lightValue.distanceFromFloor !== undefined && !isValidPositionInMillimetres(lightValue.distanceFromFloor))
          ) {
            warnings.push(`${lightPath}: position cannot be accurately represented in integer millimetres; ignored.`);
            return;
          }
          if (duplicate(lightIds, lightValue.id, "light id", lightPath, warnings)) return;
          lights.push(lightValue);
        });
        walls.push({
          ...withKnownColours(wallValue, wallPath, colourIds, warnings),
          openings,
          lights: wallValue.lights === undefined ? undefined : lights,
        });
      });

      const rooms: JsonRoom[] = [];
      (levelValue.rooms ?? []).forEach((roomValue, roomIndex) => {
        const roomPath = `${levelPath}.rooms[${roomIndex}]`;
        if (!isValid(validateRoom, roomValue, roomPath, warnings)) return;
        if (!validDimensions({ fontSize: roomValue.label?.fontSize }, roomPath, warnings)) return;
        if (roomValue.label?.position && !roomValue.label.position.every(isValidPositionInMillimetres)) {
          warnings.push(
            `${roomPath}: label position cannot be accurately represented in integer millimetres; ignored.`,
          );
          return;
        }
        // Roofs' edges are checked once the roofs are read
        const missing = roomValue.walls.find(({ ref }) => !isOnLevel(ref) && !isRoofEdgeId(ref));
        if (missing) {
          warnings.push(`${roomPath}: references unknown wall '${missing.ref}'; ignored.`);
          return;
        }
        if (duplicate(roomIds, roomValue.id, "room id", roomPath, warnings)) return;
        const room = withDefaults(
          roomValue,
          validDefaults(validateRoomDefaults, roomValue.defaults, `${roomPath}.defaults`, known, warnings),
        );
        roomPaths.set(room, roomPath);
        rooms.push(room);
      });
      const ceilingLights: JsonCeilingLight[] = [];
      (levelValue.ceilingLights ?? []).forEach((lightValue, lightIndex) => {
        const lightPath = `${levelPath}.ceilingLights[${lightIndex}]`;
        if (!isValid(validateCeilingLight, lightValue, lightPath, warnings)) return;
        if (!validDimensions({ drop: lightValue.drop }, lightPath, warnings)) return;
        if (!lightValue.position.every(isValidPositionInMillimetres)) {
          warnings.push(`${lightPath}: position cannot be accurately represented in integer millimetres; ignored.`);
          return;
        }
        if (duplicate(lightIds, lightValue.id, "light id", lightPath, warnings)) return;
        ceilingLights.push(lightValue);
      });
      let measurementStart: JsonMeasurementStart | undefined;
      const { measurementStart: startValue } = levelValue;
      const startPath = `${levelPath}.measurementStart`;
      if (startValue !== undefined && isValid(validateMeasurementStart, startValue, startPath, warnings)) {
        const missing = startValue.walls.find((id) => !isOnLevel(id));
        if (missing === undefined) measurementStart = startValue;
        else warnings.push(`${startPath}: references unknown wall '${missing}'; ignored.`);
      }
      levels.push(
        withDefaults(
          {
            ...levelValue,
            walls,
            rooms,
            ceilingLights: levelValue.ceilingLights === undefined ? undefined : ceilingLights,
            measurementStart,
          },
          validDefaults(validateDefaults, levelValue.defaults, `${levelPath}.defaults`, known, warnings),
        ),
      );
    });
    const roofs: JsonRoof[] = [];
    (buildingValue.roofs ?? []).forEach((roofValue, roofIndex) => {
      const roofPath = `${buildingPath}.roofs[${roofIndex}]`;
      if (!isValid(validateRoof, roofValue, roofPath, warnings)) return;
      const level = levels.find((candidate) => candidate.id === roofValue.level);
      if (!level) {
        warnings.push(`${roofPath}: references unknown level '${roofValue.level}'; ignored.`);
        return;
      }
      const missing = roofValue.edges.find(({ ref }) => !level.walls?.some((wall) => wall.id === ref));
      if (missing) {
        warnings.push(`${roofPath}: references unknown wall '${missing.ref}'; ignored.`);
        return;
      }
      if (duplicate(roofIds, roofValue.id, "roof id", roofPath, warnings)) return;
      roofs.push(
        withDefaults(
          roofValue,
          validDefaults(validateRoofDefaults, roofValue.defaults, `${roofPath}.defaults`, known, warnings),
        ),
      );
    });
    for (const level of levels) {
      const edges = new Set(
        roofs
          .filter((roof) => levels.some(({ id, number }) => id === roof.level && number < level.number))
          .flatMap((roof) =>
            roofEdgeIds(
              roof.id,
              roof.edges.map(({ ref }) => ref),
            ),
          ),
      );
      level.rooms = level.rooms?.filter((room) => {
        const missing = room.walls.find(({ ref }) => isRoofEdgeId(ref) && !edges.has(ref));
        if (missing) warnings.push(`${roomPaths.get(room)}: references unknown roof edge '${missing.ref}'; ignored.`);
        return !missing;
      });
    }
    buildings.push(
      withDefaults(
        { ...withoutRoofs(buildingValue), levels, ...(buildingValue.roofs === undefined ? {} : { roofs }) },
        validDefaults(validateDefaults, buildingValue.defaults, `${buildingPath}.defaults`, known, warnings),
      ),
    );
  });

  const buildingOfWall = new Map(
    buildings.flatMap((building) =>
      building.levels.flatMap((level) => (level.walls ?? []).map(({ id }) => [id, building] as const)),
    ),
  );
  const wallOfOpening = new Map(
    buildings.flatMap((building) =>
      building.levels.flatMap((level) =>
        (level.walls ?? []).flatMap((wall) => (wall.openings ?? []).map(({ id }) => [id, { wall, level }] as const)),
      ),
    ),
  );
  /** Why a measurement with an opening at either end can't be read, or undefined if it can. */
  const openingMeasurementProblem = (places: readonly [JsonMeasuredPlace, JsonMeasuredPlace]) => {
    const sides = places.filter(isOpeningSide);
    const faces = places.filter(isWallFace);
    const floors = places.filter((place) => "floor" in place);
    if (
      sides.length + faces.length + floors.length < 2 ||
      faces.some(({ distanceAlong }) => distanceAlong !== undefined)
    ) {
      return "this version of the app can only read measurements of openings along their walls, or up to them";
    }
    const isUp = (place: JsonMeasuredPlace) =>
      "floor" in place || (isOpeningSide(place) && (place.side === "head" || place.side === "bottom"));
    if (isUp(places[0]) !== isUp(places[1])) {
      return "can't measure between the left or right of an opening and a head, bottom or floor";
    }
    const unknown = sides.find(({ opening }) => !wallOfOpening.has(opening));
    if (unknown) return `references unknown opening '${unknown.opening}'`;
    const { wall, level } = wallOfOpening.get(sides[0].opening)!;
    if (sides.some(({ opening }) => wallOfOpening.get(opening)!.wall !== wall)) {
      return "this version of the app can only read measurements between openings in one wall";
    }
    if (sides.length === 2 && sides[0].opening === sides[1].opening && sides[0].side === sides[1].side) {
      return "measures from a side to itself";
    }
    for (const face of faces) {
      if (!buildingOfWall.has(face.wall)) return `references unknown wall '${face.wall}'`;
      if (face.wall === wall.id) return "measures an opening from a face of its own wall";
      if (!level.walls?.some(({ id }) => id === face.wall)) {
        return "this version of the app can only measure openings from walls on their level";
      }
    }
  };
  const measurements: JsonMeasurement[] = [];
  (input.measurements ?? []).forEach((value, index) => {
    const path = `measurements[${index}]`;
    if (!isValid(validateMeasurement, value, path, warnings)) return;
    const { from, to } = value;
    if (!isValid(validatorOfPlace(from), from, `${path}.from`, warnings)) return;
    if (!isValid(validatorOfPlace(to), to, `${path}.to`, warnings)) return;
    if ("opening" in from || "opening" in to) {
      const problem = openingMeasurementProblem([from, to]);
      if (problem) {
        warnings.push(`${path}: ${problem}; ignored.`);
        return;
      }
      if (duplicate(measurementIds, value.id, "measurement id", path, warnings)) return;
      measurements.push({ ...value, from, to });
      return;
    }
    // Leaving it out also keeps the plan from being saved without it (`PlanFormat.incomplete`)
    if (!isWallFace(from) || !isWallFace(to) || to.distanceAlong !== undefined) {
      warnings.push(`${path}: this version of the app can only read measurements straight between walls; ignored.`);
      return;
    }
    const missing = [from, to].find(({ wall }) => !buildingOfWall.has(wall));
    if (missing) {
      warnings.push(`${path}: references unknown wall '${missing.wall}'; ignored.`);
      return;
    }
    if (buildingOfWall.get(from.wall) !== buildingOfWall.get(to.wall)) {
      warnings.push(`${path}: this version of the app can only read measurements within a building; ignored.`);
      return;
    }
    if (from.wall === to.wall && from.face === to.face) {
      warnings.push(`${path}: measures from a face to itself; ignored.`);
      return;
    }
    if (duplicate(measurementIds, value.id, "measurement id", path, warnings)) return;
    measurements.push({ ...value, from, to });
  });

  return {
    document: withDefaults(
      {
        ...input,
        georeference,
        colours,
        materials,
        skippedSuggestions,
        fences,
        measurements: input.measurements === undefined ? undefined : measurements,
        buildings,
      },
      validDefaults(validatePlanDefaults, input.defaults, "defaults", known, warnings),
    ),
    warnings,
  };
};
