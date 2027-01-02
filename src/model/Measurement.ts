import { resolveDefaultPath, type DefaultsScopes } from "./defaults";
import type {
  JsonMeasuredFace,
  JsonMeasuredPlace,
  JsonMeasurement,
  LiningSide,
  MeasuredSurface,
  MeasurementMethod,
} from "./json/Document";
import type { Level } from "./Level";
import type { Opening } from "./Opening";
import type { Wall, WallFace } from "./Wall";

/** How far out a measurement could be, either way, in millimetres, when neither it nor any defaults say. */
export const BUILT_IN_TOLERANCE_MM: Record<MeasurementMethod, number> = { tape: 5, laser: 3 };

/**
 * The tolerance that measurements on a level, or between a building's levels, have when they don't set their own; one
 * with no method recorded is taken as by tape.
 */
export const defaultTolerance = (
  scope: { defaultsScopes(): DefaultsScopes } | undefined,
  method: MeasurementMethod = "tape",
) =>
  (resolveDefaultPath(scope?.defaultsScopes() ?? [], ["measurement", method, "tolerance"]) as number | undefined) ??
  BUILT_IN_TOLERANCE_MM[method];

/** A face of a wall that is measured to. */
export type MeasuredFace = { wall: Wall; face: WallFace; surface: MeasuredSurface };

/** What a measurement is between, and where: millimetres along the `from` wall, or midway along where they face. */
export type MeasuredSpan = { from: MeasuredFace; to: MeasuredFace; distanceAlongWall?: number };

const faceToJson = ({ wall, face, surface }: MeasuredFace, distanceAlong?: number): JsonMeasuredFace => ({
  wall: wall.id,
  face,
  ...(surface === "finished" ? {} : { surface }),
  ...(distanceAlong === undefined ? {} : { distanceAlong }),
});

/** A side of an opening that is measured to. Left and right go by its wall's direction, viewed from face A. */
export type MeasuredSide = { opening: Opening; side: LiningSide; surface: MeasuredSurface };

/** The floor below an opening that is measured to, on one side of the opening's wall. */
export type MeasuredFloor = { floor: WallFace; surface: MeasuredSurface };

export type OpeningEnd = MeasuredSide | MeasuredFace | MeasuredFloor;

/**
 * What an opening is measured between: two of its sides, or one of them and another opening's, the face of a wall or, for
 * its head and bottom, the floor.
 */
export type OpeningSpan = { from: OpeningEnd; to: OpeningEnd };

/** Anything that can be measured between. */
export type AnySpan = MeasuredSpan | OpeningSpan;

export const isOpeningSide = (end: OpeningEnd): end is MeasuredSide => "opening" in end;
export const isFloor = (end: OpeningEnd): end is MeasuredFloor => "floor" in end;
/** Whether a span is between faces of walls, rather than to an opening. */
export const isWallSpan = (span: AnySpan): span is MeasuredSpan => "wall" in span.from && "wall" in span.to;
/** Whether a span is straight up, to an opening's head or bottom, rather than level. */
export const isHeightSpan = (span: AnySpan) =>
  [span.from, span.to].some((end) => isOpeningSide(end) && (end.side === "head" || end.side === "bottom"));

/** The wall that an end of a span is on, if it isn't a floor. */
export const wallOfEnd = (end: OpeningEnd) =>
  isOpeningSide(end) ? end.opening.wall : isFloor(end) ? undefined : end.wall;

/** What sets the defaults for measuring a span: the level it is in or, between levels, their building. */
export const measuringScope = ({ from, to }: AnySpan) => {
  const [level, other = level] = [from, to].filter((end) => !isFloor(end)).map((end) => wallOfEnd(end)?.level);
  return level === other ? level : level?.building;
};

/** What was measured, whatever it is between. It is a fact that the plan is compared with. */
export abstract class MeasurementRecord {
  public method?: MeasurementMethod;
  /** How far out it could be, in millimetres, overriding the default for its method. */
  public explicitTolerance?: number;
  /** When it was taken, as year-month-day. */
  public date?: string;
  public note?: string;

  constructor(
    public id: string,
    /** What was measured, in whole millimetres. */
    public distance: number,
  ) {}

  /** What sets its tolerance when it doesn't. */
  protected abstract get scope(): ReturnType<typeof measuringScope>;

  /** How far out it could be, either way, in millimetres. */
  get tolerance() {
    return this.explicitTolerance ?? defaultTolerance(this.scope, this.method);
  }

  protected loadValues(json: JsonMeasurement) {
    this.method = json.method;
    this.explicitTolerance = json.tolerance;
    this.date = json.date;
    this.note = json.note;
  }

  protected valuesToJson() {
    return {
      distance: this.distance,
      ...(this.method === undefined ? {} : { method: this.method }),
      ...(this.explicitTolerance === undefined ? {} : { tolerance: this.explicitTolerance }),
      ...(this.date === undefined ? {} : { date: this.date }),
      ...(this.note === undefined ? {} : { note: this.note }),
    };
  }
}

const loadFace = (id: string, place: JsonMeasuredPlace, walls: ReadonlyMap<string, Wall>): MeasuredFace => {
  if (!("wall" in place && "face" in place)) throw new Error(`Measurement '${id}' isn't between walls`);
  const wall = walls.get(place.wall);
  if (!wall) throw new Error(`Measurement '${id}' refers to unknown wall '${place.wall}'`);
  return { wall, face: place.face, surface: place.surface ?? "finished" };
};

/**
 * A distance measured in the house between two wall faces. It stays as it is when the walls move
 * (`geom/measurements.ts`). The plan holds them all, whichever walls they are between.
 */
export class Measurement extends MeasurementRecord implements MeasuredSpan {
  public distanceAlongWall?: number;

  constructor(
    id: string,
    public from: MeasuredFace,
    public to: MeasuredFace,
    distance: number,
  ) {
    super(id, distance);
  }

  /** The level it is in: the one that both its walls are on, while they are in the plan. None between levels. */
  get level(): Level | undefined {
    const { level } = this.from.wall;
    return level === this.to.wall.level ? level : undefined;
  }

  protected get scope() {
    return measuringScope(this);
  }

  static fromJson(json: JsonMeasurement, walls: ReadonlyMap<string, Wall>): Measurement {
    const [from, to] = [json.from, json.to].map((place) => loadFace(json.id, place, walls));
    const measurement = new Measurement(json.id, from, to, json.distance);
    measurement.loadValues(json);
    if ("distanceAlong" in json.from) measurement.distanceAlongWall = json.from.distanceAlong;
    return measurement;
  }

  toJson(): JsonMeasurement {
    return {
      id: this.id,
      from: faceToJson(this.from, this.distanceAlongWall),
      to: faceToJson(this.to),
      ...this.valuesToJson(),
    };
  }
}

/** A distance measured to an opening: along its wall, across it, or up to it (`geom/openingMeasurements.ts`). */
export class OpeningMeasurement extends MeasurementRecord implements OpeningSpan {
  constructor(
    id: string,
    public from: OpeningSpan["from"],
    public to: OpeningSpan["to"],
    distance: number,
  ) {
    super(id, distance);
  }

  /** The wall that its openings are in. */
  get wall(): Wall | undefined {
    return [this.from, this.to].find(isOpeningSide)?.opening.wall;
  }

  get level(): Level | undefined {
    return this.wall?.level;
  }

  protected get scope() {
    return measuringScope(this);
  }

  static fromJson(
    json: JsonMeasurement,
    walls: ReadonlyMap<string, Wall>,
    openings: ReadonlyMap<string, Opening>,
  ): OpeningMeasurement {
    const load = (place: JsonMeasuredPlace): OpeningEnd => {
      if ("floor" in place) return { floor: place.floor, surface: place.surface ?? "finished" };
      if (!("opening" in place)) return loadFace(json.id, place, walls);
      const opening = openings.get(place.opening);
      const { side, surface = "finished" } = place;
      if (!opening) throw new Error(`Measurement '${json.id}' refers to unknown opening '${place.opening}'`);
      return { opening, side, surface };
    };
    const measurement = new OpeningMeasurement(json.id, load(json.from), load(json.to), json.distance);
    measurement.loadValues(json);
    return measurement;
  }

  toJson(): JsonMeasurement {
    const place = (end: OpeningEnd): JsonMeasuredPlace => {
      const surface = end.surface === "finished" ? {} : { surface: end.surface };
      if (isOpeningSide(end)) return { opening: end.opening.id, side: end.side, ...surface };
      return isFloor(end) ? { floor: end.floor, ...surface } : faceToJson(end);
    };
    return { id: this.id, from: place(this.from), to: place(this.to), ...this.valuesToJson() };
  }
}

/** Any measurement in a plan. */
export type PlanMeasurement = Measurement | OpeningMeasurement;
