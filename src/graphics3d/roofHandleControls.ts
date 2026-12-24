import * as THREE from "three";
import type { SelectionState } from "../gui/selection";
import { Distance } from "../model/geom/Distance";
import { roofGeometry, type RoofGeometry } from "../model/geom/roofGeometry";
import type { Plan } from "../model/Plan";
import { withSoffitHeight, type Roof, type RoofEdge } from "../model/Roof";
import type { Lighting } from "./lighting/lighting";
import { disposePlanGeometry, highlightSelection, roofMeshGroup } from "./planGeometry";
import {
  eavesHandleAt,
  eavesSnaps,
  facePitch,
  heightAlongRay,
  pitchAlongRay,
  pitchHandleAt,
  pitchHolder,
  pitchSnaps,
  pitchStep,
  roofHandles,
  snapValue,
  type RoofHandle,
  type RoofSnap,
} from "./roofHandles";

/** A change made by dragging a roof's handle: its pitch, or the edge's, or its eaves height in millimetres, null to inherit. */
export type RoofHandleChange = { pitch?: number; eavesHeight?: number | null; soffitHeight?: number };

// Sizes in screen pixels, as the 2D plan's handles
const ARROW_LENGTH = 26;
const DOT_RADIUS = 6;
const HIT_RADIUS = 10;
const TOUCH_HIT_RADIUS = 22;
const SNAP_PIXELS = 10;
const HANDLE_COLOUR = "#d64545";
const GUIDE_COLOUR = "#c026d3";
// How much nearer than a handle something must be to hide it, in metres
const HIDDEN_BY_METRES = 0.03;

type Drawn = { handle: RoofHandle; from: THREE.Vector2; to: THREE.Vector2 };

type Drag = {
  pointerId: number;
  handle: RoofHandle;
  roof: Roof;
  geometry: RoofGeometry;
  roofGroup: THREE.Object3D;
  elevation: number;
  /** The edge whose own pitch is dragged, or undefined for the roof's. */
  holder?: RoofEdge;
  startPitch: number;
  startBase: number;
  /** For the eaves, the height where the pointer took hold, which keeps the dot that far from it. */
  grabHeight: number;
  snaps: RoofSnap[];
  value: number;
  snap?: RoofSnap;
  preview?: THREE.Group;
};

/**
 * The handles of the selected roof in the 3D view, drawn on a canvas over it: finding them under the pointer, and
 * dragging them, drawing the roof again as it changes, and making the change once it is let go.
 */
export const createRoofHandleControls = ({
  canvas,
  overlay,
  camera,
  planGroup,
  lighting,
  plan,
  selection,
  onChange,
  redraw,
}: {
  canvas: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  planGroup: () => THREE.Group | null;
  lighting: () => Lighting | null;
  plan: () => Plan | undefined;
  selection: () => SelectionState;
  onChange: () => ((roof: Roof, change: RoofHandleChange, edge?: RoofEdge) => void) | undefined;
  redraw: () => void;
}) => {
  const raycaster = new THREE.Raycaster();
  const cache = new WeakMap<THREE.Object3D, { geometry: RoofGeometry; handles: RoofHandle[] } | null>();
  let drawn: Drawn[] = [];
  let drag: Drag | undefined;

  // The selected roof's group of meshes, which is there only while roofs are shown
  const selectedRoofGroup = () => {
    const current = selection();
    const active = current.targets[current.activeIndex];
    if (current.targets.length !== 1 || active?.kind !== "roof") return undefined;
    for (const geometry of planGroup()?.children ?? []) {
      const found = geometry.children.find((child) => child.userData.roof === active.item);
      if (found) return found;
    }
    return undefined;
  };
  const handlesOf = (roofGroup: THREE.Object3D) => {
    if (!cache.has(roofGroup)) {
      const geometry = roofGeometry(roofGroup.userData.roof as Roof);
      cache.set(
        roofGroup,
        geometry ? { geometry, handles: roofHandles(geometry, roofGroup.userData.elevation) } : null,
      );
    }
    return cache.get(roofGroup) ?? undefined;
  };

  const toScreen = (point: THREE.Vector3) => {
    const projected = point.clone().project(camera);
    if (projected.z < -1 || projected.z > 1) return undefined;
    const { clientWidth, clientHeight } = canvas;
    return new THREE.Vector2(((projected.x + 1) / 2) * clientWidth, ((1 - projected.y) / 2) * clientHeight);
  };
  const isBelongingTo = (object: THREE.Object3D, ancestor: THREE.Object3D) => {
    for (let current: THREE.Object3D | null = object; current; current = current.parent) {
      if (current === ancestor) return true;
    }
    return false;
  };
  // Whether anything but the roof itself is between the camera and a point
  const hidden = (point: THREE.Vector3, roofGroup: THREE.Object3D) => {
    const direction = new THREE.Vector3().subVectors(point, camera.position);
    const distance = direction.length();
    raycaster.set(camera.position, direction.normalize());
    raycaster.far = distance - HIDDEN_BY_METRES;
    const hit = raycaster
      .intersectObjects(planGroup()?.children ?? [], true)
      .find((candidate) => candidate.object.visible && !isBelongingTo(candidate.object, roofGroup));
    raycaster.far = Infinity;
    return hit !== undefined;
  };
  const rayAt = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    const bounds = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
      new THREE.Vector2(
        ((clientX - bounds.left) / bounds.width) * 2 - 1,
        1 - ((clientY - bounds.top) / bounds.height) * 2,
      ),
      camera,
    );
    return raycaster.ray.clone();
  };

  // Where a dragged handle is, at a value
  const dragHandleAt = (current: Drag, value: number) =>
    current.handle.kind === "pitch"
      ? pitchHandleAt(current.handle, current.elevation, current.startBase, value)
      : eavesHandleAt(current.handle, current.geometry, current.elevation, value);
  const screenOf = (from: THREE.Vector3, to: THREE.Vector3 | undefined, kind: RoofHandle["kind"]) => {
    const start = toScreen(from);
    if (!start) return undefined;
    if (kind === "eaves" || !to) return { from: start, to: start };
    const towards = toScreen(to);
    if (!towards || towards.distanceTo(start) < 1e-6) return { from: start, to: start };
    const direction = towards.sub(start).normalize();
    return { from: start, to: start.clone().addScaledVector(direction, ARROW_LENGTH) };
  };

  const drawArrow = (context: CanvasRenderingContext2D, from: THREE.Vector2, to: THREE.Vector2) => {
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    context.strokeStyle = HANDLE_COLOUR;
    context.fillStyle = HANDLE_COLOUR;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x - Math.cos(angle) * 6, to.y - Math.sin(angle) * 6);
    context.stroke();
    context.beginPath();
    context.moveTo(to.x, to.y);
    context.lineTo(to.x - 11 * Math.cos(angle - 0.45), to.y - 11 * Math.sin(angle - 0.45));
    context.lineTo(to.x - 11 * Math.cos(angle + 0.45), to.y - 11 * Math.sin(angle + 0.45));
    context.closePath();
    context.fill();
  };
  const drawDot = (context: CanvasRenderingContext2D, at: THREE.Vector2) => {
    context.fillStyle = "#ffffff";
    context.strokeStyle = HANDLE_COLOUR;
    context.lineWidth = 3;
    context.beginPath();
    context.arc(at.x, at.y, DOT_RADIUS, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  };
  const drawLabel = (context: CanvasRenderingContext2D, at: THREE.Vector2, text: string, colour: string) => {
    context.font = "13px system-ui, sans-serif";
    const width = context.measureText(text).width + 12;
    const x = at.x + 14;
    const y = at.y - 30;
    context.fillStyle = "#ffffff";
    context.strokeStyle = colour;
    context.lineWidth = 1.5;
    context.beginPath();
    context.roundRect(x, y, width, 22, 4);
    context.fill();
    context.stroke();
    context.fillStyle = colour;
    context.textBaseline = "middle";
    context.fillText(text, x + 6, y + 11);
  };
  const valueText = (current: Drag) =>
    current.handle.kind === "pitch" ? `${current.value.toFixed(1)}°` : `${Math.round(current.value * 1000)} mm`;

  /** Draws the handles over the view, as it was just drawn. */
  const draw = () => {
    const ratio = window.devicePixelRatio || 1;
    const { clientWidth, clientHeight } = canvas;
    const width = Math.round(clientWidth * ratio);
    const height = Math.round(clientHeight * ratio);
    if (overlay.width !== width || overlay.height !== height) {
      overlay.width = width;
      overlay.height = height;
    }
    const context = overlay.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, clientWidth, clientHeight);
    drawn = [];
    if (drag) {
      const current = drag;
      const guide = current.snap?.guide;
      if (guide) {
        const [a, b] = guide.map(toScreen);
        if (a && b) {
          context.strokeStyle = GUIDE_COLOUR;
          context.lineWidth = 2;
          context.beginPath();
          context.moveTo(a.x, a.y);
          context.lineTo(b.x, b.y);
          context.stroke();
        }
      }
      const at = dragHandleAt(current, current.value);
      const further =
        current.handle.kind === "pitch"
          ? pitchHandleAt(
              { ...current.handle, run: current.handle.run * 1.5 },
              current.elevation,
              current.startBase,
              current.value,
            )
          : undefined;
      const screen = screenOf(at, further, current.handle.kind);
      if (!screen) return;
      if (current.handle.kind === "pitch") drawArrow(context, screen.from, screen.to);
      else drawDot(context, screen.from);
      drawLabel(context, screen.from, valueText(current), HANDLE_COLOUR);
      if (current.snap?.label) {
        drawLabel(context, screen.from.clone().add(new THREE.Vector2(0, 26)), current.snap.label, GUIDE_COLOUR);
      }
      return;
    }
    const roofGroup = selectedRoofGroup();
    const found = roofGroup && handlesOf(roofGroup);
    if (!roofGroup || !found) return;
    for (const handle of found.handles) {
      if (hidden(handle.at, roofGroup)) continue;
      const screen = screenOf(handle.at, handle.towards, handle.kind);
      if (!screen) continue;
      if (handle.kind === "pitch") drawArrow(context, screen.from, screen.to);
      else drawDot(context, screen.from);
      drawn.push({ handle, ...screen });
    }
  };

  /** The handle under a point on the screen, if any. */
  const handleAt = ({ clientX, clientY }: { clientX: number; clientY: number }, touch: boolean) => {
    const bounds = canvas.getBoundingClientRect();
    const point = new THREE.Vector2(clientX - bounds.left, clientY - bounds.top);
    const reach = touch ? TOUCH_HIT_RADIUS : HIT_RADIUS;
    let best: { handle: RoofHandle; distance: number } | undefined;
    for (const { handle, from, to } of drawn) {
      const line = new THREE.Line3(new THREE.Vector3(from.x, from.y, 0), new THREE.Vector3(to.x, to.y, 0));
      const nearest = line.closestPointToPoint(new THREE.Vector3(point.x, point.y, 0), true, new THREE.Vector3());
      const distance = Math.hypot(nearest.x - point.x, nearest.y - point.y);
      if (distance <= reach && (!best || distance < best.distance)) best = { handle, distance };
    }
    return best?.handle;
  };

  // Shows the roof as it would be with a value: its pitch, or its eaves height
  const showValue = (current: Drag) => {
    const { roof, holder, handle } = current;
    const saved = {
      roof: roof.explicitPitch,
      edge: holder?.explicitPitch,
      eaves: roof.eavesHeight,
      defaults: roof.defaults,
    };
    if (handle.kind === "pitch") {
      if (holder) holder.explicitPitch = current.value;
      else roof.explicitPitch = current.value;
    } else if (roof.eavesFollowSoffit) {
      roof.defaults = withSoffitHeight(roof.defaults, soffitChange(current));
    } else {
      roof.eavesHeight = eavesChange(current) === null ? undefined : Distance.fromJson(eavesChange(current)!);
    }
    let geometry: RoofGeometry | undefined;
    try {
      geometry = roofGeometry(roof);
    } finally {
      roof.explicitPitch = saved.roof;
      if (holder) holder.explicitPitch = saved.edge;
      roof.eavesHeight = saved.eaves;
      roof.defaults = saved.defaults;
    }
    const group = planGroup();
    const currentPlan = plan();
    removePreview(current);
    if (!geometry || !group || !currentPlan) return;
    const { elevation, courses, showWallCladding } = current.roofGroup.userData;
    const preview = roofMeshGroup(currentPlan, geometry, elevation, courses, showWallCladding);
    highlightSelection(preview, selection());
    lighting()?.addToPlan(preview);
    group.add(preview);
    current.preview = preview;
    current.roofGroup.visible = false;
    // Its trusses and purlins are drawn again once the handle is let go
    showFraming(current, false);
  };
  const showFraming = (current: Drag, visible: boolean) => {
    for (const object of current.roofGroup.parent?.children ?? []) {
      if (object.userData.framingOf === current.roof) object.visible = visible;
    }
  };
  const removePreview = (current: Drag) => {
    if (!current.preview) return;
    current.preview.removeFromParent();
    disposePlanGeometry(current.preview);
    current.preview = undefined;
  };
  // The soffit's height in millimetres that puts the eaves at the value, where they follow it
  const soffitChange = ({ roof, value }: Drag) =>
    Math.round((value - roof.fascia().depth.metres + (roof.soffit()?.lip.metres ?? 0)) * 1000);
  // The eaves height in millimetres, or null where it snapped to the level above's floor, which it is without one
  const eavesChange = (current: Drag) =>
    current.snap && current.snap.value === current.roof.level.height.metres && !current.snap.guide
      ? null
      : Math.round(current.value * 1000);

  /** Takes hold of a handle under a pointer, if there is one, returning whether it did. */
  const start = (event: PointerEvent) => {
    if (drag || !onChange()) return false;
    const handle = handleAt(event, event.pointerType === "touch");
    const roofGroup = selectedRoofGroup();
    const found = roofGroup && handlesOf(roofGroup);
    if (!handle || !roofGroup || !found) return false;
    const { geometry } = found;
    const face = geometry.faces[handle.face];
    const elevation = roofGroup.userData.elevation as number;
    const startPitch = facePitch(face);
    const ray = rayAt(event);
    drag = {
      pointerId: event.pointerId,
      handle,
      roof: geometry.roof,
      geometry,
      roofGroup,
      elevation,
      holder: pitchHolder(face),
      startPitch,
      startBase: geometry.base,
      grabHeight: heightAlongRay(handle.at, ray) ?? handle.at.y,
      snaps: handle.kind === "pitch" ? pitchSnaps(geometry, face, elevation) : eavesSnaps(geometry, face, elevation),
      value: handle.kind === "pitch" ? startPitch : geometry.base,
    };
    canvas.setPointerCapture(event.pointerId);
    redraw();
    return true;
  };

  /** Follows the pointer holding a handle; without snapping while Alt is held. */
  const move = (event: PointerEvent) => {
    const current = drag;
    if (!current || event.pointerId !== current.pointerId) return;
    const ray = rayAt(event);
    let raw: number | undefined;
    if (current.handle.kind === "pitch") {
      raw = pitchAlongRay(current.handle, current.elevation, current.startBase, ray);
    } else {
      const height = heightAlongRay(current.handle.at, ray);
      raw = height === undefined ? undefined : Math.max(0, current.startBase + height - current.grabHeight);
    }
    if (raw === undefined) return;
    const pitch = current.handle.kind === "pitch";
    // No higher than the soffit's height allows, unless it was already
    const limit = pitch ? undefined : current.roof.highestEaves?.metres;
    const highest = limit === undefined ? Infinity : Math.max(limit, current.startBase);
    raw = Math.min(raw, highest);
    const snaps = current.snaps.filter(({ value }) => value <= highest);
    const screenAt = (value: number) => toScreen(dragHandleAt(current, value));
    const snapped = event.altKey
      ? { value: Math.round(raw / (pitch ? 0.1 : 0.001)) * (pitch ? 0.1 : 0.001) }
      : snapValue(raw, snaps, pitch ? pitchStep(raw) : 0.01, pitch ? 0.1 : 0.01, screenAt, SNAP_PIXELS);
    if (snapped.value === current.value && snapped.snap === current.snap) return;
    current.value = Math.min(snapped.value, highest);
    current.snap = snapped.snap;
    showValue(current);
    redraw();
  };

  // Lets go of the handle, putting the roof back as it was
  const release = (current: Drag) => {
    drag = undefined;
    removePreview(current);
    current.roofGroup.visible = true;
    showFraming(current, true);
    if (canvas.hasPointerCapture(current.pointerId)) canvas.releasePointerCapture(current.pointerId);
    redraw();
  };

  /** Lets go of the handle, making the change. */
  const end = (event: PointerEvent) => {
    const current = drag;
    if (!current || event.pointerId !== current.pointerId) return;
    release(current);
    const change = onChange();
    if (!change) return;
    if (current.handle.kind === "pitch") {
      const pitch = Math.round(current.value * 100) / 100;
      if (Math.abs(pitch - current.startPitch) > 1e-9) change(current.roof, { pitch }, current.holder);
    } else if (current.roof.eavesFollowSoffit) {
      const soffitHeight = soffitChange(current);
      if (soffitHeight !== current.roof.soffit()?.height?.toJson()) change(current.roof, { soffitHeight });
    } else {
      const eavesHeight = eavesChange(current);
      const before = current.roof.eavesHeight === undefined ? null : current.roof.eavesHeight.toJson();
      if (eavesHeight !== before) change(current.roof, { eavesHeight });
    }
  };

  /** Puts the roof back as it was before the drag. */
  const cancel = () => {
    if (drag) release(drag);
  };

  return {
    draw,
    start,
    move,
    end,
    cancel,
    get dragging() {
      return drag !== undefined;
    },
    isHolding: (pointerId: number) => drag?.pointerId === pointerId,
  };
};

export type RoofHandleControls = ReturnType<typeof createRoofHandleControls>;
