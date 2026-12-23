import { useEffect, useMemo, useRef, useState } from "react";
import { FramePart, frameCells, type FrameRectangle } from "../model/glazedFrame";
import { glazedWallLayout } from "../model/geom/glazedWalls";
import type { JsonFrameItem, JsonFramePart } from "../model/json/Document";
import type { PlanEditor } from "../model/PlanEditor";
import type { Wall } from "../model/Wall";
import {
  addPartAfter,
  changeItem,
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
import "./FrameEditor.css";

const isEmpty = (part: JsonFramePart) => !part.rows && !part.columns && !part.item;

/**
 * Edits what a glazed wall's frame holds (docs/glazed-walls.md): its parts, split into rows and columns, their sizes,
 * and the glass, window or door in each. The diagram shows the wall from the side where its start is on the left, as
 * the opening editor's does, under the head that the roofs give it.
 */
export const FrameEditor = ({ wall, editPlan, onClose }: { wall: Wall; editPlan: PlanEditor; onClose: () => void }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const initial = useMemo(() => wall.frame?.toJson() ?? {}, [wall]);
  const [frame, setFrame] = useState<JsonFramePart>(initial);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const layout = useMemo(() => glazedWallLayout(wall), [wall]);
  const member = wall.memberWidth.metres;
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
  const dirty = JSON.stringify(frame) !== JSON.stringify(initial);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const close = () => {
    if (!dirty || window.confirm("Discard unapplied changes to the frame?")) onClose();
  };
  const apply = () => {
    const result = editPlan.updateWall(wall, { frame: isEmpty(frame) ? null : frame });
    if (result.ok) onClose();
    else setError(result.error);
  };
  const change = (next: JsonFramePart, select = selected) => {
    setFrame(next);
    setSelected(select);
    setError("");
  };

  // The selected part's rectangle, around the cells it is made of
  const inSelected = cells.filter(
    (cell) => selected === "" || cell.path === selected || cell.path.startsWith(`${selected}.`),
  );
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
  const part = partAt(frame, selected);
  const ancestors =
    selected === "" ? [] : ["", ...selected.split(".").map((_, i, all) => all.slice(0, i + 1).join("."))];

  return (
    <dialog
      ref={dialogRef}
      className="frame-editor"
      aria-labelledby="frame-editor-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header>
        <h2 id="frame-editor-title">Frame of wall {wall.id}</h2>
        <span className="frame-editor-hint">Start of the wall on the left. Click a part to select it.</span>
      </header>
      <svg
        className="frame-editor-diagram"
        viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${height + 2 * pad}`}
        role="group"
        aria-label="Frame"
      >
        <defs>
          <clipPath id="frame-editor-outline">
            <polygon points={outlinePoints} />
          </clipPath>
        </defs>
        <polygon className="frame-editor-members" points={outlinePoints} />
        <g clipPath="url(#frame-editor-outline)">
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
                className="frame-editor-cell"
                role="button"
                aria-label={`${partName(frame, cell.path)}: ${fillingNames[filling]}`}
                onClick={() => setSelected(cell.path)}
              >
                <rect x={left} y={top} width={Math.max(0, right - left)} height={Math.max(0, bottom - top)} />
                {/* An awning window's sash is hinged at the top */}
                {filling === "awning" && (
                  <polyline
                    className="frame-editor-swing"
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
        <polygon className="frame-editor-outline" points={outlinePoints} />
        {selectedRectangle && (
          <rect
            className="frame-editor-selected"
            x={x(selectedRectangle.left)}
            y={y(selectedRectangle.top)}
            width={Math.max(0, x(selectedRectangle.right) - x(selectedRectangle.left))}
            height={Math.max(0, y(selectedRectangle.bottom) - y(selectedRectangle.top))}
          />
        )}
      </svg>
      <div className="frame-editor-panel">
        {ancestors.length > 0 && (
          <nav className="frame-editor-path" aria-label="Parts holding the selected part">
            {ancestors.slice(0, -1).map((path) => (
              <button key={path} type="button" onClick={() => setSelected(path)}>
                {partName(frame, path)}
              </button>
            ))}
          </nav>
        )}
        <h3>{partName(frame, selected)}</h3>
        {part && (
          <PartFields
            key={selected}
            frame={frame}
            path={selected}
            part={part}
            rectangle={selectedRectangle}
            onChange={change}
          />
        )}
        {problems.map((problem) => (
          <p key={problem} className="frame-editor-warning" role="status">
            {problem}
          </p>
        ))}
        {error && (
          <p className="frame-editor-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer>
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button type="button" className="frame-editor-primary" onClick={apply} disabled={!dirty}>
          Apply
        </button>
      </footer>
    </dialog>
  );
};

/** The selected part's size, how it is split, and what fills it. */
const PartFields = ({
  frame,
  path,
  part,
  rectangle,
  onChange,
}: {
  frame: JsonFramePart;
  path: string;
  part: JsonFramePart;
  rectangle: FrameRectangle | undefined;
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
    <div className="frame-editor-fields">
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
          <span className="frame-editor-hint">
            {part.size === undefined && currentSize !== undefined
              ? `Currently ${currentSize} mm, clear of the members around it.`
              : "Clear of the members around it."}
          </span>
          {sizeError && (
            <span className="frame-editor-error" role="alert">
              {sizeError}
            </span>
          )}
        </label>
      )}
      {split ? (
        <div className="frame-editor-actions">
          <button
            type="button"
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
            <div className="frame-editor-pair">
              {(["columns", "rows"] as const).map((direction) => (
                <label key={direction}>
                  Lite {direction}
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={item.lites?.[direction] ?? 1}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (!Number.isInteger(value) || value < 1) return;
                      editItem((current) => {
                        if (current.type !== "Window") return current;
                        const { [direction]: _old, ...others } = current.lites ?? {};
                        const lites = value === 1 ? others : { ...others, [direction]: value };
                        const { lites: _lites, ...rest } = current;
                        return Object.keys(lites).length > 0 ? { ...rest, lites } : rest;
                      });
                    }}
                  />
                </label>
              ))}
            </div>
          )}
          {item?.type === "StandardDoor" && (
            <div className="frame-editor-pair">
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
          <div className="frame-editor-actions">
            <label className="frame-editor-count">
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
              disabled={!validCount}
              onClick={() => onChange(splitPart(frame, path, "rows", parts), path === "" ? "0" : `${path}.0`)}
            >
              Rows
            </button>
            <button
              type="button"
              disabled={!validCount}
              onClick={() => onChange(splitPart(frame, path, "columns", parts), path === "" ? "0" : `${path}.0`)}
            >
              Columns
            </button>
          </div>
        </>
      )}
      {parent !== undefined && (
        <div className="frame-editor-actions">
          <button type="button" onClick={() => onChange(addPartAfter(frame, path))}>
            Add a {parentPart?.rows ? "row above" : "column after"}
          </button>
          <button type="button" onClick={() => onChange(removePart(frame, path), parent)}>
            Remove
          </button>
        </div>
      )}
    </div>
  );
};
