import type { LineAngle } from "../model/geom/lineAngles";

const COLOUR = "#000000";
// Sizes in screen pixels, but no more than a size on the plan, so that marks keep apart when zoomed out
const SQUARE_PIXELS = 12;
const ARC_PIXELS = 18;
const MAX_METRES = 0.25;

/** The corner that the faces of the two lines make inside an angle, in plan metres. */
export const insideCorner = ({ at, from, to, degrees }: LineAngle) => {
  const turn = (degrees * Math.PI) / 180;
  // Near 0 or 180° the faces of walls of different widths meet far away, if at all, so the wider is used for both
  const nearlyInLine = Math.sin(turn) < 0.35;
  const wider = Math.max(from.halfWidth, to.halfWidth);
  const [a, b] = nearlyInLine ? [wider, wider] : [from.halfWidth, to.halfWidth];
  if (nearlyInLine && degrees > 90) {
    const middle = Math.atan2(from.direction.y, from.direction.x) + turn / 2;
    const out = wider / Math.sin(turn / 2);
    return { x: at.x + Math.cos(middle) * out, y: at.y + Math.sin(middle) * out };
  }
  return {
    x: at.x + (from.direction.x * b + to.direction.x * a) / Math.sin(turn),
    y: at.y + (from.direction.y * b + to.direction.y * a) / Math.sin(turn),
  };
};

/** An angle to a tenth of a degree, without a tenth of zero. */
export const angleText = (degrees: number) => `${Number(degrees.toFixed(1))}°`;

/** Draws a square in each right angle, and an arc with its size in each other angle. */
export const drawAngles = (context: CanvasRenderingContext2D, angles: readonly LineAngle[], scale: number) => {
  context.save();
  context.strokeStyle = COLOUR;
  context.lineWidth = 1.5 / scale;
  for (const angle of angles) {
    const { from, to, right } = angle;
    const corner = insideCorner(angle);
    context.beginPath();
    if (right) {
      const size = Math.min(SQUARE_PIXELS / scale, MAX_METRES);
      const first = { x: corner.x + from.direction.x * size, y: corner.y + from.direction.y * size };
      const last = { x: corner.x + to.direction.x * size, y: corner.y + to.direction.y * size };
      context.moveTo(first.x, first.y);
      context.lineTo(first.x + to.direction.x * size, first.y + to.direction.y * size);
      context.lineTo(last.x, last.y);
    } else {
      const start = Math.atan2(from.direction.y, from.direction.x);
      const radius = Math.min(ARC_PIXELS / scale, MAX_METRES);
      context.arc(corner.x, corner.y, radius, start, start + (angle.degrees * Math.PI) / 180);
    }
    context.stroke();
  }
  // Over all the marks, in screen pixels, as text is drawn badly at a fraction of a unit high
  context.font = '600 11px "IBM Plex Sans", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineWidth = 3;
  context.strokeStyle = "#ffffff";
  context.fillStyle = COLOUR;
  for (const angle of angles) {
    if (angle.right) continue;
    const corner = insideCorner(angle);
    const text = angleText(angle.degrees);
    const middle = Math.atan2(angle.from.direction.y, angle.from.direction.x) + (angle.degrees * Math.PI) / 360;
    const clear = (Math.abs(Math.cos(middle)) * context.measureText(text).width) / 2 + Math.abs(Math.sin(middle)) * 6;
    const out = Math.min(ARC_PIXELS, MAX_METRES * scale) + 4 + clear;
    context.save();
    context.translate(corner.x, corner.y);
    context.scale(1 / scale, 1 / scale);
    context.strokeText(text, Math.cos(middle) * out, Math.sin(middle) * out);
    context.fillText(text, Math.cos(middle) * out, Math.sin(middle) * out);
    context.restore();
  }
  context.restore();
};
