import { useContext, useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { PlanContext } from "../context/PlanContext";
import { isSelectionTarget, type SelectionState, type SelectionTarget } from "../gui/selection";
import type { Room } from "../model/Room";
import type { Opening } from "../model/Opening";
import {
  applyCameraPose,
  CAMERA_VERTICAL_FOV_DEGREES,
  cameraState,
  fittedCameraState,
  type CameraState,
} from "./camera";
import { createPlanGeometry, disposePlanGeometry, highlightSelection } from "./planGeometry";

export type PlanView3DStatus = {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
};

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
  version,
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
  version: number;
}) => {
  const plan = useContext(PlanContext);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const planGroupRef = useRef<THREE.Group | null>(null);
  // Reflected in glass only, so that it doesn't change the lighting of everything else
  const environmentRef = useRef<THREE.Texture | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const hasFittedRef = useRef(false);
  const selectionRef = useRef(selection);
  const contextMenuRef = useRef(onContextMenu);
  // The camera as given, applied when the view opens
  const cameraPropRef = useRef(cameraProp);
  // Every state this view has reported. While moving, the camera given back can lag a frame or more behind, and
  // applying that older state would pull the camera back, so only states that came from elsewhere are applied.
  const reportedCamerasRef = useRef(new WeakSet<CameraState>());
  const reportStatusRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    contextMenuRef.current = onContextMenu;
  }, [onContextMenu]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#ffffff");
    const camera = new THREE.PerspectiveCamera(
      CAMERA_VERTICAL_FOV_DEGREES,
      window.innerWidth / window.innerHeight,
      0.1,
      1000,
    );
    cameraRef.current = camera;

    const pressedKeys = new Set<string>();
    const movementSpeed = 6;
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
    const captured = () => document.pointerLockElement === canvas;
    // A left click while the mouse is captured only releases it; this marks when, so that the click and a double
    // click it starts don't select or edit anything
    let releasedAt = -Infinity;
    const justReleased = () => performance.now() - releasedAt < 600;
    const select = (event: MouseEvent) => {
      if (justReleased()) return;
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
      onSelectionChange(target ? { targets: [target], activeIndex: 0 } : { targets: [], activeIndex: -1 });
    };
    const edit = (event: MouseEvent) => {
      if (justReleased()) return;
      const target = targetsAt(event)[0];
      if (target) onEdit(target);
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
    const pointerDown = (event: PointerEvent) => {
      canvas.focus();
      if (captured()) {
        if (event.button === 0) {
          releasedAt = performance.now();
          document.exitPointerLock();
        }
        return;
      }
      if (event.button !== 2) return;
      look = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false };
      canvas.setPointerCapture(event.pointerId);
    };
    const pointerMove = (event: PointerEvent) => {
      if (!captured()) {
        if (!look || event.pointerId !== look.pointerId) return;
        if (!look.moved) {
          if (Math.hypot(event.clientX - look.startX, event.clientY - look.startY) < dragThreshold) return;
          look.moved = true;
          canvas.classList.add("is-looking");
        }
      }
      lookEuler.setFromQuaternion(camera.quaternion);
      lookEuler.y -= event.movementX * lookSensitivity;
      lookEuler.x = THREE.MathUtils.clamp(
        lookEuler.x - event.movementY * lookSensitivity,
        -Math.PI / 2 + 0.001,
        Math.PI / 2 - 0.001,
      );
      camera.quaternion.setFromEuler(lookEuler);
      reportStatus();
    };
    const endLook = () => {
      look = undefined;
      pressedKeys.clear();
      canvas.classList.remove("is-looking");
    };
    const pointerUp = (event: PointerEvent) => {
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
    const updatePressedKeys = (event: KeyboardEvent) => {
      if ((look || captured()) && moveKeys.includes(event.code)) {
        pressedKeys.add(event.code);
        event.preventDefault();
      }
    };
    const clearPressedKey = (event: KeyboardEvent) => {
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
    canvas.addEventListener("pointercancel", endLook);
    canvas.addEventListener("lostpointercapture", endLook);
    canvas.addEventListener("wheel", wheel, { passive: false });
    document.addEventListener("keydown", updatePressedKeys);
    document.addEventListener("keyup", clearPressedKey);
    window.addEventListener("blur", endLook);
    document.addEventListener("pointerlockchange", pointerLockChange);

    const planGroup = new THREE.Group();
    planGroupRef.current = planGroup;
    scene.add(planGroup);

    const grid = new THREE.GridHelper(100, 100, "#d9e2ec", "#d9e2ec");
    scene.add(grid);

    const light = new THREE.HemisphereLight(0xffffff, 0x999999, 2);
    scene.add(light);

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

    const renderer = new THREE.WebGLRenderer({ canvas });
    const environmentGenerator = new THREE.PMREMGenerator(renderer);
    const environmentScene = new RoomEnvironment();
    environmentRef.current = environmentGenerator.fromScene(environmentScene, 0.04).texture;
    environmentScene.dispose();
    environmentGenerator.dispose();
    const resizeRenderer = () => {
      const { clientHeight, clientWidth } = renderer.domElement;
      if (!clientWidth || !clientHeight) return;
      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(clientWidth, clientHeight, false);
      reportStatus();
    };
    const resizeObserver = new ResizeObserver(resizeRenderer);
    resizeObserver.observe(renderer.domElement);
    resizeRenderer();

    let previousTime = 0;
    function animate(time: number) {
      const distance = previousTime === 0 ? 0 : movementSpeed * Math.min((time - previousTime) / 1000, 0.1);
      previousTime = time;

      if ((look || captured()) && pressedKeys.size > 0) {
        // Forward and sideways movement stays level, whichever way the camera is pitched
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
        const forward = new THREE.Vector3().crossVectors(camera.up, right);
        const axis = (positive: string, negative: string) =>
          (pressedKeys.has(positive) ? 1 : 0) - (pressedKeys.has(negative) ? 1 : 0);
        camera.position.addScaledVector(forward, axis("KeyW", "KeyS") * distance);
        camera.position.addScaledVector(right, axis("KeyD", "KeyA") * distance);
        camera.position.y += axis("KeyE", "KeyQ") * distance;
        reportStatus();
      }

      renderer.render(scene, camera);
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
      canvas.removeEventListener("pointercancel", endLook);
      canvas.removeEventListener("lostpointercapture", endLook);
      canvas.removeEventListener("wheel", wheel);
      document.removeEventListener("keydown", updatePressedKeys);
      document.removeEventListener("keyup", clearPressedKey);
      window.removeEventListener("blur", endLook);
      document.removeEventListener("pointerlockchange", pointerLockChange);
      if (captured()) document.exitPointerLock();
      resizeObserver.disconnect();
      renderer.setAnimationLoop(null);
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
  }, [onCameraChange, onEdit, onSelectionChange, onStatusChange, onToggleRoom, onToggleOpening]);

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
    const geometry = createPlanGeometry(plan, { environment: environmentRef.current ?? undefined });
    group.add(geometry);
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
    };
  }, [plan, version]);

  useEffect(() => {
    selectionRef.current = selection;
    if (planGroupRef.current) highlightSelection(planGroupRef.current, selection);
  }, [selection, version]);

  return <canvas className="plan-view-3d" ref={canvasRef} />;
};
