import type { ReactNode } from "react";
import { glazingBarProfile, sashMemberProfile } from "../model/geom/glazingBars";
import { GLASS_THICKNESS_MM, type Opening } from "../model/Opening";
import { hasGlazingBars, type WindowShape } from "../model/openingSettings";
import { windowTypes } from "../model/windowTypes";

/** The window drawn in the section, with its settings once pending edits are applied. */
export type SectionWindow = { shape: WindowShape; value: (id: string) => number | undefined };

type Props = {
  opening: Opening;
  window?: SectionWindow;
  /** Setting ids whose parts and dimensions are highlighted. */
  highlight: readonly string[];
  /** Called with a setting id when its part or dimension is clicked. */
  onPick: (id: string) => void;
  /** Whether the lining's parts and dimensions can be picked, where its settings can be edited. */
  pickLining?: boolean;
  /**
   * A post to draw standing on the lining, in millimetres. Beside a window it is drawn in outline, as it lies beyond
   * the cut through the window.
   */
  post?: { depth: number; setback: number };
};

// The defaults fields shown by the bottom lining's parts and dimensions
const liningIds = (property: string) => [`openingLining.bottom.${property}`, `openingLining.${property}`];

const GAP = 60; // The least space between the top of the bottom rail and a glazing bar, in millimetres

/**
 * A section through the bottom of the opening, to scale in millimetres, with the exterior on the left: the bottom
 * lining and, for a window, its bottom sash rail, glass and a glazing bar. Dimensions are labelled with their values
 * and are tagged with the settings they show.
 */
export const OpeningSection = ({ opening, window, highlight, onPick, pickLining = false, post }: Props) => {
  const exteriorFace = opening.windowExteriorFace();
  const interiorFace = exteriorFace === "A" ? "B" : "A";
  const wallWidth = opening.wall?.width.toJson() ?? 100;
  const liningThickness = opening.liningThickness("bottom");
  const exteriorProjection = opening.liningProjection("bottom", exteriorFace);
  const interiorProjection = opening.liningProjection("bottom", interiorFace);

  const value = (id: string) => window?.value(id) ?? 0;
  const sashed = window !== undefined && windowTypes[window.shape.windowType].sashRequired;
  const bars = window !== undefined && hasGlazingBars(window.shape);
  const depth = sashed ? Math.max(value("sash.depth"), 0.1) : 0;
  const setback = sashed ? Math.max(0, Math.min(value("sash.setback"), wallWidth - depth)) : 0;
  const sashFront = depth < wallWidth ? setback : (wallWidth - depth) / 2;
  const sashBack = sashFront + depth;
  const centre = sashed ? (sashFront + sashBack) / 2 : wallWidth / 2;
  const rail = sashed ? Math.max(value("sash.widthBottom"), 0.1) : 0;
  const glass = sashed ? Math.min(GLASS_THICKNESS_MM, depth) : GLASS_THICKNESS_MM;
  const inset = sashed ? window?.value("sash.glassInset") : undefined;
  // Distance of the glass's interior surface from the interior face of the sash, or the wall if there's no sash
  const glassBack = inset === undefined ? centre + glass / 2 : sashBack - Math.min(Math.max(inset, 0), depth - glass);
  const barWidth = bars ? Math.max(value("glazingBar.barWidth"), 0.1) : 0;
  const barDepth = bars ? Math.max(value("glazingBar.barDepth"), 0.1) : 0;
  const left = -exteriorProjection - 60;
  const right = wallWidth + interiorProjection + 70;
  const scale = (right - left) / 300;
  const t = 4 * scale; // Tick and spacing size in drawing units
  // Between the rail and the bar, there is room for the dimensions of the rail's bevels, the glass and the bar's bevels
  const gap = Math.max(GAP, bars ? 19 * t : 14 * t);
  const barCentre = rail + gap + barWidth / 2;
  // Above them, for the bar's depth, with the sash's above it
  const top =
    window === undefined
      ? post
        ? 150
        : 70
      : bars
        ? barCentre + barWidth / 2 + Math.max(40, sashed ? 14 * t : 0)
        : rail + gap + 20;
  const Y = (y: number) => top - y;
  const lit = (ids: string[]) => ids.some((id) => highlight.includes(id));
  const classes = (base: string, ids: string[]) => `${base}${lit(ids) ? " is-highlighted" : ""}`;
  const pickable = (ids: string[]) =>
    ids.length === 0 || (!pickLining && ids[0].startsWith("openingLining."))
      ? {}
      : { role: "button", tabIndex: -1, onClick: () => onPick(ids[0]), "data-settings": ids.join(" ") };

  // A horizontal dimension between x1 and x2 at height y, with ticks at its ends and optional extension lines
  const across = (
    key: string,
    x1: number,
    x2: number,
    y: number,
    label: string,
    ids: string[],
    { below = false, from = [] as [number, number][] } = {},
  ): ReactNode => (
    <g key={key} className={classes("section-dimension", ids)} {...pickable(ids)}>
      {from.map(([x, fromY], index) => (
        <line key={index} className="section-extension" x1={x} y1={Y(fromY)} x2={x} y2={Y(y)} />
      ))}
      <line className="section-hit" x1={x1} y1={Y(y)} x2={x2} y2={Y(y)} />
      <line x1={x1} y1={Y(y)} x2={x2} y2={Y(y)} />
      <path d={`M ${x1} ${Y(y) - t} v ${2 * t} M ${x2} ${Y(y) - t} v ${2 * t}`} />
      <text x={(x1 + x2) / 2} y={below ? Y(y) + 3.4 * t : Y(y) - 1.4 * t} textAnchor="middle">
        {label}
      </text>
    </g>
  );
  // A vertical dimension between y1 and y2 at x, labelled to the given side
  const upright = (
    key: string,
    x: number,
    y1: number,
    y2: number,
    label: string,
    ids: string[],
    { side = 1, from = [] as [number, number][] } = {},
  ): ReactNode => (
    <g key={key} className={classes("section-dimension", ids)} {...pickable(ids)}>
      {from.map(([fromX, y], index) => (
        <line key={index} className="section-extension" x1={fromX} y1={Y(y)} x2={x} y2={Y(y)} />
      ))}
      <line className="section-hit" x1={x} y1={Y(y1)} x2={x} y2={Y(y2)} />
      <line x1={x} y1={Y(y1)} x2={x} y2={Y(y2)} />
      <path d={`M ${x - t} ${Y(y1)} h ${2 * t} M ${x - t} ${Y(y2)} h ${2 * t}`} />
      <text x={x + side * 1.5 * t} y={(Y(y1) + Y(y2)) / 2 + t} textAnchor={side > 0 ? "start" : "end"}>
        {label}
      </text>
    </g>
  );
  const points = (profile: [number, number][], offsetY: number) =>
    profile.map(([acrossValue, depthValue]) => `${centre - depthValue},${Y(offsetY + acrossValue)}`).join(" ");
  const round = (number: number) => String(Math.round(number * 10) / 10);

  const parts: ReactNode[] = [];
  const dimensions: ReactNode[] = [];
  dimensions.push(
    upright(
      "lining",
      wallWidth + interiorProjection + 4 * t,
      -liningThickness,
      0,
      `lining ${round(liningThickness)}`,
      liningIds("thickness"),
      {
        from: [
          [wallWidth + interiorProjection, -liningThickness],
          [wallWidth + interiorProjection, 0],
        ],
      },
    ),
    across("wall", 0, wallWidth, -liningThickness - 6 * t, `wall ${round(wallWidth)}`, [], { below: true }),
  );
  if (exteriorProjection > 0) {
    dimensions.push(
      across(
        "exteriorProjection",
        -exteriorProjection,
        0,
        -liningThickness - 2 * t,
        round(exteriorProjection),
        liningIds("exteriorProjection"),
        { below: true },
      ),
    );
  }
  if (interiorProjection > 0) {
    dimensions.push(
      across(
        "interiorProjection",
        wallWidth,
        wallWidth + interiorProjection,
        -liningThickness - 2 * t,
        round(interiorProjection),
        liningIds("interiorProjection"),
        { below: true },
      ),
    );
  }
  if (window !== undefined) {
    parts.push(
      <rect
        key="glass"
        className={classes("section-glass", ["sash.glassInset"])}
        x={glassBack - glass}
        y={Y(top - 8)}
        width={glass}
        height={top - 8 - rail}
        {...pickable(sashed ? ["sash.glassInset"] : [])}
      />,
    );
  }
  if (sashed) {
    const bevel = (face: "exterior" | "interior") => ({
      width: value(`sashBevel.${face}BevelWidth`),
      depth: value(`sashBevel.${face}BevelDepth`),
    });
    const exterior = bevel("exterior");
    const interior = bevel("interior");
    parts.push(
      <polygon
        key="rail"
        className={classes("section-timber", ["sash.widthBottom", "sash.depth"])}
        points={points(sashMemberProfile(rail, depth, interior, exterior), rail / 2)}
        {...pickable(["sash.widthBottom"])}
      />,
    );
    dimensions.push(
      setback > 0 ? (
        across("setback", 0, sashFront, rail + gap * 0.3, round(setback), ["sash.setback"], {
          from: [[sashFront, rail]],
        })
      ) : (
        <g key="setback" className={classes("section-dimension", ["sash.setback"])} {...pickable(["sash.setback"])}>
          <text x={sashFront - t} y={Y(rail + gap * 0.3)} textAnchor="end">
            flush
          </text>
        </g>
      ),
      across("depth", sashFront, sashBack, top - 5 * t, `sash depth ${round(depth)}`, ["sash.depth"], {
        from: [
          [sashFront, rail],
          [sashBack, rail],
        ],
      }),
      upright("rail", sashBack + 13 * t, 0, rail, `rail ${round(rail)}`, ["sash.widthBottom"], {
        from: [[sashBack, rail]],
      }),
    );
    if (inset !== undefined) {
      dimensions.push(
        across("inset", glassBack, sashBack, rail + 8 * t, `glass ${round(sashBack - glassBack)}`, ["sash.glassInset"]),
      );
    }
    if (exterior.width > 0 && exterior.depth > 0) {
      dimensions.push(
        across("exteriorBevelDepth", sashFront, sashFront + exterior.depth, rail + 3 * t, round(exterior.depth), [
          "sashBevel.exteriorBevelDepth",
        ]),
        upright(
          "exteriorBevelWidth",
          sashFront - 4 * t,
          rail - exterior.width,
          rail,
          round(exterior.width),
          ["sashBevel.exteriorBevelWidth"],
          { side: -1, from: [[sashFront, rail - exterior.width]] },
        ),
      );
    }
    if (interior.width > 0 && interior.depth > 0) {
      dimensions.push(
        across("interiorBevelDepth", sashBack - interior.depth, sashBack, rail + 3 * t, round(interior.depth), [
          "sashBevel.interiorBevelDepth",
        ]),
        upright(
          "interiorBevelWidth",
          sashBack + 4 * t,
          rail - interior.width,
          rail,
          round(interior.width),
          ["sashBevel.interiorBevelWidth"],
          { from: [[sashBack, rail - interior.width]] },
        ),
      );
    }
  }
  if (bars) {
    const bevel = (face: "exterior" | "interior") => ({
      width: value(`glazingBar.${face}BevelWidth`),
      depth: value(`glazingBar.${face}BevelDepth`),
    });
    const exterior = bevel("exterior");
    const interior = bevel("interior");
    const barFront = centre - barDepth / 2;
    parts.push(
      <polygon
        key="bar"
        className={classes("section-timber", ["glazingBar.barWidth", "glazingBar.barDepth"])}
        points={points(glazingBarProfile(barWidth, barDepth, interior, exterior), barCentre)}
        {...pickable(["glazingBar.barWidth"])}
      />,
    );
    dimensions.push(
      upright(
        "barWidth",
        barFront - 4 * t,
        barCentre - barWidth / 2,
        barCentre + barWidth / 2,
        `bar ${round(barWidth)}`,
        ["glazingBar.barWidth"],
        {
          side: -1,
          from: [
            [barFront, barCentre - barWidth / 2],
            [barFront, barCentre + barWidth / 2],
          ],
        },
      ),
      across(
        "barDepth",
        barFront,
        barFront + barDepth,
        barCentre + barWidth / 2 + 4 * t,
        `bar depth ${round(barDepth)}`,
        ["glazingBar.barDepth"],
      ),
    );
    if (exterior.width > 0 && exterior.depth > 0) {
      dimensions.push(
        across(
          "barExteriorBevel",
          barFront,
          barFront + exterior.depth,
          barCentre - barWidth / 2 - 2 * t,
          round(exterior.depth),
          ["glazingBar.exteriorBevelDepth", "glazingBar.exteriorBevelWidth"],
          { below: true },
        ),
      );
    }
    if (interior.width > 0 && interior.depth > 0) {
      dimensions.push(
        across(
          "barInteriorBevel",
          barFront + barDepth - interior.depth,
          barFront + barDepth,
          barCentre - barWidth / 2 - 2 * t,
          round(interior.depth),
          ["glazingBar.interiorBevelDepth", "glazingBar.interiorBevelWidth"],
          { below: true },
        ),
      );
    }
  }

  // The post, kept within the wall, with its dimensions below the wall's
  const postDepth = post ? Math.min(Math.max(post.depth, 0.1), wallWidth) : 0;
  const postFront = post ? Math.max(0, Math.min(post.setback, wallWidth - postDepth)) : 0;
  if (post) {
    const y = -liningThickness - 11 * t;
    dimensions.push(
      across("postDepth", postFront, postFront + postDepth, y, `post ${round(postDepth)}`, ["post.depth"], {
        below: true,
        from: [
          [postFront, 0],
          [postFront + postDepth, 0],
        ],
      }),
    );
    if (postFront > 0) {
      dimensions.push(across("postSetback", 0, postFront, y, round(postFront), ["post.setback"], { below: true }));
    }
  }

  const bottom = -liningThickness - (post ? 17 : 12) * t;
  return (
    <svg
      className="opening-section"
      viewBox={`${left} ${-8 * t} ${right - left} ${Y(bottom) + 8 * t}`}
      style={{ fontSize: 11 * scale }}
      role="group"
      aria-label="Section through the bottom of the opening"
    >
      <text className="section-side" x={left + t} y={-3 * t}>
        Exterior
      </text>
      <text className="section-side" x={right - t} y={-3 * t} textAnchor="end">
        Interior
      </text>
      <line className="section-wall-face" x1={0} y1={-6 * t} x2={0} y2={Y(-liningThickness) + 2 * t} />
      <line className="section-wall-face" x1={wallWidth} y1={-6 * t} x2={wallWidth} y2={Y(-liningThickness) + 2 * t} />
      <rect
        className={classes("section-lining", [...liningIds("thickness"), ...liningIds("colour")])}
        {...pickable(liningIds("thickness"))}
        x={-exteriorProjection}
        y={Y(0)}
        width={wallWidth + exteriorProjection + interiorProjection}
        height={liningThickness}
      />
      {post && (
        <rect
          className={classes(window ? "section-post is-beyond" : "section-timber section-post", [
            "post.depth",
            "post.setback",
            "post.colour",
          ])}
          {...pickable(["post.depth"])}
          x={postFront}
          y={Y(top - 10)}
          width={postDepth}
          height={top - 10}
        />
      )}
      {parts}
      {dimensions}
    </svg>
  );
};
