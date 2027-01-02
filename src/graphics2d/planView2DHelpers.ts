import { planCellOpenings } from "../model/geom/glazedWalls";
import type { PlanMeasurement } from "../model/Measurement";
import { drawnEnds } from "../model/geom/openingMeasurements";
import type { FixedLight } from "../model/Light";
import { lightAtPoint, lightPoint } from "./lightSymbols";
import type { WallArea } from "../model/geom/enclosedSpaces";
import type { FloatingJoist } from "../model/geom/joistSupport";
import { difference, union, type Polygon } from "polygon-clipping";
import type { ViewVisibility } from "../gui/layerVisibility";
import { isSelectionTarget, type SelectionState, type SelectionTarget } from "../gui/selection";
import type { Fence } from "../model/Fence";
import { Opening, type OpeningItem, type SlidingDoor, type StandardDoor } from "../model/Opening";
import type { Roof } from "../model/Roof";
import { RoofEdgeWall } from "../model/RoofEdgeWall";
import type { Level } from "../model/Level";
import type { Room } from "../model/Room";
import type { Wall } from "../model/Wall";
import type { JsonGeoreference } from "../model/json/Document";
import { Distance } from "../model/geom/Distance";
import { doorSweep } from "../model/geom/doorSweep";
import { itemRectangle } from "../model/geom/openingArrangement";
import {
  DEFAULT_NEW_OPENING_WIDTH_MM,
  placeOpeningOnWall,
  wallLengthMillimetres,
} from "../model/geom/openingPlacement";
import { roofGeometry, type RoofGeometry } from "../model/geom/roofGeometry";
import { roomPolygon } from "../model/geom/roomPolygon";
import type { WallCladdingPiece } from "../model/geom/wallCladding";
import type { WallLiningPiece } from "../model/geom/wallLinings";
import { planToGeographic, referenceAt } from "./georeference";
import { drawMultiPolygon, slidingDoorLeaves, toPoint, toPolygon } from "./renderPolygons";
import { labelHit, labelLayout } from "./roomLabel";

type Point = { x: number; y: number };
type Viewport = { offsetX: number; offsetY: number; scale: number };

// Translucent, so that lines darken whatever is beneath them, such as the basemap; on the plain background they look
// like #d9e2ec and #ebeff3
const GRID_COLOR = "rgb(16 42 67 / 11%)";
const FINE_GRID_COLOR = "rgb(16 42 67 / 5%)";

/** The spacing of the 2D grid in millimetres, or "auto" for metres with 100mm lines added when zoomed in closely. */
export type GridSpacing = "auto" | 1000 | 100;
export const gridSpacings: readonly GridSpacing[] = ["auto", 1000, 100];

// Pixels per metre at which "auto" adds 100mm lines, when they are 15 pixels apart
const AUTO_FINE_GRID_SCALE = 150;
// Lines closer together than this many pixels are left out, as they would only shade the plan
const MIN_GRID_PIXELS = 4;

/** The spacings of the grid lines to draw at a scale, in metres, finest first. */
export const gridLineSpacings = (spacing: GridSpacing, scale: number): number[] => {
  const fine = spacing === 100 || (spacing === "auto" && scale >= AUTO_FINE_GRID_SCALE);
  return (fine ? [0.1, 1] : [1]).filter((metres) => metres * scale >= MIN_GRID_PIXELS);
};

export const mapRotationHandle = (pivot: Point, bearing: number, scale: number): Point => {
  const angle = (bearing * Math.PI) / 180;
  return { x: pivot.x - (42 * Math.sin(angle)) / scale, y: pivot.y - (42 * Math.cos(angle)) / scale };
};

export const rotateMapFromDrag = (reference: JsonGeoreference, pivot: Point, start: Point, current: Point) => {
  const startAngle = Math.atan2(start.y - pivot.y, start.x - pivot.x);
  const currentAngle = Math.atan2(current.y - pivot.y, current.x - pivot.x);
  const bearing = Math.round((reference.bearing - ((currentAngle - startAngle) * 180) / Math.PI) * 10) / 10;
  const location = planToGeographic(reference, pivot);
  return referenceAt(pivot, location.latitude, location.longitude, bearing);
};

const openingPoints = (wall: Wall, opening: Opening, item?: OpeningItem) => {
  const from = toPoint(wall.from);
  const to = toPoint(wall.to);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const direction = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const normal = { x: -direction.y, y: direction.x };
  const halfWidth = opening.width.metres / 2;
  const rectangle = item && itemRectangle(opening, item);
  const offset = (rectangle?.x ?? 0) / 1000;
  const width = rectangle ? rectangle.width / 1000 : opening.width.metres;
  const start = {
    x: from.x + direction.x * (opening.distanceAlongWall.metres - halfWidth + offset),
    y: from.y + direction.y * (opening.distanceAlongWall.metres - halfWidth + offset),
  };
  const end = { x: start.x + direction.x * width, y: start.y + direction.y * width };
  return { direction, end, normal, start };
};

export const openingPolygon = (wall: Wall, opening: Opening) => {
  const { end, normal, start } = openingPoints(wall, opening);
  const halfWallWidth = wall.width.metres / 2;
  return [
    { x: start.x + normal.x * halfWallWidth, y: start.y + normal.y * halfWallWidth },
    { x: end.x + normal.x * halfWallWidth, y: end.y + normal.y * halfWallWidth },
    { x: end.x - normal.x * halfWallWidth, y: end.y - normal.y * halfWallWidth },
    { x: start.x - normal.x * halfWallWidth, y: start.y - normal.y * halfWallWidth },
  ];
};

export type WallPosition = { wall: Wall; distance: number };

// The wall whose body is under the point, with the distance along it in millimetres.
export const wallPositionAtPoint = (walls: Wall[], point: Point, tolerance: number): WallPosition | undefined => {
  let best: (WallPosition & { offset: number }) | undefined;
  for (const wall of walls) {
    const from = toPoint(wall.from);
    const to = toPoint(wall.to);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const dx = (to.x - from.x) / length;
    const dy = (to.y - from.y) / length;
    const along = (point.x - from.x) * dx + (point.y - from.y) * dy;
    const offset = Math.abs((point.x - from.x) * dy - (point.y - from.y) * dx);
    if (along < 0 || along > length || offset > wall.width.metres / 2 + tolerance) continue;
    if (!best || offset < best.offset) best = { wall, distance: along * 1000, offset };
  }
  return best && { wall: best.wall, distance: best.distance };
};

// Shows where a click would place an opening, or a red marker if there is no room.
export const drawOpeningPreview = (context: CanvasRenderingContext2D, hit: WallPosition, scale: number) => {
  const placement = placeOpeningOnWall(hit.wall, hit.distance);
  const centre = placement?.distanceAlongWall ?? Math.min(Math.max(hit.distance, 0), wallLengthMillimetres(hit.wall));
  const width = placement?.width ?? DEFAULT_NEW_OPENING_WIDTH_MM;
  const polygon = openingPolygon(hit.wall, new Opening("preview", Distance.fromJson(width), Distance.fromJson(centre)));
  drawPolygon(context, polygon);
  context.fillStyle = placement ? "rgba(38, 128, 194, 0.35)" : "rgba(214, 69, 69, 0.35)";
  context.fill();
  context.strokeStyle = placement ? "#2680c2" : "#d64545";
  context.lineWidth = 2 / scale;
  context.setLineDash([5 / scale, 3 / scale]);
  context.stroke();
  context.setLineDash([]);
};

/** Joists under the level's floors, with the Joists layer: outlined, in a pale timber colour. */
export const drawJoists = (
  context: CanvasRenderingContext2D,
  joists: readonly { polygon: Polygon; depth: number }[],
  scale: number,
) => {
  context.strokeStyle = "#a07850";
  context.lineWidth = 0.75 / scale;
  for (const { polygon, depth } of joists) {
    // Deeper joists are shaded more strongly, so where one kind gives way to another shows
    const strength = Math.min(0.6, Math.max(0.12, (depth / 0.24) * 0.45));
    context.fillStyle = `rgba(160, 110, 60, ${strength.toFixed(3)})`;
    drawPolygon(
      context,
      polygon[0].slice(0, -1).map(([x, y]) => ({ x, y })),
    );
    context.fill();
    context.stroke();
  }
};

/** Trusses over the plan, with the Roof framing layer, as deep joists are drawn. */
export const drawTrusses = (context: CanvasRenderingContext2D, outlines: readonly Polygon[], scale: number) =>
  drawJoists(
    context,
    outlines.map((polygon) => ({ polygon, depth: 0.24 })),
    scale,
  );

/**
 * The ends of whole joists, as heavy lines across them, over any floating joists' red, so where joists stop shows apart
 * from where they merely pass from one room into the next.
 */
export const drawJoistEnds = (context: CanvasRenderingContext2D, ends: readonly [Point, Point][], scale: number) => {
  context.strokeStyle = "#5a3a1a";
  context.lineWidth = 2 / scale;
  context.lineCap = "butt";
  context.beginPath();
  for (const [from, to] of ends) {
    // At least 10px across, so ends show however far out the view is
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const half = Math.max(length, 10 / scale) / 2;
    if (length === 0) continue;
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const unit = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    context.moveTo(middle.x - unit.x * half, middle.y - unit.y * half);
    context.lineTo(middle.x + unit.x * half, middle.y + unit.y * half);
  }
  context.stroke();
};

/**
 * Joists with an end that nothing carries, outlined in red over the plan: a selected room's, or all of them with the
 * Joists layer.
 */
export const drawFloatingJoists = (
  context: CanvasRenderingContext2D,
  joists: readonly FloatingJoist[],
  scale: number,
) => {
  context.fillStyle = "rgba(214, 69, 69, 0.15)";
  context.strokeStyle = "#d64545";
  context.lineWidth = 1 / scale;
  for (const { polygon } of joists) {
    drawPolygon(
      context,
      polygon[0].slice(0, -1).map(([x, y]) => ({ x, y })),
    );
    context.fill();
    context.stroke();
  }
};

/**
 * The roof tool's areas: each lightly shaded, those picked more strongly, the one under the pointer outlined, and the
 * outline of the roof the picked areas would make.
 */
export const drawRoofPick = (
  context: CanvasRenderingContext2D,
  areas: readonly WallArea[],
  picked: ReadonlySet<string>,
  outline: Point[] | undefined,
  hovered: WallArea | undefined,
  scale: number,
) => {
  for (const area of areas) {
    drawPolygon(context, area.polygon);
    context.fillStyle = picked.has(area.id) ? "rgba(38, 128, 194, 0.35)" : "rgba(38, 128, 194, 0.1)";
    context.fill();
  }
  if (hovered) {
    drawPolygon(context, hovered.polygon);
    context.strokeStyle = "#2680c2";
    context.lineWidth = 1.5 / scale;
    context.setLineDash([5 / scale, 3 / scale]);
    context.stroke();
    context.setLineDash([]);
  }
  if (outline && outline.length >= 3) {
    drawPolygon(context, outline);
    context.strokeStyle = "#d64545";
    context.lineWidth = 2.5 / scale;
    context.stroke();
  }
};

const drawPolygon = (context: CanvasRenderingContext2D, points: Point[]) => {
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  points.slice(1).forEach((point) => context.lineTo(point.x, point.y));
  context.closePath();
};

export const drawGrid = (
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  viewport: Viewport,
  spacing: GridSpacing = "auto",
) => {
  const left = -viewport.offsetX / viewport.scale;
  const top = -viewport.offsetY / viewport.scale;
  const right = left + canvas.clientWidth / viewport.scale;
  const bottom = top + canvas.clientHeight / viewport.scale;

  const spacings = gridLineSpacings(spacing, viewport.scale);
  context.lineWidth = 1 / viewport.scale;
  for (const metres of spacings) {
    const fine = metres < 1;
    // Each line is drawn once, as translucent lines crossing over each other would be darker
    const onCoarserLine = (i: number) => fine && spacings.includes(1) && i % 10 === 0;
    context.strokeStyle = fine ? FINE_GRID_COLOR : GRID_COLOR;
    context.beginPath();
    // Counting lines rather than adding up the spacing keeps them at exact multiples of it
    for (let i = Math.floor(left / metres); i * metres <= right; i++) {
      if (onCoarserLine(i)) continue;
      context.moveTo(i * metres, top);
      context.lineTo(i * metres, bottom);
    }
    for (let i = Math.floor(top / metres); i * metres <= bottom; i++) {
      if (onCoarserLine(i)) continue;
      context.moveTo(left, i * metres);
      context.lineTo(right, i * metres);
    }
    context.stroke();
  }

  context.strokeStyle = "#d64545";
  context.lineWidth = 1.5 / viewport.scale;
  context.beginPath();
  context.moveTo(-10 / viewport.scale, 0);
  context.lineTo(10 / viewport.scale, 0);
  context.moveTo(0, -10 / viewport.scale);
  context.lineTo(0, 10 / viewport.scale);
  context.stroke();
};

// Plasterboard and other linings, beside the framing
const LINING_FILL = "#c3ccd5";
const LINING_STROKE = "#7b8794";

export const drawWallLinings = (context: CanvasRenderingContext2D, pieces: WallLiningPiece[], scale: number) => {
  if (pieces.length === 0) return;
  context.fillStyle = LINING_FILL;
  context.strokeStyle = LINING_STROKE;
  context.lineWidth = 1 / scale;
  drawMultiPolygon(
    context,
    pieces.map((piece) => piece.polygon),
  );
  context.fill("evenodd");
  context.stroke();
};

/** Floor coverings, as a light tint of each one's colour, so that the grid, basemap and what is drawn over them show. */
export const drawFloorCoverings = (
  context: CanvasRenderingContext2D,
  coverings: readonly { polygons: Polygon[]; colour: string }[],
) => {
  context.save();
  context.globalAlpha *= 0.35;
  for (const { polygons, colour } of coverings) {
    context.fillStyle = colour;
    drawMultiPolygon(context, polygons);
    context.fill("evenodd");
  }
  context.restore();
};

/** The metal edging of carpets, as strips at their real width, outlined so that they show when zoomed out. */
export const drawCarpetEdgings = (context: CanvasRenderingContext2D, outlines: Polygon[], scale: number) => {
  if (outlines.length === 0) return;
  context.fillStyle = CARPET_EDGING_FILL;
  context.strokeStyle = CARPET_EDGING_STROKE;
  context.lineWidth = 1 / scale;
  drawMultiPolygon(context, outlines);
  context.fill("evenodd");
  context.stroke();
};
const CARPET_EDGING_FILL = "#d5d8da";
const CARPET_EDGING_STROKE = "#8d9296";

// Weatherboards and other cladding, outside the framing
const CLADDING_FILL = "#e2d4bc";
const CLADDING_STROKE = "#8c7b5e";

export const drawWallCladding = (context: CanvasRenderingContext2D, pieces: WallCladdingPiece[], scale: number) => {
  if (pieces.length === 0) return;
  context.fillStyle = CLADDING_FILL;
  context.strokeStyle = CLADDING_STROKE;
  context.lineWidth = 1 / scale;
  drawMultiPolygon(
    context,
    pieces.map((piece) => piece.polygon),
  );
  context.fill("evenodd");
  context.stroke();
};

/**
 * Draws walls as one outline, with gaps for their openings: normal walls filled, virtual or attic walls dashed, and a
 * ghost level's walls in grey-blue, to be drawn faded.
 */
export const drawWalls = (
  context: CanvasRenderingContext2D,
  walls: Wall[],
  scale: number,
  virtual = false,
  ghost = false,
) => {
  if (walls.length === 0) return;
  const wallGeometry = walls.map((wall) => toPolygon(wall.basicPolygon2D().map(toPoint)));
  const openingGeometry = walls.flatMap((wall) =>
    shownOpenings(wall).map((opening) => {
      const { end, normal, start } = openingPoints(wall, opening);
      const halfWallWidth = wall.width.metres / 2;
      return toPolygon([
        { x: start.x + normal.x * halfWallWidth, y: start.y + normal.y * halfWallWidth },
        { x: end.x + normal.x * halfWallWidth, y: end.y + normal.y * halfWallWidth },
        { x: end.x - normal.x * halfWallWidth, y: end.y - normal.y * halfWallWidth },
        { x: start.x - normal.x * halfWallWidth, y: start.y - normal.y * halfWallWidth },
      ]);
    }),
  );
  const mergedWalls = union(wallGeometry[0], ...wallGeometry.slice(1));
  const wallArea = openingGeometry.length > 0 ? difference(mergedWalls, ...openingGeometry) : mergedWalls;

  context.fillStyle = ghost
    ? virtual
      ? "rgba(72, 101, 129, 0.15)"
      : "#9fb3c8"
    : virtual
      ? "rgba(100, 100, 100, 0.12)"
      : "#ffd700";
  context.strokeStyle = ghost ? "#334e68" : virtual ? "#666666" : "#1f2933";
  context.lineWidth = 1 / scale;
  if (virtual) context.setLineDash([6 / scale, 4 / scale]);
  drawMultiPolygon(context, wallArea);
  context.fill("evenodd");
  context.stroke();
  if (virtual) context.setLineDash([]);
};

/** The pieces of a roof's planes, whose edges are its outline, its hips, valleys and ridges, and where it is cut. */
const roofPieces = (geometry: RoofGeometry) => geometry.faces.flatMap((face) => face.pieces);

export const drawRoofs = (context: CanvasRenderingContext2D, geometries: readonly RoofGeometry[], scale: number) => {
  context.strokeStyle = "#5b6b3a";
  context.lineWidth = 1.5 / scale;
  context.setLineDash([8 / scale, 4 / scale]);
  for (const geometry of geometries) {
    for (const piece of roofPieces(geometry)) {
      drawPolygon(context, piece);
      context.stroke();
    }
  }
  context.setLineDash([]);
};

const segmentDistance = (point: Point, a: Point, b: Point) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
};

/** Whether a point is within `tolerance` of one of a roof's lines. */
const nearRoof = (point: Point, geometry: RoofGeometry, tolerance: number) =>
  roofPieces(geometry).some((piece) =>
    piece.some((corner, index) => segmentDistance(point, corner, piece[(index + 1) % piece.length]) <= tolerance),
  );

export const drawFences = (context: CanvasRenderingContext2D, fences: Fence[], scale: number) => {
  const geometry = fences.map((fence) => toPolygon(fence.basicPolygon2D().map(toPoint)));
  if (geometry.length === 0) return;
  const fenceArea = union(geometry[0], ...geometry.slice(1));
  context.fillStyle = "#8b5a2b";
  context.strokeStyle = "#6b3f1c";
  context.lineWidth = 1 / scale;
  drawMultiPolygon(context, fenceArea);
  context.fill("evenodd");
  context.stroke();
};

const drawWindow = (
  context: CanvasRenderingContext2D,
  wall: Wall,
  opening: Opening,
  item: OpeningItem,
  scale: number,
) => {
  const { end, normal, start } = openingPoints(wall, opening, item);
  context.strokeStyle = "#1f2933";
  context.lineWidth = 1 / scale;
  // The finished faces, including any wall lining, and the glass between them
  [-opening.faceOffset("B"), 0, opening.faceOffset("A")].forEach((offset) => {
    context.beginPath();
    context.moveTo(start.x + normal.x * offset, start.y + normal.y * offset);
    context.lineTo(end.x + normal.x * offset, end.y + normal.y * offset);
    context.stroke();
  });
};

const drawDoor = (
  context: CanvasRenderingContext2D,
  wall: Wall,
  opening: Opening,
  door: StandardDoor,
  scale: number,
) => {
  const { direction, end, normal, start } = openingPoints(wall, opening, door);
  const width = itemRectangle(opening, door).width / 1000;
  const isLeftHinged = door.hingeSide === "left";
  const hingeEdge = isLeftHinged ? start : end;
  const outward = door.swingDirection === "out";
  // At the finished face, including any wall lining
  const hingeOffset = outward ? -opening.faceOffset("B") : opening.faceOffset("A");
  const hinge = { x: hingeEdge.x + normal.x * hingeOffset, y: hingeEdge.y + normal.y * hingeOffset };
  const closedDirection = isLeftHinged ? direction : { x: -direction.x, y: -direction.y };
  const sweep = doorSweep(door);
  const rotatedDirection = {
    x: closedDirection.x * Math.cos(sweep) - closedDirection.y * Math.sin(sweep),
    y: closedDirection.x * Math.sin(sweep) + closedDirection.y * Math.cos(sweep),
  };
  const leafEnd = { x: hinge.x + rotatedDirection.x * width, y: hinge.y + rotatedDirection.y * width };
  const leafNormal = { x: -rotatedDirection.y, y: rotatedDirection.x };
  const leafThickness = opening.doorThickness(door).metres;
  const leafSide = { x: -leafNormal.x * leafThickness, y: -leafNormal.y * leafThickness };
  const startAngle = Math.atan2(closedDirection.y, closedDirection.x);

  context.strokeStyle = "#1f2933";
  context.lineWidth = 1 / scale;
  drawPolygon(context, [
    hinge,
    leafEnd,
    { x: leafEnd.x + leafSide.x, y: leafEnd.y + leafSide.y },
    { x: hinge.x + leafSide.x, y: hinge.y + leafSide.y },
  ]);
  context.stroke();
  context.beginPath();
  context.arc(hinge.x, hinge.y, width, startAngle, startAngle + sweep, sweep < 0);
  context.stroke();
};

const drawSlidingDoor = (
  context: CanvasRenderingContext2D,
  wall: Wall,
  opening: Opening,
  door: SlidingDoor,
  scale: number,
) => {
  const { start, end, normal } = openingPoints(wall, opening, door);
  context.strokeStyle = "#1f2933";
  context.lineWidth = 1 / scale;
  for (const leaf of slidingDoorLeaves(start, end, normal, opening.doorThickness(door).metres)) {
    drawPolygon(context, leaf);
    context.stroke();
  }
};

/** A wall's openings as the plan shows them: for a glazed wall, the parts of its frame (`planCellOpenings`). */
const shownOpenings = (wall: Wall) => (wall.glazed ? planCellOpenings(wall) : wall.openings);

export const drawOpenings = (context: CanvasRenderingContext2D, walls: Wall[], scale: number, showDoors: boolean) => {
  for (const wall of walls) {
    for (const opening of shownOpenings(wall)) {
      opening.contents.forEach((content) => {
        if (showDoors && content.type === "StandardDoor") drawDoor(context, wall, opening, content, scale);
        if (showDoors && content.type === "SlidingDoor") drawSlidingDoor(context, wall, opening, content, scale);
        if (content.type === "Window") drawWindow(context, wall, opening, content, scale);
        if (content.type === "Post") {
          const { start, end, normal } = openingPoints(wall, opening, content);
          // Across the wall from its exterior face, which is on face A's side (the normal's) unless only B is exterior
          const exteriorFace = opening.windowExteriorFace();
          const sign = exteriorFace === "A" ? 1 : -1;
          const exteriorOffset = opening.faceOffset(exteriorFace);
          const wallDepth = opening.faceOffset("A") + opening.faceOffset("B");
          const depth = Math.min(opening.postDepth(content) / 1000, wallDepth);
          const setback = Math.max(0, Math.min(opening.postSetback(content) / 1000, wallDepth - depth));
          const front = sign * (exteriorOffset - setback);
          const back = sign * (exteriorOffset - setback - depth);
          drawPolygon(context, [
            { x: start.x + normal.x * front, y: start.y + normal.y * front },
            { x: end.x + normal.x * front, y: end.y + normal.y * front },
            { x: end.x + normal.x * back, y: end.y + normal.y * back },
            { x: start.x + normal.x * back, y: start.y + normal.y * back },
          ]);
          context.fillStyle = "#8b5a2b";
          context.fill();
          context.strokeStyle = "#1f2933";
          context.lineWidth = 1 / scale;
          context.stroke();
        }
      });
    }
  }
};

const isInsidePolygon = (point: Point, polygon: Point[]) => {
  let isInside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const current = polygon[index];
    const prior = polygon[previous];
    if (
      current.y > point.y !== prior.y > point.y &&
      point.x < ((prior.x - current.x) * (point.y - current.y)) / (prior.y - current.y) + current.x
    ) {
      isInside = !isInside;
    }
  }
  return isInside;
};

/** The corners or ends of a selected item, in plan metres. */
export const targetPoints = (target: SelectionTarget): Point[] => {
  const ends = (lines: readonly { from: Wall["from"]; to: Wall["to"] }[]) =>
    lines.flatMap((line) => [toPoint(line.from), toPoint(line.to)]);
  switch (target.kind) {
    case "wall":
    case "roofEdge":
    case "fence":
      return ends([target.item]);
    case "building":
      return ends(target.item.levels.flatMap((level) => level.walls));
    case "level":
      return ends(target.item.walls);
    case "room":
    case "roomLabel":
      return roomPolygon(target.item);
    case "roof":
      return roofGeometry(target.item)?.outline ?? [];
    case "light": {
      const at = lightPoint(target.item);
      return at ? [at] : [];
    }
    case "measurement": {
      const { start, end } = drawnEnds(target.item);
      return [start, end];
    }
    default: {
      const opening = target.kind === "opening" ? target.item : target.opening;
      return opening.wall ? openingPolygon(opening.wall, opening) : [];
    }
  }
};

// The wall with its linings, so that clicking a lining selects its wall
const finishedPolygon = (wall: Wall): Point[] => {
  const from = toPoint(wall.from);
  const to = toPoint(wall.to);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const direction = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  // Face A is on the side of the normal
  const normal = { x: -direction.y, y: direction.x };
  const a = wall.finishedOffset("A");
  const b = wall.finishedOffset("B");
  const end = wall.width.metres / 2;
  const at = (along: number, across: number) => ({
    x: from.x + direction.x * along + normal.x * across,
    y: from.y + direction.y * along + normal.y * across,
  });
  return [at(-end, a), at(length + end, a), at(length + end, -b), at(-end, -b)];
};

/** The roofs shown, and how near one of their lines, in metres, a point must be to pick a roof. */
export type RoofHits = { geometries: readonly RoofGeometry[]; tolerance: number };

/** What is at a point, the topmost last. `walls` can include the edges of roofs that bound rooms. */
export const targetsAtPoint = (
  point: Point,
  walls: Wall[],
  rooms: Room[],
  fences: Fence[],
  roofs?: RoofHits,
): SelectionTarget[] => {
  const targets: SelectionTarget[] = [];
  rooms.forEach((room) => {
    const corners = roomPolygon(room);
    if (corners.length >= 3 && isInsidePolygon(point, corners)) targets.push({ kind: "room", item: room });
  });
  roofs?.geometries.forEach((geometry) => {
    if (nearRoof(point, geometry, roofs.tolerance)) targets.push({ kind: "roof", item: geometry.roof });
  });
  walls.forEach((wall) => {
    if (!isInsidePolygon(point, finishedPolygon(wall))) return;
    targets.push(wall instanceof RoofEdgeWall ? { kind: "roofEdge", item: wall } : { kind: "wall", item: wall });
    wall.openings.forEach((opening) => {
      if (!isInsidePolygon(point, openingPolygon(wall, opening))) return;
      targets.push({ kind: "opening", item: opening });
    });
  });
  fences.forEach((fence) => {
    if (isInsidePolygon(point, fence.basicPolygon2D().map(toPoint))) targets.push({ kind: "fence", item: fence });
  });
  return targets;
};

export const selectionAtPoint = (
  context: CanvasRenderingContext2D,
  point: Point,
  walls: Wall[],
  rooms: Room[],
  fences: Fence[],
  showLabels: boolean,
  scale: number,
  roofs: readonly RoofGeometry[] = [],
  lights: readonly FixedLight[] = [],
  measurement?: PlanMeasurement,
): SelectionState => {
  const hits = targetsAtPoint(point, walls, rooms, fences, { geometries: roofs, tolerance: 6 / scale });
  const light = lightAtPoint(lights, point, scale);
  const insideLabels: SelectionTarget[] = [];
  const outsideLabels: SelectionTarget[] = [];
  if (showLabels) {
    for (const room of rooms) {
      const layout = labelLayout(context, room);
      if (layout && labelHit(layout, point, scale, false) === "move") {
        const label: SelectionTarget = { kind: "roomLabel", item: room };
        const isInsideRoom = hits.some((target) => target.kind === "room" && target.item === room);
        (isInsideRoom ? insideLabels : outsideLabels).push(label);
      }
    }
  }
  const targets: SelectionTarget[] = [
    ...insideLabels,
    ...hits,
    ...(measurement ? [{ kind: "measurement" as const, item: measurement }] : []),
    ...outsideLabels,
    ...(light ? [{ kind: "light" as const, item: light }] : []),
  ];
  return { targets, activeIndex: targets.length - 1 };
};

export const doubleClickSelection = (before: SelectionState, hits: SelectionState): SelectionState => {
  const top = hits.targets[hits.activeIndex];
  if (top?.kind === "roomLabel" && !hits.targets.some((target) => target.kind === "room" && target.item === top.item)) {
    return hits;
  }
  const active = before.targets[before.activeIndex];
  const labels = hits.targets.filter((target) => target.kind === "roomLabel");
  const selectedLabel = labels.find(
    (label) =>
      ((active?.kind === "room" || active?.kind === "roomLabel") && active.item === label.item) ||
      before.rooms?.includes(label.item),
  );
  if (selectedLabel) return { ...hits, activeIndex: hits.targets.indexOf(selectedLabel) };

  const label =
    labels.findLast((candidate) =>
      hits.targets.some((target) => target.kind === "room" && target.item === candidate.item),
    ) ?? labels.at(-1);
  if (!label) return hits;
  const roomIndex = hits.targets.findIndex((target) => target.kind === "room" && target.item === label.item);
  if (roomIndex >= 0) return { ...hits, activeIndex: roomIndex };
  return { targets: [...hits.targets, { kind: "room", item: label.item }], activeIndex: hits.targets.length };
};

export const isVisibleTarget = (
  target: SelectionTarget,
  walls: Wall[],
  rooms: Room[],
  fences: Fence[],
  showDoors: boolean,
  roofs: readonly Roof[] = [],
  lights: readonly FixedLight[] = [],
) => {
  if (target.kind === "room") return rooms.includes(target.item);
  if (target.kind === "roomLabel" || target.kind === "building" || target.kind === "level") return false;
  if (target.kind === "fence") return fences.includes(target.item);
  if (target.kind === "wall" || target.kind === "roofEdge") return walls.includes(target.item);
  if (target.kind === "roof") return roofs.includes(target.item);
  if (target.kind === "light") return lights.includes(target.item);
  // Drawn, with its own selection, by `measurementLines.ts`
  if (target.kind === "measurement") return false;
  if ((target.kind === "door" || target.kind === "slidingDoor") && !showDoors) return false;
  const wall = target.kind === "opening" ? target.item.wall : target.opening.wall;
  return wall !== undefined && walls.includes(wall);
};

export const visibleWalls = (walls: Wall[], visibility: ViewVisibility<"2d">) =>
  walls.filter((wall) =>
    wall.virtual || wall.attic
      ? (wall.virtual && visibility.virtualWalls) || (wall.attic && visibility.atticWalls)
      : visibility.normalWalls,
  );

/**
 * The edges of roofs below some levels that are shown there: all of them with their own layer, or only those that bound
 * rooms with the virtual walls.
 */
export const visibleRoofEdges = (
  levels: readonly Level[],
  { roofEdges, virtualWalls }: Pick<ViewVisibility<"2d">, "roofEdges" | "virtualWalls">,
): RoofEdgeWall[] => {
  if (!roofEdges && !virtualWalls) return [];
  const used = levels.flatMap((level) => level.rooms.flatMap((room) => room.walls));
  return [
    ...new Set([
      ...used.filter((wall) => wall instanceof RoofEdgeWall),
      ...(roofEdges ? levels.flatMap((level) => level.roofEdgeWalls) : []),
    ]),
  ];
};

export const drawSelection = (
  context: CanvasRenderingContext2D,
  targets: SelectionTarget[],
  activeTarget: SelectionTarget | undefined,
  scale: number,
  roofs: readonly RoofGeometry[] = [],
) => {
  targets.forEach((target) => {
    const isActive = activeTarget !== undefined && isSelectionTarget(activeTarget, target);
    if (target.kind === "roomLabel" || target.kind === "building" || target.kind === "level") return;
    context.strokeStyle = isActive ? "#d64545" : "#2680c2";
    context.lineWidth = (isActive ? 3 : 1.5) / scale;
    if (target.kind === "room") {
      const corners = roomPolygon(target.item);
      if (corners.length >= 3) {
        drawPolygon(context, corners);
        context.stroke();
      }
      return;
    }
    if (target.kind === "wall" || target.kind === "roofEdge" || target.kind === "fence") {
      drawPolygon(context, target.item.basicPolygon2D().map(toPoint));
      context.stroke();
      return;
    }
    // Lights are drawn over everything else, with their own selection (`lightSymbols.ts`)
    if (target.kind === "light" || target.kind === "measurement") return;
    if (target.kind === "roof") {
      // Worked out already for drawing, as this is drawn on every frame while panning
      const geometry = roofs.find((candidate) => candidate.roof === target.item) ?? roofGeometry(target.item);
      for (const piece of geometry ? roofPieces(geometry) : []) {
        drawPolygon(context, piece);
        context.stroke();
      }
      return;
    }
    const wall = target.kind === "opening" ? target.item.wall : target.opening.wall;
    const opening = target.kind === "opening" ? target.item : target.opening;
    if (!wall) return;
    drawPolygon(context, openingPolygon(wall, opening));
    context.stroke();
  });
};
