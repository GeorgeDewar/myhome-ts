import { planDirectionForYaw } from "../graphics3d/camera";

type Point = { x: number; y: number };

/** The 3D camera as seen on the plan, in plan metres. */
export type PlanCamera = {
  position: Point;
  yaw: number;
  horizontalFov: number;
  /** Whether the camera is within the height of the level being shown. */
  onLevel: boolean;
};

const BODY_LENGTH_PX = 18;
const BODY_WIDTH_PX = 12;
const LENS_LENGTH_PX = 7;
const FOV_LINE_METRES = 3;
const FOV_LINE_MIN_PX = 60;

/**
 * The outline of a camera icon that is a constant size on screen, centred on its position and facing its
 * direction, and the ends of the two lines showing its horizontal field of view.
 */
export const cameraIconGeometry = (camera: Omit<PlanCamera, "onLevel">, scale: number) => {
  const forward = planDirectionForYaw(camera.yaw);
  const right = { x: -forward.y, y: forward.x };
  const at = (along: number, across: number) => ({
    x: camera.position.x + (forward.x * along + right.x * across) / scale,
    y: camera.position.y + (forward.y * along + right.y * across) / scale,
  });
  const halfLength = BODY_LENGTH_PX / 2;
  const halfWidth = BODY_WIDTH_PX / 2;
  const body = [
    at(-halfLength, -halfWidth),
    at(halfLength, -halfWidth),
    at(halfLength, halfWidth),
    at(-halfLength, halfWidth),
  ];
  const lens = [
    at(halfLength, -halfWidth / 2),
    at(halfLength + LENS_LENGTH_PX, -halfWidth),
    at(halfLength + LENS_LENGTH_PX, halfWidth),
    at(halfLength, halfWidth / 2),
  ];
  const lineLength = Math.max(FOV_LINE_METRES, FOV_LINE_MIN_PX / scale);
  const fovEnd = (side: -1 | 1) => {
    const angle = (side * camera.horizontalFov) / 2;
    // Turning clockwise on screen (towards "right") for a positive side
    const direction = {
      x: forward.x * Math.cos(angle) + right.x * Math.sin(angle),
      y: forward.y * Math.cos(angle) + right.y * Math.sin(angle),
    };
    return { x: camera.position.x + direction.x * lineLength, y: camera.position.y + direction.y * lineLength };
  };
  return { body, lens, fovLines: [fovEnd(-1), fovEnd(1)] as const };
};

const polygon = (context: CanvasRenderingContext2D, points: readonly Point[]) => {
  context.beginPath();
  points.forEach((point, index) => (index === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y)));
  context.closePath();
};

/**
 * Draws the camera with its field of view. A ghost is the preview while placing the camera; a camera on another
 * level is drawn faded.
 */
export const drawCamera = (context: CanvasRenderingContext2D, camera: PlanCamera, scale: number, ghost = false) => {
  const { body, lens, fovLines } = cameraIconGeometry(camera, scale);
  context.save();
  context.globalAlpha = ghost ? 0.5 : camera.onLevel ? 1 : 0.35;
  context.lineWidth = 1.5 / scale;
  context.strokeStyle = "#1f6feb";
  context.setLineDash(ghost ? [6 / scale, 4 / scale] : []);
  context.beginPath();
  context.moveTo(fovLines[0].x, fovLines[0].y);
  context.lineTo(camera.position.x, camera.position.y);
  context.lineTo(fovLines[1].x, fovLines[1].y);
  context.stroke();
  context.setLineDash([]);
  context.fillStyle = ghost ? "rgba(31, 111, 235, 0.25)" : "#1f6feb";
  for (const shape of [body, lens]) {
    polygon(context, shape);
    context.fill();
    context.stroke();
  }
  context.restore();
};
