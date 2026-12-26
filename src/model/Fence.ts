import { BROWN } from "./builtInColours";
import { resolveDefault, type DefaultsScopes } from "./defaults";
import { Distance } from "./geom/Distance";
import { Line2D } from "./geom/Line2D";
import { Point2D } from "./geom/Point2D";
import type { Plan } from "./Plan";
import type { JsonFence } from "./json/Document";

/** A fence's colour when neither it nor the plan's defaults set one. */
export const BUILT_IN_FENCE_COLOUR = BROWN;

/** A fence's width when it doesn't set its own. */
export const DEFAULT_FENCE_WIDTH_MM = 50;

export class Fence {
  public name?: string;
  public plan?: Plan;

  constructor(
    public id: string,
    public from: Point2D,
    public to: Point2D,
    public explicitWidth?: Distance,
    public height?: Distance,
    public explicitColour?: string,
  ) {
    if (from.equals(to)) throw new Error(`Fence '${id}' must have a non-zero centerline`);
  }

  /** The fence's colour id: its own, or the plan's default (from the plan's `defaultsScopes`), or the built-in. */
  colour(scopes: DefaultsScopes) {
    return this.explicitColour ?? resolveDefault(scopes, "fence", "colour") ?? BUILT_IN_FENCE_COLOUR;
  }

  get width() {
    return this.explicitWidth ?? Distance.fromJson(DEFAULT_FENCE_WIDTH_MM);
  }

  static fromJson(json: JsonFence) {
    if (json.start === undefined || json.end === undefined) {
      throw new Error(`Fence '${json.id}' requires start and end positions`);
    }
    const fence = new Fence(
      json.id,
      Point2D.fromJson(json.start),
      Point2D.fromJson(json.end),
      json.width === undefined ? undefined : Distance.fromJson(json.width),
      json.height === undefined ? undefined : Distance.fromJson(json.height),
      json.colour,
    );
    fence.name = json.name;
    return fence;
  }

  toJson(): JsonFence {
    return {
      id: this.id,
      ...(this.name === undefined ? {} : { name: this.name }),
      start: this.from.toJson(),
      end: this.to.toJson(),
      ...(this.explicitWidth ? { width: this.explicitWidth.toJson() } : {}),
      ...(this.height ? { height: this.height.toJson() } : {}),
      ...(this.explicitColour === undefined ? {} : { colour: this.explicitColour }),
    };
  }

  basicPolygon2D() {
    return new Line2D(this.from, this.to).basicPolygon2D(this.width.metres);
  }
}
