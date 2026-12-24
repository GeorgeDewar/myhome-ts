import type { MouseEvent, ReactNode } from "react";
import {
  doorGlassRectangle,
  doorGlazingBarRectangles,
  doorMidRailRectangle,
  glazingBarRectangles,
  type GlazingBarRectangle,
} from "../model/geom/glazingBars";
import { emptySpaceMarkers, itemRectangle, openingSize } from "../model/geom/openingArrangement";
import type { Opening, OpeningItem, SashSizeField } from "../model/Opening";
import { windowTypes } from "../model/windowTypes";
import { itemName } from "./openingFields";

/** An opening seen face-on, with its items to select and its spaces to add items in. */
export const FaceView = ({
  opening,
  selected,
  highlight,
  gap,
  showSelection = true,
  onItemClick,
  onSpaceClick,
}: {
  opening: Opening;
  selected: OpeningItem[];
  highlight: readonly string[];
  /** Whether to outline the selected items; those not outlined still have their parts highlighted. */
  showSelection?: boolean;
  gap?: { x: number; y: number; width: number; height: number };
  onItemClick: (item: OpeningItem, additive: boolean) => void;
  onSpaceClick: (point: { x: number; y: number }) => void;
}) => {
  const { width, height } = openingSize(opening);
  const rectangles = opening.contents.map((item) => itemRectangle(opening, item));
  const lining = {
    head: opening.liningThickness("head"),
    bottom: opening.liningThickness("bottom"),
    left: opening.liningThickness("left"),
    right: opening.liningThickness("right"),
  };
  const pad = Math.max(lining.head, lining.bottom, lining.left, lining.right) + Math.min(width, height) * 0.04;
  const arched = opening.shape === "halfCircleArch";
  const archHeight = Math.min(width / 2, height);
  const outline = arched
    ? `M 0 ${height} V ${archHeight} A ${width / 2} ${archHeight} 0 0 1 ${width} ${archHeight} V ${height} Z`
    : `M 0 0 H ${width} V ${height} H 0 Z`;
  // The lining's outer edge follows the opening's shape, so an arch's lining is curved too
  const outerLeft = -lining.left;
  const outerRight = width + lining.right;
  const liningOutline = arched
    ? `M ${outerLeft} ${height + lining.bottom} V ${archHeight} A ${(outerRight - outerLeft) / 2} ${archHeight + lining.head} 0 0 1 ${outerRight} ${archHeight} V ${height + lining.bottom} Z`
    : `M ${outerLeft} ${-lining.head} H ${outerRight} V ${height + lining.bottom} H ${outerLeft} Z`;
  const markers = arched ? [] : emptySpaceMarkers(width, height, rectangles);
  const badgeSize = Math.min(width, height) * 0.035;
  const colourFill = (id: string | undefined, fallback: string) => {
    const value = opening.colourValue(id);
    return value === undefined ? fallback : `#${value}`;
  };
  const lit = (ids: string[]) => ids.some((id) => highlight.includes(id));
  const point = (event: MouseEvent<SVGElement>) => {
    const svg = event.currentTarget.ownerSVGElement ?? (event.currentTarget as SVGSVGElement);
    const transform = svg.getScreenCTM?.();
    return transform ? new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse()) : undefined;
  };

  return (
    <svg
      className="face-view"
      viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${height + 2 * pad}`}
      role="group"
      aria-label="Opening outline"
      onClick={(event) => {
        const location = point(event);
        if (location) onSpaceClick({ x: location.x, y: location.y });
      }}
    >
      <path
        className={`face-lining${highlight.some((id) => id.startsWith("openingLining.")) ? " is-highlighted" : ""}`}
        fillRule="evenodd"
        d={`${liningOutline} ${outline}`}
      />
      <path className="face-outline" d={outline} />
      {opening.contents.map((item, index) => {
        const rectangle = rectangles[index];
        const isSelected = selected.includes(item);
        const parts: ReactNode[] = [];
        if (item.type === "Window") {
          const sashed = windowTypes[item.windowType].sashRequired;
          const size = (field: SashSizeField) => opening.sashDimension(item, field);
          const left = Math.min(rectangle.width, size("widthLeft"));
          const right = Math.max(left, rectangle.width - size("widthRight"));
          const top = Math.min(rectangle.height, size("widthTop"));
          const bottom = Math.max(top, rectangle.height - size("widthBottom"));
          const { x, y } = rectangle;
          const bars = glazingBarRectangles(opening, item, rectangle).map((bar) => ({
            ...bar,
            x: x + bar.x,
            y: y + bar.y,
          }));
          // The timber is drawn as one piece, with only the glass outlined, so no lines show where members meet
          if (sashed) {
            parts.push(
              <rect
                key="sash"
                className="face-body"
                fill={colourFill(opening.sashColour(item), "#e9e4d8")}
                {...rectangle}
              />,
            );
          }
          const barFill = colourFill(opening.glazingBarColour(item), "#e9e4d8");
          bars.forEach((bar, barIndex) =>
            parts.push(
              <rect
                key={`bar${barIndex}`}
                className="face-body"
                x={bar.x}
                y={bar.y}
                width={bar.width}
                height={bar.height}
                fill={barFill}
              />,
            ),
          );
          const glass = sashed ? { x: x + left, y: y + top, width: right - left, height: bottom - top } : rectangle;
          panes(glass, bars).forEach((pane, paneIndex) =>
            parts.push(<rect key={`pane${paneIndex}`} className="face-glass" {...pane} />),
          );
          // Members and bars are drawn over the top only to show which one a focused setting applies to
          const members: [string, number, number, number, number][] = sashed
            ? [
                ["sash.widthTop", x, y, rectangle.width, top],
                ["sash.widthBottom", x, y + bottom, rectangle.width, rectangle.height - bottom],
                ["sash.widthLeft", x, y + top, left, bottom - top],
                ["sash.widthRight", x + right, y + top, rectangle.width - right, bottom - top],
              ]
            : [];
          for (const bar of bars) members.push(["glazingBar.barWidth", bar.x, bar.y, bar.width, bar.height]);
          members.forEach(([id, mx, my, mw, mh], memberIndex) =>
            parts.push(
              <rect
                key={`member${memberIndex}`}
                className={`face-member${isSelected && lit([id]) ? " is-highlighted" : ""}`}
                x={mx}
                y={my}
                width={Math.max(mw, 0)}
                height={Math.max(mh, 0)}
                data-settings={id}
              />,
            ),
          );
        } else if (item.type === "Post") {
          parts.push(
            <rect
              key="post"
              className="face-timber"
              fill={colourFill(opening.postColour(item), "#e9e4d8")}
              {...rectangle}
            />,
          );
        } else {
          const handleOnLeft = item.type === "StandardDoor" && item.hingeSide === "right";
          const handleRadius = Math.min(rectangle.width * 0.04, 25);
          // A sliding door's leaves overlap in the middle, with the one nearer face A in front
          const leafWidth = item.type === "SlidingDoor" ? rectangle.width * 0.55 : rectangle.width;
          const leaves = item.type === "SlidingDoor" ? [0, rectangle.width - leafWidth] : [0];
          const glazed = opening.doorGlazed(item);
          leaves.forEach((offset, leafIndex) => {
            const leaf = { ...rectangle, x: rectangle.x + offset, width: leafWidth };
            parts.push(
              <rect
                key={`leaf${leafIndex}`}
                className="face-leaf"
                fill={colourFill(opening.doorColour(item, "A"), "#d9cbb4")}
                {...leaf}
              />,
            );
            if (!glazed) return;
            const glass = doorGlassRectangle(opening, item, leaf);
            const bars = doorGlazingBarRectangles(opening, item, leaf).map((bar) => ({
              ...bar,
              x: leaf.x + bar.x,
              y: leaf.y + bar.y,
            }));
            const barFill = colourFill(opening.doorGlazingBarColour(item, "A"), "#e9e4d8");
            bars.forEach((bar, barIndex) =>
              parts.push(
                <rect
                  key={`leaf${leafIndex}bar${barIndex}`}
                  className="face-body"
                  x={bar.x}
                  y={bar.y}
                  width={bar.width}
                  height={bar.height}
                  fill={barFill}
                />,
              ),
            );
            const glassArea = { ...glass, x: leaf.x + glass.x, y: leaf.y + glass.y };
            // The leaf shows through as the middle rail, where there is no glass
            const rail = doorMidRailRectangle(opening, item, leaf);
            const midRail = rail && { ...rail, x: leaf.x + rail.x, y: leaf.y + rail.y };
            panes(glassArea, midRail ? [...bars, { ...midRail, orientation: "horizontal" }] : bars).forEach(
              (pane, paneIndex) =>
                parts.push(<rect key={`leaf${leafIndex}pane${paneIndex}`} className="face-glass" {...pane} />),
            );
            // Stiles, rails and bars are drawn over the top only to show which one a focused setting applies to
            const members: [string, number, number, number, number][] = [
              ["door.glazing.widthTop", leaf.x, leaf.y, leaf.width, glass.y],
              [
                "door.glazing.widthBottom",
                leaf.x,
                glassArea.y + glass.height,
                leaf.width,
                leaf.height - glass.y - glass.height,
              ],
              ["door.glazing.widthLeft", leaf.x, glassArea.y, glass.x, glass.height],
              [
                "door.glazing.widthRight",
                glassArea.x + glass.width,
                glassArea.y,
                leaf.width - glass.x - glass.width,
                glass.height,
              ],
              ...(midRail ? [midRail] : []).map((bar): [string, number, number, number, number] => [
                "midRailHeight",
                bar.x,
                bar.y,
                bar.width,
                bar.height,
              ]),
              ...bars.map((bar): [string, number, number, number, number] => [
                "door.glazingBars.barWidth",
                bar.x,
                bar.y,
                bar.width,
                bar.height,
              ]),
            ];
            members.forEach(([id, mx, my, mw, mh], memberIndex) =>
              parts.push(
                <rect
                  key={`leaf${leafIndex}member${memberIndex}`}
                  className={`face-member${isSelected && lit(id === "midRailHeight" ? [id, "midRailWidth"] : [id]) ? " is-highlighted" : ""}`}
                  x={mx}
                  y={my}
                  width={Math.max(mw, 0)}
                  height={Math.max(mh, 0)}
                  data-settings={id}
                />,
              ),
            );
          });
          parts.push(
            <circle
              key="handle"
              className="face-handle"
              cx={rectangle.x + (handleOnLeft ? rectangle.width * 0.1 : rectangle.width * 0.9)}
              cy={rectangle.y + rectangle.height * 0.52}
              r={handleRadius}
            />,
          );
        }
        const radius = Math.max(Math.min(badgeSize, rectangle.width * 0.4, rectangle.height * 0.4), 1);
        const cx = rectangle.x + rectangle.width / 2;
        const cy = rectangle.y + Math.min(rectangle.height / 2, badgeSize * 2.2);
        return (
          <g
            key={index}
            className={`face-item${isSelected && showSelection ? " is-selected" : ""}`}
            role="button"
            tabIndex={0}
            aria-label={`${index + 1}. ${itemName(item)}`}
            aria-pressed={isSelected && showSelection}
            onClick={(event) => {
              event.stopPropagation();
              if (event.ctrlKey || event.metaKey || event.shiftKey) {
                onItemClick(item, true);
                return;
              }
              const location = point(event);
              // Repeated clicks cycle through overlapping items
              const hits = location
                ? opening.contents
                    .filter((_, i) => {
                      const r = rectangles[i];
                      return (
                        location.x >= r.x &&
                        location.x < r.x + r.width &&
                        location.y >= r.y &&
                        location.y < r.y + r.height
                      );
                    })
                    .reverse()
                : [];
              const active = selected.length === 1 ? hits.indexOf(selected[0]) : -1;
              onItemClick(hits[(active + 1) % hits.length] ?? item, false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onItemClick(item, event.ctrlKey || event.metaKey || event.shiftKey);
              }
            }}
          >
            {parts}
            <rect className="face-item-outline" {...rectangle} />
            <g className="face-badge">
              <circle cx={cx} cy={cy} r={radius} />
              <text x={cx} y={cy} fontSize={radius * 1.1} textAnchor="middle" dominantBaseline="central">
                {index + 1}
              </text>
            </g>
          </g>
        );
      })}
      {gap && <rect className="face-gap" {...gap} />}
      {markers.map((marker, index) => (
        <g
          key={index}
          className="face-marker"
          role="button"
          tabIndex={0}
          aria-label={`Add item in empty space ${index + 1}`}
          onClick={(event) => {
            event.stopPropagation();
            onSpaceClick(marker);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onSpaceClick(marker);
            }
          }}
        >
          <text x={marker.x} y={marker.y} textAnchor="middle" dominantBaseline="central" fontSize={marker.size}>
            +
          </text>
        </g>
      ))}
    </svg>
  );
};

/** The panes of glass left between the glazing bars, which divide the glass into a grid. */
const panes = (glass: { x: number; y: number; width: number; height: number }, bars: GlazingBarRectangle[]) => {
  const intervals = (start: number, length: number, cuts: [number, number][]) => {
    const result: [number, number][] = [];
    let from = start;
    for (const [cut, size] of [...cuts].sort((a, b) => a[0] - b[0])) {
      if (cut > from) result.push([from, cut - from]);
      from = Math.max(from, cut + size);
    }
    if (start + length > from) result.push([from, start + length - from]);
    return result;
  };
  const columns = intervals(
    glass.x,
    glass.width,
    bars.filter((bar) => bar.orientation === "vertical").map((bar) => [bar.x, bar.width]),
  );
  const rows = intervals(
    glass.y,
    glass.height,
    bars.filter((bar) => bar.orientation === "horizontal").map((bar) => [bar.y, bar.height]),
  );
  return rows.flatMap(([py, height]) => columns.map(([px, width]) => ({ x: px, y: py, width, height })));
};
