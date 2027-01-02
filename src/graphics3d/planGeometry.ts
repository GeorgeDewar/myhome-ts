import * as THREE from "three";
import { highlightMarker, lightMarkers, unusedMarkerMaterials } from "./lightMarkers";
import { markTranslucent } from "./lighting/translucent";
import {
  isSelectionTarget,
  selectedTargets,
  selectionTargetForOpeningItem,
  type SelectionState,
  type SelectionTarget,
} from "../gui/selection";
import { gableWalls, gableWallTops, isOverGable, underGableWalls, type GableWall } from "../model/geom/gableWalls";
import { pointInPolygon, roomPolygon } from "../model/geom/roomPolygon";
import type { Polygon } from "polygon-clipping";
import { ceilingPieces } from "../model/geom/ceilings";
import { floatingJoists, type FloatingJoist } from "../model/geom/joistSupport";
import { carpetEdgings, edgingProfile, type CarpetEdging } from "../model/geom/carpetEdging";
import { floorCoveringPieces } from "../model/geom/floorCoverings";
import { floorCoveringAppearance } from "../model/materials";
import { deckingUnderWalls, floorStructurePieces } from "../model/geom/floorStructures";
import { trimRuns, type TrimRun } from "../model/geom/trimRuns";
import { eavesSoffits, glazedWallCells, glazedWallTop } from "../model/geom/glazedWalls";
import { cellOpening } from "../model/glazedFrame";
import { trimProfile } from "../model/interiorTrim";
import { frame, wallLiningPieces, type WallLiningPiece } from "../model/geom/wallLinings";
import { wallCladdingPieces, type WallCladdingPiece } from "../model/geom/wallCladding";
import {
  claddingGeometry,
  clipAboveBottom,
  clipUnderTop,
  courseShadingTexture,
  type WallTop,
} from "./claddingGeometry";
import {
  roofGeometry,
  roofProfileAlong,
  roofWallCorners,
  segmentParts,
  type RoofGeometry,
} from "../model/geom/roofGeometry";
import {
  CLADDING_ROOF_CLEARANCE_METRES,
  eavesSoffitHeight,
  indoorSoffitHeights,
  indoorSoffits,
  gableGaps,
  SOFFIT_THICKNESS_METRES,
  roofEdgeFinishes,
  roofFlashings,
  roofPolycarbonate,
  roofRidgeFlashings,
  roofingProfileAlong,
  vergeSoffitDrop,
  type RoofFinishKind,
} from "../model/geom/roofFinishes";
import { roofFraming } from "../model/geom/roofFraming";
import { roofGutters } from "../model/geom/roofGutters";
import { roofFinishGeometry, roofGuttersGeometry, roofingGeometry, trussGeometry } from "./roofMeshes";
import { claddingDepth, claddingSection, resolveWallCladding } from "../model/cladding";
import {
  FRAMING_MEMBER_METRES,
  framingEnds,
  loadBearingLintelDepth,
  junctionStuds,
  wallFraming,
  type FramingPiece,
} from "../model/geom/wallFraming";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { resolveDefault } from "../model/defaults";
import { doorSweep } from "../model/geom/doorSweep";
import { itemRectangle } from "../model/geom/openingArrangement";
import {
  doorGlassRectangle,
  doorGlazingBarRectangles,
  doorMidRailRectangle,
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
import type { JsonTexture, LiningSide } from "../model/json/Document";
import type { Level, WallDrop } from "../model/Level";
import { floorStructureDepth } from "../model/levelStructure";
import {
  DEFAULT_OPENING_HEIGHT_METRES,
  GLASS_THICKNESS_MM,
  type Opening,
  type OpeningItem,
  type SlidingDoor,
  type StandardDoor,
  type Window,
} from "../model/Opening";
import { colourHex } from "../model/builtInColours";
import type { Plan } from "../model/Plan";
import type { Room } from "../model/Room";
import type { Wall } from "../model/Wall";
import { windowTypes } from "../model/windowTypes";
import { replaceInShader } from "./shaderPatch";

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
export const glassMaterial = (environment?: THREE.Texture) => {
  const material = new THREE.MeshPhysicalMaterial({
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
  // Lighting finds windows by their glass
  material.userData.glass = true;
  return material;
};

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
 * Lights a mesh in a wall's group that spans the wall, from the room in front of each face, blended by how near each
 * point is to that face, so that it doesn't change abruptly from one room's light to the other's where the rooms meet,
 * along the wall's line. `faceA` and `faceB` are where the faces are across the wall, as z in the wall's group.
 */
const spansWall = (mesh: THREE.Mesh, faceA: number, faceB: number) => {
  const vertices = mesh.geometry.getAttribute("position").count;
  const faces = new Float32Array(vertices * 2);
  for (let index = 0; index < vertices; index++)
    faces.set([faceA - mesh.position.z, faceB - mesh.position.z], index * 2);
  mesh.geometry.setAttribute("wallFaces", new THREE.BufferAttribute(faces, 2));
  (mesh.material as THREE.Material).userData.inWall = true;
};

/** Materials for a solid door leaf's box, in the order of a box's sides, with face A on its +Z side. */
const doorMaterials = (opening: Opening, door: StandardDoor | SlidingDoor) => {
  const material = (id: string) =>
    new THREE.MeshStandardMaterial({ color: hexColour(opening.colourValue(id), FALLBACK_COLOUR) });
  const edge = material(opening.doorEdgeColour(door));
  return [edge, edge, edge, edge, material(opening.doorColour(door, "A")), material(opening.doorColour(door, "B"))];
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

/**
 * A prism of the given profile, extruded along +Z from 0 to `length` as ExtrudeGeometry does, whose sides take the
 * material group `sideGroup` gives for each segment of the profile and whose ends take `endGroup`. A segment that
 * crosses y = `split` is divided there, so that the parts either side can take different groups.
 */
const groupedPrism = (
  profile: THREE.Vector2[],
  length: number,
  sideGroup: (from: THREE.Vector2, to: THREE.Vector2) => number,
  endGroup: number,
  split: number,
) => {
  // Anticlockwise, so that each segment's outward normal is (dy, -dx)
  const points = THREE.ShapeUtils.isClockWise(profile) ? [...profile].reverse() : profile;
  const triangles: { group: number; corners: THREE.Vector3[] }[] = [];
  const side = (a: THREE.Vector2, b: THREE.Vector2) => {
    const group = sideGroup(a, b);
    const [a0, b0, a1, b1] = [
      new THREE.Vector3(a.x, a.y, 0),
      new THREE.Vector3(b.x, b.y, 0),
      new THREE.Vector3(a.x, a.y, length),
      new THREE.Vector3(b.x, b.y, length),
    ];
    triangles.push({ group, corners: [a0, b0, b1] }, { group, corners: [a0, b1, a1] });
  };
  points.forEach((a, index) => {
    const b = points[(index + 1) % points.length];
    if ((a.y - split) * (b.y - split) < 0) {
      const middle = a.clone().lerp(b, (split - a.y) / (b.y - a.y));
      side(a, middle);
      side(middle, b);
    } else side(a, b);
  });
  for (const face of THREE.ShapeUtils.triangulateShape(points, [])) {
    const [i, j, k] = THREE.ShapeUtils.isClockWise(face.map((index) => points[index])) ? [...face].reverse() : face;
    const corner = (index: number, z: number) => new THREE.Vector3(points[index].x, points[index].y, z);
    triangles.push(
      { group: endGroup, corners: [corner(i, length), corner(j, length), corner(k, length)] },
      { group: endGroup, corners: [corner(i, 0), corner(k, 0), corner(j, 0)] },
    );
  }
  triangles.sort((a, b) => a.group - b.group);
  const geometry = new THREE.BufferGeometry().setFromPoints(triangles.flatMap((triangle) => triangle.corners));
  triangles.forEach((triangle, index) => {
    const last = geometry.groups.at(-1);
    if (last && last.materialIndex === triangle.group) last.count += 3;
    else geometry.addGroup(index * 3, 3, triangle.group);
  });
  geometry.computeVertexNormals();
  return geometry;
};

/**
 * The material group of a side of a door's member or glazing bar, from the face of the wall it is towards: 0 for
 * face A (+Y in the profile, which becomes +Z), 1 for face B, and for a side facing across, the face on its side of
 * the glass at `split`.
 */
const doorSideGroup = (split: number) => (from: THREE.Vector2, to: THREE.Vector2) => {
  const normal = from.x - to.x;
  if (Math.abs(normal) > 1e-12) return normal > 0 ? 0 : 1;
  return (from.y + to.y) / 2 > split ? 0 : 1;
};

/**
 * A door leaf of the given size in metres, centred on the origin as it is when closed, with face A towards +Z and
 * the wall's direction along +X: a box, or for a glazed door, its stiles and rails around the glass, and any middle
 * rail and glazing bars. Each face is the colour of its side of the door, changing at the glass.
 */
const doorLeaf = (
  opening: Opening,
  door: StandardDoor | SlidingDoor,
  size: { width: number; height: number; thickness: number },
  target: SelectionTarget,
  environment?: THREE.Texture,
) => {
  const group = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[]) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.item = target.item;
    mesh.userData.target = target;
    group.add(mesh);
    return mesh;
  };
  const { width, height, thickness } = size;
  if (!opening.doorGlazed(door)) {
    add(new THREE.BoxGeometry(width, height, thickness), doorMaterials(opening, door));
    return group;
  }
  const leafSize = { width: width * 1000, height: height * 1000 };
  const glass = doorGlassRectangle(opening, door, leafSize);
  const exteriorSign = opening.windowExteriorFace() === "A" ? 1 : -1;
  const depth = thickness * 1000;
  const glassThickness = Math.min(GLASS_THICKNESS_MM, depth);
  const inset = opening.doorGlassInset(door);
  // The centre of the glass, in millimetres towards face A from the centre of the door
  const glassZ =
    inset === undefined ? 0 : exteriorSign * (Math.min(inset, depth - glassThickness) + glassThickness / 2 - depth / 2);
  const split = glassZ / 1000;
  const colour = (id: string) =>
    new THREE.MeshStandardMaterial({ color: hexColour(opening.colourValue(id), FALLBACK_COLOUR) });
  const faces = [colour(opening.doorColour(door, "A")), colour(opening.doorColour(door, "B"))];
  const edge = colour(opening.doorEdgeColour(door));
  // Local coordinates in metres of a point in millimetres from the leaf's top-left corner, seen from face A
  const x = (mm: number) => -width / 2 + mm / 1000;
  const y = (mm: number) => height / 2 - mm / 1000;
  const outer: Rectangle = { left: -width / 2, right: width / 2, top: height / 2, bottom: -height / 2 };
  const inner: Rectangle = {
    left: x(glass.x),
    right: x(glass.x + glass.width),
    top: y(glass.y),
    bottom: y(glass.y + glass.height),
  };
  const bevel = (face: "interior" | "exterior") => ({
    width: opening.doorGlazingBevel(door, `${face}BevelWidth`),
    depth: opening.doorGlazingBevel(door, `${face}BevelDepth`),
  });
  // The stiles and rails, as a window's sash is drawn, with the door's outer edges in the edge colour
  const members: { towardsGlass: keyof typeof sashMemberBases; area: Rectangle }[] = [
    { towardsGlass: "down", area: { ...outer, bottom: inner.top } },
    { towardsGlass: "up", area: { ...outer, top: inner.bottom } },
    { towardsGlass: "right", area: { ...outer, right: inner.left } },
    { towardsGlass: "left", area: { ...outer, left: inner.right } },
  ];
  for (const { towardsGlass, area } of members) {
    if (area.right - area.left < 1e-9 || area.top - area.bottom < 1e-9) continue;
    const horizontal = towardsGlass === "down" || towardsGlass === "up";
    const across = horizontal ? area.top - area.bottom : area.right - area.left;
    const profile = sashMemberProfile(across * 1000, depth, bevel("interior"), bevel("exterior")).map(
      ([a, z]) => new THREE.Vector2(a / 1000, (z * exteriorSign) / 1000),
    );
    const sideGroup = doorSideGroup(split);
    const geometry = groupedPrism(
      profile,
      horizontal ? area.right - area.left : area.top - area.bottom,
      // The outer edge, away from the glass, is the edge of the door
      (from, to) =>
        Math.abs(from.x + across / 2) < 1e-9 && Math.abs(to.x + across / 2) < 1e-9 ? 2 : sideGroup(from, to),
      2,
      split,
    ).applyMatrix4(sashMemberBases[towardsGlass]);
    const [centreX, centreY] = [(area.left + area.right) / 2, (area.bottom + area.top) / 2];
    const start = {
      down: [area.right, centreY],
      up: [area.left, centreY],
      right: [centreX, area.top],
      left: [centreX, area.bottom],
    };
    add(geometry, [...faces, edge]).position.set(start[towardsGlass][0], start[towardsGlass][1], 0);
  }
  if (glass.width > 0 && glass.height > 0) {
    add(
      new THREE.BoxGeometry(glass.width / 1000, glass.height / 1000, glassThickness / 1000),
      glassMaterial(environment),
    ).position.set(x(glass.x + glass.width / 2), y(glass.y + glass.height / 2), split);
  }
  // Bars and a middle rail run into the stiles and rails as far as their bevels reach, so that the bevels mitre together
  const frameBevel = Math.max(bevel("interior").width, bevel("exterior").width);
  const intoFrame = (side: "widthTop" | "widthRight" | "widthBottom" | "widthLeft") =>
    Math.min(frameBevel, opening.doorFrameWidth(door, side));
  const midRail = doorMidRailRectangle(opening, door, leafSize);
  if (midRail) {
    // Made like the other rails, but with glass on both sides of it
    const profile = glazingBarProfile(midRail.height, depth, bevel("interior"), bevel("exterior")).map(
      ([a, z]) => new THREE.Vector2(a / 1000, (z * exteriorSign) / 1000),
    );
    const start = midRail.x - intoFrame("widthLeft");
    const length = midRail.x + midRail.width + intoFrame("widthRight") - start;
    const geometry = groupedPrism(profile, length / 1000, doorSideGroup(split), 0, split);
    add(geometry.applyMatrix4(horizontalBarBasis), faces).position.set(x(start), y(midRail.y + midRail.height / 2), 0);
  }
  const bars = doorGlazingBarRectangles(opening, door, leafSize);
  if (bars.length === 0) return group;
  const dimension = (field: Parameters<Opening["doorGlazingBarDimension"]>[1]) =>
    opening.doorGlazingBarDimension(door, field);
  const barProfile = glazingBarProfile(
    dimension("barWidth"),
    dimension("barDepth"),
    { width: dimension("interiorBevelWidth"), depth: dimension("interiorBevelDepth") },
    { width: dimension("exteriorBevelWidth"), depth: dimension("exteriorBevelDepth") },
  ).map(([a, z]) => new THREE.Vector2(a / 1000, (z * exteriorSign) / 1000));
  const barFaces = [colour(opening.doorGlazingBarColour(door, "A")), colour(opening.doorGlazingBarColour(door, "B"))];
  // The bars above and below a middle rail run into it, no further than its middle
  const intoMidRail = midRail && Math.min(frameBevel, midRail.height / 2);
  for (const bar of bars) {
    const vertical = bar.orientation === "vertical";
    const above = midRail && bar.y < midRail.y;
    const intoTop = midRail && !above ? intoMidRail! : intoFrame("widthTop");
    const intoBottom = above ? intoMidRail! : intoFrame("widthBottom");
    const start = vertical ? bar.y - intoTop : bar.x - intoFrame("widthLeft");
    const end = vertical ? bar.y + bar.height + intoBottom : bar.x + bar.width + intoFrame("widthRight");
    const geometry = groupedPrism(barProfile, (end - start) / 1000, doorSideGroup(split), 0, split).applyMatrix4(
      vertical ? verticalBarBasis : horizontalBarBasis,
    );
    const mesh = add(geometry, barFaces);
    if (vertical) mesh.position.set(x(bar.x + bar.width / 2), y(start), 0);
    else mesh.position.set(x(start), y(bar.y + bar.height / 2), 0);
  }
  return group;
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

const clip = (
  { left, right, bottom, top }: Rectangle,
  length: number,
  height: number,
  wallBottom: number,
): Rectangle => ({
  left: Math.max(0, left),
  right: Math.min(length, right),
  bottom: Math.max(wallBottom, bottom),
  top: Math.min(height, top),
});

/** A stretch of wall: `left` to `right` along it, `bottom` to `height` up it and `zMin` to `zMax` across it. */
type WallSlab = { left: number; right: number; bottom: number; height: number; zMin: number; zMax: number };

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
  return mesh;
};

/**
 * Fills the corners of arched holes' rectangles above their arches, within a slab of wall, as `boxesAround` cuts
 * the whole rectangle.
 */
const archSpandrels = (
  group: THREE.Group,
  holes: Hole[],
  { left, right, bottom, height, zMin, zMax }: WallSlab,
  colour: number,
  target: SelectionTarget,
) => {
  for (const hole of holes) {
    if (!hole.arch || hole.left >= right || hole.right <= left) continue;
    const xMin = Math.max(left, hole.left);
    const xMax = Math.min(right, hole.right);
    const clamp = ([x, y]: [number, number]): [number, number] => [
      Math.min(xMax, Math.max(xMin, x)),
      Math.min(height, Math.max(bottom, y)),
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

/** Boxes filling a stretch of wall around the holes. */
const boxesAround = (
  group: THREE.Group,
  holes: Rectangle[],
  { left: start, right: end, bottom: base, height, zMin, zMax }: WallSlab,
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
    let bottom = base;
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

// How far in from its edges a piece of framing is shaded darker, in metres, and how dark it is at the edge, as a
// fraction of its colour. Where two pieces touch, as in a doubled stud, this leaves a dark line between them, like the
// shadow in the gap between real timbers, so they don't look like one wider piece. Shadows can't show it, being far too
// coarse.
const FRAMING_EDGE_METRES = 0.004;
const FRAMING_EDGE_SHADE = 0.75;

/**
 * A piece of framing as a box `depth` thick, centred across the wall, shaded darker towards the edges along which it
 * meets other pieces side by side: a stud's sides, and the top and bottom of a horizontal piece. Only those edges are
 * shaded, to keep the triangles few: the box is divided only across that direction.
 */
const framingBox = (piece: FramingPiece, depth: number) => {
  const width = piece.xMax - piece.xMin;
  const height = piece.yMax - piece.yMin;
  const vertical = piece.kind === "stud" || piece.kind === "trimmingStud";
  const axis = vertical ? 0 : 1;
  const size = vertical ? width : height;
  const inset = Math.min(FRAMING_EDGE_METRES, size / 4);
  const geometry = new THREE.BoxGeometry(width, height, depth, vertical ? 3 : 1, vertical ? 1 : 3, 1);
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const colours = new Float32Array(position.count * 3);
  for (let index = 0; index < position.count; index++) {
    const value = position.getComponent(index, axis);
    const atEdge = Math.abs(Math.abs(value) - size / 2) < 1e-9;
    // The division nearest each edge is moved in to the shaded band
    if (!atEdge) position.setComponent(index, axis, Math.sign(value) * (size / 2 - inset));
    // The faces at those edges, such as a stud's sides, are left alone
    const shade = atEdge && Math.abs(normal.getComponent(index, axis)) < 0.5 ? FRAMING_EDGE_SHADE : 1;
    colours.fill(shade, index * 3, index * 3 + 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return geometry.translate((piece.xMin + piece.xMax) / 2, (piece.yMin + piece.yMax) / 2, 0);
};

/**
 * The framing of a gable over a wall's top plate, as outlines in the wall's plane: studs at the wall's stud centres
 * (from its start) up to a raked top plate under the roof, which follows the roof's line along the wall (`stretch`, of
 * points [along, height]).
 */
const gableFraming = (stretch: readonly (readonly [number, number])[], plate: number, spacing: number) => {
  const member = FRAMING_MEMBER_METRES;
  const at = (x: number) => {
    for (let index = 0; index < stretch.length - 1; index++) {
      const [x0, y0] = stretch[index];
      const [x1, y1] = stretch[index + 1];
      if (x >= x0 && x <= x1) return x1 > x0 ? y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) : y0;
    }
    return plate;
  };
  const outlines: [number, number][][] = [];
  // The raked top plate, a member deep, along each straight part of the line
  for (let index = 0; index < stretch.length - 1; index++) {
    const [x0, y0] = stretch[index];
    const [x1, y1] = stretch[index + 1];
    if (x1 - x0 < 1e-6) continue;
    outlines.push([
      [x0, Math.max(plate, y0 - member)],
      [x1, Math.max(plate, y1 - member)],
      [x1, Math.max(plate, y1)],
      [x0, Math.max(plate, y0)],
    ]);
  }
  const from = stretch[0][0];
  const to = stretch[stretch.length - 1][0];
  for (let centre = Math.ceil(from / spacing) * spacing; centre <= to; centre += spacing) {
    const left = Math.max(from, centre - member / 2);
    const right = Math.min(to, centre + member / 2);
    const leftTop = at(left) - member;
    const rightTop = at(right) - member;
    if (right - left < 1e-6 || Math.min(leftTop, rightTop) <= plate) continue;
    outlines.push([
      [left, plate],
      [right, plate],
      [right, rightTop],
      [left, leftTop],
    ]);
  }
  return outlines;
};

/**
 * A stretch of cladding to draw, from `bottom` (relative to the level's floor) up to `top`, or else the framing's top or
 * a gable's rake, and only above `roofBelow`, where the wall rises out of a lower roof. Its courses are set out from
 * `courses`, also relative to the level's floor, or else its bottom.
 */
type CladdingStretch = {
  piece: WallCladdingPiece;
  bottom: number;
  colour: number;
  top?: WallTop;
  roofBelow?: WallTop;
  courses?: number;
};

/** A stretch of cladding as a mesh in its wall's coordinates, or undefined if nothing is left of it. */
const claddingMesh = (
  { piece, bottom, colour, top, roofBelow, courses }: CladdingStretch & { top: WallTop },
  holes: Parameters<typeof claddingGeometry>[3],
  target: SelectionTarget,
) => {
  // Up to the top of the framing, or the soffit, or a gable's peak, cut along its rake
  const peak = Math.max(top.height, ...top.raised.flatMap((stretch) => stretch.map(([, y]) => y)));
  const full = claddingGeometry(piece, bottom, peak, holes, courses);
  if (!full) return undefined;
  let geometry = top.raised.length > 0 ? clipUnderTop(full, top) : full;
  if (geometry !== full) full.dispose();
  // Only above a lower roof that the wall rises out of
  if (roofBelow) {
    const above = clipAboveBottom(geometry, roofBelow);
    geometry.dispose();
    geometry = above;
  }
  const section = claddingSection(piece.cladding);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color: colour,
      ...(section.shaded && { map: courseShadingTexture() }),
      // A thin sheet is seen from behind too, as beside an opening
      ...(section.sheet && { side: THREE.DoubleSide }),
    }),
  );
  mesh.name = "cladding";
  mesh.userData.item = target.item;
  mesh.userData.target = target;
  return mesh;
};

/**
 * Cuts the meshes directly in a wall's group, in its coordinates, off at a top along it (`WallTop`), keeping what is
 * below it, as under a roof lower than the wall's framing. Their positions are taken into their geometry.
 */
const clipWallMeshes = (group: THREE.Group, top: WallTop) => {
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh)) continue;
    child.updateMatrix();
    const faces = child.geometry.getAttribute("wallFaces") as THREE.BufferAttribute | undefined;
    const faceValues = faces && [faces.getX(0) + child.position.z, faces.getY(0) + child.position.z];
    const source = (child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone()).applyMatrix4(
      child.matrix,
    );
    const clipped = clipUnderTop(source, top);
    source.dispose();
    child.geometry.dispose();
    child.geometry = clipped;
    child.position.set(0, 0, 0);
    child.rotation.set(0, 0, 0);
    child.scale.set(1, 1, 1);
    if (faceValues) {
      const count = clipped.getAttribute("position").count;
      const values = new Float32Array(count * 2);
      for (let index = 0; index < count; index++) values.set(faceValues, index * 2);
      clipped.setAttribute("wallFaces", new THREE.BufferAttribute(values, 2));
    }
  }
};

/**
 * A stretch of a wall's top kept to no lower (`side` 1) or no higher (-1) than `height`, with points added where it
 * crosses it.
 */
const clampStretch = (stretch: readonly (readonly [number, number])[], height: number, side: 1 | -1) =>
  stretch.flatMap(([x, y], index): [number, number][] => {
    const kept: [number, number] = [x, side > 0 ? Math.max(height, y) : Math.min(height, y)];
    if (index === 0) return [kept];
    const [px, py] = stretch[index - 1];
    if ((py - height) * (y - height) >= 0) return [kept];
    const t = (height - py) / (y - py);
    return [[px + (x - px) * t, height], kept];
  });

/**
 * An opening's contents, its windows, doors and posts, within its clear size as clipped to the wall (`clear`), spanning
 * the wall between its finished faces. Items are selected with their own targets unless `target` is given.
 */
const addOpeningContents = (
  group: THREE.Group,
  opening: Opening,
  { left, right, bottom: clearBottom, top }: Rectangle,
  environment?: THREE.Texture,
  target?: SelectionTarget,
) => {
  const faceA = opening.faceOffset("A");
  const faceB = opening.faceOffset("B");
  const wallDepth = faceA + faceB;
  const targetFor = (item: OpeningItem) => target ?? selectionTargetForOpeningItem(item, opening);
  for (const item of opening.contents) {
    const rect = itemRectangle(opening, item);
    const openingLeft = opening.distanceAlongWall.metres - opening.width.metres / 2;
    const openingTop =
      (opening.distanceFromFloor?.metres ?? 0) + (opening.height?.metres ?? DEFAULT_OPENING_HEIGHT_METRES);
    const itemLeft = Math.max(left, openingLeft + rect.x / 1000);
    const itemRight = Math.min(right, openingLeft + (rect.x + rect.width) / 1000);
    const itemTop = Math.min(top, openingTop - rect.y / 1000);
    const itemBottom = Math.max(clearBottom, openingTop - (rect.y + rect.height) / 1000);
    const width = itemRight - itemLeft;
    const itemHeight = itemTop - itemBottom;
    if (width <= 0 || itemHeight <= 0) continue;
    if (item.type === "SlidingDoor") {
      const leafThickness = opening.doorThickness(item).metres;
      const leafWidth = width * 0.55;
      const size = { width: leafWidth, height: itemHeight, thickness: leafThickness };
      const target = targetFor(item);
      const centreY = (itemBottom + itemTop) / 2;
      const leftLeaf = doorLeaf(opening, item, size, target, environment);
      leftLeaf.position.set(itemLeft + leafWidth / 2, centreY, -leafThickness / 2);
      const rightLeaf = doorLeaf(opening, item, size, target, environment);
      rightLeaf.position.set(itemRight - leafWidth / 2, centreY, leafThickness / 2);
      group.add(leftLeaf, rightLeaf);
    } else if (item.type === "StandardDoor") {
      const leftHinged = item.hingeSide === "left";
      const sweep = doorSweep(item);
      const direction = leftHinged ? 1 : -1;
      const dx = direction * Math.cos(sweep);
      const dz = direction * Math.sin(sweep);
      const thickness = opening.doorThickness(item).metres;
      const hinge = leftHinged ? itemLeft : itemRight;
      const hingeDepth = item.swingDirection === "out" ? -faceB : faceA;
      const leaf = doorLeaf(opening, item, { width, height: itemHeight, thickness }, targetFor(item), environment);
      leaf.position.set(
        hinge + (dx * width) / 2 + (dz * thickness) / 2,
        (itemBottom + itemTop) / 2,
        hingeDepth + (dz * width) / 2 - (dx * thickness) / 2,
      );
      // A right-hinged leaf's direction points back along the wall, so the leaf is turned around to keep face A
      // on face A's side
      leaf.rotation.y = -Math.atan2(dz, dx) + (leftHinged ? 0 : Math.PI);
      group.add(leaf);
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
          targetFor(item),
        );
      } else {
        box(
          group,
          [width, itemHeight, glassThickness],
          [(itemLeft + itemRight) / 2, (itemBottom + itemTop) / 2, glassOffset],
          glassMaterial(environment),
          targetFor(item),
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
};

// How far past a glazed wall's ends the cut along its top carries on
const CUT_PAST_METRES = 0.01;

/**
 * A glazed wall (docs/glazed-walls.md) from `from` to `to` along it: its frame, as a slab with a hole for each cell of
 * its parts, and the glass, windows and doors in them, all cut off at its top, with the head carried along the cut.
 * Everything selects the wall.
 */
const glazedWallGroup = (
  wall: Wall,
  from: number,
  to: number,
  top: { points: [number, number][]; highest: number },
  elevation: number,
  environment?: THREE.Texture,
) => {
  const group = lineGroup(wall.from, wall.to, elevation);
  const target: SelectionTarget = { kind: "wall", item: wall };
  const half = wall.width.metres / 2;
  const member = wall.memberWidth.metres;
  const colour = hexColour(planColourValue(wall, wall.colour), FALLBACK_COLOUR);
  const cells = glazedWallCells(wall, from, to, top.highest);
  const frameGroup = new THREE.Group();
  const contentGroup = new THREE.Group();
  group.add(frameGroup, contentGroup);
  boxesAround(
    frameGroup,
    cells.filter((cell) => cell.right > cell.left && cell.top > cell.bottom),
    { left: from, right: to, bottom: 0, height: top.highest, zMin: -half, zMax: half },
    colour,
    target,
  );
  for (const cell of cells) {
    if (cell.right <= cell.left || cell.top <= cell.bottom) continue;
    addOpeningContents(contentGroup, cellOpening(wall, cell), cell, environment, target);
  }
  // The frame is cut at the top, and what is in it a member's width below, under the head carried along the cut. The
  // cut carries on level past the ends, as meshes hold positions in single precision, which can put an end's face just
  // past the wall's end, where it would be left uncut.
  const [, startHeight] = top.points[0];
  const [, endHeight] = top.points[top.points.length - 1];
  const cut: [number, number][] = [
    [from - CUT_PAST_METRES, startHeight],
    ...top.points,
    [to + CUT_PAST_METRES, endHeight],
  ];
  clipWallMeshes(frameGroup, { height: Infinity, raised: [cut] });
  clipWallMeshes(contentGroup, {
    height: Infinity,
    raised: [cut.map(([along, height]): [number, number] => [along, height - member])],
  });
  const heads = top.points.slice(1).flatMap(([x1, y1], index): [number, number][][] => {
    const [x0, y0] = top.points[index];
    const level = Math.max(y0, y1) > top.highest - 1e-6 && Math.abs(y1 - y0) < 1e-6;
    return x1 - x0 < 1e-6 || level
      ? []
      : [
          [
            [x0, y0 - member],
            [x1, y1 - member],
            [x1, y1],
            [x0, y0],
          ],
        ];
  });
  if (heads.length > 0) {
    const geometries = heads.map((outline) =>
      new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), {
        depth: 2 * half,
        bevelEnabled: false,
        curveSegments: 1,
      }).translate(0, 0, -half),
    );
    const head = new THREE.Mesh(mergeGeometries(geometries), new THREE.MeshStandardMaterial({ color: colour }));
    for (const geometry of geometries) geometry.dispose();
    head.userData.item = wall;
    head.userData.target = target;
    frameGroup.add(head);
  }
  for (const mesh of frameGroup.children) if (mesh instanceof THREE.Mesh) spansWall(mesh, half, -half);
  return group;
};

// How far past its ends a wall's top is followed under a low roof, for its framing and cladding that reach round corners
const LOWERED_PAST_METRES = 0.15;

/**
 * A wall: its framing up to `height`, the given stretches of lining, each up to the ceiling of its room
 * (`liningHeight`, which may be past its top under a soffit), its cladding, and its openings. Along each of `drops` it starts that far below the level's floor, where the rooms
 * against it have lower floors. Its framing reaches past its ends by `ends` (see `framingEnds`), and has extra studs
 * whose left sides are at `extraStuds` (see `junctionStuds`).
 */
const wallGroup = (
  wall: Wall,
  drops: readonly WallDrop[],
  height: number,
  elevation: number,
  linings: readonly WallLiningPiece[],
  liningHeight: (piece: WallLiningPiece) => number,
  ends: { start: number; end: number },
  extraStuds: readonly number[],
  cladding: readonly CladdingStretch[],
  environment?: THREE.Texture,
  raised: WallTop["raised"] = [],
  lowered: WallTop["raised"] = [],
) => {
  const group = lineGroup(wall.from, wall.to, elevation);
  const length = Math.hypot(wall.to.x.metres - wall.from.x.metres, wall.to.y.metres - wall.from.y.metres);
  // Openings can reach as low as the lowest stretch
  const bottom = Math.min(0, ...drops.map(({ drop }) => 0 - drop));
  // Linings reach past the wall's ends to meet those of the walls it meets, so the drops at its ends reach past them too
  const stretches = (from: number, to: number) =>
    drops.flatMap((drop, index) => {
      const left = Math.max(from, index === 0 ? -Infinity : drop.from);
      const right = Math.min(to, index === drops.length - 1 ? Infinity : drop.to);
      return right > left ? [{ left, right, bottom: 0 - drop.drop }] : [];
    });
  const openings: Cutout[] = [];
  for (const opening of wall.openings) {
    const clear = clip(openingRectangle(opening), length, height, bottom);
    const arch = openingArch(opening);
    const hole: Hole = {
      ...clip(liningOuterRectangle(opening), length, height, bottom),
      ...(arch && { arch: offsetArch(arch, opening.liningThickness("head") / 1000) }),
    };
    if (clear.left < clear.right && clear.bottom < clear.top) openings.push({ opening, hole, ...clear });
  }

  const holes = openings.map(({ hole }) => hole);
  const target: SelectionTarget = { kind: "wall", item: wall };
  const half = wall.width.metres / 2;
  const framingColour = hexColour(planColourValue(wall, wall.colour), FALLBACK_COLOUR);
  // The framing's pieces, as one mesh
  // Walls with an exterior face are taken to carry load, and their openings get deep lintels; others get flat ones
  const framingHoles = holes.map((hole) => {
    const along = (hole.left + hole.right) / 2;
    const loadBearing = wall.isFaceExterior("A", along) || wall.isFaceExterior("B", along);
    return loadBearing ? { ...hole, lintelDepth: loadBearingLintelDepth(hole.right - hole.left) } : hole;
  });
  const pieces = wallFraming(
    stretches(-ends.start, length + ends.end),
    height,
    framingHoles,
    { studCentreSpacing: wall.studCentreSpacing.metres, blockingRows: wall.blockingRows },
    extraStuds,
  ).map((piece) => framingBox(piece, 2 * half));
  if (pieces.length > 0) {
    const framing = new THREE.Mesh(
      mergeGeometries(pieces),
      new THREE.MeshStandardMaterial({ color: framingColour, vertexColors: true }),
    );
    for (const piece of pieces) piece.dispose();
    framing.name = "framing";
    spansWall(framing, half, -half);
    framing.userData.item = target.item;
    framing.userData.target = target;
    group.add(framing);
  }
  // Under a gable, the framing carries on up to the roof: studs at the wall's centres, under a raked top plate
  const gablePieces = raised.flatMap((stretch) => gableFraming(stretch, height, wall.studCentreSpacing.metres));
  if (gablePieces.length > 0) {
    const geometries = gablePieces.map((outline) =>
      new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), {
        depth: 2 * half,
        bevelEnabled: false,
        curveSegments: 1,
      }).translate(0, 0, -half),
    );
    const gable = new THREE.Mesh(mergeGeometries(geometries), new THREE.MeshStandardMaterial({ color: framingColour }));
    for (const geometry of geometries) geometry.dispose();
    gable.name = "framing";
    spansWall(gable, half, -half);
    gable.userData.item = target.item;
    gable.userData.target = target;
    group.add(gable);
  }
  // The corners of arched holes above their arches are filled in
  for (const stretch of stretches(0, length)) {
    archSpandrels(group, holes, { ...stretch, height, zMin: -half, zMax: half }, framingColour, target);
  }
  for (const piece of linings) {
    // A painted lining shows its paint
    const paint = resolveDefault(piece.room.defaultsScopes(), "interiorWall", "colour");
    const colour = hexColour(planColourValue(wall, paint ?? piece.lining.colour), FALLBACK_COLOUR);
    const top = liningHeight(piece);
    // A lining below the framing's top stops at the ceiling, so holes are cut only up to there
    const liningHoles = holes
      .filter((hole) => hole.bottom < top)
      .map((hole) => ({ ...hole, top: Math.min(hole.top, top) }));
    for (const stretch of stretches(piece.from, piece.to)) {
      const slab = {
        ...stretch,
        height: top,
        zMin: Math.min(piece.near, piece.far),
        zMax: Math.max(piece.near, piece.far),
      };
      boxesAround(group, liningHoles, slab, colour, target);
      archSpandrels(group, liningHoles, slab, colour, target);
    }
  }

  // Holes through the cladding reach as far down as it does, as under a door the cladding below the floor stays
  const claddingHoles = wall.openings.map((opening) => {
    const arch = openingArch(opening);
    return {
      ...liningOuterRectangle(opening),
      ...(arch && { arch: offsetArch(arch, opening.liningThickness("head") / 1000) }),
    };
  });
  for (const stretch of cladding) {
    const mesh = claddingMesh({ ...stretch, top: stretch.top ?? { height, raised } }, claddingHoles, target);
    if (mesh) group.add(mesh);
  }

  // Under a roof lower than the framing's top, the framing, linings and cladding are cut along its underside, with a top
  // plate along the cut, raked where it slopes. Openings are left as they are.
  if (lowered.length > 0) {
    clipWallMeshes(group, { height: Infinity, raised: lowered });
    const member = FRAMING_MEMBER_METRES;
    const plates = lowered.flatMap((stretch) =>
      stretch.slice(1).flatMap(([x1, y1], index): [number, number][][] => {
        const [x0, y0] = stretch[index];
        // None where nothing of the wall is left under it
        return x1 - x0 < 1e-6 || Math.max(y0, y1) < member
          ? []
          : [
              [
                [x0, Math.max(0, y0 - member)],
                [x1, Math.max(0, y1 - member)],
                [x1, y1],
                [x0, y0],
              ],
            ];
      }),
    );
    if (plates.length > 0) {
      const geometries = plates.map((outline) =>
        new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), {
          depth: 2 * half,
          bevelEnabled: false,
          curveSegments: 1,
        }).translate(0, 0, -half),
      );
      const plate = new THREE.Mesh(
        mergeGeometries(geometries),
        new THREE.MeshStandardMaterial({ color: framingColour }),
      );
      for (const geometry of geometries) geometry.dispose();
      plate.name = "framing";
      spansWall(plate, half, -half);
      plate.userData.item = target.item;
      plate.userData.target = target;
      group.add(plate);
    }
  }

  for (const { opening, left, right, bottom: clearBottom, top } of openings) {
    // The reveal and contents span the framing and the wall linings on each side
    const faceA = opening.faceOffset("A");
    const faceB = opening.faceOffset("B");
    const lining = { wallLength: length, wallHeight: height, wallBottom: bottom, revealA: faceA, revealB: -faceB };
    const liningColour = (side: LiningSide) =>
      hexColour(opening.colourValue(opening.liningColour(side)), FALLBACK_COLOUR);
    // A side without a lining is the bare wall, finished in the lining's colour
    // Reveals span the wall, so they take the light of the room on each side
    for (const piece of [...liningPieces(opening, lining), ...bareRevealPieces(opening, lining)]) {
      const mesh = box(
        group,
        [piece.xMax - piece.xMin, piece.yMax - piece.yMin, piece.zMax - piece.zMin],
        [(piece.xMin + piece.xMax) / 2, (piece.yMin + piece.yMax) / 2, (piece.zMin + piece.zMax) / 2],
        liningColour(piece.side),
        { kind: "opening", item: opening },
      );
      spansWall(mesh, faceA, -faceB);
    }
    for (const piece of archedLiningPieces(opening, lining)) {
      const mesh = prism(
        group,
        [...archPoints(piece.outer), ...archPoints(piece.inner).reverse()],
        piece.zMin,
        piece.zMax,
        liningColour(piece.side),
        { kind: "opening", item: opening },
      );
      if (mesh) spansWall(mesh, faceA, -faceB);
    }
    const openingSurface = new THREE.Mesh(
      new THREE.PlaneGeometry(right - left, top - clearBottom),
      new THREE.MeshBasicMaterial({
        color: 0xd64545,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        // The same colour whatever the exposure
        toneMapped: false,
      }),
    );
    openingSurface.position.set((left + right) / 2, (clearBottom + top) / 2, 0);
    openingSurface.userData.target = { kind: "opening", item: opening } satisfies SelectionTarget;
    group.add(openingSurface);
    addOpeningContents(group, opening, { left, right, bottom: clearBottom, top }, environment);
  }
  return group;
};

/** The height used to stack a level on the one below it. */
export const levelHeight = (level: Level) => level.height.metres;

/**
 * Each level's elevation: the ground floor's (level 0, or else the lowest level) is its building's height above the
 * ground, and the others are stacked on it.
 */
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
  const aboveGround = ground?.building?.heightAboveGround?.metres ?? 0;
  for (const level of sorted) positions.set(level, positions.get(level)! - groundElevation + aboveGround);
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

/** The brushed aluminium of carpet edging. */
const CARPET_EDGING_COLOUR = 0xcdd0d2;

/** A strip of carpet edging, which selects the room with the carpet: its section carried along it. */
const carpetEdgingMesh = (edging: CarpetEdging, elevation: number) => {
  const { room, from, to, carpetLeft } = edging;
  const profile = edgingProfile(edging);
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  // Away from the carpet
  const side = carpetLeft ? -1 : 1;
  const across = [(-(to[1] - from[1]) / length) * side, ((to[0] - from[0]) / length) * side];
  const positions: number[] = [];
  const add = (...corners: [end: readonly [number, number], corner: readonly [number, number]][]) => {
    for (const [[x, y], [out, height]] of corners) {
      positions.push(x + across[0] * out, elevation + height, y + across[1] * out);
    }
  };
  profile.forEach((p, index) => {
    const q = profile[(index + 1) % profile.length];
    // Each side faces out, as the light on it depends on that
    const [start, end] = carpetLeft ? [from, to] : [to, from];
    add([start, p], [end, p], [end, q], [start, p], [end, q], [start, q]);
  });
  const section = profile.map(([x, y]) => new THREE.Vector2(x, y));
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(section, [])) {
    for (const end of [from, to]) add([end, profile[a]], [end, profile[b]], [end, profile[c]]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: CARPET_EDGING_COLOUR, side: THREE.DoubleSide }),
  );
  mesh.userData.item = room;
  mesh.userData.target = { kind: "room", item: room } satisfies SelectionTarget;
  return mesh;
};

/**
 * A flat slab of plan outlines, from `bottom` to `top` metres above the level's elevation, which selects its room. The
 * outlines may have holes.
 */
/** The colour of joists with an end that nothing carries (`floatingJoists`), as a value rather than a reference. */
export const FLOATING_JOIST_COLOUR = { value: 0xd64545 };

const slabMesh = (
  polygons: readonly Polygon[],
  { bottom, top }: { bottom: number; top: number },
  colour: string | { value: number },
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
    new THREE.MeshStandardMaterial({
      color: typeof colour === "string" ? hexColour(colourHex(plan.colours, colour), FALLBACK_COLOUR) : colour.value,
    }),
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
 * Lays a texture out over the top of a `slabMesh` at its real size, seen from above with its top towards the top of the
 * plan. It starts at the plan's origin, so that it carries on from one room into the next. The picture is put on later,
 * by `createTextureLoader`.
 */
const layTexture = (mesh: ReturnType<typeof slabMesh>, { file, width, height }: JsonTexture) => {
  // In metres, as the outlines are, with y down the plan
  const uv = mesh.geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / (width / 1000), -uv.getY(i) / (height / 1000));
  mesh.material.userData.texture = file;
};

/**
 * Draws a `slabMesh` into shadow maps as if it reached further up. A ceiling lining is thinner than a pixel of the sun's
 * shadow, so without a roof, sunlight from above would otherwise show along the tops of the walls under it.
 */
export const thickSlabDepth = new THREE.MeshDepthMaterial();
thickSlabDepth.onBeforeCompile = (shader) => {
  // The slab's top is at its own z = 0, and it extends down along z
  shader.vertexShader = replaceInShader(
    shader.vertexShader,
    "#include <begin_vertex>",
    "#include <begin_vertex>\nif (transformed.z < 0.0001) transformed.z -= 0.05;",
  );
};

// How far cladding comes down over the edge of a concrete slab, in metres
const SLAB_OVERLAP_METRES = 0.05;

/** A stretch of cladding's paint, or else its own colour. */
const claddingColour = ({ wall, room, cladding }: WallCladdingPiece, level: Level) => {
  const scopes = room?.defaultsScopes() ?? level.defaultsScopes();
  const paint = resolveDefault(scopes, "exteriorWall", "colour");
  return hexColour(planColourValue(wall, paint ?? cladding.colour), FALLBACK_COLOUR);
};

/**
 * The stretches of a level's cladding, each with how far below the level's floor it starts, which depends on the
 * floor structure on the wall's other side: down over the joists, a little over a slab's edge, or to the floor. Each is
 * in its paint, or else the cladding's own colour. Attic walls are drawn only as gables' own walls (`gableWalls`), so the rest is clad as if they and their
 * rooms weren't there, which closes corners where one carries on from a wall of the storey.
 */
const claddingStretches = (level: Level): CladdingStretch[] =>
  wallCladdingPieces({
    walls: level.walls.filter((wall) => !wall.attic),
    rooms: level.rooms.filter((room) => !room.attic),
  }).map((piece) => {
    const along = (piece.from + piece.to) / 2;
    const inside = piece.wall.roomAgainst(piece.face === "A" ? "B" : "A", along);
    const structure = inside ? inside.floorStructure : level.floorStructure;
    const bottom =
      structure === undefined
        ? 0
        : structure.type === "slab"
          ? -Math.min(SLAB_OVERLAP_METRES, structure.thickness.metres)
          : -floorStructureDepth(structure).metres;
    return { piece, bottom, colour: claddingColour(piece, level) };
  });

// How far out from a wall's cladding a lower roof is looked for, past where it is cut away round the wall
const ROOF_PROBE_METRES = 0.01;
// How much of what is behind twin-wall polycarbonate it hides: it is translucent and slightly milky
const POLYCARBONATE_OPACITY = 0.4;

/**
 * Polycarbonate roofing's sheet: unlit, and as bright as the daylight it lets through (`markTranslucent`), as from
 * below it glows with the sky's light. Being transparent, it casts no shadow.
 */
const polycarbonateMaterial = (colour: number) => {
  const material = new THREE.MeshBasicMaterial({
    color: colour,
    transparent: true,
    opacity: POLYCARBONATE_OPACITY,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  markTranslucent(material, colour);
  return material;
};

/**
 * The line up to which cladding in line with a gable goes, along its wall and as far past its ends as it reaches: `drop`
 * below the roof, but no lower than `lowest`. None where the roof is cut away.
 */
const gableTop = (
  geometry: RoofGeometry,
  { wall, from, to }: WallCladdingPiece,
  lowest: number,
  drop: number,
): WallTop["raised"] =>
  roofProfileAlong(geometry, wall, Math.max(0, -from, to - frame(wall).length) + ROOF_PROBE_METRES).map((points) =>
    points.map(([along, height]): [number, number] => [along, Math.max(lowest, height - drop)]),
  );

/**
 * The cladding that closes a roof's gables where no wall stands under them, over a verandah or the eaves, from the eaves
 * soffit up to the verge soffit, in line with the gable's own cladding. Empty without cladding or a soffit.
 */
const gableGapCladding = (geometry: RoofGeometry): (CladdingStretch & { top: WallTop })[] => {
  const { level } = geometry.roof;
  const cladding = resolveWallCladding(level.defaultsScopes());
  const soffit = eavesSoffitHeight(geometry);
  const drop = vergeSoffitDrop(geometry);
  if (!cladding || soffit === undefined || drop === undefined) return [];
  return gableGaps(geometry).map(({ wall, sign, ...gap }) => {
    const near = (sign * wall.width.metres) / 2;
    const far = near + sign * claddingDepth(cladding).metres;
    const { at } = frame(wall);
    const [from, to] = [Math.min(gap.from, gap.fromBack), Math.max(gap.to, gap.toBack)];
    const start = at(gap.fromBack, near);
    const piece: WallCladdingPiece = {
      wall,
      face: sign > 0 ? "A" : "B",
      cladding,
      polygon: [[start, at(gap.toBack, near), at(gap.to, far), at(gap.from, far), start]],
      from,
      to,
      near,
      far,
    };
    return {
      piece,
      // On the soffit, which carries on under it
      bottom: soffit + SOFFIT_THICKNESS_METRES,
      colour: claddingColour(piece, level),
      top: {
        height: soffit,
        raised: underGableWalls(
          geometry,
          wall,
          gableTop(geometry, piece, soffit, drop),
          Math.max(soffit, level.framingHeight.metres),
        ),
      },
    };
  });
};

/**
 * The cladding of a gable's own wall, on its outside face: from the top of the framing of the level below, over the
 * joists, up to the verge soffit, and along to the backs of the fascias.
 */
const gableWallCladding = ({ wall, geometry, stretches }: GableWall): (CladdingStretch & { top: WallTop })[] => {
  const level = wall.level;
  const cladding = level && resolveWallCladding(level.defaultsScopes());
  const line = geometry.outlineLines.find((candidate) =>
    candidate.edges.some((edge) => geometry.gables.includes(edge) && isOverGable(wall, edge.wall)),
  );
  if (!level || !cladding || !line) return [];
  const { direction, length, at } = frame(wall);
  // Face A is on the side of the wall's normal, and the line's normal is inwards
  const sign = -direction.y * line.n.x + direction.x * line.n.y < 0 ? 1 : -1;
  const near = (sign * wall.width.metres) / 2;
  const far = near + sign * claddingDepth(cladding).metres;
  const bottom = -floorStructureDepth(level.floorStructure).metres;
  const drop = vergeSoffitDrop(geometry) ?? 0;
  const thickness = geometry.roof.fascia().thickness.metres;
  return stretches.flatMap((stretch) => {
    const from = Math.max(0, stretch[0][0] + thickness);
    const to = Math.min(length, stretch.at(-1)![0] - thickness);
    if (to - from < 1e-6) return [];
    const piece: WallCladdingPiece = {
      wall,
      face: sign > 0 ? "A" : "B",
      cladding,
      polygon: [[at(from, near), at(to, near), at(to, far), at(from, far), at(from, near)]],
      from,
      to,
      near,
      far,
    };
    const raised = [stretch.map(([along, height]): [number, number] => [along, Math.max(bottom, height - drop)])];
    return [{ piece, bottom, colour: claddingColour(piece, level), top: { height: bottom, raised } }];
  });
};

/**
 * Fits a level's cladding to its building's roofs. The outside face of a wall under a sloped edge of a roof on its level,
 * or anywhere else under it, as against a verandah, across which the soffit carries on, is clad up to the eaves soffit, and under a gable edge up to the verge soffit, along its rake, but not below the eaves
 * soffit. Where a wall rises out of a lower roof, its cladding starts a little above the roofing, which is flashed
 * against the wall, and below that the wall is inside the roof space, and bare.
 */
const fitCladdingToRoofs = (
  stretches: readonly CladdingStretch[],
  level: Level,
  roofs: readonly RoofGeometry[],
  elevations: ReadonlyMap<Level, number>,
): CladdingStretch[] => {
  const own = roofs.filter((geometry) => geometry.roof.level === level);
  const lower = roofs.filter((geometry) => geometry.roof.level.number < level.number);
  if (own.length === 0 && lower.length === 0) return [...stretches];
  const elevation = elevations.get(level) ?? 0;
  const corners = new Map(own.map((geometry) => [geometry, roofWallCorners(geometry.roof)]));
  return stretches.map((stretch) => {
    const { piece } = stretch;
    const { direction, at } = frame(piece.wall);
    const normal = { x: -direction.y, y: direction.x };
    const fitted: CladdingStretch = { ...stretch };
    for (const geometry of own) {
      const edge = geometry.roof.edges.find((candidate) => candidate.wall === piece.wall);
      const soffit = eavesSoffitHeight(geometry);
      const drop = vergeSoffitDrop(geometry);
      if (!edge) continue;
      // Only the face outside the roof's walls
      const [x, y] = at((piece.from + piece.to) / 2, piece.far);
      if (pointInPolygon({ x, y }, corners.get(geometry) ?? [])) continue;
      // An edge in line with a longer gable is part of it, whatever its own type
      const gable = geometry.gables.includes(edge);
      if (!gable && soffit === undefined) continue;
      // Without a soffit, up to the framing's top, or the roof
      const height = soffit ?? level.framingHeight.metres;
      // Where a storey above cuts the roof away there is no soffit, and the cladding carries on up to the storey's
      const cut = geometry.cuts.length > 0;
      const raised = gable
        ? underGableWalls(geometry, piece.wall, gableTop(geometry, piece, height, drop ?? 0))
        : cut
          ? gableTop(geometry, piece, height, Infinity)
          : [];
      const rest = gable || cut ? Math.max(height, level.framingHeight.metres) : height;
      // A wall on the edges of two roofs, as one along a gable and then a lean-to's side, follows both
      fitted.top = fitted.top ? { ...fitted.top, raised: [...fitted.top.raised, ...raised] } : { height: rest, raised };
    }
    // Any other face under the roof, such as a verandah's back wall, up to the soffit, for as far as it is under it
    if (!fitted.top) {
      const point = ([x, y]: [number, number]) => ({ x, y });
      for (const geometry of own) {
        const soffit = eavesSoffitHeight(geometry);
        if (soffit === undefined) continue;
        const from = point(at(piece.from, piece.far));
        const to = point(at(piece.to, piece.far));
        const under = segmentParts(from, to, [geometry.outline], (p) => pointInPolygon(p, geometry.outline));
        if (under.length === 0) continue;
        const along = (t: number) => piece.from + (piece.to - piece.from) * t;
        const whole = under[0][0] === 0 && under[0][1] === 1;
        fitted.top = whole
          ? { height: soffit, raised: [] }
          : {
              height: level.framingHeight.metres,
              raised: under.map(([a, b]): [number, number][] => [
                [along(a), soffit],
                [along(b), soffit],
              ]),
            };
      }
    }
    // Past the wall's ends too, where its cladding reaches round corners
    const length = Math.hypot(
      piece.wall.to.x.metres - piece.wall.from.x.metres,
      piece.wall.to.y.metres - piece.wall.from.y.metres,
    );
    const past = Math.abs(piece.far) + ROOF_PROBE_METRES;
    const [fromX, fromY] = at(-past, piece.far);
    const [toX, toY] = at(length + past, piece.far);
    const out = Math.sign(piece.far) * ROOF_PROBE_METRES;
    const below = lower.flatMap((geometry) => {
      const shift = (elevations.get(geometry.roof.level) ?? 0) - elevation + CLADDING_ROOF_CLEARANCE_METRES;
      return roofingProfileAlong(
        geometry,
        { x: fromX, y: fromY },
        { x: toX, y: toY },
        { x: normal.x * out, y: normal.y * out },
      ).map((points) => points.map(([along, height]): [number, number] => [along - past, height + shift]));
    });
    if (below.length > 0) fitted.roofBelow = { height: -Infinity, raised: below };
    return fitted;
  });
};

/**
 * A roof's meshes: its roofing, fascia, barge boards, soffits, flashings and gutters, and the cladding that closes its
 * gables where no wall stands under them, its courses set out from `courses` metres above the level's floor. The group
 * notes what it was drawn from, so that the 3D view can draw the roof again alone while its handles are dragged.
 */
export const roofMeshGroup = (
  plan: Plan,
  geometry: RoofGeometry,
  elevation: number,
  courses: number,
  showWallCladding: boolean,
) => {
  const roofGroup = new THREE.Group();
  roofGroup.userData = { roof: geometry.roof, elevation, courses, showWallCladding };
  const roofing = geometry.roof.roofing();
  const target: SelectionTarget = { kind: "roof", item: geometry.roof };
  // Fascia, barge boards, soffits and flashings, with or without roofing
  const colourOf = (colour: string) => hexColour(colourHex(plan.colours, colour), FALLBACK_COLOUR);
  const fasciaColourId = geometry.roof.fascia().colour;
  const fasciaColour = colourOf(fasciaColourId);
  const soffitColour = colourOf(geometry.roof.soffit()?.colour ?? geometry.roof.fascia().colour);
  const roofingColour = roofing ? colourOf(geometry.roof.paint() ?? roofing.colour) : fasciaColour;
  const finishColours: Record<RoofFinishKind, number> = {
    fascia: fasciaColour,
    barge: fasciaColour,
    eavesSoffit: soffitColour,
    vergeSoffit: soffitColour,
    soffitEnd: soffitColour,
    flashing: roofingColour,
    ridgeFlashing: roofingColour,
    // Polycarbonate isn't painted
    polycarbonate: roofing?.type === "polycarbonate" ? colourOf(roofing.colour) : roofingColour,
    glazingBar: colourOf(roofing?.type === "polycarbonate" ? roofing.bars.colour : fasciaColourId),
  };
  // The gables' cladding carried on where no wall stands under them, or else plain soffit ends
  const gapCladding = showWallCladding ? gableGapCladding(geometry) : [];
  for (const stretch of gapCladding) {
    const { wall } = stretch.piece;
    const mesh = claddingMesh({ ...stretch, courses }, [], target);
    if (mesh) roofGroup.add(lineGroup(wall.from, wall.to, elevation).add(mesh));
  }
  for (const part of [...roofEdgeFinishes(geometry), ...roofFlashings(geometry), ...roofRidgeFlashings(geometry)]) {
    if (part.kind === "soffitEnd" && gapCladding.length > 0) continue;
    const mesh = new THREE.Mesh(
      roofFinishGeometry(part, elevation),
      new THREE.MeshStandardMaterial({ color: finishColours[part.kind], side: THREE.DoubleSide }),
    );
    mesh.name = part.kind;
    mesh.userData.item = geometry.roof;
    mesh.userData.target = target;
    roofGroup.add(mesh);
  }
  const gutter = geometry.roof.gutter();
  const gutters = roofGutters(geometry);
  if (gutter && gutters) {
    const mesh = new THREE.Mesh(
      roofGuttersGeometry(gutters, elevation),
      new THREE.MeshStandardMaterial({ color: colourOf(gutter.colour) }),
    );
    mesh.name = "gutter";
    mesh.userData.item = geometry.roof;
    mesh.userData.target = target;
    roofGroup.add(mesh);
  }
  // Polycarbonate lets light through, as glass does: being transparent, it casts no shadow
  for (const part of roofPolycarbonate(geometry)) {
    const sheet = part.kind === "polycarbonate";
    const mesh = new THREE.Mesh(
      roofFinishGeometry(part, elevation),
      sheet
        ? polycarbonateMaterial(finishColours.polycarbonate)
        : new THREE.MeshStandardMaterial({ color: finishColours.glazingBar }),
    );
    mesh.name = sheet ? "roofing-polycarbonate" : "glazing-bar";
    mesh.userData.item = geometry.roof;
    mesh.userData.target = target;
    roofGroup.add(mesh);
  }
  if (roofing?.type !== "profiledMetal") return roofGroup;
  const colour = roofingColour;
  for (const face of geometry.faces) {
    const { top, underside } = roofingGeometry(geometry, face, roofing, elevation);
    for (const [part, side] of [
      [top, "top"],
      [underside, "underside"],
    ] as const) {
      const mesh = new THREE.Mesh(part, new THREE.MeshStandardMaterial({ color: colour }));
      mesh.name = `roofing-${side}`;
      mesh.userData.item = geometry.roof;
      mesh.userData.target = target;
      roofGroup.add(mesh);
    }
  }
  return roofGroup;
};

/** A roof's trusses and purlins, or undefined if it isn't framed. The group notes its roof in `userData.framingOf`. */
const roofFramingGroup = (plan: Plan, geometry: RoofGeometry, elevation: number) => {
  const framing = geometry.roof.framing();
  const pieces = roofFraming(geometry);
  if (!framing || !pieces) return undefined;
  const group = new THREE.Group();
  group.userData.framingOf = geometry.roof;
  const add = (name: string, part: THREE.BufferGeometry) => {
    const mesh = new THREE.Mesh(
      part,
      new THREE.MeshStandardMaterial({ color: hexColour(colourHex(plan.colours, framing.colour), FALLBACK_COLOUR) }),
    );
    mesh.name = name;
    mesh.userData.item = geometry.roof;
    mesh.userData.target = { kind: "roof", item: geometry.roof } satisfies SelectionTarget;
    group.add(mesh);
  };
  const members = pieces.trusses.flatMap((truss) => truss.members);
  if (members.length > 0) add("trusses", trussGeometry(members, elevation));
  for (const purlins of pieces.purlins) add("purlins", roofFinishGeometry(purlins, elevation));
  return group;
};

/**
 * The environment, if given, is reflected in glass. Wall linings, cladding, ceilings and floor structures are drawn
 * unless `showWallLinings`, `showWallCladding`, `showCeilings` or `showFloorStructures` is false, and skirting, cornices
 * and floor coverings unless `showSkirting`, `showCornices` or `showFloorCoverings` is false; with its floor structure hidden, a room's floor is a plain surface,
 * and a room with no floor structure has no floor.
 */
export const createPlanGeometry = (
  plan: Plan,
  {
    environment,
    showWallLinings = true,
    showWallCladding = true,
    showCeilings = true,
    showFloorStructures = true,
    showDecking = true,
    showSkirting = true,
    showCornices = true,
    showFloorCoverings = true,
    showRoofs = true,
    showRoofFraming = true,
    showLights = true,
    checkJoists = false,
  }: {
    environment?: THREE.Texture;
    showWallLinings?: boolean;
    showWallCladding?: boolean;
    showCeilings?: boolean;
    showFloorStructures?: boolean;
    /** Whether floor structures' decking is drawn, which hides the joists from above. */
    showDecking?: boolean;
    showSkirting?: boolean;
    showCornices?: boolean;
    showFloorCoverings?: boolean;
    showRoofs?: boolean;
    /** Whether the trusses and purlins under roofs are drawn, with or without the roofs. */
    showRoofFraming?: boolean;
    /** Whether the fittings of lights are drawn. */
    showLights?: boolean;
    /** Whether joists with a floating end are drawn red: the Unsupported joists plan integrity check. */
    checkJoists?: boolean;
  } = {},
) => {
  const group = new THREE.Group();
  for (const building of plan.buildings) {
    const elevations = levelElevations(building.levels);
    const roofs = building.roofs.flatMap((roof) => roofGeometry(roof) ?? []);
    // Walls under gables rise to the roof, and walls under a roof lower than their framing's top are cut down to its
    // underside, whether or not roofs are shown
    const raisedWalls = new Map<Wall, [number, number][][]>();
    const loweredWalls = new Map<Wall, [number, number][][]>();
    const add = (walls: Map<Wall, [number, number][][]>, wall: Wall, stretch: [number, number][]) =>
      walls.set(wall, [...(walls.get(wall) ?? []), stretch]);
    for (const geometry of roofs) {
      const plates = geometry.roof.level.framingHeight.metres;
      const depth = geometry.roof.undersideDepth().metres;
      for (const wall of geometry.roof.level.walls) {
        // A glazed wall's top is worked out on its own (`glazedWallTop`)
        if (wall.virtual || wall.attic || wall.glazed) continue;
        if (geometry.gables.some((edge) => edge.wall === wall)) {
          for (const stretch of underGableWalls(geometry, wall, roofProfileAlong(geometry, wall))) {
            if (stretch.some(([, height]) => height > plates + 1e-3))
              add(raisedWalls, wall, clampStretch(stretch, plates, 1));
          }
        }
        for (const stretch of roofProfileAlong(geometry, wall, LOWERED_PAST_METRES)) {
          const under = stretch.map(([along, height]): [number, number] => [along, height - depth]);
          if (under.some(([, height]) => height < plates - 1e-3))
            add(loweredWalls, wall, clampStretch(under, plates, -1));
        }
      }
    }
    const ownGables = gableWalls(roofs);
    const soffitPlans = eavesSoffits(roofs);
    const claddings = new Map(
      building.levels.map((level) => [level, showWallCladding ? claddingStretches(level) : []] as const),
    );
    // Courses are set out from the lowest cladding on the building's lowest clad level, so that they line up all round
    // it, and where one storey's cladding meets another's
    const lowestClad = building.levels
      .filter((level) => claddings.get(level)!.length > 0)
      .reduce<Level | undefined>((low, level) => (low && low.number < level.number ? low : level), undefined);
    const firstCourse = lowestClad
      ? elevations.get(lowestClad)! + Math.min(...claddings.get(lowestClad)!.map(({ bottom }) => bottom))
      : 0;
    if (showRoofs) {
      for (const geometry of roofs) {
        const elevation = elevations.get(geometry.roof.level) ?? 0;
        group.add(roofMeshGroup(plan, geometry, elevation, firstCourse - elevation, showWallCladding));
      }
    }
    if (showRoofFraming) {
      for (const geometry of roofs) {
        const framing = roofFramingGroup(plan, geometry, elevations.get(geometry.roof.level) ?? 0);
        if (framing) group.add(framing);
      }
    }
    for (const level of building.levels) {
      const elevation = elevations.get(level)!;
      const height = level.framingHeight.metres;
      const linings = showWallLinings ? wallLiningPieces(level) : [];
      const ceilings = new Map(level.rooms.map((room) => [room, level.drawnRoomCeilingHeight(room).metres]));
      // Under an eaves soffit carried across a room, its linings run up to the soffit, even past the framing's top
      const soffits = indoorSoffitHeights(roofs.filter((geometry) => geometry.roof.level === level));
      const liningHeight = (piece: WallLiningPiece) =>
        soffits.get(piece.room) ?? Math.min(height, ceilings.get(piece.room) ?? height);
      const framed = level.walls.filter((wall) => !wall.virtual && !wall.attic);
      const cladding = fitCladdingToRoofs(claddings.get(level)!, level, roofs, elevations).map((stretch) => ({
        ...stretch,
        courses: firstCourse - elevation,
      }));
      for (const wall of framed) {
        const ends = framingEnds(wall, framed);
        if (wall.glazed) {
          const from = -ends.start;
          const to = frame(wall).length + ends.end;
          const top = glazedWallTop(wall, from, to, roofs, soffitPlans);
          group.add(glazedWallGroup(wall, from, to, top, elevation, environment));
          continue;
        }
        const own = linings.filter((piece) => piece.wall === wall);
        const clad = cladding.filter(({ piece }) => piece.wall === wall);
        group.add(
          wallGroup(
            wall,
            level.wallDrops(wall),
            height,
            elevation,
            own,
            liningHeight,
            ends,
            junctionStuds(wall, framed),
            clad,
            environment,
            raisedWalls.get(wall),
            loweredWalls.get(wall),
          ),
        );
      }
      // Gables' own walls are framed up past the roof and cut along its underside
      for (const gable of ownGables) {
        const { wall, geometry, stretches } = gable;
        if (wall.level !== level) continue;
        const peak = Math.max(...stretches.flat().map(([, y]) => y)) + FRAMING_MEMBER_METRES;
        const depth = geometry.roof.undersideDepth().metres;
        const clad = showWallCladding ? gableWallCladding(gable) : [];
        group.add(
          wallGroup(
            wall,
            [{ from: 0, to: frame(wall).length, drop: 0 }],
            peak,
            elevation,
            linings.filter((piece) => piece.wall === wall),
            () => peak,
            { start: 0, end: 0 },
            [],
            clad.map((stretch) => ({ ...stretch, courses: firstCourse - elevation })),
            environment,
            [],
            gableWallTops(gable, depth),
          ),
        );
      }
      if (showCeilings) {
        for (const piece of ceilingPieces(level)) {
          const span = { bottom: piece.bottom, top: piece.bottom + piece.thickness };
          const ceiling = slabMesh(piece.polygons, span, piece.colour, piece.room, plan, elevation);
          ceiling.customDepthMaterial = thickSlabDepth;
          group.add(ceiling);
        }
      }
      if (showSkirting || showCornices) {
        // One mesh for each room's skirting, and one for its cornice
        const groups = new Map<string, TrimRun[]>();
        const ids = new Map<Room, number>();
        // Hidden linings still set where the trim is
        const soffitsHere = indoorSoffits(roofs.filter((geometry) => geometry.roof.level === level));
        for (const run of trimRuns(level, showWallLinings ? linings : undefined, soffitsHere)) {
          if (!(run.element === "skirting" ? showSkirting : showCornices)) continue;
          if (!ids.has(run.room)) ids.set(run.room, ids.size);
          const key = `${ids.get(run.room)}:${run.element}`;
          groups.set(key, [...(groups.get(key) ?? []), run]);
        }
        for (const runs of groups.values()) group.add(trimMesh(runs, plan, elevation));
      }
      if (showFloorCoverings) {
        // Hidden linings still set where the coverings end
        const coverings = floorCoveringPieces(level, showWallLinings ? linings : undefined);
        for (const piece of coverings) {
          const { hex, material } = floorCoveringAppearance(plan, piece.covering);
          const colour = { value: hexColour(hex, FALLBACK_COLOUR) };
          const mesh = slabMesh(piece.polygons, piece, colour, piece.room, plan, elevation);
          if (material) layTexture(mesh, material.texture);
          group.add(mesh);
        }
        for (const edging of carpetEdgings(coverings)) group.add(carpetEdgingMesh(edging, elevation));
      }
      const structures = showFloorStructures ? floorStructurePieces(level) : [];
      // Joists with a floating end are drawn in warning red
      const floating = new Set(
        [...(checkJoists ? floatingJoists(level, structures) : new Map<Room, FloatingJoist[]>()).values()].flatMap(
          (joists) => joists.map(({ polygon }) => polygon),
        ),
      );
      // With the decking hidden, the decking under the walls is drawn all the same, so that they don't float
      const underWalls = showDecking ? new Map<Room, Polygon[]>() : deckingUnderWalls(level, structures);
      for (const piece of structures) {
        const under = underWalls.get(piece.room);
        if (piece.decking && under)
          group.add(slabMesh(under, piece.decking, piece.decking.colour, piece.room, plan, elevation));
        // All of a room's joists are one mesh, and so are its footing and its raised strip
        for (const layer of [showDecking ? piece.decking : undefined, piece.slab]) {
          if (layer) group.add(slabMesh(layer.outline, layer, layer.colour, piece.room, plan, elevation));
        }
        for (const layer of [piece.joists, piece.footing, piece.raised]) {
          if (!layer) continue;
          const kept = layer.polygons.filter((polygon) => !floating.has(polygon));
          const unsupported = layer.polygons.filter((polygon) => floating.has(polygon));
          if (kept.length > 0) group.add(slabMesh(kept, layer, layer.colour, piece.room, plan, elevation));
          if (unsupported.length > 0) {
            group.add(slabMesh(unsupported, layer, FLOATING_JOIST_COLOUR, piece.room, plan, elevation));
          }
        }
      }
      const structured = new Set(structures.map((piece) => piece.room));
      for (const room of level.rooms) {
        // With no floor structure there's no floor to draw, as over an attic's ceiling between trusses
        if (structured.has(room) || !room.floorStructure) continue;
        const corners = roomPolygon(room);
        if (corners.length < 3 || corners.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) continue;
        // Drawn with plan y negated, then turned so that it faces up, with plan y along z; facing down, it would
        // shadow itself where light falls on it
        const shape = new THREE.Shape();
        shape.moveTo(corners[0].x, -corners[0].y);
        corners.slice(1).forEach(({ x, y }) => shape.lineTo(x, -y));
        shape.closePath();
        const floor = new THREE.Mesh(
          new THREE.ShapeGeometry(shape),
          new THREE.MeshStandardMaterial({ color: 0xdfe7ed, side: THREE.DoubleSide }),
        );
        floor.rotation.x = -Math.PI / 2;
        floor.position.y = elevation - room.floorOffset.metres + 0.001;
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
  if (showLights) group.add(lightMarkers(plan));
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
    const marker = highlightMarker(object, isActive, selected, new THREE.Color(isActive ? 0xd64545 : 0x2680c2));
    const materials: THREE.Material[] = [
      ...(Array.isArray(object.material) ? object.material : [object.material]),
      ...unusedMarkerMaterials(object),
    ];
    for (const material of materials) {
      if (material instanceof THREE.MeshStandardMaterial) {
        material.emissive.setHex(isActive ? 0x8b1111 : selected ? 0x155177 : 0);
      }
    }
    // A light's fitting glows unlit, like the surface below, but is always shown
    if (marker) return;
    // An opening's surface for clicking on, shown only when it is selected; not a translucent sheet
    if (object.material instanceof THREE.MeshBasicMaterial && object.material.userData.translucent === undefined) {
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
    unusedMarkerMaterials(object).forEach((material) => material.dispose());
  });
};
