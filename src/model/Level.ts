import type { Building } from "./Building";
import { generatedId } from "./idText";
import { Distance } from "./geom/Distance";
import type { DefaultsOwner, DefaultsScopes } from "./defaults";
import { resolveDefault } from "./defaults";
import type { JsonDefaults, JsonLevel } from "./json/Document";
import {
  aboveCeiling,
  BUILT_IN_CEILING_HEIGHT_MM,
  floorStructureDepth,
  resolveCeilingLining,
  resolveFloorStructure,
  type CeilingLining,
  type FloorStructure,
} from "./levelStructure";
import { CeilingLight } from "./Light";
import { Measurement, OpeningMeasurement } from "./Measurement";
import { liningOuterRectangle } from "./geom/openingLining";
import { faceSpansAlong } from "./geom/roofFinishes";
import { ownGableWall } from "./geom/gableWalls";
import { faceHeight, roofEdgeSides, roofGeometry } from "./geom/roofGeometry";
import { polygonsOverlap, roomPolygon } from "./geom/roomPolygon";
import { Room } from "./Room";
import { placeRoofEdgeWalls, roofEdgeWall, type RoofEdgeWall } from "./RoofEdgeWall";
import { Wall } from "./Wall";

export class Level {
  public walls: Wall[];
  public rooms: Room[];
  public ceilingLights: CeilingLight[] = [];
  /** The walls that meet at the corner measuring starts from, once it is saved (`startCorner`). */
  public measurementStart?: [Wall, Wall];
  public building?: Building;
  public defaults?: JsonDefaults;

  constructor(
    public number: number,
    public name: string,
    public totalHeight?: Distance,
    public id: string = generatedId("level"),
  ) {
    this.walls = [];
    this.rooms = [];
  }

  /** Everything but the level's rooms, which can refer to roofs and so are read after them (`readRooms`). */
  static fromJson(json: JsonLevel): Level {
    const level = new Level(
      json.number,
      json.name,
      json.totalHeight === undefined ? undefined : Distance.fromJson(json.totalHeight),
      json.id,
    );
    if (json.defaults) level.defaults = structuredClone(json.defaults);
    level.walls = (json.walls ?? []).map(Wall.fromJson);
    level.walls.forEach((wall) => (wall.level = level));
    const wallsById = new Map(level.walls.map((wall) => [wall.id, wall]));
    level.ceilingLights = (json.ceilingLights ?? []).map(CeilingLight.fromJson);
    level.ceilingLights.forEach((light) => (light.level = level));
    const [first, second] = (json.measurementStart?.walls ?? []).map((id) => wallsById.get(id));
    if (first && second) level.measurementStart = [first, second];
    return level;
  }

  /** Reads the level's rooms, once its building's roofs are read. */
  readRooms(json: JsonLevel) {
    const walls = new Map(this.walls.map((wall) => [wall.id, wall]));
    for (const roof of this.building?.roofs ?? []) {
      if (roof.level.number >= this.number) continue;
      const edges = roof.edges.map((edge) => roofEdgeWall(roof, edge));
      placeRoofEdgeWalls(edges);
      for (const edge of edges) walls.set(edge.id, edge);
    }
    this.rooms = (json.rooms ?? []).map((room) => Room.fromJson(room, walls));
    this.rooms.forEach((room) => (room.level = this));
  }

  toJson(): JsonLevel {
    return {
      id: this.id,
      number: this.number,
      name: this.name,
      ...(this.defaults === undefined ? {} : { defaults: structuredClone(this.defaults) }),
      ...(this.totalHeight ? { totalHeight: this.totalHeight.toJson() } : {}),
      ...(this.walls.length > 0 ? { walls: this.walls.map((wall) => wall.toJson()) } : {}),
      ...(this.rooms.length > 0 ? { rooms: this.rooms.map((room) => room.toJson()) } : {}),
      ...(this.ceilingLights.length > 0 ? { ceilingLights: this.ceilingLights.map((light) => light.toJson()) } : {}),
      ...(this.measurementStart === undefined
        ? {}
        : { measurementStart: { walls: [this.measurementStart[0].id, this.measurementStart[1].id] } }),
    };
  }

  /** What can bound a room here: the level's walls, and the edges of the roofs below it. */
  get roomBoundaries(): Wall[] {
    return [...this.walls, ...this.roofEdgeWalls];
  }

  /**
   * The edges of the roofs on the level below that can bound a room here, one for each side of each roof. A gable with
   * an attic wall of this level standing over it, out of line with the wall below, is left to that wall.
   */
  get roofEdgeWalls(): RoofEdgeWall[] {
    const edges = (this.building?.roofs ?? [])
      .filter((roof) => roof.level.levelAbove === this)
      .flatMap((roof) =>
        roofEdgeSides(roof, (edge) => ownGableWall(edge, roof))
          .filter(({ main }) => !ownGableWall(main, roof))
          .map(({ main }) => roofEdgeWall(roof, main)),
      );
    placeRoofEdgeWalls(edges);
    return edges;
  }

  /** The plan's measurements between walls on this level. */
  get measurements(): readonly Measurement[] {
    return (this.building?.plan?.measurements ?? []).filter(
      (measurement): measurement is Measurement => measurement instanceof Measurement && measurement.level === this,
    );
  }

  /** The plan's measurements of openings on this level: their widths, and where they are along their walls. */
  get openingMeasurements(): readonly OpeningMeasurement[] {
    return (this.building?.plan?.measurements ?? []).filter(
      (measurement): measurement is OpeningMeasurement =>
        measurement instanceof OpeningMeasurement && measurement.level === this,
    );
  }

  defaultsScopes(): DefaultsScopes {
    return [this.defaults, ...(this.building?.defaultsScopes() ?? [])];
  }

  /** What holds each scope from `defaultsScopes`, in the same order. */
  defaultsOwners(): DefaultsOwner[] {
    return [this, ...(this.building?.defaultsOwners() ?? [])];
  }

  /** Names for the scopes from `defaultsScopes`, in the same order. */
  defaultsScopeNames(): string[] {
    return [`${this.name} defaults`, ...(this.building?.defaultsScopeNames() ?? [])];
  }

  /** The ceiling height the level's defaults set, if any; rooms can set their own. */
  get ceilingHeight() {
    const height = resolveDefault(this.defaultsScopes(), "ceiling", "height");
    return height === undefined ? undefined : Distance.fromJson(height);
  }

  get ceilingLining(): CeilingLining | undefined {
    return resolveCeilingLining(this.defaultsScopes());
  }

  /** The floor structure the level's defaults give, below its structural floor surface. Rooms can set their own. */
  get floorStructure(): FloorStructure | undefined {
    return resolveFloorStructure(this.defaultsScopes());
  }

  /** The next level up in the building, which stacks on this one. */
  get levelAbove(): Level | undefined {
    return this.building?.levels
      .filter((level) => level.number > this.number)
      .reduce<Level | undefined>(
        (nearest, level) => (!nearest || level.number < nearest.number ? level : nearest),
        undefined,
      );
  }

  /** The floor structure that the level above sets for itself, which decides this level's worked-out height. */
  get floorStructureAbove(): FloorStructure | undefined {
    return this.levelAbove?.floorStructure;
  }

  /**
   * The height from this level's structural floor surface to the next level's: the total height if set, or else the
   * ceiling height (2400 when not set) plus the ceiling lining and the floor structure of the level above.
   */
  get height(): Distance {
    return this.totalHeight ?? this.workedOutHeight;
  }

  /** The height the level has without a total height: its ceiling height plus what is above the ceiling. */
  get workedOutHeight(): Distance {
    return (this.ceilingHeight ?? Distance.fromJson(BUILT_IN_CEILING_HEIGHT_MM)).plus(
      aboveCeiling(this.ceilingLining, this.floorStructureAbove),
    );
  }

  /** The level's ceiling height, or when none is set, as high as the total height allows, or 2400. */
  get effectiveCeilingHeight(): Distance {
    const set = this.ceilingHeight;
    if (set) return set;
    if (this.totalHeight) return this.totalHeight.minus(aboveCeiling(this.ceilingLining, this.floorStructureAbove));
    return Distance.fromJson(BUILT_IN_CEILING_HEIGHT_MM);
  }

  /** The highest ceiling that fits below the given lining and floor structure above, within the level's height. */
  highestCeiling(lining: CeilingLining | undefined, floorAbove: FloorStructure | undefined): Distance {
    return this.height.minus(aboveCeiling(lining, floorAbove));
  }

  /** The level's ceiling height as drawn: no higher than fits below its lining and the floor structure above. */
  get drawnCeilingHeight(): Distance {
    const highest = this.highestCeiling(this.ceilingLining, this.floorStructureAbove);
    const ceiling = this.effectiveCeilingHeight;
    return ceiling.metres > highest.metres ? highest : ceiling;
  }

  /**
   * How high the underside of the lowest roof on this level's walls is over a room, or undefined with none over it: the
   * trusses' bottom chords, on the walls' plates, or without framing, the lowest that its planes come down to there.
   */
  private roofUndersideOver(room: Room): Distance | undefined {
    const outline = roomPolygon(room);
    const heights = (this.building?.roofs ?? []).flatMap((roof) => {
      if (roof.level !== this) return [];
      const geometry = roofGeometry(roof);
      if (!geometry || !polygonsOverlap(outline, geometry.outline)) return [];
      if (roof.framing()) return [this.framingHeight.metres];
      const underside = roof.undersideDepth().metres;
      // Its planes are lowest at the corners of the room or where they change along its edges
      return outline.flatMap((from, index) => {
        const to = outline[(index + 1) % outline.length];
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        return faceSpansAlong(geometry, from, to).flatMap(({ a, b, face }) =>
          [a, b].map((along) => {
            const point = {
              x: from.x + ((to.x - from.x) * along) / length,
              y: from.y + ((to.y - from.y) * along) / length,
            };
            return faceHeight(geometry, face, point) - underside;
          }),
        );
      });
    });
    return heights.length === 0 ? undefined : Distance.fromJson(Math.round(Math.min(...heights) * 1000));
  }

  /** The highest a room's ceiling can be: below its lining, and the floor structure and any roof over it. */
  highestRoomCeiling(room: Room): Distance {
    const underFloor = this.highestCeiling(room.ceilingLining, this.floorStructureOver(room));
    // Without a lining there's no ceiling to come through the roof
    const roof = room.ceilingLining && this.roofUndersideOver(room);
    const underRoof = roof?.minus(room.ceilingLining!.thickness);
    return underRoof && underRoof.metres < underFloor.metres ? underRoof : underFloor;
  }

  /** A room's ceiling height as drawn: no higher than fits below its lining and the floor structure or roof over it. */
  drawnRoomCeilingHeight(room: Room): Distance {
    const highest = this.highestRoomCeiling(room);
    const ceiling = room.ceilingHeight;
    return ceiling.metres > highest.metres ? highest : ceiling;
  }

  /** How high the wall framing reaches: up to the underside of the floor structure the level above sets for itself. */
  get framingHeight(): Distance {
    return this.height.minus(floorStructureDepth(this.floorStructureAbove));
  }

  /**
   * Where a wall starts along its length: stretches, in metres along it from its start, each with how far below the
   * level's structural floor surface the wall starts there. It stands on the highest floor either side of it, so it is
   * lowered only where the rooms on both sides have lower floors, and by the least of them. Where only one side has a
   * room, as outside, the other side counts as the level's floor, as a lower floor's slab is rebated and the wall stands
   * on a strip of it at the level's floor; but under an opening that reaches below the level's floor, such as a garage
   * door, the wall comes down to the room's floor.
   */
  wallDrops(wall: Wall): WallDrop[] {
    const length = Math.hypot(wall.to.x.metres - wall.from.x.metres, wall.to.y.metres - wall.from.y.metres);
    const against = this.rooms.filter((room) => room.walls.includes(wall));
    if (length === 0 || against.every((room) => room.floorOffset.metres === 0))
      return [{ from: 0, to: length, drop: 0 }];
    const spans = against.flatMap((room) =>
      roomSpansAlongWall(room, wall, length).map((span) => ({ ...span, drop: room.floorOffset.metres })),
    );
    const low = wall.openings
      .filter((opening) => (opening.distanceFromFloor?.metres ?? 0) < 0)
      .map((opening) => {
        const { left, right } = liningOuterRectangle(opening);
        return { from: left, to: right };
      });
    const cuts = [
      ...new Set([
        0,
        length,
        ...[...spans, ...low].flatMap(({ from, to }) => [from, to]).filter((at) => at > 0 && at < length),
      ]),
    ].sort((a, b) => a - b);
    const drops: WallDrop[] = [];
    for (let index = 0; index < cuts.length - 1; index++) {
      const from = cuts[index];
      const to = cuts[index + 1];
      if (to - from < 1e-9) continue;
      const middle = (from + to) / 2;
      const covering = spans.filter((span) => span.from <= middle && span.to >= middle).map((span) => span.drop);
      const underLowOpening = low.some((span) => span.from <= middle && span.to >= middle);
      const drop = covering.length === 0 || (covering.length === 1 && !underLowOpening) ? 0 : Math.min(...covering);
      const last = drops.at(-1);
      if (last && last.drop === drop) last.to = to;
      else drops.push({ from, to, drop });
    }
    return drops;
  }

  /**
   * The floor structure over a room: the deepest of those of the rooms above that overlap it, or where none do, the
   * one the level above sets for itself.
   */
  floorStructureOver(room: Room): FloorStructure | undefined {
    const above = this.levelAbove;
    if (!above) return undefined;
    const outline = roomPolygon(room);
    const structures = above.rooms
      .filter((candidate) => polygonsOverlap(outline, roomPolygon(candidate)))
      .map((candidate) => candidate.floorStructure);
    if (structures.length === 0) return above.floorStructure;
    return structures.reduce((deepest, structure) =>
      floorStructureDepth(structure).metres > floorStructureDepth(deepest).metres ? structure : deepest,
    );
  }

  /**
   * Ceilings that don't fit: where a ceiling, its lining and the floor structure above need more than the level's
   * height, or a room's come through the roof over it. The level's own values are checked against the level above's, and
   * then each room against the rooms above it, unless it needs no more than the level.
   */
  structureProblems(prefix: string): string[] {
    const problems: string[] = [];
    const needed = (ceiling: Distance, lining: CeilingLining | undefined, floorAbove: FloorStructure | undefined) =>
      ceiling.plus(aboveCeiling(lining, floorAbove));
    const report = (where: string, ceiling: Distance, highest: Distance) =>
      problems.push(
        `${where}: the ceiling height of ${millimetres(ceiling)} mm is more than the ${millimetres(highest)} mm that fits below the ceiling lining and the floor structure above, within the level's height of ${millimetres(this.height)} mm.`,
      );
    const height = millimetres(this.height);
    const levelNeeds = millimetres(needed(this.effectiveCeilingHeight, this.ceilingLining, this.floorStructureAbove));
    if (levelNeeds > height) {
      report(prefix, this.effectiveCeilingHeight, this.highestCeiling(this.ceilingLining, this.floorStructureAbove));
    }
    for (const room of this.rooms) {
      const floorAbove = this.floorStructureOver(room);
      const highest = this.highestRoomCeiling(room);
      if (highest.metres < this.highestCeiling(room.ceilingLining, floorAbove).metres) {
        if (millimetres(room.ceilingHeight) > millimetres(highest)) {
          problems.push(
            `${prefix}, ${room.name}: the ceiling height of ${millimetres(room.ceilingHeight)} mm is more than the ${millimetres(highest)} mm that fits below the ceiling lining and the roof.`,
          );
        }
        continue;
      }
      const roomNeeds = millimetres(needed(room.ceilingHeight, room.ceilingLining, floorAbove));
      if (roomNeeds <= height || (levelNeeds > height && roomNeeds <= levelNeeds)) continue;
      report(`${prefix}, ${room.name}`, room.ceilingHeight, this.highestCeiling(room.ceilingLining, floorAbove));
    }
    return problems;
  }
}

/** A stretch along a wall, in metres from its start, and how far below the level's floor the wall starts there. */
export type WallDrop = { from: number; to: number; drop: number };

/** Where a room's outline runs along a wall's line, in metres along the wall from its start. */
const roomSpansAlongWall = (room: Room, wall: Wall, length: number) => {
  const origin = { x: wall.from.x.metres, y: wall.from.y.metres };
  const along = { x: (wall.to.x.metres - origin.x) / length, y: (wall.to.y.metres - origin.y) / length };
  const corners = roomPolygon(room);
  return corners.flatMap((a, index) => {
    const b = corners[(index + 1) % corners.length];
    const position = (point: { x: number; y: number }) => {
      const dx = point.x - origin.x;
      const dy = point.y - origin.y;
      return { t: dx * along.x + dy * along.y, off: Math.abs(dx * along.y - dy * along.x) };
    };
    const start = position(a);
    const end = position(b);
    // Outlines run along walls' centre lines
    if (start.off > 0.001 || end.off > 0.001) return [];
    const from = Math.max(0, Math.min(start.t, end.t));
    const to = Math.min(length, Math.max(start.t, end.t));
    return to > from ? [{ from, to }] : [];
  });
};

const millimetres = (distance: Distance) => Math.round(distance.metres * 1000 * 10) / 10;
