export type JsonGeoreference = { latitude: number; longitude: number; bearing: number };
export type JsonColour = { id: string; name: string; description?: string; value: string };
/** What the app can suggest adding to a plan next (`src/model/suggestions.ts`). */
export type JsonSuggestion =
  | "walls"
  | "rooms"
  | "openings"
  | "roof"
  | "cladding"
  | "linings"
  | "floorStructure"
  | "floorCoverings"
  | "lights"
  | "location";
export type JsonPlan = {
  $schema?: string;
  /** See `PLAN_FORMAT_VERSION`. Missing means 1. */
  formatVersion?: number;
  georeference?: JsonGeoreference;
  colours?: JsonColour[];
  materials?: JsonMaterial[];
  defaults?: JsonDefaults;
  skippedSuggestions?: JsonSuggestion[];
  fences?: JsonFence[];
  measurements?: JsonMeasurement[];
  buildings?: JsonBuilding[];
};

export type JsonColourRef = string;

export type MaterialType = "carpet" | "vinyl";
/** A picture of a surface that can be repeated, in the textures folder, and the size of what it covers in millimetres. */
export type JsonTexture = { file: string; width: number; height: number };
export type JsonMaterial = {
  id: string;
  name: string;
  description?: string;
  type: MaterialType;
  /** A hex value, for where the texture isn't shown. */
  plainColour: string;
  texture: JsonTexture;
};
export type JsonMaterialRef = string;
export type JsonColourProperties = { colour?: JsonColourRef };
export type CeilingLiningType = "none" | "plasterboard";
/** Ceiling lining defaults: the type, and the other values grouped by type. */
export type JsonCeilingLiningDefaults = {
  type?: CeilingLiningType;
  plasterboard?: { thickness?: number; colour?: JsonColourRef };
};
export type JsonCeilingProperties = { colour?: JsonColourRef; height?: number; lining?: JsonCeilingLiningDefaults };
export type FloorStructureType = "none" | "joists" | "slab";
export type DeckingType = "none" | "particleboard" | "plywood";
export type JsonDeckingProperties = { thickness?: number; colour?: JsonColourRef };
/** Decking defaults: the type, and the other values grouped by type. */
export type JsonDeckingDefaults = {
  type?: DeckingType;
  particleboard?: JsonDeckingProperties;
  plywood?: JsonDeckingProperties;
};
export type JsonJoists = {
  depth?: number;
  width?: number;
  centreSpacing?: number;
  direction?: number;
  colour?: JsonColourRef;
  decking?: JsonDeckingDefaults;
};
/** A thickening along a slab's edge, under the walls with no floor beyond them. */
export type JsonFooting = { width?: number; depth?: number };
export type JsonSlab = { thickness?: number; colour?: JsonColourRef; footing?: JsonFooting };
/** Defaults for a floor's structure, below its surface: the type, and the other values grouped by type. */
export type JsonFloorStructure = { type?: FloorStructureType; joists?: JsonJoists; slab?: JsonSlab };
export type FloorCoveringType = "none" | "carpet" | "vinyl";
/** Has a colour or a material, but not both. */
export type JsonFloorCoveringProperties = { thickness?: number; colour?: JsonColourRef; material?: JsonMaterialRef };
/** Defaults for what is laid on a floor's surface: the type, and the other values grouped by type. */
export type JsonFloorCovering = {
  type?: FloorCoveringType;
  carpet?: JsonFloorCoveringProperties;
  vinyl?: JsonFloorCoveringProperties;
};
export type JsonFloorDefaults = { structure?: JsonFloorStructure; covering?: JsonFloorCovering };
/** A room's floor can also be lower than its level's, by `offset` millimetres. */
export type JsonRoomFloorDefaults = JsonFloorDefaults & { offset?: number };
export type JsonTrimProperties = { colour?: JsonColourRef };
/** The shape of a trim element's section; the other values of a shape are grouped under its name. */
export type TrimProfileType = "none" | "bevelled";
export type JsonSkirting = {
  type?: TrimProfileType;
  colour?: JsonColourRef;
  height?: number;
  thickness?: number;
  bevelled?: JsonBevel;
};
export type JsonCornice = {
  type?: TrimProfileType;
  colour?: JsonColourRef;
  height?: number;
  depth?: number;
  bevelled?: JsonBevel;
};
/** Interior trim: a colour shared by its elements, and the elements. */
export type JsonInteriorTrimProperties = JsonTrimProperties & { skirting?: JsonSkirting; cornice?: JsonCornice };
export type LiningSide = "head" | "left" | "right" | "bottom";
export type JsonLiningSideDefaults = {
  colour?: JsonColourRef;
  thickness?: number;
  interiorProjection?: number;
  exteriorProjection?: number;
};
export type JsonLiningDefaults = JsonLiningSideDefaults & Partial<Record<LiningSide, JsonLiningSideDefaults>>;
export type JsonOpeningLiningSide = {
  colour?: JsonColourRef;
  thickness?: number;
  projectionA?: number;
  projectionB?: number;
};
export type JsonOpeningLining = JsonOpeningLiningSide & Partial<Record<LiningSide, JsonOpeningLiningSide>>;
/** The parts of a door that can each have their own colour. */
export type DoorPart = "faceA" | "faceB" | "edges";
export type JsonDoorProperties = {
  colour?: JsonColourRef;
  faceA?: JsonColourProperties;
  faceB?: JsonColourProperties;
  edges?: JsonColourProperties;
  thickness?: number;
  glazing?: JsonDoorGlazing;
};
export type DoorGlazingType = "none" | "glazed";
/** Whether a door has glass, the frame of the door around it, and its glazing bars. */
export type JsonDoorGlazingProperties = {
  type?: DoorGlazingType;
  widthTop?: number;
  widthRight?: number;
  widthBottom?: number;
  widthLeft?: number;
  glassInset?: number;
  interior?: JsonBevel;
  exterior?: JsonBevel;
  glazingBars?: JsonGlazingBars;
};
/** A rail across a door: how far its underside is above the bottom of the door, and its width. */
export type JsonDoorMidRail = { height: number; width?: number };
export type JsonDoorGlazing = JsonDoorGlazingProperties & { lites?: JsonLites; midRail?: JsonDoorMidRail };
export type JsonDoorDefaults = {
  thickness?: number;
  glazing?: JsonDoorGlazingProperties;
  colour?: JsonColourRef;
  exterior?: JsonColourProperties;
};
export type WallType = "timberFramed" | "glazed";
/** What a glazed wall's frame is made of. */
export type GlazedMaterial = "aluminium" | "timber";
export type WallLiningType = "none" | "plasterboard";
/** Wall defaults, grouped by the wall's type. */
export type JsonWallDefaults = {
  timberFramed?: { width?: number; colour?: JsonColourRef; studCentreSpacing?: number; blockingRows?: number };
  glazed?: { material?: GlazedMaterial; width?: number; colour?: JsonColourRef; memberWidth?: number };
};
/** Wall lining defaults: the type, and the other values grouped by type. */
export type JsonWallLiningDefaults = {
  type?: WallLiningType;
  plasterboard?: { thickness?: number; colour?: JsonColourRef };
};
export type JsonInteriorWallProperties = { colour?: JsonColourRef; lining?: JsonWallLiningDefaults };
export type WallCladdingType = "none" | "weatherboard" | "profiledMetal";
export type WeatherboardProfile = "bevelBack";
/** Weatherboards, as measured from outside. */
export type JsonWeatherboardDefaults = {
  profile?: WeatherboardProfile;
  cover?: number;
  thickness?: number;
  topThickness?: number;
  cavity?: number;
  colour?: JsonColourRef;
};
export type ProfiledMetalProfile = "corrugate";
/** The shape of profiled metal sheet, as measured from outside, wherever it is used. */
export type JsonProfiledMetalSheet = { profile?: ProfiledMetalProfile; pitch?: number; depth?: number };
/** Profiled metal wall cladding, such as corrugated iron. */
export type JsonProfiledMetalCladdingDefaults = JsonProfiledMetalSheet & {
  direction?: "vertical" | "horizontal";
  cavity?: number;
  colour?: JsonColourRef;
};
/** Wall cladding defaults: the type, and the other values grouped by type. */
export type JsonWallCladdingDefaults = {
  type?: WallCladdingType;
  weatherboard?: JsonWeatherboardDefaults;
  profiledMetal?: JsonProfiledMetalCladdingDefaults;
};
/** Profiled metal roofing, such as corrugated iron, with its corrugations running down the slope. */
export type JsonProfiledMetalRoofingDefaults = JsonProfiledMetalSheet & { colour?: JsonColourRef };
export type RoofingType = "none" | "profiledMetal" | "polycarbonate";
/** Twin-wall polycarbonate sheet on aluminium glazing bars running down the slope. Millimetres. */
export type JsonPolycarbonateRoofingDefaults = {
  thickness?: number;
  colour?: JsonColourRef;
  bars?: { centreSpacing?: number; width?: number; depth?: number; colour?: JsonColourRef };
};
/** Roofing defaults: the type, and the other values grouped by type. */
export type JsonRoofingDefaults = {
  type?: RoofingType;
  profiledMetal?: JsonProfiledMetalRoofingDefaults;
  polycarbonate?: JsonPolycarbonateRoofingDefaults;
};
export type JsonRoofProperties = {
  colour?: JsonColourRef;
  /** Degrees. */
  pitch?: number;
  eavesOverhang?: number;
  gableOverhang?: number;
  roofing?: JsonRoofingDefaults;
  fascia?: JsonFasciaDefaults;
  soffit?: JsonSoffitDefaults;
  gutter?: JsonGutterDefaults;
  framing?: JsonRoofFramingDefaults;
};
/** The fascia along the eaves, and the barge boards along the verges. Millimetres. */
export type JsonFasciaDefaults = { depth?: number; thickness?: number; colour?: JsonColourRef };
export type SoffitType = "level" | "none";
/**
 * The lining under the eaves and verges. Millimetres; `height` is of the eaves soffit's underside above the floor of the
 * roof's level, and sets the eaves height of a roof without its own.
 */
export type JsonSoffitDefaults = { type?: SoffitType; height?: number; lip?: number; colour?: JsonColourRef };
export type GutterType = "none" | "ogee" | "quarterRound" | "box";
/** The gutters along the eaves. Millimetres. */
export type JsonGutterDefaults = { type?: GutterType; width?: number; height?: number; colour?: JsonColourRef };
export type RoofFramingType = "none" | "trusses";
export type PurlinType = "none" | "timber";
/** The timber that holds a roof up, grouped by its type, and the purlins on it. Millimetres; `direction` in degrees. */
export type JsonRoofFramingDefaults = {
  type?: RoofFramingType;
  colour?: JsonColourRef;
  trusses?: {
    centreSpacing?: number;
    direction?: number;
    thickness?: number;
    chordDepth?: number;
    webDepth?: number;
    hipGirderDistance?: number;
  };
  purlins?: { type?: PurlinType; centreSpacing?: number; width?: number; depth?: number };
};
export type JsonExteriorWallProperties = { colour?: JsonColourRef; cladding?: JsonWallCladdingDefaults };
export type JsonWindowProperties = { sash?: JsonSash; glazingBars?: JsonGlazingBars };

export type JsonDefaults = {
  interiorWall?: JsonInteriorWallProperties;
  exteriorWall?: JsonExteriorWallProperties;
  wall?: JsonWallDefaults;
  ceiling?: JsonCeilingProperties;
  floor?: JsonFloorDefaults;
  roof?: JsonRoofProperties;
  door?: JsonDoorDefaults;
  interiorTrim?: JsonInteriorTrimProperties;
  exteriorTrim?: JsonTrimProperties;
  openingLining?: JsonLiningDefaults;
  window?: JsonWindowProperties;
  post?: JsonPostProperties;
  light?: JsonLightProperties;
  /** Whether a room with no lights of its own is lit as if it had one. */
  defaultLighting?: boolean;
  measurement?: JsonMeasurementDefaults;
  /** Only in the plan's defaults, as fences belong to the plan. */
  fence?: JsonColourProperties;
};

export type JsonRoomDefaults = {
  interiorWall?: JsonInteriorWallProperties;
  /** Only used by a room that makes faces exterior: an outdoor room or an attic space. */
  exteriorWall?: JsonExteriorWallProperties;
  ceiling?: JsonCeilingProperties;
  floor?: JsonRoomFloorDefaults;
  interiorTrim?: JsonInteriorTrimProperties;
  light?: JsonLightProperties;
  defaultLighting?: boolean;
};

/** A fixed light's output in lumens and colour temperature in kelvin. */
export type JsonLightProperties = { lumens?: number; colourTemperature?: number };
export type CeilingLightMount = "recessed" | "surface" | "pendant";
export type JsonCeilingLight = JsonLightProperties & {
  id: string;
  name?: string;
  position: JsonPosition;
  mount?: CeilingLightMount;
  /** Millimetres from the ceiling to where a pendant's light comes from. */
  drop?: number;
};
export type JsonWallLight = JsonLightProperties & {
  id: string;
  name?: string;
  face: "A" | "B";
  distanceAlongWall: number;
  /** Millimetres from the level's structural floor surface to the light's centre. */
  distanceFromFloor?: number;
};

export type JsonOpeningFace = { trim?: JsonTrimProperties };

export type JsonFence = {
  id: string;
  name?: string;
  start: JsonPosition;
  end: JsonPosition;
  width?: number;
  height?: number;
  colour?: JsonColourRef;
};

export type JsonBuilding = {
  id: string;
  name: string;
  defaults?: JsonDefaults;
  /** Millimetres from the ground to the lowest level's structural floor surface. */
  heightAboveGround?: number;
  levels: JsonLevel[];
  roofs?: JsonRoof[];
};

export type RoofEdgeType = "sloped" | "gable";
export type JsonRoofEdge = { ref: string; type?: RoofEdgeType; pitch?: number; overhang?: number };
export type JsonRoof = {
  id: string;
  name: string;
  /** The id of the level whose walls it sits on. */
  level: JsonLevel["id"];
  pitch?: number;
  overhang?: number;
  /** Millimetres above the level's floor, of the plane at the eaves line. */
  eavesHeight?: number;
  edges: JsonRoofEdge[];
  defaults?: JsonRoofDefaults;
};

/** A roof's own scope of defaults: only its finishes and framing, as its pitch and overhangs are set on the roof. */
export type JsonRoofDefaults = {
  roof?: Pick<JsonRoofProperties, "colour" | "roofing" | "fascia" | "soffit" | "gutter" | "framing">;
};

export type MeasurementMethod = "tape" | "laser";
/** For each method, how far out measurements could be, either way, in millimetres. */
export type JsonMeasurementDefaults = { [method in MeasurementMethod]?: { tolerance?: number } };
/** What a measurement was taken to: a face's finished surface, or the wall's core. */
export type MeasuredSurface = "finished" | "core";
/** A face of a wall as a whole or, with `distanceAlong`, the point that far along it from the start of the wall. */
export type JsonMeasuredFace = { wall: string; face: "A" | "B"; surface?: MeasuredSurface; distanceAlong?: number };
/** A side of an opening: left and right go by the wall's direction, viewed from face A. */
export type JsonMeasuredOpeningSide = {
  opening: string;
  side: "head" | "left" | "right" | "bottom";
  /** The opening's lining, or the wall's core around it. */
  surface?: MeasuredSurface;
};
/** The floor below an opening, on one side of its wall: the top of its covering, or the bare structural floor. */
export type JsonMeasuredFloor = { floor: "A" | "B"; surface?: MeasuredSurface };
/** What an end of a measurement was taken to. The app only reads faces of walls, and openings and floors, so far. */
export type JsonMeasuredPlace =
  | JsonMeasuredFace
  | { wall: string; end: "start" | "end" }
  | { fence: string; face: "A" | "B"; distanceAlong?: number }
  | { fence: string; end: "start" | "end" }
  | { corner: [Omit<JsonMeasuredFace, "distanceAlong">, Omit<JsonMeasuredFace, "distanceAlong">] }
  | JsonMeasuredOpeningSide
  | JsonMeasuredFloor;
export type JsonMeasurement = {
  id: string;
  from: JsonMeasuredPlace;
  to: JsonMeasuredPlace;
  distance: number;
  method?: MeasurementMethod;
  tolerance?: number;
  date?: string;
  note?: string;
};

/** The corner that measuring a level starts from, by the two walls that meet there. */
export type JsonMeasurementStart = { walls: [string, string] };

export type JsonLevel = {
  id: string;
  number: number;
  name: string;
  defaults?: JsonDefaults;
  totalHeight?: number;
  walls?: JsonWall[];
  rooms?: JsonRoom[];
  ceilingLights?: JsonCeilingLight[];
  measurementStart?: JsonMeasurementStart;
};

export type JsonWall = {
  id: string;
  name?: string;
  start: JsonPosition;
  end: JsonPosition;
  type: WallType;
  width?: number;
  colour?: JsonColourRef;
  studCentreSpacing?: number;
  blockingRows?: number;
  material?: GlazedMaterial;
  memberWidth?: number;
  frame?: JsonFramePart;
  openings?: JsonOpening[];
  virtual?: boolean;
  attic?: boolean;
  lights?: JsonWallLight[];
};

export type JsonOpening = {
  id: string;
  name?: string;
  shape?: "rectangle" | "halfCircleArch";
  width: number;
  height?: number;
  distanceAlongWall: number;
  distanceFromFloor?: number;
  faceA?: JsonOpeningFace;
  faceB?: JsonOpeningFace;
  lining?: JsonOpeningLining;
  floorCoveringBoundary?: JsonFloorCoveringBoundary;
  contents?: JsonOpeningItem[];
};

/** Where in an opening the floor covering changes: at a finished face of the wall, or set back from it, or its middle. */
export type JsonFloorCoveringBoundary = { position?: "faceA" | "middle" | "faceB"; setback?: number };

/** A part of a glazed wall's frame: split into rows or columns, filled with an item, or else plain glass. */
export type JsonFramePart = { size?: number; rows?: JsonFramePart[]; columns?: JsonFramePart[]; item?: JsonFrameItem };
type WithoutPlace<T> = Omit<T, "id" | keyof JsonItemGeometry>;
/** A window or door filling a part of a glazed wall's frame, without an id, position or size. */
export type JsonFrameItem = WithoutPlace<JsonWindow> | WithoutPlace<JsonSlidingDoor> | WithoutPlace<JsonStandardDoor>;

export type JsonItemGeometry = { x?: number; y?: number; width?: number; height?: number };
export type JsonOpeningItem = JsonStandardDoor | JsonSlidingDoor | JsonWindow | JsonPost;

/** What the items in an opening share. */
type JsonItem = JsonItemGeometry & { id: string };

export type JsonStandardDoor = JsonItem & {
  type: "StandardDoor";
  openAngle?: number;
  hingeSide: "left" | "right";
  swingDirection: "in" | "out";
} & JsonDoorProperties;

export type JsonSash = {
  colour?: JsonColourRef;
  widthTop?: number;
  widthRight?: number;
  widthBottom?: number;
  widthLeft?: number;
  depth?: number;
  glassInset?: number;
  setback?: number;
  interior?: JsonBevel;
  exterior?: JsonBevel;
};
export type BevelFace = "interior" | "exterior";
/** A bevel along an edge of a face, such as the edges that border the glass. */
export type JsonBevel = { bevelWidth?: number; bevelDepth?: number };
export type JsonGlazingBars = {
  colour?: JsonColourRef;
  width?: number;
  depth?: number;
  interior?: JsonBevel;
  exterior?: JsonBevel;
};
export type JsonLites = { columns?: number; rows?: number };
export type JsonWindow = JsonItem & {
  type: "Window";
  windowType: WindowType;
  lites?: JsonLites;
} & JsonWindowProperties;
export type JsonPostProperties = { colour?: JsonColourRef; depth?: number; setback?: number };
export type JsonPost = JsonItem & { type: "Post" } & JsonPostProperties;

export type JsonSlidingDoor = JsonItem & { type: "SlidingDoor" } & JsonDoorProperties;

export type JsonWallRef = { ref: JsonWall["id"] };

export type JsonRoomLabel = { text?: string; position?: JsonPosition; rotation?: number; fontSize?: number };

export type JsonRoom = {
  id: string;
  name: string;
  outdoor?: boolean;
  attic?: boolean;
  defaults?: JsonRoomDefaults;
  walls: JsonWallRef[];
  label?: JsonRoomLabel;
};

export type JsonPosition = [number, number];
import type { WindowType } from "../windowTypes";
