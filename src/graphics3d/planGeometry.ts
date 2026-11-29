import * as THREE from "three";
import {
  isSelectionTarget,
  selectedTargets,
  selectionTargetForOpeningItem,
  type SelectionState,
  type SelectionTarget,
} from "../gui/selection";
import { roomPolygon } from "../model/geom/roomPolygon";
import { doorSweep } from "../model/geom/doorSweep";
import { itemRectangle } from "../model/geom/openingArrangement";
import { glazingBarProfile, glazingBarRectangles } from "../model/geom/glazingBars";
import { liningOuterRectangle, liningPieces, openingRectangle } from "../model/geom/openingLining";
import type { LiningSide } from "../model/json/Document";
import type { Level } from "../model/Level";
import { DEFAULT_OPENING_HEIGHT_METRES, GLASS_THICKNESS_MM, type Opening, type Window } from "../model/Opening";
import type { Plan } from "../model/Plan";
import type { Wall } from "../model/Wall";
import { windowTypes } from "../model/windowTypes";

const DEFAULT_LEVEL_HEIGHT = 2.4;
const DEFAULT_FENCE_HEIGHT = 1.8;

const DEFAULT_ITEM_COLOUR = 0xa57952;
const DEFAULT_LINING_COLOUR = 0xffffff;

const hexColour = (value: string | undefined, fallback: number) =>
  value === undefined ? fallback : Number.parseInt(value, 16);

// Clear float glass passes about 90% of light. Most of the rest is reflected at its two surfaces, which the
// physical material's reflections account for; the slight absorption is shown by a faint green tint.
const GLASS_TINT = 0xf5faf6;

/**
 * Glass that lets the scene behind it show through, with reflections of the environment that strengthen at
 * glancing angles. It is treated as a thin surface, so it doesn't bend what is seen through it.
 */
export const glassMaterial = (environment?: THREE.Texture) =>
  new THREE.MeshPhysicalMaterial({
    color: GLASS_TINT,
    metalness: 0,
    roughness: 0.02,
    transmission: 1,
    thickness: 0,
    ior: 1.52,
    envMap: environment ?? null,
  });

const box = (
  parent: THREE.Group,
  size: [number, number, number],
  position: [number, number, number],
  appearance: number | THREE.Material,
  target: SelectionTarget,
) => {
  const material = typeof appearance === "number" ? new THREE.MeshStandardMaterial({ color: appearance }) : appearance;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.userData.item = target.item;
  mesh.userData.target = target;
  parent.add(mesh);
  return mesh;
};

// Each bar's cross-section is extruded along its length. The bases map the profile's across and depth axes and
// the extrusion direction onto the wall's axes, keeping a right-handed orientation so faces point outwards.
const verticalBarBasis = new THREE.Matrix4().makeBasis(
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, -1, 0),
);
const horizontalBarBasis = new THREE.Matrix4().makeBasis(
  new THREE.Vector3(0, 1, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(1, 0, 0),
);

/**
 * Adds the glazing bars of a window whose top-left corner is at the given position on the wall. The bars are
 * clipped to the given bounds, and their exterior face is on the wall's exterior side.
 */
const addGlazingBars = (
  parent: THREE.Group,
  opening: Opening,
  window: Window,
  size: { width: number; height: number },
  origin: { x: number; y: number },
  bounds: Rectangle,
) => {
  const bars = glazingBarRectangles(opening, window, size);
  if (bars.length === 0) return;
  const dimension = (field: Parameters<Opening["glazingBarDimension"]>[1]) =>
    opening.glazingBarDimension(window, field);
  const exteriorSign = opening.windowExteriorFace() === "A" ? 1 : -1;
  const profile = glazingBarProfile(
    dimension("barWidth"),
    dimension("barDepth"),
    { width: dimension("interiorBevelWidth"), depth: dimension("interiorBevelDepth") },
    { width: dimension("exteriorBevelWidth"), depth: dimension("exteriorBevelDepth") },
  ).map(([across, depth]) => new THREE.Vector2(across / 1000, (depth * exteriorSign) / 1000));
  const shape = new THREE.Shape(profile);
  const colour = hexColour(opening.colourValue(opening.glazingBarColour(window)), DEFAULT_ITEM_COLOUR);
  const target = selectionTargetForOpeningItem(window, opening);
  for (const bar of bars) {
    const left = Math.max(bounds.left, origin.x + bar.x / 1000);
    const right = Math.min(bounds.right, origin.x + (bar.x + bar.width) / 1000);
    const bottom = Math.max(bounds.bottom, origin.y - (bar.y + bar.height) / 1000);
    const top = Math.min(bounds.top, origin.y - bar.y / 1000);
    if (right <= left || top <= bottom) continue;
    const vertical = bar.orientation === "vertical";
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: vertical ? top - bottom : right - left,
      bevelEnabled: false,
    }).applyMatrix4(vertical ? verticalBarBasis : horizontalBarBasis);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: colour }));
    if (vertical) mesh.position.set(origin.x + (bar.x + bar.width / 2) / 1000, top, 0);
    else mesh.position.set(left, origin.y - (bar.y + bar.height / 2) / 1000, 0);
    mesh.userData.item = target.item;
    mesh.userData.target = target;
    parent.add(mesh);
  }
};

const lineGroup = (
  from: { x: { metres: number }; y: { metres: number } },
  to: { x: { metres: number }; y: { metres: number } },
  elevation: number,
) => {
  const group = new THREE.Group();
  group.position.set(from.x.metres, elevation, from.y.metres);
  group.rotation.y = -Math.atan2(to.y.metres - from.y.metres, to.x.metres - from.x.metres);
  return group;
};

type Rectangle = { left: number; right: number; bottom: number; top: number };
// The hole in the wall includes the lining, while the opening's contents fill its clear size
type Cutout = { opening: Opening; hole: Rectangle } & Rectangle;

const clip = ({ left, right, bottom, top }: Rectangle, length: number, height: number): Rectangle => ({
  left: Math.max(0, left),
  right: Math.min(length, right),
  bottom: Math.max(0, bottom),
  top: Math.min(height, top),
});

const wallGroup = (wall: Wall, height: number, elevation: number, environment?: THREE.Texture) => {
  const group = lineGroup(wall.from, wall.to, elevation);
  const length = Math.hypot(wall.to.x.metres - wall.from.x.metres, wall.to.y.metres - wall.from.y.metres);
  const openings: Cutout[] = [];
  for (const opening of wall.openings) {
    const clear = clip(openingRectangle(opening), length, height);
    const hole = clip(liningOuterRectangle(opening), length, height);
    if (clear.left < clear.right && clear.bottom < clear.top) openings.push({ opening, hole, ...clear });
  }

  const holes = openings.map(({ hole }) => hole);
  const cuts = [...new Set([0, length, ...holes.flatMap(({ left, right }) => [left, right])])].sort((a, b) => a - b);
  for (let i = 0; i < cuts.length - 1; i++) {
    const left = cuts[i];
    const right = cuts[i + 1];
    const intervals = holes
      .filter((hole) => hole.left < right && hole.right > left)
      .map(({ bottom, top }) => ({ bottom, top }))
      .sort((a, b) => a.bottom - b.bottom);
    let bottom = 0;
    for (const interval of intervals) {
      if (interval.bottom > bottom) {
        box(
          group,
          [right - left, interval.bottom - bottom, wall.width.metres],
          [(left + right) / 2, (bottom + interval.bottom) / 2, 0],
          0xe6d994,
          { kind: "wall", item: wall },
        );
      }
      bottom = Math.max(bottom, interval.top);
    }
    if (bottom < height) {
      box(
        group,
        [right - left, height - bottom, wall.width.metres],
        [(left + right) / 2, (bottom + height) / 2, 0],
        0xe6d994,
        { kind: "wall", item: wall },
      );
    }
  }

  const lining = {
    wallLength: length,
    wallHeight: height,
    revealA: wall.width.metres / 2,
    revealB: -wall.width.metres / 2,
  };
  for (const { opening, left, right, bottom, top } of openings) {
    const liningColour = (side: LiningSide) =>
      hexColour(opening.colourValue(opening.liningColour(side)), DEFAULT_LINING_COLOUR);
    for (const piece of liningPieces(opening, lining)) {
      box(
        group,
        [piece.xMax - piece.xMin, piece.yMax - piece.yMin, piece.zMax - piece.zMin],
        [(piece.xMin + piece.xMax) / 2, (piece.yMin + piece.yMax) / 2, (piece.zMin + piece.zMax) / 2],
        liningColour(piece.side),
        { kind: "opening", item: opening },
      );
    }
    const openingSurface = new THREE.Mesh(
      new THREE.PlaneGeometry(right - left, top - bottom),
      new THREE.MeshBasicMaterial({
        color: 0xd64545,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    openingSurface.position.set((left + right) / 2, (bottom + top) / 2, 0);
    openingSurface.userData.target = { kind: "opening", item: opening } satisfies SelectionTarget;
    group.add(openingSurface);
    for (const item of opening.contents) {
      const rect = itemRectangle(opening, item);
      const openingLeft = opening.distanceAlongWall.metres - opening.width.metres / 2;
      const openingTop =
        (opening.distanceFromFloor?.metres ?? 0) + (opening.height?.metres ?? DEFAULT_OPENING_HEIGHT_METRES);
      const itemLeft = Math.max(left, openingLeft + rect.x / 1000);
      const itemRight = Math.min(right, openingLeft + (rect.x + rect.width) / 1000);
      const itemTop = Math.min(top, openingTop - rect.y / 1000);
      const itemBottom = Math.max(bottom, openingTop - (rect.y + rect.height) / 1000);
      const width = itemRight - itemLeft;
      const itemHeight = itemTop - itemBottom;
      if (width <= 0 || itemHeight <= 0) continue;
      if (item.type === "SlidingDoor") {
        const leafThickness = opening.doorThickness(item).metres;
        const doorColour = hexColour(opening.colourValue(opening.doorColour(item)), DEFAULT_ITEM_COLOUR);
        const leafWidth = width * 0.55;
        box(
          group,
          [leafWidth, itemHeight, leafThickness],
          [itemLeft + leafWidth / 2, (itemBottom + itemTop) / 2, -leafThickness / 2],
          doorColour,
          selectionTargetForOpeningItem(item, opening),
        );
        box(
          group,
          [leafWidth, itemHeight, leafThickness],
          [itemRight - leafWidth / 2, (itemBottom + itemTop) / 2, leafThickness / 2],
          doorColour,
          selectionTargetForOpeningItem(item, opening),
        );
      } else if (item.type === "StandardDoor") {
        const leftHinged = item.hingeSide === "left";
        const sweep = doorSweep(item);
        const direction = leftHinged ? 1 : -1;
        const dx = direction * Math.cos(sweep);
        const dz = direction * Math.sin(sweep);
        const thickness = opening.doorThickness(item).metres;
        const doorColour = hexColour(opening.colourValue(opening.doorColour(item)), DEFAULT_ITEM_COLOUR);
        const hinge = leftHinged ? itemLeft : itemRight;
        const hingeDepth = ((item.swingDirection === "out" ? -1 : 1) * wall.width.metres) / 2;
        const mesh = box(
          group,
          [width, itemHeight, thickness],
          [
            hinge + (dx * width) / 2 + (dz * thickness) / 2,
            (itemBottom + itemTop) / 2,
            hingeDepth + (dz * width) / 2 - (dx * thickness) / 2,
          ],
          doorColour,
          selectionTargetForOpeningItem(item, opening),
        );
        mesh.rotation.y = -Math.atan2(dz, dx);
      } else {
        const sashed = item.type === "Window" && windowTypes[item.windowType].sashRequired;
        const sashDepth = sashed ? opening.sashDimension(item, "depth") / 1000 : 0;
        const glassThickness = sashed ? Math.min(GLASS_THICKNESS_MM / 1000, sashDepth) : GLASS_THICKNESS_MM / 1000;
        // The glass's offset towards the exterior from the centre of the sash, keeping it within the sash
        const inset = sashed ? opening.glassInset(item) : undefined;
        const glassOffset =
          inset === undefined
            ? 0
            : (opening.windowExteriorFace() === "A" ? 1 : -1) *
              (Math.min(inset / 1000, sashDepth - glassThickness) + glassThickness / 2 - sashDepth / 2);
        box(
          group,
          [width, itemHeight, item.type === "Post" ? wall.width.metres : glassThickness],
          [(itemLeft + itemRight) / 2, (itemBottom + itemTop) / 2, item.type === "Post" ? 0 : glassOffset],
          item.type === "Post" ? 0xa57952 : glassMaterial(environment),
          selectionTargetForOpeningItem(item, opening),
        );
        const originX = openingLeft + rect.x / 1000;
        const originY = openingTop - rect.y / 1000;
        if (item.type === "Window") {
          addGlazingBars(
            group,
            opening,
            item,
            rect,
            { x: originX, y: originY },
            { left: itemLeft, right: itemRight, bottom: itemBottom, top: itemTop },
          );
        }
        if (item.type === "Window" && windowTypes[item.windowType].sashRequired) {
          const sashWidth = (side: "widthTop" | "widthRight" | "widthBottom" | "widthLeft") =>
            opening.sashDimension(item, side) / 1000;
          const fullWidth = rect.width / 1000;
          const fullHeight = rect.height / 1000;
          const frameLeft = Math.min(fullWidth, sashWidth("widthLeft"));
          const frameRight = Math.max(frameLeft, fullWidth - sashWidth("widthRight"));
          const frameTop = Math.min(fullHeight, sashWidth("widthTop"));
          const frameBottom = Math.max(frameTop, fullHeight - sashWidth("widthBottom"));
          const depth = opening.sashDimension(item, "depth") / 1000;
          const sashColour = hexColour(opening.colourValue(opening.sashColour(item)), DEFAULT_ITEM_COLOUR);
          for (const [x0, y0, x1, y1] of [
            [0, 0, fullWidth, frameTop],
            [0, frameBottom, fullWidth, fullHeight],
            [0, frameTop, frameLeft, frameBottom],
            [frameRight, frameTop, fullWidth, frameBottom],
          ]) {
            const xMin = Math.max(itemLeft, originX + x0);
            const xMax = Math.min(itemRight, originX + x1);
            const yMin = Math.max(itemBottom, originY - y1);
            const yMax = Math.min(itemTop, originY - y0);
            if (xMax <= xMin || yMax <= yMin) continue;
            box(
              group,
              [xMax - xMin, yMax - yMin, depth],
              [(xMin + xMax) / 2, (yMin + yMax) / 2, 0],
              sashColour,
              selectionTargetForOpeningItem(item, opening),
            );
          }
        }
      }
    }
  }
  return group;
};

/** The height used to stack a level on the one below it. */
export const levelHeight = (level: Level) =>
  level.totalHeight?.metres ?? level.ceilingHeight?.metres ?? DEFAULT_LEVEL_HEIGHT;

export const levelElevations = (levels: readonly Level[]) => {
  const sorted = [...levels].sort((a, b) => a.number - b.number);
  const positions = new Map<Level, number>();
  let elevation = 0;
  for (const level of sorted) {
    positions.set(level, elevation);
    elevation += levelHeight(level);
  }
  const ground = sorted.find((level) => level.number === 0) ?? sorted[0];
  const groundElevation = ground ? positions.get(ground)! : 0;
  for (const level of sorted) positions.set(level, positions.get(level)! - groundElevation);
  return positions;
};

/** The environment, if given, is reflected in glass. */
export const createPlanGeometry = (plan: Plan, { environment }: { environment?: THREE.Texture } = {}) => {
  const group = new THREE.Group();
  for (const building of plan.buildings) {
    const elevations = levelElevations(building.levels);
    for (const level of building.levels) {
      const elevation = elevations.get(level)!;
      const height = level.ceilingHeight?.metres ?? level.totalHeight?.metres ?? DEFAULT_LEVEL_HEIGHT;
      for (const wall of level.walls) {
        if (!wall.virtual && !wall.attic) group.add(wallGroup(wall, height, elevation, environment));
      }
      for (const room of level.rooms) {
        const corners = roomPolygon(room);
        if (corners.length < 3 || corners.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) continue;
        const shape = new THREE.Shape();
        shape.moveTo(corners[0].x, corners[0].y);
        corners.slice(1).forEach(({ x, y }) => shape.lineTo(x, y));
        shape.closePath();
        const floor = new THREE.Mesh(
          new THREE.ShapeGeometry(shape),
          new THREE.MeshStandardMaterial({ color: 0xdfe7ed, side: THREE.DoubleSide }),
        );
        floor.rotation.x = Math.PI / 2;
        floor.position.y = elevation + 0.001;
        floor.userData.item = room;
        floor.userData.target = { kind: "room", item: room } satisfies SelectionTarget;
        group.add(floor);
      }
    }
  }
  for (const fence of plan.fences) {
    const fenceGroup = lineGroup(fence.from, fence.to, 0);
    const length = Math.hypot(fence.to.x.metres - fence.from.x.metres, fence.to.y.metres - fence.from.y.metres);
    const height = fence.height?.metres ?? DEFAULT_FENCE_HEIGHT;
    box(fenceGroup, [length, height, fence.width.metres], [length / 2, height / 2, 0], 0x8b5a2b, {
      kind: "fence",
      item: fence,
    });
    group.add(fenceGroup);
  }
  return group;
};

export const highlightSelection = (group: THREE.Group, selection: SelectionState) => {
  const active = selection.targets[selection.activeIndex];
  const targets = selectedTargets(selection);
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const target: SelectionTarget | undefined = object.userData.target;
    if (!target) return;
    const isActive = active !== undefined && isSelectionTarget(active, target);
    const selected = targets.some((candidate) => isSelectionTarget(candidate, target));
    if (object.material instanceof THREE.MeshStandardMaterial) {
      object.material.emissive.setHex(isActive ? 0x8b1111 : selected ? 0x155177 : 0);
    } else if (object.material instanceof THREE.MeshBasicMaterial) {
      object.material.color.setHex(isActive ? 0xd64545 : 0x2680c2);
      object.material.opacity = selected ? 0.3 : 0;
    }
  });
};

export const disposePlanGeometry = (group: THREE.Group) => {
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
    else object.material.dispose();
  });
};
