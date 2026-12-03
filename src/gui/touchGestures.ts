/** Touch gestures shared by the 2D and 3D views, from pointer events. */

type Point = { x: number; y: number };
type TouchPointer = Pick<PointerEvent, "pointerId" | "clientX" | "clientY" | "timeStamp">;

/** How far a finger moves, in pixels, before a press becomes a drag. */
export const TOUCH_SLOP = 10;
const LONG_PRESS_MS = 500;
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_DISTANCE = 30;

const clientPoint = (event: TouchPointer): Point => ({ x: event.clientX, y: event.clientY });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export type TouchChange = {
  /** The middle of the fingers, in client coordinates. */
  centre: Point;
  /** How far the middle moved. */
  dx: number;
  dy: number;
  /** How many times further apart the first two fingers are; 1 for a single finger. */
  factor: number;
};

/** Follows the fingers on an element, giving the pan and zoom of each movement. */
export class TouchTracker {
  private readonly touches = new Map<number, Point>();

  get count() {
    return this.touches.size;
  }

  /** The distance between the first two fingers. */
  get spread() {
    const [first, second] = [...this.touches.values()];
    return first && second ? distance(first, second) : undefined;
  }

  down(event: TouchPointer) {
    this.touches.set(event.pointerId, clientPoint(event));
  }

  move(event: TouchPointer): TouchChange | undefined {
    if (!this.touches.has(event.pointerId)) return undefined;
    const before = this.centre();
    const spreadBefore = this.spread;
    this.touches.set(event.pointerId, clientPoint(event));
    const centre = this.centre();
    const spread = this.spread;
    return {
      centre,
      dx: centre.x - before.x,
      dy: centre.y - before.y,
      factor: spread && spreadBefore ? spread / spreadBefore : 1,
    };
  }

  up(event: Pick<TouchPointer, "pointerId">) {
    this.touches.delete(event.pointerId);
  }

  private centre(): Point {
    const points = [...this.touches.values()].slice(0, 2);
    return {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    };
  }
}

/** Recognises taps, double taps and long presses. Browsers differ in whether and when they report the last two. */
export class PressTracker {
  private press: { pointerId: number; start: Point; timer: number; held: boolean; consumed: boolean } | undefined;
  /**
   * Whether the last press ended as a long press or double tap. Its touchend should then be prevented, or the browser
   * would click whatever is now under the finger, such as a menu or dialog that the gesture opened.
   */
  handled = false;
  private lastTap: { point: Point; time: number } | undefined;

  /**
   * Starts a press. `onLongPress` returns whether it did anything, in which case the rest of the press is ignored.
   * Returns whether this could be the second press of a double tap.
   */
  down(event: TouchPointer, onLongPress: () => boolean): boolean {
    this.cancel();
    this.handled = false;
    const press = {
      pointerId: event.pointerId,
      start: clientPoint(event),
      held: false,
      consumed: false,
      timer: window.setTimeout(() => {
        press.held = true;
        press.consumed = onLongPress();
      }, LONG_PRESS_MS),
    };
    this.press = press;
    return this.followsTap(press.start, event.timeStamp);
  }

  move(event: TouchPointer) {
    if (
      this.press?.pointerId === event.pointerId &&
      !this.press.consumed &&
      distance(this.press.start, clientPoint(event)) > TOUCH_SLOP
    ) {
      this.cancel();
    }
  }

  /** Whether a finger is down that hasn't moved far enough to drag. */
  get pressing() {
    return !!this.press;
  }

  /** Whether a long press has been acted on and the finger hasn't been lifted since. */
  get consumed() {
    return !!this.press?.consumed;
  }

  up(event: TouchPointer): "tap" | "doubleTap" | "longPress" | undefined {
    const press = this.press;
    if (press?.pointerId !== event.pointerId) return undefined;
    this.move(event);
    const moved = !this.press;
    this.cancel();
    if (press.consumed) {
      this.handled = true;
      return "longPress";
    }
    if (moved || press.held) return undefined;
    const point = clientPoint(event);
    const double = this.followsTap(point, event.timeStamp);
    this.lastTap = double ? undefined : { point, time: event.timeStamp };
    this.handled = double;
    return double ? "doubleTap" : "tap";
  }

  cancel() {
    if (this.press) window.clearTimeout(this.press.timer);
    this.press = undefined;
  }

  // Events' own times are compared, as they can be handled late while the view is busy drawing
  private followsTap(point: Point, time: number) {
    return (
      !!this.lastTap &&
      time - this.lastTap.time <= DOUBLE_TAP_MS &&
      distance(this.lastTap.point, point) <= DOUBLE_TAP_DISTANCE
    );
  }
}
