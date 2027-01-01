import { resolveDefault } from "../model/defaults";
import { eavesTruss } from "../model/geom/roofFraming";
import { SOFFIT_THICKNESS_METRES } from "../model/geom/roofFinishes";
import { BUILT_IN_EAVES_OVERHANG_MM, BUILT_IN_ROOF_PITCH_DEGREES, type Roof, type RoofEdge } from "../model/Roof";
import { millimetres as mm } from "./roofHeights";

type Props = {
  /** The roof as pending edits would leave it. */
  roof: Roof;
  /** Ids of settings, or of the roof's own fields, whose parts and dimensions are highlighted. */
  highlight: readonly string[];
  /** Called with the id of a setting or field when its part or dimension is clicked. */
  onPick: (id: string) => void;
};

type Point = [number, number];
/** A height named beside the section, with a line to it. */
type Label = { height: number; name: string; ids?: string[]; wrong?: boolean };

// The drawing's size, in its own units, which are about a pixel each
const WIDTH = 488;
const DRAWING_LEFT = 94;
const DRAWING_RIGHT = 362;
const TALLEST = 360;
// How far in from the fascia is drawn, in millimetres, or this far past the wall if the overhang is too long for that
const REACH_MM = 700;
const PAST_WALL_MM = 60;
// Under the lowest height that matters, for the lip's label and the overhang
const BELOW = 44;
const LABEL_SPACING = 16;
const PLATE_MM = 45;
// Drawn at least this thick, so that they can be seen
const ROOFING_MM = 14;

/** Heights for labels, as near to their own as they can be without running into each other, from the top down. */
const spread = (wanted: readonly number[]) => {
  const at = [...wanted];
  for (let round = 0; round < 200; round++) {
    for (let index = 0; index + 1 < at.length; index++) {
      const short = LABEL_SPACING - (at[index + 1] - at[index]);
      if (short > 0) {
        at[index] -= short / 2;
        at[index + 1] += short / 2;
      }
    }
  }
  return at;
};

/**
 * A section through a roof's eaves, with the exterior on the left, showing how its heights follow from each other: the
 * roof, its framing, fascia and soffit, and the heights of the top of the wall, the ceiling and the floor above. It is at the
 * whole roof's pitch and overhang, unless every edge has its own. Parts are tagged with the settings they show.
 */
export const RoofSection = ({ roof, highlight, onPick }: Props) => {
  const { level } = roof;
  const scopes = roof.defaultsScopes();
  // The whole roof's pitch and overhang, unless every sloped edge has its own
  const sloped = roof.edges.filter(({ type }) => type === "sloped");
  const own = <T,>(of: (edge: RoofEdge) => T | undefined) =>
    sloped.length > 0 && sloped.every((edge) => of(edge) !== undefined) ? of(sloped[0]) : undefined;
  const pitch =
    own((edge) => edge.explicitPitch) ??
    roof.explicitPitch ??
    resolveDefault(scopes, "roof", "pitch") ??
    BUILT_IN_ROOF_PITCH_DEGREES;
  const overhang =
    (own((edge) => edge.explicitOverhang) ?? roof.explicitOverhang)?.toJson() ??
    resolveDefault(scopes, "roof", "eavesOverhang") ??
    BUILT_IN_EAVES_OVERHANG_MM;
  const slope = Math.tan((pitch * Math.PI) / 180);
  const eaves = roof.effectiveEavesHeight.toJson();
  const fascia = { depth: roof.fascia().depth.toJson(), thickness: roof.fascia().thickness.toJson() };
  const fasciaBottom = eaves - fascia.depth;
  const soffit = roof.soffitHeight && mm(roof.soffitHeight.metres);
  const lip = roof.eavesLip && mm(roof.eavesLip.metres);
  const lining = mm(SOFFIT_THICKNESS_METRES);
  const framing = roof.framing();
  const highest = roof.highestSoffit?.toJson();
  const wrong = roof.soffitProblems().length > 0 || roof.placedSoffitProblem !== undefined;
  const plates = mm(level.framingHeight.metres);
  const cladding = roof.claddingDepth().toJson();
  // A wall under a roof lower than its plates, as a lean-to's, is cut down to it, with nothing of the level above over it
  const halfWall = mm(sloped[0]?.wall.width.metres ?? 0.09) / 2;
  const roofAtWall = Math.round(eaves + (overhang + cladding + halfWall) * slope - mm(roof.undersideDepth().metres));
  const lowRoof = !framing && roofAtWall < plates;
  const wallTop = lowRoof ? roofAtWall : plates;
  const floorAbove = level.levelAbove !== undefined && !lowRoof;
  const floorTop = mm(level.height.metres);
  const ceiling = !lowRoof &&
    level.ceilingLining && {
      height: mm(level.drawnCeilingHeight.metres),
      thickness: level.ceilingLining.thickness.toJson(),
    };

  // Heights, from a little below the lowest that matters to a little above the highest
  const matter = [eaves, fasciaBottom, wallTop - PLATE_MM, ...(soffit === undefined ? [] : [soffit])];
  if (floorAbove) matter.push(floorTop);
  if (ceiling) matter.push(ceiling.height);
  const wallAt = { cladding: overhang, face: overhang + cladding, inside: overhang + cladding + halfWall * 2 };
  const scale = Math.min(
    1.1,
    (TALLEST - BELOW) / (Math.max(...matter) + 60 - Math.min(...matter)),
    (DRAWING_RIGHT - DRAWING_LEFT) / Math.max(REACH_MM, wallAt.inside + PAST_WALL_MM),
  );
  const furthest = (DRAWING_RIGHT - DRAWING_LEFT) / scale;
  const low = Math.min(...matter) - BELOW / scale;
  // As much of the roof as there is height for
  const high = Math.max(
    Math.max(...matter) + 60,
    Math.min(eaves + furthest * slope + ROOFING_MM + 10 / scale, low + TALLEST / scale),
  );
  const top = 26;
  const bottom = top + (high - low) * scale;
  const X = (along: number) => DRAWING_LEFT + along * scale;
  const Y = (height: number) => top + (high - height) * scale;
  const fasciaBack = X(fascia.thickness);
  const overhangEnd = X(wallAt.cladding);
  const plane = (along: number) => eaves + along * slope;

  const lit = (ids: readonly string[]) => ids.some((id) => highlight.includes(id));
  const part = (base: string, ids: readonly string[] = []) => ({
    className: `${base}${lit(ids) ? " is-highlighted" : ""}`,
    ...(ids.length === 0
      ? {}
      : { role: "button", tabIndex: -1, onClick: () => onPick(ids[0]), "data-settings": ids.join(" ") }),
  });
  const points = (shape: readonly Point[]) => shape.map(([along, height]) => `${X(along)},${Y(height)}`).join(" ");
  const box = (x1: number, x2: number, from: number, to: number) => ({
    x: x1,
    y: Y(to),
    width: Math.max(0, x2 - x1),
    height: Math.max(1, (to - from) * scale),
  });

  const FASCIA = ["roof.fascia.depth", "roof.fascia.thickness", "roof.fascia.colour"];
  const SOFFIT = ["roof.soffit.height", "roof.soffit.type", "roof.soffit.colour"];
  const LIP = ["roof.soffit.lip"];

  // The framing, as the 3D view has it, far enough in to run off the drawing
  const reach = furthest / 1000 + 6;
  const members = framing ? eavesTruss(roof, framing, slope, reach) : [];
  const purlins = framing?.purlins;
  const purlinShapes: Point[][] = [];
  if (purlins) {
    const cosine = 1 / Math.hypot(1, slope);
    const [width, depth] = [purlins.width.toJson() * cosine, purlins.depth.toJson() / cosine];
    const spacing = Math.max(purlins.centreSpacing.toJson() * cosine, width);
    for (let from = fascia.thickness; from < furthest && purlinShapes.length < 20; from += spacing) {
      purlinShapes.push([
        [from, plane(from)],
        [from + width, plane(from + width)],
        [from + width, plane(from + width) - depth],
        [from, plane(from) - depth],
      ]);
    }
  }

  const left: Label[] = [{ height: eaves, name: "eaves", ids: ["eavesHeight"] }];
  if (soffit !== undefined) left.push({ height: soffit, name: "soffit", ids: SOFFIT, wrong });
  left.push({ height: fasciaBottom, name: "fascia", ids: FASCIA });
  if (wrong && highest !== undefined && soffit! > highest) {
    left.push({ height: highest, name: "limit", wrong });
  }
  const right: Label[] = [
    ...(floorAbove ? [{ height: floorTop, name: "floor above" }] : []),
    { height: wallTop, name: "top of wall" },
    ...(ceiling ? [{ height: ceiling.height, name: "ceiling" }] : []),
  ];
  const labels = (items: Label[], side: "left" | "right") => {
    const sorted = items.toSorted((a, b) => b.height - a.height);
    const heights = spread(sorted.map(({ height }) => Y(height)));
    const [from, way] = side === "left" ? [DRAWING_LEFT - 2, -1] : [DRAWING_RIGHT + 2, 1];
    return sorted.map(({ height, name, ids, wrong: isWrong }, index) => {
      const value = <tspan className="roof-section-value">{height}</tspan>;
      return (
        <g key={name} {...part(`section-dimension${isWrong ? " is-wrong" : ""}`, ids)}>
          <path d={`M ${from} ${Y(height)} h ${way * 6} L ${from + way * 14} ${heights[index]}`} />
          <text x={from + way * 17} y={heights[index] + 4} textAnchor={side === "left" ? "end" : "start"}>
            {side === "left" ? (
              <>
                {name} {value}
              </>
            ) : (
              <>
                {value} {name}
              </>
            )}
          </text>
        </g>
      );
    });
  };
  const depthOf = (length: number) => String(Math.round(length * 10) / 10);
  const fasciaMiddle = Y(eaves - fascia.depth / 2);
  const underSoffit = Math.min(fasciaBottom, soffit ?? fasciaBottom, wrong ? (highest ?? Infinity) : Infinity);
  const overhangY = Math.min(Y(underSoffit) + 36, bottom - 4);
  // Above the roof, clear of the eaves' label and the headings
  const pitchY = Math.max(top + 12, Y(eaves) - 36);
  const pitchAlong = (high - (pitchY - top) / scale - eaves - ROOFING_MM) / slope;
  const pitchX = Math.min(X(pitchAlong) - 8, fasciaBack + 60);
  const chord = framing?.trusses.chordDepth.toJson() ?? 0;
  const clipId = "roof-section-clip";
  return (
    <svg
      className="opening-section roof-section"
      viewBox={`0 0 ${WIDTH} ${bottom + 10}`}
      role="group"
      aria-label="Section through the eaves"
    >
      <text className="section-side" x={DRAWING_LEFT} y={12}>
        Exterior
      </text>
      <text className="section-side" x={DRAWING_RIGHT} y={12} textAnchor="end">
        Interior
      </text>
      <g clipPath={`url(#${clipId})`}>
        <clipPath id={`${clipId}`}>
          <rect x={DRAWING_LEFT - 12} y={top} width={DRAWING_RIGHT - DRAWING_LEFT + 12} height={bottom - top} />
        </clipPath>
        <rect className="section-timber" {...box(X(wallAt.face), X(wallAt.inside), wallTop - PLATE_MM, wallTop)} />
        <rect className="roof-section-stud" {...box(X(wallAt.face), X(wallAt.inside), low - 10, wallTop - PLATE_MM)} />
        {cladding > 0 && !sloped[0]?.wall.glazed && (
          <rect
            className="section-lining"
            {...box(
              X(Math.max(wallAt.cladding, fascia.thickness)),
              X(wallAt.face),
              low - 10,
              Math.min(soffit ?? wallTop, wallTop),
            )}
          />
        )}
        {ceiling && (
          <rect
            className="section-lining"
            {...box(X(wallAt.inside), DRAWING_RIGHT + 10, ceiling.height, ceiling.height + ceiling.thickness)}
          />
        )}
        {members.map(({ kind, polygon }, index) => (
          <polygon
            key={index}
            points={points(polygon.map(([along, height]): Point => [along * 1000, height * 1000]))}
            {...part(
              "section-timber",
              kind === "web"
                ? ["roof.framing.trusses.webDepth", "roof.framing.colour"]
                : ["roof.framing.trusses.chordDepth", "roof.framing.type", "roof.framing.colour"],
            )}
          />
        ))}
        {purlinShapes.map((shape, index) => (
          <polygon
            key={index}
            points={points(shape)}
            {...part("section-timber", [
              "roof.framing.purlins.depth",
              "roof.framing.purlins.width",
              "roof.framing.purlins.centreSpacing",
              "roof.framing.purlins.type",
            ])}
          />
        ))}
        <polygon
          points={points([
            [-6 / scale, plane(-6 / scale)],
            [furthest, plane(furthest)],
            [furthest, plane(furthest) + ROOFING_MM],
            [-6 / scale, plane(-6 / scale) + ROOFING_MM],
          ])}
          {...part("roof-section-roofing", ["roof.roofing.type", "roof.colour"])}
        />
        {soffit !== undefined && (
          <rect
            {...box(fasciaBack, overhangEnd, soffit, soffit + lining)}
            {...part(`section-lining roof-section-soffit${wrong ? " is-wrong" : ""}`, SOFFIT)}
          />
        )}
      </g>
      {right.map(({ height, name }) => {
        // The floor above right across, to compare with the eaves, and the others only inside
        const from = name === "floor above" ? DRAWING_LEFT - 2 : Math.min(X(wallAt.inside) + 4, DRAWING_RIGHT);
        return (
          <line key={name} className="section-wall-face" x1={from} y1={Y(height)} x2={DRAWING_RIGHT} y2={Y(height)} />
        );
      })}
      <rect {...box(DRAWING_LEFT, fasciaBack, fasciaBottom, eaves)} {...part("section-lining", FASCIA)} />
      <text
        transform={`translate(${(DRAWING_LEFT + fasciaBack) / 2 + 4} ${fasciaMiddle}) rotate(-90)`}
        textAnchor="middle"
        {...part("roof-section-name", FASCIA)}
      >
        {fascia.depth * scale > 24 && depthOf(fascia.depth)}
      </text>
      {wrong && highest !== undefined && soffit! > highest && (
        <line
          className="roof-section-limit"
          x1={DRAWING_LEFT - 2}
          y1={Y(highest)}
          x2={X(wallAt.face)}
          y2={Y(highest)}
        />
      )}
      {framing && chord * scale >= 12 && (
        <text
          x={DRAWING_RIGHT - 4}
          y={Y(plates + chord / 2) + 4}
          textAnchor="end"
          {...part("roof-section-name", ["roof.framing.trusses.chordDepth"])}
        >
          bottom chord
        </text>
      )}
      <text x={pitchX} y={pitchY} textAnchor="end" {...part("roof-section-name", ["pitch"])}>
        {depthOf(pitch)}°
      </text>
      {soffit !== undefined && lip !== undefined && lip !== 0 && (
        <g {...part("section-dimension", LIP)}>
          <path d={`M ${fasciaBack + 8} ${Y(soffit)} V ${Y(fasciaBottom)} m -3 0 h 6 m -3 0`} />
          <text x={fasciaBack + 14} y={Math.max(Y((soffit + fasciaBottom) / 2) + 5, Y(soffit - lining) + 11)}>
            lip {depthOf(lip)}
          </text>
        </g>
      )}
      {overhang > 0 && (
        <g {...part("section-dimension", ["overhang"])}>
          <line className="section-hit" x1={DRAWING_LEFT} y1={overhangY} x2={overhangEnd} y2={overhangY} />
          <line x1={DRAWING_LEFT} y1={overhangY} x2={overhangEnd} y2={overhangY} />
          <path d={`M ${DRAWING_LEFT} ${overhangY - 4} v 8 M ${overhangEnd} ${overhangY - 4} v 8`} />
          <text x={(DRAWING_LEFT + overhangEnd) / 2} y={overhangY - 5} textAnchor="middle">
            overhang {depthOf(overhang)}
          </text>
        </g>
      )}
      {labels(left, "left")}
      {labels(right, "right")}
    </svg>
  );
};
