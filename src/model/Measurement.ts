import { resolveDefaultPath, type DefaultsScopes } from "./defaults";
import type {
  JsonMeasuredFace,
  JsonMeasuredPlace,
  JsonMeasurement,
  MeasuredSurface,
  MeasurementMethod,
} from "./json/Document";
import type { Level } from "./Level";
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

/** What sets the defaults for measuring between two walls: their level or, on different levels, their building. */
export const measuringScope = ({ from, to }: MeasuredSpan) =>
  from.wall.level === to.wall.level ? from.wall.level : from.wall.level?.building;

const faceToJson = ({ wall, face, surface }: MeasuredFace, distanceAlong?: number): JsonMeasuredFace => ({
  wall: wall.id,
  face,
  ...(surface === "finished" ? {} : { surface }),
  ...(distanceAlong === undefined ? {} : { distanceAlong }),
});

/**
 * A distance measured in the house between two wall faces. It is a fact that the plan is compared with, so it stays as
 * it is when the walls move (`geom/measurements.ts`). The plan holds them all, whichever walls they are between.
 */
export class Measurement implements MeasuredSpan {
  public method?: MeasurementMethod;
  /** How far out it could be, in millimetres, overriding the default for its method. */
  public explicitTolerance?: number;
  public distanceAlongWall?: number;
  /** When it was taken, as year-month-day. */
  public date?: string;
  public note?: string;

  constructor(
    public id: string,
    public from: MeasuredFace,
    public to: MeasuredFace,
    /** What was measured, in whole millimetres. */
    public distance: number,
  ) {}

  /** The level it is in: the one that both its walls are on, while they are in the plan. None between levels. */
  get level(): Level | undefined {
    const { level } = this.from.wall;
    return level === this.to.wall.level ? level : undefined;
  }

  /** How far out it could be, either way, in millimetres. */
  get tolerance() {
    return this.explicitTolerance ?? defaultTolerance(measuringScope(this), this.method);
  }

  static fromJson(json: JsonMeasurement, walls: ReadonlyMap<string, Wall>): Measurement {
    const face = (place: JsonMeasuredPlace): MeasuredFace => {
      if (!("wall" in place && "face" in place)) throw new Error(`Measurement '${json.id}' isn't between walls`);
      const { wall: id, face, surface = "finished" } = place;
      const wall = walls.get(id);
      if (!wall) throw new Error(`Measurement '${json.id}' refers to unknown wall '${id}'`);
      return { wall, face, surface };
    };
    const measurement = new Measurement(json.id, face(json.from), face(json.to), json.distance);
    measurement.method = json.method;
    measurement.explicitTolerance = json.tolerance;
    if ("distanceAlong" in json.from) measurement.distanceAlongWall = json.from.distanceAlong;
    measurement.date = json.date;
    measurement.note = json.note;
    return measurement;
  }

  toJson(): JsonMeasurement {
    return {
      id: this.id,
      from: faceToJson(this.from, this.distanceAlongWall),
      to: faceToJson(this.to),
      distance: this.distance,
      ...(this.method === undefined ? {} : { method: this.method }),
      ...(this.explicitTolerance === undefined ? {} : { tolerance: this.explicitTolerance }),
      ...(this.date === undefined ? {} : { date: this.date }),
      ...(this.note === undefined ? {} : { note: this.note }),
    };
  }
}
