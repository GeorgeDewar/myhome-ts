import type { JsonMeasuredFace, JsonMeasurement, MeasuredSurface, MeasurementMethod } from "./json/Document";
import type { Level } from "./Level";
import type { Wall, WallFace } from "./Wall";

/** How far out a measurement could be, either way, in millimetres, when it doesn't say. */
export const DEFAULT_TOLERANCE_MM: Record<MeasurementMethod, number> = { tape: 5, laser: 2 };

/** The tolerance a measurement has when it doesn't set its own; one with no method recorded is taken as by tape. */
export const defaultTolerance = (method: MeasurementMethod | undefined) => DEFAULT_TOLERANCE_MM[method ?? "tape"];

/** A face of a wall that is measured to. */
export type MeasuredFace = { wall: Wall; face: WallFace; surface: MeasuredSurface };

/** What a measurement is between, and where: millimetres along the `from` wall, or midway along where they face. */
export type MeasuredSpan = { from: MeasuredFace; to: MeasuredFace; distanceAlongWall?: number };

/** "wall1 to wall2", or for a wall's thickness, "thickness of wall1". */
export const spanName = ({ from, to }: MeasuredSpan) =>
  from.wall === to.wall ? `thickness of ${from.wall.id}` : `${from.wall.id} to ${to.wall.id}`;

const faceToJson = ({ wall, face, surface }: MeasuredFace): JsonMeasuredFace => ({
  wall: wall.id,
  face,
  ...(surface === "finished" ? {} : { surface }),
});

/**
 * A distance measured in the house between two wall faces. It is a fact that the plan is compared with, so it stays as
 * it is when the walls move (`geom/measurements.ts`).
 */
export class Measurement implements MeasuredSpan {
  public level?: Level;
  public method?: MeasurementMethod;
  /** How far out it could be, in millimetres, overriding the method's. */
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

  /** How far out it could be, either way, in millimetres. */
  get tolerance() {
    return this.explicitTolerance ?? defaultTolerance(this.method);
  }

  static fromJson(json: JsonMeasurement, walls: ReadonlyMap<string, Wall>): Measurement {
    const face = ({ wall: id, face, surface = "finished" }: JsonMeasuredFace): MeasuredFace => {
      const wall = walls.get(id);
      if (!wall) throw new Error(`Measurement '${json.id}' refers to unknown wall '${id}'`);
      return { wall, face, surface };
    };
    const measurement = new Measurement(json.id, face(json.from), face(json.to), json.distance);
    measurement.method = json.method;
    measurement.explicitTolerance = json.tolerance;
    measurement.distanceAlongWall = json.distanceAlongWall;
    measurement.date = json.date;
    measurement.note = json.note;
    return measurement;
  }

  toJson(): JsonMeasurement {
    return {
      id: this.id,
      from: faceToJson(this.from),
      to: faceToJson(this.to),
      distance: this.distance,
      ...(this.method === undefined ? {} : { method: this.method }),
      ...(this.explicitTolerance === undefined ? {} : { tolerance: this.explicitTolerance }),
      ...(this.distanceAlongWall === undefined ? {} : { distanceAlongWall: this.distanceAlongWall }),
      ...(this.date === undefined ? {} : { date: this.date }),
      ...(this.note === undefined ? {} : { note: this.note }),
    };
  }
}
