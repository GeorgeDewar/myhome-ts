import { BROWN } from "./builtInColours";
import { Distance } from "./geom/Distance";
import { Line2D } from "./geom/Line2D";
import { Point2D } from "./geom/Point2D";
import type { JsonFence } from "./json/Document";

/** The colour of every fence, which a plan colour with the same id replaces. Fences can't yet set their own. */
export const BUILT_IN_FENCE_COLOUR = BROWN;

/** A fence's width when it doesn't set its own. */
export const DEFAULT_FENCE_WIDTH_MM = 50;

export class Fence {
  constructor(
    public id: string,
    public from: Point2D,
    public to: Point2D,
    public explicitWidth?: Distance,
    public height?: Distance,
  ) {
    if (from.equals(to)) throw new Error(`Fence '${id}' must have a non-zero centerline`);
  }

  get width() {
    return this.explicitWidth ?? Distance.fromJson(DEFAULT_FENCE_WIDTH_MM);
  }

  static fromJson(json: JsonFence) {
    if (json.start === undefined || json.end === undefined) {
      throw new Error(`Fence '${json.id}' requires start and end positions`);
    }
    return new Fence(
      json.id,
      Point2D.fromJson(json.start),
      Point2D.fromJson(json.end),
      json.width === undefined ? undefined : Distance.fromJson(json.width),
      json.height === undefined ? undefined : Distance.fromJson(json.height),
    );
  }

  toJson(): JsonFence {
    return {
      id: this.id,
      start: this.from.toJson(),
      end: this.to.toJson(),
      ...(this.explicitWidth ? { width: this.explicitWidth.toJson() } : {}),
      ...(this.height ? { height: this.height.toJson() } : {}),
    };
  }

  basicPolygon2D() {
    return new Line2D(this.from, this.to).basicPolygon2D(this.width.metres);
  }
}
