import { useCallback, useContext, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { PlanContext } from "../context/PlanContext";
import {
  isSelectionTarget,
  noSelection,
  tapSelection,
  type SelectionState,
  type SelectionTarget,
} from "../gui/selection";
import { PressTracker, TouchTracker } from "../gui/touchGestures";
import type { Room } from "../model/Room";
import type { Opening } from "../model/Opening";
import type { Roof, RoofEdge } from "../model/Roof";
import {
  applyCameraPose,
  CAMERA_VERTICAL_FOV_DEGREES,
  cameraState,
  fittedCameraState,
  type CameraState,
} from "./camera";
import { textureFiles } from "../model/textureFiles";
import { createPlanGeometry, disposePlanGeometry, highlightSelection } from "./planGeometry";
import { createTextureLoader } from "./textures";
import { createLighting, type Lighting } from "./lighting/lighting";
import type { LightingSettings } from "./lighting/lightingSettings";
import { createSharpness } from "./sharpness";
import { FrameStats } from "./lighting/frameStats";
import { createSlowness } from "./lighting/slowness";
import { LightingPanel } from "./lighting/LightingPanel";
import { TouchControls } from "./TouchControls";
import { createRoofHandleControls, type RoofHandleChange } from "./roofHandleControls";
import type { TouchMovement } from "./touchMovement";

export type PlanView3DStatus = {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
};

const SIMPLE_BACKGROUND = new THREE.Color("#ffffff");

export const PlanView3D = ({
  camera: cameraProp,
  onCameraChange,
  onStatusChange,
  selection,
  onSelectionChange,
  onToggleRoom,
  onToggleOpening,
  onEdit,
  onContextMenu,
  onRoofChange,
  lightingSettings,
  onLightingSettingsChange,
  onSlowLighting,
  version,
  showWallLinings = true,
  showWallCladding = true,
  showCeilings = true,
  showFloorStructures = true,
  showDecking = true,
  showSkirting = true,
  showCornices = true,
  showFloorCoverings = true,
  showLights = true,
  showRoofs = true,
  showRoofFraming = true,
  checkJoists = false,
  lightingWorkBudget,
}: {
  /** The camera to show, if one has been set; otherwise the view is fitted to the plan. */
  camera?: CameraState;
  onCameraChange: (camera: CameraState) => void;
  onStatusChange: (status: PlanView3DStatus) => void;
  selection: SelectionState;
  onSelectionChange: (selection: SelectionState) => void;
  onToggleRoom: (room: Room) => void;
  onToggleOpening: (opening: Opening) => void;
  onEdit: (target: SelectionTarget) => void;
  onContextMenu: (target: SelectionTarget, x: number, y: number) => boolean;
  /** Changes a roof by dragging its handles; without it, a selected roof has none. */
  onRoofChange?: (roof: Roof, change: RoofHandleChange, edge?: RoofEdge) => void;
  lightingSettings: LightingSettings;
  onLightingSettingsChange: (settings: LightingSettings) => void;
  /** Called when the view has moved slowly for some time with realistic lighting. */
  onSlowLighting?: () => void;
  version: number;
  showWallLinings?: boolean;
  showWallCladding?: boolean;
  showCeilings?: boolean;
  showFloorStructures?: boolean;
  showDecking?: boolean;
  showSkirting?: boolean;
  showCornices?: boolean;
  showFloorCoverings?: boolean;
  /** Whether the fittings of lights are drawn. */
  showLights?: boolean;
  showRoofs?: boolean;
  showRoofFraming?: boolean;
  /** The Unsupported joists plan integrity check. */
  checkJoists?: boolean;
  /** How long to spend working out the light each frame, in milliseconds, if not the usual. */
  lightingWorkBudget?: number;
}) => {
  const plan = useContext(PlanContext);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // The selected roof's handles, drawn over the view
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const planRef = useRef(plan);
  const roofChangeRef = useRef(onRoofChange);
  // The on-screen controls are shown once the view is touched, until a mouse is used
  const [touchControls, setTouchControls] = useState(() => !!window.matchMedia?.("(pointer: coarse)").matches);
  const movementRef = useRef<TouchMovement>({ right: 0, forward: 0, up: 0 });
  const moveByTouch = useCallback((change: Partial<TouchMovement>) => Object.assign(movementRef.current, change), []);
  const planGroupRef = useRef<THREE.Group | null>(null);
  // Reflected in glass only, so that it doesn't change the lighting of everything else
  const environmentRef = useRef<THREE.Texture | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const hasFittedRef = useRef(false);
  const selectionRef = useRef(selection);
  const contextMenuRef = useRef(onContextMenu);
  const slowLightingRef = useRef(onSlowLighting);
  // The camera as given, applied when the view opens
  const cameraPropRef = useRef(cameraProp);
  // Every state this view has reported. While moving, the camera given back can lag a frame or more behind, and
  // applying that older state would pull the camera back, so only states that came from elsewhere are applied.
  const reportedCamerasRef = useRef(new WeakSet<CameraState>());
  const reportStatusRef = useRef<() => void>(() => undefined);
  const lightingRef = useRef<Lighting | null>(null);
  const texturesRef = useRef<ReturnType<typeof createTextureLoader>>(null);
  const lightingSettingsRef = useRef(lightingSettings);
  const lightingWorkBudgetRef = useRef(lightingWorkBudget);
  const [frameStats] = useState(() => new FrameStats());
  // Asks for the view to be drawn again, as something in it has changed
  const redrawRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    lightingSettingsRef.current = lightingSettings;
    lightingRef.current?.update(lightingSettings);
    redrawRef.current();
  }, [lightingSettings]);

  useEffect(() => {
    contextMenuRef.current = onContextMenu;
  }, [onContextMenu]);

  useEffect(() => {
    slowLightingRef.current = onSlowLighting;
  }, [onSlowLighting]);

  useEffect(() => {
    planRef.current = plan;
  }, [plan]);

  useEffect(() => {
    roofChangeRef.current = onRoofChange;
    redrawRef.current();
  }, [onRoofChange]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      CAMERA_VERTICAL_FOV_DEGREES,
      window.innerWidth / window.innerHeight,
      0.1,
      1000,
    );
    cameraRef.current = camera;

    const pressedKeys = new Set<string>();
    // Metres per second with the keys, slow enough to place the camera precisely, and with Shift held
    const keySpeed = 2;
    const fastKeySpeed = 6;
    // With the on-screen controls pushed all the way
    const touchSpeed = 6;
    let shiftHeld = false;
    const reportStatus = () => {
      const state = cameraState(camera);
      reportedCamerasRef.current.add(state);
      onCameraChange(state);
      onStatusChange({
        position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
        rotation: {
          x: THREE.MathUtils.radToDeg(camera.rotation.x),
          y: THREE.MathUtils.radToDeg(camera.rotation.y),
          z: THREE.MathUtils.radToDeg(camera.rotation.z),
        },
      });
    };

    const raycaster = new THREE.Raycaster();
    const targetsAt = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
      const bounds = canvas.getBoundingClientRect();
      const position = new THREE.Vector2(
        ((clientX - bounds.left) / bounds.width) * 2 - 1,
        1 - ((clientY - bounds.top) / bounds.height) * 2,
      );
      raycaster.setFromCamera(position, camera);
      return raycaster
        .intersectObjects(planGroupRef.current?.children ?? [], true)
        .map((hit): SelectionTarget | undefined => hit.object.userData.target)
        .filter((target): target is SelectionTarget => target !== undefined);
    };
    const roofHandles = createRoofHandleControls({
      canvas,
      overlay: overlayRef.current!,
      camera,
      planGroup: () => planGroupRef.current,
      lighting: () => lightingRef.current,
      plan: () => planRef.current ?? undefined,
      selection: () => selectionRef.current,
      onChange: () => roofChangeRef.current,
      redraw: () => redrawRef.current(),
    });
    // A click that ends dragging a handle mustn't select or edit what is under it
    let handleDraggedAt = -Infinity;
    const justDragged = () => performance.now() - handleDraggedAt < 400;
    const captured = () => document.pointerLockElement === canvas;
    // A left click while the mouse is captured only releases it; this marks when, so that the click and a double
    // click it starts don't select or edit anything
    let releasedAt = -Infinity;
    const justReleased = () => performance.now() - releasedAt < 600;
    // Touches are handled from their pointer events, so the mouse events that follow them are ignored
    let touched = false;
    const select = (event: MouseEvent) => {
      if (touched || justReleased() || justDragged()) return;
      const target = targetsAt(event)[0];
      if (event.ctrlKey || event.metaKey) {
        if (target?.kind === "room") onToggleRoom(target.item);
        else if (target?.kind === "opening") onToggleOpening(target.item);
        else if (
          target?.kind === "door" ||
          target?.kind === "slidingDoor" ||
          target?.kind === "window" ||
          target?.kind === "post"
        ) {
          onToggleOpening(target.opening);
        }
        return;
      }
      onSelectionChange(
        tapSelection(selectionRef.current, target ? { targets: [target], activeIndex: 0 } : noSelection),
      );
    };
    const edit = (event: MouseEvent) => {
      if (!touched && !justReleased() && !justDragged()) editAt(event);
    };
    const editAt = (event: MouseEvent) => {
      const target = targetsAt(event)[0];
      if (!target) return;
      // The second click of a double click may have deselected it
      onSelectionChange({ targets: [target], activeIndex: 0 });
      onEdit(target);
    };
    const openContextMenuAt = (clientX: number, clientY: number) => {
      const current = selectionRef.current;
      const active = current.targets[current.activeIndex];
      const hits = targetsAt({ clientX, clientY });
      const selectedItem = hits.find(
        (candidate) =>
          (candidate.kind === "door" ||
            candidate.kind === "slidingDoor" ||
            candidate.kind === "window" ||
            candidate.kind === "post") &&
          ((active?.kind === "opening" && active.item === candidate.opening) ||
            current.openings?.includes(candidate.opening)),
      );
      const target =
        hits.find((candidate) => active && isSelectionTarget(active, candidate)) ??
        hits.find((candidate) => candidate.kind === "room" && current.rooms?.includes(candidate.item)) ??
        hits.find((candidate) => candidate.kind === "opening" && current.openings?.includes(candidate.item)) ??
        (selectedItem &&
        (selectedItem.kind === "door" ||
          selectedItem.kind === "slidingDoor" ||
          selectedItem.kind === "window" ||
          selectedItem.kind === "post")
          ? { kind: "opening" as const, item: selectedItem.opening }
          : undefined);
      return target ? contextMenuRef.current(target, clientX, clientY) : false;
    };

    // Dragging with the right button held turns the camera, and WASD, Q and E move it meanwhile. A right click
    // without dragging, handled on release as it might become a drag, opens the context menu on a selected object,
    // and otherwise captures the mouse so that moving it turns the camera until a left click or Escape.
    let look: { pointerId: number; startX: number; startY: number; moved: boolean } | undefined;
    const lookEuler = new THREE.Euler(0, 0, 0, "YXZ");
    const lookSensitivity = 0.003;
    const dragThreshold = 4;
    const turn = (dx: number, dy: number) => {
      lookEuler.setFromQuaternion(camera.quaternion);
      lookEuler.y -= dx;
      lookEuler.x = THREE.MathUtils.clamp(lookEuler.x - dy, -Math.PI / 2 + 0.001, Math.PI / 2 - 0.001);
      camera.quaternion.setFromEuler(lookEuler);
      reportStatus();
    };

    // With touch, one finger turns the camera and pinching moves it along the view. Spreading the
    // fingers twice as far apart covers half the distance to what is ahead, so it moves less when close to things.
    const touches = new TouchTracker();
    const press = new PressTracker();
    const touchLookSensitivity = 0.005;
    let pinch: { spread: number; distance: number; travelled: number } | undefined;
    const distanceAhead = () => {
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      const hit = raycaster.intersectObjects(planGroupRef.current?.children ?? [], true)[0];
      const ground = raycaster.ray.distanceToPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
      return THREE.MathUtils.clamp(hit?.distance ?? ground ?? 10, 2, 100);
    };
    const startPinch = () => {
      pinch = touches.spread ? { spread: touches.spread, distance: distanceAhead(), travelled: 0 } : undefined;
    };
    const touchDown = (event: PointerEvent) => {
      // A second finger lets go of a handle, putting the roof back
      if (roofHandles.dragging) {
        roofHandles.cancel();
        handleDraggedAt = performance.now();
      } else if (touches.count === 0 && roofHandles.start(event)) {
        return;
      }
      touches.down(event);
      if (touches.count > 1) {
        press.cancel();
        startPinch();
        return;
      }
      const { clientX, clientY } = event;
      press.down(event, () => openContextMenuAt(clientX, clientY));
    };
    const touchMove = (event: PointerEvent) => {
      if (roofHandles.isHolding(event.pointerId)) {
        roofHandles.move(event);
        return;
      }
      press.move(event);
      // Nothing moves until a press has become a drag, or after a long press
      if (press.pressing) return;
      const change = touches.move(event);
      if (!change) return;
      if (pinch) {
        const travelled = pinch.distance * (1 - pinch.spread / Math.max(1, touches.spread ?? pinch.spread));
        camera.position.addScaledVector(camera.getWorldDirection(new THREE.Vector3()), travelled - pinch.travelled);
        pinch.travelled = travelled;
        reportStatus();
      } else turn(change.dx * touchLookSensitivity, change.dy * touchLookSensitivity);
    };
    const touchUp = (event: PointerEvent) => {
      if (roofHandles.isHolding(event.pointerId)) {
        roofHandles.end(event);
        handleDraggedAt = performance.now();
        return;
      }
      touches.up(event);
      startPinch();
      const gesture = press.up(event);
      if (gesture !== "tap" && gesture !== "doubleTap") return;
      if (gesture === "doubleTap") {
        editAt(event);
        return;
      }
      const target = targetsAt(event)[0];
      onSelectionChange(
        tapSelection(selectionRef.current, target ? { targets: [target], activeIndex: 0 } : noSelection),
      );
    };
    const touchCancel = (event: PointerEvent) => {
      if (roofHandles.isHolding(event.pointerId)) {
        roofHandles.cancel();
        return;
      }
      touches.up(event);
      startPinch();
      press.cancel();
    };
    // Lifting the finger after a long press or double tap mustn't click whatever is now under it
    const touchEnd = (event: TouchEvent) => {
      if (press.handled) event.preventDefault();
    };

    const pointerDown = (event: PointerEvent) => {
      canvas.focus();
      touched = event.pointerType === "touch";
      setTouchControls(touched);
      if (touched) {
        touchDown(event);
        return;
      }
      if (captured()) {
        if (event.button === 0) {
          releasedAt = performance.now();
          document.exitPointerLock();
        }
        return;
      }
      if (event.button === 0 && roofHandles.start(event)) return;
      if (event.button !== 2) return;
      look = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false };
      canvas.setPointerCapture(event.pointerId);
    };
    const pointerMove = (event: PointerEvent) => {
      if (roofHandles.isHolding(event.pointerId) && event.pointerType !== "touch") {
        roofHandles.move(event);
        return;
      }
      if (event.pointerType === "touch") {
        touchMove(event);
        return;
      }
      if (!captured()) {
        if (!look || event.pointerId !== look.pointerId) return;
        if (!look.moved) {
          if (Math.hypot(event.clientX - look.startX, event.clientY - look.startY) < dragThreshold) return;
          look.moved = true;
          canvas.classList.add("is-looking");
        }
      }
      turn(event.movementX * lookSensitivity, event.movementY * lookSensitivity);
    };
    const endLook = () => {
      // Losing the pointer or the window lets go of a handle too, putting the roof back
      roofHandles.cancel();
      look = undefined;
      pressedKeys.clear();
      shiftHeld = false;
      canvas.classList.remove("is-looking");
    };
    const pointerCancel = (event: PointerEvent) => {
      if (roofHandles.isHolding(event.pointerId) && event.pointerType !== "touch") roofHandles.cancel();
      else if (event.pointerType === "touch") touchCancel(event);
      else endLook();
    };
    const pointerUp = (event: PointerEvent) => {
      if (roofHandles.isHolding(event.pointerId) && event.pointerType !== "touch") {
        roofHandles.end(event);
        handleDraggedAt = performance.now();
        return;
      }
      if (event.pointerType === "touch") {
        touchUp(event);
        return;
      }
      if (!look || event.pointerId !== look.pointerId || event.button !== 2) return;
      const { moved } = look;
      endLook();
      if (!moved && !openContextMenuAt(event.clientX, event.clientY)) {
        canvas.requestPointerLock()?.catch?.(() => undefined);
      }
    };
    const pointerLockChange = () => {
      if (!captured()) pressedKeys.clear();
    };
    // The menu is opened on release instead, whether the platform sends this event on press or release
    const contextMenu = (event: MouseEvent) => event.preventDefault();
    const moveKeys = ["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE"];
    // Escape puts a dragged roof back, before it clears the selection
    const cancelDrag = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !roofHandles.dragging) return;
      roofHandles.cancel();
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const updatePressedKeys = (event: KeyboardEvent) => {
      shiftHeld = event.shiftKey;
      if ((look || captured()) && moveKeys.includes(event.code)) {
        pressedKeys.add(event.code);
        event.preventDefault();
      }
    };
    const clearPressedKey = (event: KeyboardEvent) => {
      shiftHeld = event.shiftKey;
      pressedKeys.delete(event.code);
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      // About half a metre for each notch of a typical wheel
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY;
      camera.position.addScaledVector(camera.getWorldDirection(new THREE.Vector3()), -pixels * 0.005);
      reportStatus();
    };

    canvas.tabIndex = 0;
    canvas.addEventListener("click", select);
    canvas.addEventListener("dblclick", edit);
    canvas.addEventListener("contextmenu", contextMenu);
    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointercancel", pointerCancel);
    canvas.addEventListener("lostpointercapture", endLook);
    canvas.addEventListener("touchend", touchEnd, { passive: false });
    canvas.addEventListener("wheel", wheel, { passive: false });
    document.addEventListener("keydown", updatePressedKeys);
    document.addEventListener("keyup", clearPressedKey);
    window.addEventListener("keydown", cancelDrag, true);
    window.addEventListener("blur", endLook);
    document.addEventListener("pointerlockchange", pointerLockChange);

    const planGroup = new THREE.Group();
    planGroupRef.current = planGroup;
    scene.add(planGroup);

    const grid = new THREE.GridHelper(100, 100, "#d9e2ec", "#d9e2ec");
    scene.add(grid);

    camera.position.y = 15;
    camera.position.z = 45;
    camera.lookAt(0, 0, 0);
    // A camera that was set before this view opened replaces fitting the view to the plan
    if (cameraPropRef.current) {
      applyCameraPose(camera, cameraPropRef.current);
      hasFittedRef.current = true;
    }
    reportStatus();
    reportStatusRef.current = reportStatus;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    const sharpness = createSharpness(() => window.devicePixelRatio || 1);
    const slowness = createSlowness();
    const lighting = createLighting(
      scene,
      renderer,
      [grid],
      (done, milliseconds) => {
        frameStats.skyDone = done;
        frameStats.skyMs = milliseconds;
      },
      lightingWorkBudgetRef.current,
    );
    lighting.update(lightingSettingsRef.current);
    lightingRef.current = lighting;
    frameStats.identify(renderer.getContext());
    const environmentGenerator = new THREE.PMREMGenerator(renderer);
    const environmentScene = new RoomEnvironment();
    environmentRef.current = environmentGenerator.fromScene(environmentScene, 0.04).texture;
    environmentScene.dispose();
    environmentGenerator.dispose();
    // The view is drawn only when something in it may have changed, as drawing it again and again the same wastes a
    // phone's battery, and in software, where each frame with realistic lighting takes seconds, the frames queue up.
    // The camera moving and the light being worked out or adapting are noticed when each frame comes; anything else
    // asks with `redraw`, as does a `redraw` event on the canvas, for something that copies what is drawn, as the
    // drawing is kept only until it is shown.
    let redrawNeeded = true;
    const redraw = () => {
      redrawNeeded = true;
    };
    redrawRef.current = redraw;
    // Said on the canvas for the render page and tests to wait for, as for the light
    const textures = createTextureLoader(textureFiles, (loading) => {
      canvas.dataset.textures = loading ? "loading" : "finished";
      redraw();
    });
    texturesRef.current = textures;
    canvas.addEventListener("redraw", redraw);
    const drawnPosition = new THREE.Vector3();
    const drawnQuaternion = new THREE.Quaternion();
    const drawnProjection = new THREE.Matrix4();
    const resizeRenderer = () => {
      const { clientHeight, clientWidth } = renderer.domElement;
      if (!clientWidth || !clientHeight) return;
      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(clientWidth, clientHeight, false);
      sharpness.reset();
      reportStatus();
      redraw();
    };
    const resizeObserver = new ResizeObserver(resizeRenderer);
    resizeObserver.observe(renderer.domElement);
    resizeRenderer();

    // For the visual tests and the render page, which wait until the view has the plan and its light, with any adapting
    // exposure settled, and so won't change
    const showState = () => {
      const finished = lighting.settled && sharpness.still && planGroupRef.current?.children.length;
      const state = finished ? "finished" : "working";
      if (canvas.dataset.lighting !== state) canvas.dataset.lighting = state;
    };
    let previousTime = 0;
    let previousFrame = 0;
    let drawnMode = lightingSettingsRef.current.mode;
    function animate(time: number) {
      const drewLast = previousFrame === previousTime;
      const elapsed = previousTime === 0 ? 0 : Math.min((time - previousTime) / 1000, 0.1);
      previousTime = time;

      const keys = (look || captured()) && pressedKeys.size > 0;
      const touch = movementRef.current;
      if (keys || touch.right || touch.forward || touch.up) {
        // Forward and sideways movement stays level, whichever way the camera is pitched
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
        const forward = new THREE.Vector3().crossVectors(camera.up, right);
        const speed = shiftHeld ? fastKeySpeed : keySpeed;
        const distance = (positive: string, negative: string, touched: number) => {
          const key = keys ? (pressedKeys.has(positive) ? 1 : 0) - (pressedKeys.has(negative) ? 1 : 0) : 0;
          return (key * speed + touched * touchSpeed) * elapsed;
        };
        camera.position.addScaledVector(forward, distance("KeyW", "KeyS", touch.forward));
        camera.position.addScaledVector(right, distance("KeyD", "KeyA", touch.right));
        camera.position.y += distance("KeyE", "KeyQ", touch.up);
        reportStatus();
      }

      const moved =
        !camera.position.equals(drawnPosition) ||
        !camera.quaternion.equals(drawnQuaternion) ||
        !camera.projectionMatrix.equals(drawnProjection);
      const changed = redrawNeeded || moved;
      if (lightingSettingsRef.current.mode !== drawnMode) {
        drawnMode = lightingSettingsRef.current.mode;
        sharpness.reset();
        slowness.reset();
      }
      if (changed) sharpness.changed(time / 1000);
      if (!lighting.finished) sharpness.working();
      const sharpen = !changed && lighting.settled && sharpness.sharpen(time / 1000);
      if (!changed && !sharpen && lighting.idle) {
        // The time between frames is counted again from the next frame drawn, if it isn't to come any moment
        if (lighting.settled) previousFrame = 0;
        showState();
        return;
      }
      if (changed) lighting.viewChanged();
      redrawNeeded = false;
      drawnPosition.copy(camera.position);
      drawnQuaternion.copy(camera.quaternion);
      drawnProjection.copy(camera.projectionMatrix);

      const seconds = previousFrame === 0 ? 0 : (time - previousFrame) / 1000;
      previousFrame = time;
      // While the light is worked out, frames are slow whatever they are drawn with
      if (changed && lighting.finished) {
        sharpness.record(seconds);
        if (drawnMode === "realistic" && drewLast && slowness.record(seconds)) slowLightingRef.current?.();
      }
      if (renderer.getPixelRatio() !== sharpness.ratio) renderer.setPixelRatio(sharpness.ratio);
      lighting.beforeRender(camera, seconds);
      scene.background = lighting.background ?? SIMPLE_BACKGROUND;
      const started = performance.now();
      renderer.render(scene, camera);
      frameStats.record(seconds, performance.now() - started, renderer.info.render.calls);
      lighting.afterRender();
      frameStats.exposure = lighting.exposure;
      frameStats.pixelRatio = sharpness.ratio;
      roofHandles.draw();
      showState();
      // For copying what is drawn, which is kept only until it is shown
      canvas.dispatchEvent(new Event("drawn"));
    }
    renderer.setAnimationLoop(animate);

    return () => {
      // Critical cleanup to avoid context collisions
      canvas.removeEventListener("click", select);
      canvas.removeEventListener("dblclick", edit);
      canvas.removeEventListener("contextmenu", contextMenu);
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointercancel", pointerCancel);
      canvas.removeEventListener("lostpointercapture", endLook);
      press.cancel();
      canvas.removeEventListener("touchend", touchEnd);
      canvas.removeEventListener("wheel", wheel);
      document.removeEventListener("keydown", updatePressedKeys);
      document.removeEventListener("keyup", clearPressedKey);
      window.removeEventListener("blur", endLook);
      window.removeEventListener("keydown", cancelDrag, true);
      roofHandles.cancel();
      document.removeEventListener("pointerlockchange", pointerLockChange);
      if (captured()) document.exitPointerLock();
      resizeObserver.disconnect();
      canvas.removeEventListener("redraw", redraw);
      redrawRef.current = () => undefined;
      renderer.setAnimationLoop(null);
      textures.dispose();
      texturesRef.current = null;
      lighting.dispose();
      lightingRef.current = null;
      grid.geometry.dispose();
      if (Array.isArray(grid.material)) grid.material.forEach((item) => item.dispose());
      else grid.material.dispose();
      planGroupRef.current = null;
      environmentRef.current?.dispose();
      environmentRef.current = null;
      cameraRef.current = null;
      reportStatusRef.current = () => undefined;
      hasFittedRef.current = false;
      renderer.dispose();
    };
  }, [frameStats, onCameraChange, onEdit, onSelectionChange, onStatusChange, onToggleRoom, onToggleOpening]);

  useEffect(() => {
    cameraPropRef.current = cameraProp;
    const camera = cameraRef.current;
    if (!camera || !cameraProp || reportedCamerasRef.current.has(cameraProp)) return;
    applyCameraPose(camera, cameraProp);
    hasFittedRef.current = true;
    reportStatusRef.current();
  }, [cameraProp]);

  useEffect(() => {
    const group = planGroupRef.current;
    if (!plan || !group) return;
    const geometry = createPlanGeometry(plan, {
      environment: environmentRef.current ?? undefined,
      showWallLinings,
      showWallCladding,
      showCeilings,
      showFloorStructures,
      showDecking,
      showSkirting,
      showCornices,
      showFloorCoverings,
      showRoofs,
      showRoofFraming,
      showLights,
      checkJoists,
    });
    group.add(geometry);
    lightingRef.current?.setPlan(plan, geometry);
    texturesRef.current?.setPlan(geometry);
    redrawRef.current();
    const camera = cameraRef.current;
    const bounds = new THREE.Box3().setFromObject(geometry);
    if (camera && !bounds.isEmpty()) {
      // Far enough to see the whole plan from wherever the fitted camera would be
      camera.far = Math.max(1000, bounds.getBoundingSphere(new THREE.Sphere()).radius * 15);
      camera.updateProjectionMatrix();
      if (!hasFittedRef.current) {
        applyCameraPose(camera, fittedCameraState(bounds, camera.aspect));
        hasFittedRef.current = true;
        reportStatusRef.current();
      }
    }

    return () => {
      group.remove(geometry);
      disposePlanGeometry(geometry);
      redrawRef.current();
    };
  }, [
    plan,
    version,
    showWallLinings,
    showWallCladding,
    showCeilings,
    showFloorStructures,
    showDecking,
    showSkirting,
    showCornices,
    showFloorCoverings,
    showRoofs,
    showRoofFraming,
    showLights,
    checkJoists,
  ]);

  useEffect(() => {
    selectionRef.current = selection;
    if (planGroupRef.current) highlightSelection(planGroupRef.current, selection);
    redrawRef.current();
  }, [
    selection,
    plan,
    version,
    showWallLinings,
    showWallCladding,
    showCeilings,
    showFloorStructures,
    showDecking,
    showSkirting,
    showCornices,
    showFloorCoverings,
    showRoofs,
    showRoofFraming,
    showLights,
    checkJoists,
  ]);

  return (
    <div className="plan-view-3d-host">
      <canvas className="plan-view-3d" ref={canvasRef} />
      <canvas className="plan-view-3d-handles" ref={overlayRef} aria-hidden="true" />
      {touchControls && <TouchControls onMove={moveByTouch} />}
      <LightingPanel settings={lightingSettings} onChange={onLightingSettingsChange} stats={frameStats} />
    </div>
  );
};
