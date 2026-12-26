import { GREY, PINE, WHITE } from "./builtInColours";
import { claddingDepth, resolveWallCladding, type WallCladding } from "./cladding";
import type { DefaultsScopes } from "./defaults";
import { resolveDefault, resolveDefaultPath } from "./defaults";
import { Distance } from "./geom/Distance";
import { Line2D } from "./geom/Line2D";
import { Point2D } from "./geom/Point2D";
import { pointInPolygon, roomPolygon } from "./geom/roomPolygon";
import type { GlazedMaterial, JsonColourRef, JsonWall, WallLiningType, WallType } from "./json/Document";
import { BUILT_IN_MEMBER_WIDTH_MM, FramePart } from "./glazedFrame";
import type { Level } from "./Level";
import { WallLight } from "./Light";
import { Opening } from "./Opening";
import type { Room } from "./Room";

/** A wall's width, for each type, when no scope of defaults sets one. */
export const BUILT_IN_WALL_WIDTH_MM: Record<WallType, number> = { timberFramed: 90, glazed: 100 };
/** A lining's thickness, for each type, when no scope of defaults sets one. */
export const BUILT_IN_LINING_THICKNESS_MM: Record<Exclude<WallLiningType, "none">, number> = { plasterboard: 10 };
/** The colour of a bare wall core, for each type, when nothing sets one. */
export const BUILT_IN_WALL_COLOUR: Record<WallType, string> = { timberFramed: PINE, glazed: WHITE };
/** How far apart a timber-framed wall's studs' centres are, in millimetres, when nothing sets it. */
export const BUILT_IN_STUD_CENTRE_SPACING_MM = 600;
/** How many rows of blocking run between a timber-framed wall's plates when nothing sets it. */
export const BUILT_IN_BLOCKING_ROWS = 3;
/** The colour of a bare lining, for each type, when nothing sets one. */
export const BUILT_IN_LINING_COLOUR: Record<Exclude<WallLiningType, "none">, string> = { plasterboard: GREY };
// How far from the centerline to probe when finding the room against a face
const FACE_PROBE_METRES = 0.001;

export type WallFace = "A" | "B";

/** The lining of an interior wall face. */
export type WallLining = { type: Exclude<WallLiningType, "none">; thickness: Distance; colour: JsonColourRef };

/** The lining a scope of defaults gives interior faces, nearest first, or undefined for none. */
export const resolveWallLining = (scopes: DefaultsScopes): WallLining | undefined => {
  const type = (resolveDefaultPath(scopes, ["interiorWall", "lining", "type"]) as WallLiningType | undefined) ?? "none";
  if (type === "none") return undefined;
  const thickness = resolveDefaultPath(scopes, ["interiorWall", "lining", type, "thickness"]) as number | undefined;
  const colour = resolveDefaultPath(scopes, ["interiorWall", "lining", type, "colour"]) as JsonColourRef | undefined;
  return {
    type,
    thickness: Distance.fromJson(thickness ?? BUILT_IN_LINING_THICKNESS_MM[type]),
    colour: colour ?? BUILT_IN_LINING_COLOUR[type],
  };
};

export class Wall {
  public name?: string;
  public openings: Opening[];
  public lights: WallLight[] = [];
  public level?: Level;
  public type: WallType = "timberFramed";
  /** The colour of the bare core, overriding the defaults for its type. */
  public explicitColour?: JsonColourRef;
  /** How far apart the studs' centres are, overriding the defaults for its type. */
  public explicitStudCentreSpacing?: Distance;
  /** How many rows of blocking run between the plates, overriding the defaults for its type. */
  public explicitBlockingRows?: number;
  /** For a glazed wall, what its frame is made of, overriding the defaults. */
  public explicitMaterial?: GlazedMaterial;
  /** For a glazed wall, the width of its frame's members on the face, overriding the defaults. */
  public explicitMemberWidth?: Distance;
  /** For a glazed wall, what its frame holds; plain glass when not set. */
  public frame?: FramePart;

  constructor(
    public id: string,
    public from: Point2D,
    public to: Point2D,
    public explicitWidth?: Distance,
    public virtual?: boolean,
    public attic?: boolean,
  ) {
    if (from.equals(to)) throw new Error(`Wall '${id}' must have a non-zero centerline`);
    this.openings = [];
  }

  /** The width of the core (for a timber-framed wall, its framing), excluding lining and cladding. */
  get width() {
    if (this.explicitWidth) return this.explicitWidth;
    const width = resolveDefaultPath(this.level?.defaultsScopes() ?? [], ["wall", this.type, "width"]) as
      number | undefined;
    return Distance.fromJson(width ?? BUILT_IN_WALL_WIDTH_MM[this.type]);
  }

  /** The colour of the bare core. */
  get colour(): JsonColourRef {
    return (
      this.explicitColour ??
      (resolveDefaultPath(this.level?.defaultsScopes() ?? [], ["wall", this.type, "colour"]) as
        JsonColourRef | undefined) ??
      BUILT_IN_WALL_COLOUR[this.type]
    );
  }

  /** How far apart the studs' centres are, counted from the start of the wall. */
  get studCentreSpacing() {
    if (this.explicitStudCentreSpacing) return this.explicitStudCentreSpacing;
    const spacing = resolveDefaultPath(this.level?.defaultsScopes() ?? [], ["wall", this.type, "studCentreSpacing"]) as
      number | undefined;
    return Distance.fromJson(spacing ?? BUILT_IN_STUD_CENTRE_SPACING_MM);
  }

  /** How many rows of blocking (dwangs or noggings) run between the plates. */
  get blockingRows(): number {
    return (
      this.explicitBlockingRows ??
      (resolveDefaultPath(this.level?.defaultsScopes() ?? [], ["wall", this.type, "blockingRows"]) as
        number | undefined) ??
      BUILT_IN_BLOCKING_ROWS
    );
  }

  /** Whether the wall is glazed: a frame of glass, windows and doors, with no lining or cladding. */
  get glazed() {
    return this.type === "glazed";
  }

  /** For a glazed wall, what its frame is made of. */
  get material(): GlazedMaterial {
    return (
      this.explicitMaterial ??
      (resolveDefaultPath(this.level?.defaultsScopes() ?? [], ["wall", "glazed", "material"]) as
        GlazedMaterial | undefined) ??
      "aluminium"
    );
  }

  /** For a glazed wall, the width of its frame's members on the face. */
  get memberWidth(): Distance {
    if (this.explicitMemberWidth) return this.explicitMemberWidth;
    const width = resolveDefaultPath(this.level?.defaultsScopes() ?? [], ["wall", "glazed", "memberWidth"]) as
      number | undefined;
    return Distance.fromJson(width ?? BUILT_IN_MEMBER_WIDTH_MM[this.material]);
  }

  /** For a glazed wall, what its frame holds, plain glass when the wall doesn't say. */
  get framePart(): FramePart {
    return (this.frame ??= new FramePart());
  }

  /**
   * The room against a face at a distance along the wall in metres (by default its middle). Face A is on the side of
   * the wall's normal: the left of the direction of travel on a y-down screen.
   */
  roomAgainst(face: WallFace, along?: number): Room | undefined {
    const dx = this.to.x.metres - this.from.x.metres;
    const dy = this.to.y.metres - this.from.y.metres;
    const length = Math.hypot(dx, dy);
    const fraction = along === undefined ? 0.5 : along / length;
    const sign = face === "A" ? 1 : -1;
    const probe = {
      x: this.from.x.metres + dx * fraction - (sign * dy * FACE_PROBE_METRES) / length,
      y: this.from.y.metres + dy * fraction + (sign * dx * FACE_PROBE_METRES) / length,
    };
    return this.level?.rooms.find((room) => room.walls.includes(this) && pointInPolygon(probe, roomPolygon(room)));
  }

  /**
   * Whether a face is exterior at a distance along the wall in metres (by default its middle): with no room against
   * it there, or an outdoor room such as a verandah, or an attic space.
   */
  isFaceExterior(face: WallFace, along?: number) {
    const room = this.roomAgainst(face, along);
    return room === undefined || room.makesFacesExterior;
  }

  /**
   * The lining of a face at a distance along the wall in metres (by default its middle), which is the lining of the
   * room against it there; exterior faces and virtual walls have none.
   */
  liningAt(face: WallFace, along?: number): WallLining | undefined {
    if (this.virtual || this.glazed) return undefined;
    const room = this.roomAgainst(face, along);
    return room === undefined || room.outdoor ? undefined : resolveWallLining(room.defaultsScopes());
  }

  /**
   * The cladding of a face at a distance along the wall in metres (by default its middle), where the face is exterior:
   * that of the outdoor room or attic space against it there, or of the level's scopes where no room is. Faces against
   * an indoor room, and virtual walls, have none.
   */
  claddingAt(face: WallFace, along?: number): WallCladding | undefined {
    if (this.virtual || this.glazed) return undefined;
    const room = this.roomAgainst(face, along);
    if (room && !room.makesFacesExterior) return undefined;
    return resolveWallCladding(room?.defaultsScopes() ?? this.level?.defaultsScopes() ?? []);
  }

  /** The colour of the finish (paint) on a face at a distance along the wall in metres (by default its middle). */
  faceColour(face: WallFace, along?: number) {
    const room = this.roomAgainst(face, along);
    const exterior = room === undefined || room.makesFacesExterior;
    return resolveDefault(
      room?.defaultsScopes() ?? this.level?.defaultsScopes() ?? [],
      exterior ? "exteriorWall" : "interiorWall",
      "colour",
    );
  }

  /** How far a face's finished surface is from the wall's line at a distance along it, in metres. */
  finishedOffset(face: WallFace, along?: number) {
    const cladding = this.claddingAt(face, along);
    return (
      this.width.metres / 2 +
      (this.liningAt(face, along)?.thickness.metres ?? 0) +
      (cladding ? claddingDepth(cladding).metres : 0)
    );
  }

  // The room against the face is the most specific scope for things on that face
  faceDefaultsScopes(face: WallFace, along?: number): DefaultsScopes {
    return this.roomAgainst(face, along)?.defaultsScopes() ?? this.level?.defaultsScopes() ?? [];
  }

  static fromJson(json: JsonWall) {
    if (json.start === undefined || json.end === undefined) {
      throw new Error(`Wall '${json.id}' requires start and end positions`);
    }
    const wall = new Wall(
      json.id,
      Point2D.fromJson(json.start),
      Point2D.fromJson(json.end),
      json.width === undefined ? undefined : Distance.fromJson(json.width),
      json.virtual,
      json.attic,
    );
    wall.name = json.name;
    wall.type = json.type;
    if (json.colour !== undefined) wall.explicitColour = json.colour;
    if (json.studCentreSpacing !== undefined)
      wall.explicitStudCentreSpacing = Distance.fromJson(json.studCentreSpacing);
    if (json.blockingRows !== undefined) wall.explicitBlockingRows = json.blockingRows;
    if (json.material !== undefined) wall.explicitMaterial = json.material;
    if (json.memberWidth !== undefined) wall.explicitMemberWidth = Distance.fromJson(json.memberWidth);
    if (json.frame !== undefined) wall.frame = FramePart.fromJson(json.frame);
    wall.openings = (json.openings ?? []).map(Opening.fromJson);
    wall.openings.forEach((opening) => (opening.wall = wall));
    wall.lights = (json.lights ?? []).map(WallLight.fromJson);
    wall.lights.forEach((light) => (light.wall = wall));
    return wall;
  }

  toJson(): JsonWall {
    return {
      id: this.id,
      ...(this.name === undefined ? {} : { name: this.name }),
      type: this.type,
      start: this.from.toJson(),
      end: this.to.toJson(),
      ...(this.explicitWidth ? { width: this.explicitWidth.toJson() } : {}),
      ...(this.explicitColour === undefined ? {} : { colour: this.explicitColour }),
      ...(this.explicitStudCentreSpacing ? { studCentreSpacing: this.explicitStudCentreSpacing.toJson() } : {}),
      ...(this.explicitBlockingRows === undefined ? {} : { blockingRows: this.explicitBlockingRows }),
      ...(this.explicitMaterial === undefined ? {} : { material: this.explicitMaterial }),
      ...(this.explicitMemberWidth ? { memberWidth: this.explicitMemberWidth.toJson() } : {}),
      ...(this.frame && this.glazed ? { frame: this.frame.toJson() } : {}),
      ...(this.openings.length > 0 ? { openings: this.openings.map((opening) => opening.toJson()) } : {}),
      ...(this.virtual === undefined ? {} : { virtual: this.virtual }),
      ...(this.attic === undefined ? {} : { attic: this.attic }),
      ...(this.lights.length > 0 ? { lights: this.lights.map((light) => light.toJson()) } : {}),
    };
  }

  centerLine() {
    return new Line2D(this.from, this.to);
  }

  basicPolygon2D() {
    return this.centerLine().basicPolygon2D(this.width.metres);
  }
}
