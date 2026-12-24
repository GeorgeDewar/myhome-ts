import { useMemo, useState } from "react";
import { cellOpening, FramePart, frameCells, type FrameRectangle } from "../model/glazedFrame";
import { glazedWallLayout } from "../model/geom/glazedWalls";
import type { DoorGlazingType, JsonDoorGlazing, JsonFrameItem, JsonFramePart, JsonLites } from "../model/json/Document";
import { SlidingDoor, type DoorFrameField, type Opening } from "../model/Opening";
import type { Wall } from "../model/Wall";
import {
  addPartAfter,
  changeDoorGlazing,
  changeItem,
  changeLites,
  fillingNames,
  fillingOf,
  fillPart,
  frameProblems,
  joinPart,
  parentPath,
  partAt,
  partName,
  removePart,
  sizePart,
  splitPart,
  type FillingKind,
} from "./frameDraft";
import { FieldGroup } from "./SettingRows";
import "./FrameSection.css";

/**
 * What a glazed wall's frame holds (docs/glazed-walls.md), in the wall's properties window: its parts, split into rows
 * and columns, their sizes, and the glass, window or door in each. The diagram shows the wall from the side where its
 * start is on the left, as the opening editor's does, under the head that the roofs give it. Changes go to the
 * window's draft, and are saved with its other fields.
 */
export const FrameSection = ({
  wall,
  member,
  frame,
  onChange,
}: {
  wall: Wall;
  /** The frame's member width, in metres, as the window's draft has it. */
  member: number;
  frame: JsonFramePart;
  onChange: (frame: JsonFramePart) => void;
}) => {
  const [selected, setSelected] = useState("");
  const layout = useMemo(() => glazedWallLayout(wall), [wall]);
  const inside: FrameRectangle = {
    left: layout.from + member,
    right: layout.to - member,
    bottom: member,
    top: layout.top.highest - member,
  };
  const cells = frameCells(FramePart.fromJson(frame), inside, member);
  const problems = frameProblems(
    frame,
    (inside.right - inside.left) * 1000,
    (inside.top - inside.bottom) * 1000,
    member * 1000,
  );
  // A selected part that has gone, after an undo of the window's draft, selects the whole frame
  const part = partAt(frame, selected) ?? frame;
  const shownSelected = partAt(frame, selected) ? selected : "";
  const change = (next: JsonFramePart, select = shownSelected) => {
    onChange(next);
    setSelected(select);
  };

  // The selected part's rectangle, around the cells it is made of
  const inSelected = cells.filter(
    (cell) => shownSelected === "" || cell.path === shownSelected || cell.path.startsWith(`${shownSelected}.`),
  );
  const selectedCell = cells.find((cell) => cell.path === shownSelected);
  const selectedRectangle = inSelected.length
    ? {
        left: Math.min(...inSelected.map((cell) => cell.left)),
        right: Math.max(...inSelected.map((cell) => cell.right)),
        bottom: Math.min(...inSelected.map((cell) => cell.bottom)),
        top: Math.max(...inSelected.map((cell) => cell.top)),
      }
    : undefined;

  // Millimetres, with up as up
  const mm = (metres: number) => Math.round(metres * 1000);
  const pad = 60;
  const width = mm(layout.to - layout.from);
  const height = mm(layout.top.highest);
  const x = (along: number) => mm(along - layout.from);
  const y = (up: number) => height - mm(up);
  const outline = [[layout.from, 0], ...layout.top.points, [layout.to, 0]] as [number, number][];
  const outlinePoints = outline.map(([along, up]) => `${x(along)},${y(up)}`).join(" ");
  const ancestors =
    shownSelected === "" ? [] : ["", ...shownSelected.split(".").map((_, i, all) => all.slice(0, i + 1).join("."))];

  return (
    <section className="frame-section" aria-label="What the frame holds">
      <FieldGroup title="Frame" source="Start of the wall on the left. Click a part to select it."></FieldGroup>
      <svg
        className="frame-section-diagram"
        viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${height + 2 * pad}`}
        role="group"
        aria-label="Frame"
      >
        <defs>
          <clipPath id="frame-section-outline">
            <polygon points={outlinePoints} />
          </clipPath>
        </defs>
        <polygon className="frame-section-members" points={outlinePoints} />
        <g clipPath="url(#frame-section-outline)">
          {cells.map((cell) => {
            const filling = fillingOf(cell.part.toJson());
            const left = x(cell.left);
            const right = x(cell.right);
            const top = y(cell.top);
            const bottom = y(cell.bottom);
            const middle = (left + right) / 2;
            const label = filling === "glass" ? "" : fillingNames[filling];
            return (
              <g
                key={cell.path}
                className="frame-section-cell"
                role="button"
                aria-label={`${partName(frame, cell.path)}: ${fillingNames[filling]}`}
                onClick={() => setSelected(cell.path)}
              >
                <rect x={left} y={top} width={Math.max(0, right - left)} height={Math.max(0, bottom - top)} />
                {/* An awning window's sash is hinged at the top */}
                {filling === "awning" && (
                  <polyline
                    className="frame-section-swing"
                    points={`${left},${bottom} ${middle},${top} ${right},${bottom}`}
                  />
                )}
                {label && (
                  <text x={middle} y={(top + bottom) / 2} textAnchor="middle" dominantBaseline="middle">
                    {label}
                  </text>
                )}
              </g>
            );
          })}
        </g>
        <polygon className="frame-section-outline" points={outlinePoints} />
        {selectedRectangle && (
          <rect
            className="frame-section-selected"
            x={x(selectedRectangle.left)}
            y={y(selectedRectangle.top)}
            width={Math.max(0, x(selectedRectangle.right) - x(selectedRectangle.left))}
            height={Math.max(0, y(selectedRectangle.bottom) - y(selectedRectangle.top))}
          />
        )}
      </svg>
      {ancestors.length > 0 && (
        <nav className="frame-section-path" aria-label="Parts holding the selected part">
          {ancestors.slice(0, -1).map((path) => (
            <button key={path} type="button" onClick={() => setSelected(path)}>
              {partName(frame, path)}
            </button>
          ))}
        </nav>
      )}
      <h3>{partName(frame, shownSelected)}</h3>
      <PartFields
        key={shownSelected}
        frame={frame}
        path={shownSelected}
        part={part}
        rectangle={selectedRectangle}
        opening={selectedCell && cellOpening(wall, selectedCell)}
        onChange={change}
      />
      {problems.map((problem) => (
        <p key={problem} className="property-warning" role="status">
          {problem}
        </p>
      ))}
    </section>
  );
};

/** How many lites a window or a door's glass is divided into. */
const LitesFields = ({
  lites,
  onChange,
}: {
  lites: JsonLites | undefined;
  onChange: (lites: JsonLites | undefined) => void;
}) => (
  <div className="frame-section-pair">
    {(["columns", "rows"] as const).map((direction) => (
      <label key={direction}>
        Lite {direction}
        <input
          type="number"
          min="1"
          step="1"
          value={lites?.[direction] ?? 1}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (Number.isInteger(value) && value >= 1) onChange(changeLites(lites, direction, value));
          }}
        />
      </label>
    ))}
  </div>
);

/** A length of a door in millimetres, which is inherited when blank: the inherited value shows as the placeholder. */
const DoorLengthField = ({
  label,
  value,
  inherited,
  onChange,
}: {
  label: string;
  value: number | undefined;
  /** What a blank field comes to: a length, or a word such as None. */
  inherited: number | string;
  onChange: (value: number | undefined) => void;
}) => {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  const valid = (entered: string) => entered.trim() === "" || (Number.isFinite(Number(entered)) && Number(entered) > 0);
  return (
    <label>
      {label} (mm)
      <input
        type="number"
        min="1"
        step="any"
        value={text}
        placeholder={String(inherited)}
        aria-invalid={!valid(text)}
        onChange={(event) => {
          const entered = event.target.value;
          setText(entered);
          if (valid(entered)) onChange(entered.trim() === "" ? undefined : Number(entered));
        }}
      />
      {!valid(text) && (
        <span className="setting-error" role="alert">
          Enter a number above 0.
        </span>
      )}
    </label>
  );
};

/** A sliding or hinged door's glass, the stiles and rails around it, and its thickness. */
const DoorFields = ({
  item,
  opening,
  onChange,
}: {
  item: Exclude<JsonFrameItem, { type: "Window" }>;
  opening: Opening;
  onChange: (change: (item: JsonFrameItem) => JsonFrameItem) => void;
}) => {
  // A door with nothing set, to show what a blank field comes to
  const plain = new SlidingDoor();
  const glazing = item.glazing;
  const setGlazing = (changes: Partial<JsonDoorGlazing>) => onChange((current) => changeDoorGlazing(current, changes));
  return (
    <>
      <div className="frame-section-pair">
        <label>
          Glass
          <select
            value={glazing?.type ?? "glazed"}
            onChange={(event) => setGlazing({ type: event.target.value as DoorGlazingType })}
          >
            <option value="glazed">Glazed</option>
            <option value="none">None (solid)</option>
          </select>
        </label>
        <DoorLengthField
          label="Door thickness"
          value={item.thickness}
          inherited={opening.doorThickness(plain).toJson()}
          onChange={(thickness) =>
            onChange((current) => {
              if (current.type === "Window") return current;
              const { thickness: _thickness, ...rest } = current;
              return thickness === undefined ? rest : { ...rest, thickness };
            })
          }
        />
      </div>
      {glazing?.type !== "none" && (
        <>
          <LitesFields lites={glazing?.lites} onChange={(lites) => setGlazing({ lites })} />
          <div className="frame-section-pair">
            {doorFrameFields.map(([field, label]) => (
              <DoorLengthField
                key={field}
                label={label}
                value={glazing?.[field]}
                inherited={opening.doorFrameWidth(plain, field)}
                onChange={(width) => setGlazing({ [field]: width })}
              />
            ))}
          </div>
          <div className="frame-section-pair">
            <DoorLengthField
              label="Middle rail height"
              value={glazing?.midRail?.height}
              inherited="None"
              onChange={(height) =>
                setGlazing({ midRail: height === undefined ? undefined : { ...glazing?.midRail, height } })
              }
            />
            {glazing?.midRail && (
              <DoorLengthField
                label="Middle rail width"
                value={glazing.midRail.width}
                inherited={glazing.widthTop ?? opening.doorFrameWidth(plain, "widthTop")}
                onChange={(width) =>
                  setGlazing({
                    midRail: { height: glazing.midRail!.height, ...(width === undefined ? {} : { width }) },
                  })
                }
              />
            )}
          </div>
          <span className="property-hint">
            The middle rail's height is from the bottom of the door to the rail's underside.
          </span>
          {item.type === "SlidingDoor" && (
            <span className="property-hint">Each of the door's two leaves is made this way.</span>
          )}
        </>
      )}
    </>
  );
};

const doorFrameFields: [DoorFrameField, string][] = [
  ["widthTop", "Top rail"],
  ["widthBottom", "Bottom rail"],
  ["widthLeft", "Left stile"],
  ["widthRight", "Right stile"],
];

/** The selected part's size, how it is split, and what fills it. */
const PartFields = ({
  frame,
  path,
  part,
  rectangle,
  opening,
  onChange,
}: {
  frame: JsonFramePart;
  path: string;
  part: JsonFramePart;
  rectangle: FrameRectangle | undefined;
  /** The part as an opening, if it isn't split, for what its door inherits. */
  opening: Opening | undefined;
  onChange: (frame: JsonFramePart, select?: string) => void;
}) => {
  const [sizeText, setSizeText] = useState(part.size === undefined ? "" : String(part.size));
  const [sizeError, setSizeError] = useState("");
  const [count, setCount] = useState("2");
  const parent = parentPath(path);
  const split = part.rows ? "rows" : part.columns ? "columns" : undefined;
  const parentPart = parent === undefined ? undefined : partAt(frame, parent);
  const sizeName = parentPart?.rows ? "Height" : "Width";
  // What the part comes to now, so that a share can be entered elsewhere as a fixed size
  const currentSize =
    rectangle &&
    Math.max(
      0,
      Math.round((parentPart?.rows ? rectangle.top - rectangle.bottom : rectangle.right - rectangle.left) * 1000),
    );
  const filling = fillingOf(part);
  const parts = Math.round(Number(count));
  const validCount = Number.isInteger(Number(count)) && parts >= 2 && parts <= 20;

  const setSize = (text: string) => {
    setSizeText(text);
    const trimmed = text.trim();
    if (trimmed === "") {
      setSizeError("");
      onChange(sizePart(frame, path, undefined));
      return;
    }
    const value = Number(trimmed);
    if (!Number.isInteger(value) || value <= 0) {
      setSizeError("Enter a whole number of millimetres, or leave it blank to share what's left.");
      return;
    }
    setSizeError("");
    onChange(sizePart(frame, path, value));
  };
  const item = part.item;
  const editItem = (change: (item: JsonFrameItem) => JsonFrameItem) => onChange(changeItem(frame, path, change));

  return (
    <div className="frame-section-fields">
      {parent !== undefined && (
        <label>
          {sizeName} (mm)
          <input
            type="number"
            min="1"
            step="1"
            value={sizeText}
            placeholder="Shares what's left"
            aria-invalid={!!sizeError}
            onChange={(event) => setSize(event.target.value)}
          />
          <span className="property-hint">
            {part.size === undefined && currentSize !== undefined
              ? `Currently ${currentSize} mm, clear of the members around it.`
              : "Clear of the members around it."}
          </span>
          {sizeError && (
            <span className="setting-error" role="alert">
              {sizeError}
            </span>
          )}
        </label>
      )}
      {split ? (
        <div className="frame-section-actions">
          <button
            type="button"
            className="button"
            onClick={() => {
              if (window.confirm(`Join its ${split} into one part of glass?`)) onChange(joinPart(frame, path));
            }}
          >
            Join into one
          </button>
        </div>
      ) : (
        <>
          <label>
            Fill
            <select
              value={filling}
              onChange={(event) => onChange(fillPart(frame, path, event.target.value as FillingKind))}
            >
              {Object.entries(fillingNames).map(([kind, name]) => (
                <option key={kind} value={kind}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {item?.type === "Window" && (
            <LitesFields
              lites={item.lites}
              onChange={(lites) =>
                editItem((current) => {
                  if (current.type !== "Window") return current;
                  const { lites: _lites, ...rest } = current;
                  return lites ? { ...rest, lites } : rest;
                })
              }
            />
          )}
          {item?.type === "StandardDoor" && (
            <div className="frame-section-pair">
              <label>
                Hinges
                <select
                  value={item.hingeSide}
                  onChange={(event) =>
                    editItem((current) => ({ ...current, hingeSide: event.target.value as "left" | "right" }))
                  }
                >
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                </select>
              </label>
              <label>
                Opens
                <select
                  value={item.swingDirection}
                  onChange={(event) =>
                    editItem((current) => ({ ...current, swingDirection: event.target.value as "in" | "out" }))
                  }
                >
                  <option value="in">In</option>
                  <option value="out">Out</option>
                </select>
              </label>
            </div>
          )}
          {item && item.type !== "Window" && opening && (
            <DoorFields key={item.type} item={item} opening={opening} onChange={editItem} />
          )}
          <div className="frame-section-actions">
            <label className="frame-section-count">
              Split into
              <input
                type="number"
                min="2"
                max="20"
                step="1"
                value={count}
                aria-invalid={!validCount}
                onChange={(event) => setCount(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="button"
              disabled={!validCount}
              onClick={() => onChange(splitPart(frame, path, "rows", parts), path === "" ? "0" : `${path}.0`)}
            >
              Rows
            </button>
            <button
              type="button"
              className="button"
              disabled={!validCount}
              onClick={() => onChange(splitPart(frame, path, "columns", parts), path === "" ? "0" : `${path}.0`)}
            >
              Columns
            </button>
          </div>
        </>
      )}
      {parent !== undefined && (
        <div className="frame-section-actions">
          <button type="button" className="button" onClick={() => onChange(addPartAfter(frame, path))}>
            Add a {parentPart?.rows ? "row above" : "column after"}
          </button>
          <button type="button" className="button" onClick={() => onChange(removePart(frame, path), parent)}>
            Remove
          </button>
        </div>
      )}
    </div>
  );
};
