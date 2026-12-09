import * as THREE from "three";
import {
  isSelectionTarget,
  selectedTargets,
  selectionTargetForOpeningItem,
  type SelectionState,
  type SelectionTarget,
} from "../gui/selection";
import { roomPolygon } from "../model/geom/roomPolygon";
import type { Polygon } from "polygon-clipping";
import { ceilingPieces } from "../model/geom/ceilings";
import { floorStructurePieces } from "../model/geom/floorStructures";
import { trimRuns, type TrimRun } from "../model/geom/trimRuns";
import { trimProfile } from "../model/interiorTrim";
import { wallLiningPieces, type WallLiningPiece } from "../model/geom/wallLinings";
import { resolveDefault } from "../model/defaults";
import { doorSweep } from "../model/geom/doorSweep";
import { itemRectangle } from "../model/geom/openingArrangement";
import {
  glazingBarProfile,
  glazingBarRectangles,
  sashMemberProfile,
  windowGlassRectangle,
} from "../model/geom/glazingBars";
import {
  type Arch,
  archedLiningPieces,
  archPoints,
  bareRevealPieces,
  liningOuterRectangle,
  liningPieces,
  offsetArch,
  openingArch,
  openingRectangle,
} from "../model/geom/openingLining";
import type { LiningSide } from "../model/json/Document";
import type { Level } from "../model/Level";
import {
  DEFAULT_OPENING_HEIGHT_METRES,
  GLASS_THICKNESS_MM,
  type Opening,
  type SlidingDoor,
  type StandardDoor,
  type Window,
} from "../model/Opening";
import { colourHex } from "../model/builtInColours";
import type { Plan } from "../model/Plan";
import type { Room } from "../model/Room";
import type { Wall, WallFace } from "../model/Wall";
import { windowTypes } from "../model/windowTypes";

const DEFAULT_FENCE_HEIGHT = 1.8;

// Every part resolves to a colour, built in if nothing else; this is only for a colour with an invalid value
const FALLBACK_COLOUR = 0xffffff;

const hexColour = (value: string | undefined, fallback: number) =>
  value === undefined ? fallback : Number.parseInt(value, 16);

// The value of a plan or built-in colour, for a wall's own parts
const planColourValue = (wall: Wall, id: string | undefined) =>
  colourHex(wall.level?.building?.plan?.colours ?? [], id);

// Clear float glass passes about 90% of light; most of the rest is reflected at its two surfaces
const GLASS_OPACITY = 0.1;

/**
 * Glass that lets the scene behind it show through, dimmed slightly, with reflections of the environment that
 * strengthen at glancing angles. It is treated as a thin surface, so it doesn't bend what is seen through it.
 *
 * The glass draws only its reflections, as it is black and doesn't scatter light, and they are added at full strength
 * while the scene behind is dimmed by the opacity. Ordinary blending would weaken the reflections by the opacity too,
 * and transmission, which draws the whole scene again each frame for the view through the glass, made the 3D view
 * several times slower (docs/performance.md).
 */
export const glassMaterial = (environment?: THREE.Texture) =>
  new THREE.MeshPhysicalMaterial({
    color: 0x000000,
    metalness: 0,
    roughness: 0.02,
    ior: 1.52,
    envMap: environment ?? null,
    transparent: true,
    opacity: GLASS_OPACITY,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });

const box = (
  parent: THREE.Group,
  size: [number, number, number],
  position: [number, number, number],
  appearance: number | THREE.Material | THREE.Material[],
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

/**
 * Materials for a door leaf's box, in the order of a box's sides. `frontFace` is the wall face on the leaf's +Z side
 * when it is closed. The edges match the interior face.
 */
const doorMaterials = (opening: Opening, door: StandardDoor | SlidingDoor, frontFace: WallFace) => {
  const material = (face: WallFace) =>
    new THREE.MeshStandardMaterial({
      color: hexColour(opening.colourValue(opening.doorColour(door, face)), FALLBACK_COLOUR),
    });
  const faces = { A: material("A"), B: material("B") };
  const edge = new THREE.MeshStandardMaterial({
    color: hexColour(opening.colourValue(opening.doorEdgeColour(door)), FALLBACK_COLOUR),
  });
  return [edge, edge, edge, edge, faces[frontFace], faces[frontFace === "A" ? "B" : "A"]];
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

// Bases for sash members, whose profile's across axis points from the outer edge towards the glass
const sashMemberBases = {
  down: new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(-1, 0, 0),
  ),
  up: new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)),
  right: new THREE.Matrix4().makeBasis(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, -1, 0),
  ),
  left: new THREE.Matrix4().makeBasis(
    new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 1, 0),
  ),
};

/**
 * Adds the four sides of a window's sash, given in metres on the wall, clipped to the given bounds. The top and
 * bottom run the full width and the sides the full height, so where they overlap at the corners their bevels meet
 * in mitres.
 */
const addSash = (
  parent: THREE.Group,
  opening: Opening,
  window: Window,
  outer: Rectangle,
  inner: Rectangle,
  bounds: Rectangle,
  /** The z coordinate of the centre of the sash's depth */
  z: number,
) => {
  const depth = opening.sashDimension(window, "depth");
  const bevel = (face: "interior" | "exterior") => ({
    width: opening.sashBevelDimension(window, `${face}BevelWidth`),
    depth: opening.sashBevelDimension(window, `${face}BevelDepth`),
  });
  const square = { width: 0, depth: 0 };
  const exteriorSign = opening.windowExteriorFace() === "A" ? 1 : -1;
  const colour = hexColour(opening.colourValue(opening.sashColour(window)), FALLBACK_COLOUR);
  const target = selectionTargetForOpeningItem(window, opening);
  const members: { towardsGlass: keyof typeof sashMemberBases; area: Rectangle; innerEdge: number }[] = [
    { towardsGlass: "down", area: { ...outer, bottom: inner.top }, innerEdge: inner.top },
    { towardsGlass: "up", area: { ...outer, top: inner.bottom }, innerEdge: inner.bottom },
    { towardsGlass: "right", area: { ...outer, right: inner.left }, innerEdge: inner.left },
    { towardsGlass: "left", area: { ...outer, left: inner.right }, innerEdge: inner.right },
  ];
  for (const { towardsGlass, area, innerEdge } of members) {
    const left = Math.max(bounds.left, area.left);
    const right = Math.min(bounds.right, area.right);
    const bottom = Math.max(bounds.bottom, area.bottom);
    const top = Math.min(bounds.top, area.top);
    if (right <= left || top <= bottom) continue;
    const horizontal = towardsGlass === "down" || towardsGlass === "up";
    const across = horizontal ? top - bottom : right - left;
    // Where the wall cuts off the inner edge, the bevel goes with it
    const clippedEdge = { down: bottom, up: top, right: right, left: left }[towardsGlass];
    const bevelled = Math.abs(clippedEdge - innerEdge) < 1e-9;
    const profile = sashMemberProfile(
      across * 1000,
      depth,
      bevelled ? bevel("interior") : square,
      bevelled ? bevel("exterior") : square,
    ).map(([x, z]) => new THREE.Vector2(x / 1000, (z * exteriorSign) / 1000));
    const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(profile), {
      depth: horizontal ? right - left : top - bottom,
      bevelEnabled: false,
    }).applyMatrix4(sashMemberBases[towardsGlass]);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: colour }));
    const [centreX, centreY] = [(left + right) / 2, (bottom + top) / 2];
    const start = { down: [right, centreY], up: [left, centreY], right: [centreX, top], left: [centreX, bottom] };
    mesh.position.set(start[towardsGlass][0], start[towardsGlass][1], z);
    mesh.userData.item = target.item;
    mesh.userData.target = target;
    parent.add(mesh);
  }
};

/**
 * Adds the glazing bars of a window whose top-left corner is at the given position on the wall. The bars are
 * clipped to the given bounds, and their exterior face is on the wall's exterior side. Their ends run into the
 * sash as far as its bevels reach, so that the bars' bevels mitre into the sash's.
 */
const addGlazingBars = (
  parent: THREE.Group,
  opening: Opening,
  window: Window,
  size: { width: number; height: number },
  origin: { x: number; y: number },
  bounds: Rectangle,
  /** The z coordinate of the centre of the sash's depth */
  z: number,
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
  const colour = hexColour(opening.colourValue(opening.glazingBarColour(window)), FALLBACK_COLOUR);
  const target = selectionTargetForOpeningItem(window, opening);
  const sashBevel = windowTypes[window.windowType].sashRequired
    ? Math.max(
        opening.sashBevelDimension(window, "interiorBevelWidth"),
        opening.sashBevelDimension(window, "exteriorBevelWidth"),
      )
    : 0;
  const intoSash = (side: "widthTop" | "widthRight" | "widthBottom" | "widthLeft") =>
    Math.min(sashBevel, opening.sashDimension(window, side));
  for (const glassBar of bars) {
    const bar =
      glassBar.orientation === "vertical"
        ? {
            ...glassBar,
            y: glassBar.y - intoSash("widthTop"),
            height: glassBar.height + intoSash("widthTop") + intoSash("widthBottom"),
          }
        : {
            ...glassBar,
            x: glassBar.x - intoSash("widthLeft"),
            width: glassBar.width + intoSash("widthLeft") + intoSash("widthRight"),
          };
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
    if (vertical) mesh.position.set(origin.x + (bar.x + bar.width / 2) / 1000, top, z);
    else mesh.position.set(left, origin.y - (bar.y + bar.height / 2) / 1000, z);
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
// An arched hole also has the arch that bounds its top, which is the opening's arch offset by its head lining
type Hole = Rectangle & { arch?: Arch };
type Cutout = { opening: Opening; hole: Hole } & Rectangle;

const clip = ({ left, right, bottom, top }: Rectangle, length: number, height: number): Rectangle => ({
  left: Math.max(0, left),
  right: Math.min(length, right),
  bottom: Math.max(0, bottom),
  top: Math.min(height, top),
});

/**
 * Boxes filling a stretch of wall, `left` to `right` along it and `zMin` to `zMax` across it, from the floor to
 * `height`, around the holes.
 */
/** A prism with a cross-section in the wall's plane (x along it, y up), spanning z from `zMin` to `zMax`. */
const prism = (
  group: THREE.Group,
  points: [number, number][],
  zMin: number,
  zMax: number,
  colour: number,
  target: SelectionTarget,
) => {
  const outline = points.map(([x, y]) => new THREE.Vector2(x, y));
  if (Math.abs(THREE.ShapeUtils.area(outline)) < 1e-9) return;
  const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(outline), {
    depth: zMax - zMin,
    bevelEnabled: false,
    curveSegments: 1,
  });
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: colour }));
  mesh.position.z = zMin;
  mesh.userData.item = target.item;
  mesh.userData.target = target;
  group.add(mesh);
};

/**
 * Fills the corners of arched holes' rectangles above their arches, within a slab of wall, as `boxesAround` cuts
 * the whole rectangle.
 */
const archSpandrels = (
  group: THREE.Group,
  holes: Hole[],
  { left, right, height, zMin, zMax }: { left: number; right: number; height: number; zMin: number; zMax: number },
  colour: number,
  target: SelectionTarget,
) => {
  for (const hole of holes) {
    if (!hole.arch || hole.left >= right || hole.right <= left) continue;
    const xMin = Math.max(left, hole.left);
    const xMax = Math.min(right, hole.right);
    const clamp = ([x, y]: [number, number]): [number, number] => [
      Math.min(xMax, Math.max(xMin, x)),
      Math.min(height, Math.max(0, y)),
    ];
    const { spring } = hole.arch;
    const corners: [number, number][] = [
      [xMin, spring],
      [xMin, hole.top],
      [xMax, hole.top],
      [xMax, spring],
    ];
    prism(group, [...corners, ...archPoints(hole.arch)].map(clamp), zMin, zMax, colour, target);
  }
};

const boxesAround = (
  group: THREE.Group,
  holes: Rectangle[],
  {
    left: start,
    right: end,
    height,
    zMin,
    zMax,
  }: { left: number; right: number; height: number; zMin: number; zMax: number },
  colour: number,
  target: SelectionTarget,
) => {
  const inside = holes.filter((hole) => hole.left < end && hole.right > start);
  const cuts = [
    ...new Set([start, end, ...inside.flatMap(({ left, right }) => [left, right]).filter((x) => x > start && x < end)]),
  ].sort((a, b) => a - b);
  const depth = zMax - zMin;
  const z = (zMin + zMax) / 2;
  for (let i = 0; i < cuts.length - 1; i++) {
    const left = cuts[i];
    const right = cuts[i + 1];
    const intervals = inside
      .filter((hole) => hole.left < right && hole.right > left)
      .map(({ bottom, top }) => ({ bottom, top }))
      .sort((a, b) => a.bottom - b.bottom);
    let bottom = 0;
    for (const interval of intervals) {
      if (interval.bottom > bottom) {
        box(
          group,
          [right - left, interval.bottom - bottom, depth],
          [(left + right) / 2, (bottom + interval.bottom) / 2, z],
          colour,
          target,
        );
      }
      bottom = Math.max(bottom, interval.top);
    }
    if (bottom < height) {
      box(
        group,
        [right - left, height - bottom, depth],
        [(left + right) / 2, (bottom + height) / 2, z],
        colour,
        target,
      );
    }
  }
};

/**
 * A wall: its framing from the floor to `height`, the given stretches of lining, each up to the ceiling of its room
 * (`liningHeight`), and its openings.
 */
const wallGroup = (
  wall: Wall,
  height: number,
  elevation: number,
  linings: readonly WallLiningPiece[],
  liningHeight: (piece: WallLiningPiece) => number,
  environment?: THREE.Texture,
) => {
  const group = lineGroup(wall.from, wall.to, elevation);
  const length = Math.hypot(wall.to.x.metres - wall.from.x.metres, wall.to.y.metres - wall.from.y.metres);
  const openings: Cutout[] = [];
  for (const opening of wall.openings) {
    const clear = clip(openingRectangle(opening), length, height);
    const arch = openingArch(opening);
    const hole: Hole = {
      ...clip(liningOuterRectangle(opening), length, height),
      ...(arch && { arch: offsetArch(arch, opening.liningThickness("head") / 1000) }),
    };
    if (clear.left < clear.right && clear.bottom < clear.top) openings.push({ opening, hole, ...clear });
  }

  const holes = openings.map(({ hole }) => hole);
  const target: SelectionTarget = { kind: "wall", item: wall };
  const half = wall.width.metres / 2;
  const framing = { left: 0, right: length, height, zMin: -half, zMax: half };
  const framingColour = hexColour(planColourValue(wall, wall.colour), FALLBACK_COLOUR);
  boxesAround(group, holes, framing, framingColour, target);
  archSpandrels(group, holes, framing, framingColour, target);
  for (const piece of linings) {
    // A painted lining shows its paint
    const paint = resolveDefault(piece.room.defaultsScopes(), "interiorWall", "colour");
    const colour = hexColour(planColourValue(wall, paint ?? piece.lining.colour), FALLBACK_COLOUR);
    const top = Math.min(height, liningHeight(piece));
    const slab = {
      left: piece.from,
      right: piece.to,
      height: top,
      zMin: Math.min(piece.near, piece.far),
      zMax: Math.max(piece.near, piece.far),
    };
    // A lining below the framing's top stops at the ceiling, so holes are cut only up to there
    const liningHoles = holes
      .filter((hole) => hole.bottom < top)
      .map((hole) => ({ ...hole, top: Math.min(hole.top, top) }));
    boxesAround(group, liningHoles, slab, colour, target);
    archSpandrels(group, liningHoles, slab, colour, target);
  }

  for (const { opening, left, right, bottom, top } of openings) {
    // The reveal and contents span the framing and the wall linings on each side
    const faceA = opening.faceOffset("A");
    const faceB = opening.faceOffset("B");
    const wallDepth = faceA + faceB;
    const lining = { wallLength: length, wallHeight: height, revealA: faceA, revealB: -faceB };
    const liningColour = (side: LiningSide) =>
      hexColour(opening.colourValue(opening.liningColour(side)), FALLBACK_COLOUR);
    // A side without a lining is the bare wall, finished in the lining's colour
    for (const piece of [...liningPieces(opening, lining), ...bareRevealPieces(opening, lining)]) {
      box(
        group,
        [piece.xMax - piece.xMin, piece.yMax - piece.yMin, piece.zMax - piece.zMin],
        [(piece.xMin + piece.xMax) / 2, (piece.yMin + piece.yMax) / 2, (piece.zMin + piece.zMax) / 2],
        liningColour(piece.side),
        { kind: "opening", item: opening },
      );
    }
    for (const piece of archedLiningPieces(opening, lining)) {
      prism(
        group,
        [...archPoints(piece.outer), ...archPoints(piece.inner).reverse()],
        piece.zMin,
        piece.zMax,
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
        const leafWidth = width * 0.55;
        box(
          group,
          [leafWidth, itemHeight, leafThickness],
          [itemLeft + leafWidth / 2, (itemBottom + itemTop) / 2, -leafThickness / 2],
          doorMaterials(opening, item, "A"),
          selectionTargetForOpeningItem(item, opening),
        );
        box(
          group,
          [leafWidth, itemHeight, leafThickness],
          [itemRight - leafWidth / 2, (itemBottom + itemTop) / 2, leafThickness / 2],
          doorMaterials(opening, item, "A"),
          selectionTargetForOpeningItem(item, opening),
        );
      } else if (item.type === "StandardDoor") {
        const leftHinged = item.hingeSide === "left";
        const sweep = doorSweep(item);
        const direction = leftHinged ? 1 : -1;
        const dx = direction * Math.cos(sweep);
        const dz = direction * Math.sin(sweep);
        const thickness = opening.doorThickness(item).metres;
        const hinge = leftHinged ? itemLeft : itemRight;
        const hingeDepth = item.swingDirection === "out" ? -faceB : faceA;
        const mesh = box(
          group,
          [width, itemHeight, thickness],
          [
            hinge + (dx * width) / 2 + (dz * thickness) / 2,
            (itemBottom + itemTop) / 2,
            hingeDepth + (dz * width) / 2 - (dx * thickness) / 2,
          ],
          // A right-hinged leaf is turned around, so its local Z axis points away from face A when closed
          doorMaterials(opening, item, leftHinged ? "A" : "B"),
          selectionTargetForOpeningItem(item, opening),
        );
        mesh.rotation.y = -Math.atan2(dz, dx);
      } else {
        const sashed = item.type === "Window" && windowTypes[item.windowType].sashRequired;
        const sashDepth = sashed ? opening.sashDimension(item, "depth") / 1000 : 0;
        const glassThickness = sashed ? Math.min(GLASS_THICKNESS_MM / 1000, sashDepth) : GLASS_THICKNESS_MM / 1000;
        // The glass's offset towards the exterior from the centre of the sash, keeping it within the sash
        const exteriorFace = opening.windowExteriorFace();
        const exteriorSign = exteriorFace === "A" ? 1 : -1;
        const exteriorOffset = exteriorFace === "A" ? faceA : faceB;
        // The centre of the sash, set back from the wall's exterior face and kept within the wall
        const sashSetback = sashed ? Math.max(0, Math.min(opening.sashSetback(item) / 1000, wallDepth - sashDepth)) : 0;
        const sashCentre =
          sashed && sashDepth < wallDepth
            ? exteriorSign * (exteriorOffset - sashSetback - sashDepth / 2)
            : (faceA - faceB) / 2;
        const inset = sashed ? opening.glassInset(item) : undefined;
        const glassOffset =
          sashCentre +
          (inset === undefined
            ? 0
            : exteriorSign * (Math.min(inset / 1000, sashDepth - glassThickness) + glassThickness / 2 - sashDepth / 2));
        if (item.type === "Post") {
          // Set back from the wall's exterior face and kept within the wall, like a sash
          const depth = Math.min(opening.postDepth(item) / 1000, wallDepth);
          const setback = Math.max(0, Math.min(opening.postSetback(item) / 1000, wallDepth - depth));
          box(
            group,
            [width, itemHeight, depth],
            [
              (itemLeft + itemRight) / 2,
              (itemBottom + itemTop) / 2,
              exteriorSign * (exteriorOffset - setback - depth / 2),
            ],
            hexColour(opening.colourValue(opening.postColour(item)), FALLBACK_COLOUR),
            selectionTargetForOpeningItem(item, opening),
          );
        } else {
          box(
            group,
            [width, itemHeight, glassThickness],
            [(itemLeft + itemRight) / 2, (itemBottom + itemTop) / 2, glassOffset],
            glassMaterial(environment),
            selectionTargetForOpeningItem(item, opening),
          );
        }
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
            sashCentre,
          );
        }
        if (item.type === "Window" && windowTypes[item.windowType].sashRequired) {
          const glass = windowGlassRectangle(opening, item, rect);
          addSash(
            group,
            opening,
            item,
            { left: originX, right: originX + rect.width / 1000, top: originY, bottom: originY - rect.height / 1000 },
            {
              left: originX + glass.x / 1000,
              right: originX + (glass.x + glass.width) / 1000,
              top: originY - glass.y / 1000,
              bottom: originY - (glass.y + glass.height) / 1000,
            },
            { left: itemLeft, right: itemRight, bottom: itemBottom, top: itemTop },
            sashCentre,
          );
        }
      }
    }
  }
  return group;
};

/** The height used to stack a level on the one below it. */
export const levelHeight = (level: Level) => level.height.metres;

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

/**
 * Skirting or cornice runs of one room, as one mesh: each run's section swept along it, mitred where it turns, and
 * closed off at the ends of runs that don't go right round.
 */
const trimMesh = (runs: readonly TrimRun[], plan: Plan, elevation: number) => {
  const [{ room, element, trim }] = runs;
  const profile = trimProfile(element, trim);
  const positions: number[] = [];
  const vertex = (point: THREE.Vector3) => positions.push(point.x, point.y, point.z);
  const triangle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => [a, b, c].forEach(vertex);
  for (const { points, closed, left, base } of runs) {
    const count = points.length;
    // The direction into the room from each segment
    const normals = points.slice(0, closed ? count : count - 1).map((a, index) => {
      const b = points[(index + 1) % count];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const sign = left ? 1 : -1;
      return [(-(b[1] - a[1]) / length) * sign, ((b[0] - a[0]) / length) * sign] as const;
    });
    // At each point, how far to move per metre out from the wall, so that the faces meet in mitres
    const mitres = points.map((_, index) => {
      const before = closed ? normals[(index + normals.length - 1) % normals.length] : normals[index - 1];
      const after = closed ? normals[index % normals.length] : normals[index];
      if (!before || !after) return before ?? after;
      const dot = before[0] * after[0] + before[1] * after[1];
      // A turn too sharp to mitre, beyond about 150 degrees, is left square rather than reaching far past the corner
      if (1 + dot < 0.15) return before;
      return [(before[0] + after[0]) / (1 + dot), (before[1] + after[1]) / (1 + dot)] as const;
    });
    const at = (index: number, [out, along]: [number, number]) =>
      new THREE.Vector3(
        points[index][0] + mitres[index][0] * out,
        elevation + base + along,
        points[index][1] + mitres[index][1] * out,
      );
    for (let index = 0; index < normals.length; index++) {
      const next = (index + 1) % count;
      for (let corner = 0; corner < profile.length; corner++) {
        const p = profile[corner];
        const q = profile[(corner + 1) % profile.length];
        triangle(at(index, p), at(next, p), at(next, q));
        triangle(at(index, p), at(next, q), at(index, q));
      }
    }
    if (!closed) {
      const faces = THREE.ShapeUtils.triangulateShape(
        profile.map(([x, y]) => new THREE.Vector2(x, y)),
        [],
      );
      for (const end of [0, count - 1]) {
        for (const [a, b, c] of faces) triangle(at(end, profile[a]), at(end, profile[b]), at(end, profile[c]));
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color: hexColour(colourHex(plan.colours, trim.colour), FALLBACK_COLOUR),
      side: THREE.DoubleSide,
    }),
  );
  mesh.userData.item = room;
  mesh.userData.target = { kind: "room", item: room } satisfies SelectionTarget;
  return mesh;
};

/**
 * A flat slab of plan outlines, from `bottom` to `top` metres above the level's elevation, which selects its room. The
 * outlines may have holes.
 */
const slabMesh = (
  polygons: readonly Polygon[],
  { bottom, top }: { bottom: number; top: number },
  colour: string,
  room: Room,
  plan: Plan,
  elevation: number,
) => {
  const shapes = polygons.map(([outer, ...holes]) => {
    const shape = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
    shape.holes = holes.map((ring) => new THREE.Path(ring.map(([x, y]) => new THREE.Vector2(x, y))));
    return shape;
  });
  const geometry = new THREE.ExtrudeGeometry(shapes, { depth: top - bottom, bevelEnabled: false });
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: hexColour(colourHex(plan.colours, colour), FALLBACK_COLOUR) }),
  );
  // The outlines are in plan x and y, which become x and z once turned to lie flat; they extrude downwards, so the
  // slab is placed at its top
  mesh.rotation.x = Math.PI / 2;
  mesh.position.y = elevation + top;
  mesh.userData.item = room;
  mesh.userData.target = { kind: "room", item: room } satisfies SelectionTarget;
  return mesh;
};

/**
 * The environment, if given, is reflected in glass. Wall linings, ceilings and floor structures are drawn unless
 * `showWallLinings`, `showCeilings` or `showFloorStructures` is false, and skirting and cornices unless `showTrim` is
 * false; without its floor structure, a room's floor is
 * a plain surface.
 */
export const createPlanGeometry = (
  plan: Plan,
  {
    environment,
    showWallLinings = true,
    showCeilings = true,
    showFloorStructures = true,
    showTrim = true,
  }: {
    environment?: THREE.Texture;
    showWallLinings?: boolean;
    showCeilings?: boolean;
    showFloorStructures?: boolean;
    showTrim?: boolean;
  } = {},
) => {
  const group = new THREE.Group();
  for (const building of plan.buildings) {
    const elevations = levelElevations(building.levels);
    for (const level of building.levels) {
      const elevation = elevations.get(level)!;
      const height = level.framingHeight.metres;
      const linings = showWallLinings ? wallLiningPieces(level) : [];
      const ceilings = new Map(level.rooms.map((room) => [room, level.drawnRoomCeilingHeight(room).metres]));
      const liningHeight = (piece: WallLiningPiece) => ceilings.get(piece.room) ?? height;
      for (const wall of level.walls) {
        if (!wall.virtual && !wall.attic) {
          const own = linings.filter((piece) => piece.wall === wall);
          group.add(wallGroup(wall, height, elevation, own, liningHeight, environment));
        }
      }
      if (showCeilings) {
        for (const piece of ceilingPieces(level)) {
          const span = { bottom: piece.bottom, top: piece.bottom + piece.thickness };
          group.add(slabMesh(piece.polygons, span, piece.colour, piece.room, plan, elevation));
        }
      }
      if (showTrim) {
        // One mesh for each room's skirting, and one for its cornice
        const groups = new Map<string, TrimRun[]>();
        const ids = new Map<Room, number>();
        // Hidden linings still set where the trim is
        for (const run of trimRuns(level, showWallLinings ? linings : undefined)) {
          if (!ids.has(run.room)) ids.set(run.room, ids.size);
          const key = `${ids.get(run.room)}:${run.element}`;
          groups.set(key, [...(groups.get(key) ?? []), run]);
        }
        for (const runs of groups.values()) group.add(trimMesh(runs, plan, elevation));
      }
      const structures = showFloorStructures ? floorStructurePieces(level) : [];
      for (const piece of structures) {
        if (piece.decking) {
          const span = { bottom: piece.decking.bottom, top: 0 };
          group.add(slabMesh(piece.decking.outline, span, piece.decking.colour, piece.room, plan, elevation));
        }
        const { polygons, top, bottom, colour } = piece.joists;
        // All of a room's joists are one mesh
        if (polygons.length > 0) group.add(slabMesh(polygons, { bottom, top }, colour, piece.room, plan, elevation));
      }
      const structured = new Set(structures.map((piece) => piece.room));
      for (const room of level.rooms) {
        if (structured.has(room)) continue;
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
    const colour = hexColour(colourHex(plan.colours, fence.colour(plan.defaultsScopes())), FALLBACK_COLOUR);
    box(fenceGroup, [length, height, fence.width.metres], [length / 2, height / 2, 0], colour, {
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
    const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material instanceof THREE.MeshStandardMaterial) {
        material.emissive.setHex(isActive ? 0x8b1111 : selected ? 0x155177 : 0);
      }
    }
    if (object.material instanceof THREE.MeshBasicMaterial) {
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
