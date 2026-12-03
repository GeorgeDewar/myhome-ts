/** How the on-screen controls are moving the 3D camera, each from -1 to 1. */
export type TouchMovement = { right: number; forward: number; up: number };

export const JOYSTICK_RADIUS = 48;
const DEAD_ZONE = 0.12;

/**
 * Where the joystick's knob sits for a finger at the given offset from its centre, and the movement that gives. Speed
 * rises with the square of the distance, so that small movements are slow.
 */
export const joystickState = (dx: number, dy: number, radius = JOYSTICK_RADIUS) => {
  const distance = Math.hypot(dx, dy);
  const scale = distance > radius ? radius / distance : 1;
  const knob = { x: dx * scale, y: dy * scale };
  const deflection = Math.min(1, distance / radius);
  if (deflection <= DEAD_ZONE) return { knob, right: 0, forward: 0 };
  const speed = ((deflection - DEAD_ZONE) / (1 - DEAD_ZONE)) ** 2;
  return { knob, right: (dx / distance) * speed, forward: (-dy / distance) * speed };
};
