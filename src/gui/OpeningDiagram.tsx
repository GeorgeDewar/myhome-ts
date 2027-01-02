import { useId } from "react";
import type { Opening } from "../model/Opening";

/** What a diagram of an opening points out. */
export type DiagramPart = "width" | "distance" | "height" | "aboveFloor";

const WIDTH = 184;
const OPENING = 74;
const TOP = 6;
const FLOOR = 116;

const Dimension = ({ from, to, active }: { from: [number, number]; to: [number, number]; active: boolean }) => {
  const level = from[1] === to[1];
  // An arrowhead at each end, pointing outwards
  const head = ([x, y]: [number, number], [otherX, otherY]: [number, number]) => {
    const back = 5 * Math.sign(level ? otherX - x : otherY - y);
    return level
      ? `M${x + back} ${y - 4}L${x} ${y}L${x + back} ${y + 4}`
      : `M${x - 4} ${y + back}L${x} ${y}L${x + 4} ${y + back}`;
  };
  return (
    <path
      className={`opening-diagram-dimension${active ? " is-active" : ""}`}
      d={`M${from.join(" ")}L${to.join(" ")}${head(from, to)}${head(to, from)}`}
    />
  );
};

/**
 * An opening seen from in front, not to scale, showing what is measured of it. Its width and height are
 * drawn inside it, as that is where they are measured.
 */
export const OpeningDiagram = ({
  opening,
  beside,
  raised,
  active,
}: {
  opening: Opening;
  /** The side with what its distance is measured from, as seen from in front. */
  beside?: "left" | "right";
  /** Whether its bottom is above the floor. */
  raised: boolean;
  active?: DiagramPart;
}) => {
  const types = new Set(opening.contents.map(({ type }) => type));
  const isWindow = types.has("Window") && !types.has("StandardDoor") && !types.has("SlidingDoor");
  const bottom = !raised ? FLOOR : isWindow ? 78 : 102;
  const isRight = beside === "right";
  const left = isRight ? 42 : WIDTH - 42 - OPENING;
  const right = left + OPENING;
  const middle = (left + right) / 2;
  const radius = OPENING / 2;
  const top =
    opening.shape === "halfCircleArch"
      ? `V${TOP + radius}A${radius} ${radius} 0 0 1 ${right} ${TOP + radius}`
      : `V${TOP}H${right}`;
  const outline = `M${left} ${bottom}${top}V${bottom}Z`;
  const clipId = useId();
  const [besideX, sideX] = isRight ? [WIDTH - 6, right] : [6, left];
  const besideY = (TOP + bottom) / 2 + 5;
  const widthY = TOP + (bottom - TOP) * 0.77;
  return (
    <svg className="opening-diagram" viewBox={`0 0 ${WIDTH} ${FLOOR + 6}`} aria-hidden="true">
      <path className="opening-diagram-wall" d={`${beside ? `M${besideX} 4V${FLOOR}` : ""}M6 ${FLOOR}H${WIDTH - 6}`} />
      <clipPath id={clipId}>
        <path d={outline} />
      </clipPath>
      <path className="opening-diagram-opening" d={outline} />
      <g clipPath={`url(#${clipId})`}>
        {types.has("StandardDoor") && !types.has("SlidingDoor") && (
          <>
            <rect
              className="opening-diagram-door"
              x={left + 4}
              y={TOP + 4}
              width={OPENING - 8}
              height={bottom - TOP - 4}
            />
            <circle className="opening-diagram-door" cx={left + 10} cy={(TOP + bottom) / 2 + 4} r={2} />
          </>
        )}
        {(types.has("SlidingDoor") || isWindow) &&
          [left + 4, middle + 1].map((at) => (
            <rect
              key={at}
              className="opening-diagram-glass"
              x={at}
              y={TOP + 4}
              width={radius - 5}
              height={bottom - TOP - 8}
            />
          ))}
      </g>
      <Dimension from={[left, widthY]} to={[right, widthY]} active={active === "width"} />
      {beside && <Dimension from={[besideX, besideY]} to={[sideX, besideY]} active={active === "distance"} />}
      <Dimension from={[middle, TOP]} to={[middle, bottom]} active={active === "height"} />
      {raised && <Dimension from={[middle, bottom]} to={[middle, FLOOR]} active={active === "aboveFloor"} />}
    </svg>
  );
};
