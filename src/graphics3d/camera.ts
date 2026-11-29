import * as THREE from "three";
import type { Plan } from "../model/Plan";
import { createPlanGeometry, disposePlanGeometry } from "./planGeometry";

/** Vertical field of view of the 3D camera, in degrees. */
export const CAMERA_VERTICAL_FOV_DEGREES = 60;
/** Height of the camera above the floor when it is placed from the 2D plan, in metres. */
export const CAMERA_EYE_HEIGHT_METRES = 1.6;
const DEFAULT_ASPECT = 16 / 10;

/**
 * Where the 3D camera is and which way it faces. Positions are world metres: x and z are the plan's x and y, and y
 * is the height. Yaw is the rotation about the vertical axis, zero facing towards negative z (up the plan) and
 * increasing anticlockwise when viewed from above; pitch is positive looking up.
 */
export type CameraPose = { x: number; y: number; z: number; yaw: number; pitch: number };

/** The camera's pose and its horizontal field of view in radians, which depends on the shape of the 3D view. */
export type CameraState = CameraPose & { horizontalFov: number };

export const horizontalFov = (verticalFovDegrees: number, aspect: number) =>
  2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(verticalFovDegrees) / 2) * aspect);

export const DEFAULT_HORIZONTAL_FOV = horizontalFov(CAMERA_VERTICAL_FOV_DEGREES, DEFAULT_ASPECT);

/** The yaw that faces along a direction on the plan (x right, y down). */
export const yawForPlanDirection = (dx: number, dy: number) => Math.atan2(-dx, -dy);

/** The unit direction on the plan (x right, y down) that a yaw faces. */
export const planDirectionForYaw = (yaw: number) => ({ x: -Math.sin(yaw), y: -Math.cos(yaw) });

export const cameraState = (camera: THREE.PerspectiveCamera): CameraState => {
  const euler = new THREE.Euler().setFromQuaternion(camera.quaternion, "YXZ");
  return {
    x: camera.position.x,
    y: camera.position.y,
    z: camera.position.z,
    yaw: euler.y,
    pitch: euler.x,
    horizontalFov: horizontalFov(camera.fov, camera.aspect),
  };
};

/** Looks down at the whole of the given bounds from above one corner, filling the view. */
export const fittedCameraState = (bounds: THREE.Box3, aspect: number): CameraState => {
  const camera = new THREE.PerspectiveCamera(CAMERA_VERTICAL_FOV_DEGREES, aspect);
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  const verticalAngle = THREE.MathUtils.degToRad(camera.fov) / 2;
  const horizontalAngle = Math.atan(Math.tan(verticalAngle) * aspect);
  const distance = Math.max(1, (sphere.radius / Math.sin(Math.min(verticalAngle, horizontalAngle))) * 1.15);
  camera.position.copy(sphere.center).add(new THREE.Vector3(1, 0.8, 1).normalize().multiplyScalar(distance));
  camera.lookAt(sphere.center);
  return cameraState(camera);
};

/** The camera the 3D view starts with: fitted to the plan, or looking at the origin if the plan is empty. */
export const initialCameraState = (plan: Plan, aspect: number): CameraState => {
  const geometry = createPlanGeometry(plan);
  const bounds = new THREE.Box3().setFromObject(geometry);
  disposePlanGeometry(geometry);
  if (!bounds.isEmpty()) return fittedCameraState(bounds, aspect);
  const camera = new THREE.PerspectiveCamera(CAMERA_VERTICAL_FOV_DEGREES, aspect);
  camera.position.set(0, 15, 45);
  camera.lookAt(0, 0, 0);
  return cameraState(camera);
};

export const applyCameraPose = (camera: THREE.PerspectiveCamera, pose: CameraPose) => {
  camera.position.set(pose.x, pose.y, pose.z);
  camera.quaternion.setFromEuler(new THREE.Euler(pose.pitch, pose.yaw, 0, "YXZ"));
};
