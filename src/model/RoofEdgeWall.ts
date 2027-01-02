import { Distance } from "./geom/Distance";
import { ownGableWall } from "./geom/gableWalls";
import { Point2D } from "./geom/Point2D";
import { roofEdgeSides } from "./geom/roofGeometry";
import type { Roof, RoofEdge } from "./Roof";
import { roofEdgeIds } from "./roofEdgeIds";
import { Wall } from "./Wall";

/**
 * An edge of a roof as a virtual wall on the levels above, so that it can bound a room there, as an attic space. It isn't
 * one of its level's walls or saved, and stands where its roof puts it (`roofEdgeSides`): `placeRoofEdgeWalls` moves it
 * there, which `Room.walls` and `Level.roofEdgeWalls` do each time they are read.
 */
export class RoofEdgeWall extends Wall {
  /** The edge that gives its side of the roof its type, pitch and overhang: this one, or a longer one in line with it. */
  public main: RoofEdge;

  constructor(
    public readonly roof: Roof,
    public readonly edge: RoofEdge,
  ) {
    super("", edge.wall.from, edge.wall.to, undefined, true);
    this.main = edge;
  }

  /** Whether the roof still has the edge. */
  get exists() {
    return this.roof.edges.includes(this.edge) && (this.roof.building?.roofs.includes(this.roof) ?? false);
  }
}

/** An edge of a roof as a wall on the levels above, always the same one. It still has to be placed. */
export const roofEdgeWall = (roof: Roof, edge: RoofEdge): RoofEdgeWall =>
  (edge.wallAbove ??= new RoofEdgeWall(roof, edge));

const point = ({ x, y }: { x: number; y: number }) =>
  new Point2D(Distance.fromJson(Math.round(x * 1000)), Distance.fromJson(Math.round(y * 1000)));

/** Moves those of some walls that are roofs' edges to where their roofs now put them, and gives them their ids. */
export const placeRoofEdgeWalls = (walls: readonly Wall[]) => {
  const edgeWalls = walls.filter((wall) => wall instanceof RoofEdgeWall);
  for (const roof of new Set(edgeWalls.map((wall) => wall.roof))) {
    const sides = roofEdgeSides(roof, (edge) => ownGableWall(edge, roof));
    const ids = roofEdgeIds(
      roof.id,
      roof.edges.map((edge) => edge.wall.id),
    );
    for (const wall of edgeWalls) {
      if (wall.roof !== roof) continue;
      // Without an outline to follow, it stands over the wall under the edge
      const side = sides.find(({ edges }) => edges.includes(wall.edge));
      wall.main = side?.main ?? wall.edge;
      wall.from = side ? point(side.from) : wall.edge.wall.from;
      wall.to = side ? point(side.to) : wall.edge.wall.to;
      wall.id = ids[roof.edges.indexOf(wall.edge)] ?? wall.id;
      wall.level = roof.level.levelAbove;
    }
  }
};
