import { useContext, useEffect, useRef } from "react";
import * as THREE from "three";
import { PointerLockControls } from "three/examples/jsm/controls/PointerLockControls.js";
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

    const controls = new PointerLockControls(camera, canvas);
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

    // Click the 3D view to lock the pointer and start looking around.
    const raycaster = new THREE.Raycaster();
    const targetsAt = (event: MouseEvent) => {
      const bounds = canvas.getBoundingClientRect();
      const position = new THREE.Vector2(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        1 - ((event.clientY - bounds.top) / bounds.height) * 2,
      );
      raycaster.setFromCamera(position, camera);
      return raycaster
        .intersectObjects(planGroupRef.current?.children ?? [], true)
        .map((hit): SelectionTarget | undefined => hit.object.userData.target)
        .filter((target): target is SelectionTarget => target !== undefined);
    };
    const lockControls = (event: MouseEvent) => {
      if (!controls.isLocked) {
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
        controls.lock();
      }
    };
    const edit = (event: MouseEvent) => {
      const target = targetsAt(event)[0];
      if (target) onEdit(target);
    };
    const contextMenu = (event: MouseEvent) => {
      const current = selectionRef.current;
      const active = current.targets[current.activeIndex];
      const hits = targetsAt(event);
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
      if (target) {
        if (contextMenuRef.current(target, event.clientX, event.clientY)) event.preventDefault();
      }
    };
    const updatePressedKeys = (event: KeyboardEvent) => {
      if (
        controls.isLocked &&
        ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight"].includes(event.code)
      ) {
        pressedKeys.add(event.code);
      }
    };
    const clearPressedKey = (event: KeyboardEvent) => {
      pressedKeys.delete(event.code);
    };
    const clearPressedKeys = () => pressedKeys.clear();
    const reportMouseLook = () => {
      if (controls.isLocked) reportStatus();
    };

    canvas.addEventListener("click", lockControls);
    canvas.addEventListener("dblclick", edit);
    canvas.addEventListener("contextmenu", contextMenu);
    document.addEventListener("keydown", updatePressedKeys);
    document.addEventListener("keyup", clearPressedKey);
    document.addEventListener("mousemove", reportMouseLook);
    window.addEventListener("blur", clearPressedKeys);
    controls.addEventListener("unlock", clearPressedKeys);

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

    scene.add(controls.object);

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

      if (controls.isLocked) {
        let moved = false;
        if (pressedKeys.has("KeyW")) {
          controls.moveForward(distance);
          moved = true;
        }
        if (pressedKeys.has("KeyS")) {
          controls.moveForward(-distance);
          moved = true;
        }
        if (pressedKeys.has("KeyA")) {
          controls.moveRight(-distance);
          moved = true;
        }
        if (pressedKeys.has("KeyD")) {
          controls.moveRight(distance);
          moved = true;
        }
        if (pressedKeys.has("ShiftLeft") || pressedKeys.has("ShiftRight")) {
          camera.position.y += distance;
          moved = true;
        }
        if (pressedKeys.has("ControlLeft") || pressedKeys.has("ControlRight")) {
          camera.position.y -= distance;
          moved = true;
        }
        if (moved) reportStatus();
      }

      renderer.render(scene, camera);
    }
    renderer.setAnimationLoop(animate);

    return () => {
      // Critical cleanup to avoid context collisions
      canvas.removeEventListener("click", lockControls);
      canvas.removeEventListener("dblclick", edit);
      canvas.removeEventListener("contextmenu", contextMenu);
      document.removeEventListener("keydown", updatePressedKeys);
      document.removeEventListener("keyup", clearPressedKey);
      document.removeEventListener("mousemove", reportMouseLook);
      window.removeEventListener("blur", clearPressedKeys);
      controls.removeEventListener("unlock", clearPressedKeys);
      resizeObserver.disconnect();
      controls.dispose();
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
