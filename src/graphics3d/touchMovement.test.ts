import { expect, it } from "vitest";
import { joystickState } from "./touchMovement";

it("moves by the joystick's direction, slowly for small movements and no faster than full deflection", () => {
  expect(joystickState(2, 2, 50)).toMatchObject({ right: 0, forward: 0 });
  expect(joystickState(0, -50, 50).forward).toBeCloseTo(1);
  const beyond = joystickState(200, 0, 50);
  expect(beyond.knob).toEqual({ x: 50, y: 0 });
  expect(beyond.right).toBeCloseTo(1);
  expect(joystickState(25, 0, 50).right).toBeLessThan(0.25);
});
