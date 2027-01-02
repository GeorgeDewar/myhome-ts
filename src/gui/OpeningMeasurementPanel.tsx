import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { MeasurePreview } from "../graphics2d/measurementLines";
import {
  asksAboveFloor,
  openingFigures,
  measuredFrom,
  sideToMeasure,
  type EnteredFigure,
  type FigureKind,
  type FiguresFit,
  type OpeningFigure,
} from "../model/geom/openingFigures";
import { distanceInPlan } from "../model/geom/openingMeasurements";
import { itemName, itemPhrase } from "../model/itemNames";
import type { MeasuredSurface, MeasurementMethod } from "../model/json/Document";
import { defaultTolerance, isFloor } from "../model/Measurement";
import type { Opening } from "../model/Opening";
import type { PlanEditor } from "../model/PlanEditor";
import type { WallFace } from "../model/Wall";
import { measurementMethods, numberFrom, today, useSheetTop, useTypingPause } from "./measuringHelpers";
import { NumberKeypad } from "./NumberKeypad";
import { OpeningDiagram, type DiagramPart } from "./OpeningDiagram";
import { WindowHeader } from "./WindowFrame";
import "./MeasurementPanel.css";
import "./OpeningMeasurementPanel.css";

type Side = "left" | "right";
/** What a figure is measured with; its tolerance is as typed, or blank for the method's own. */
type With = { method?: MeasurementMethod; tolerance: string };
type Change = FiguresFit["changes"][number];

const labels: Record<FigureKind, string> = {
  width: "Width",
  left: "Distance",
  right: "Distance",
  height: "Height",
  aboveFloor: "Above floor",
};
const diagramPart = (kind: FigureKind): DiagramPart => (kind === "left" || kind === "right" ? "distance" : kind);

/** The options open under a figure: what it is measured with, or the floor it is measured from. */
type Options = { kind: FigureKind; of: "with" | "floor" };

const measuredFloors: readonly [MeasuredSurface, string][] = [
  ["finished", "Finished floor"],
  ["core", "Bare floor"],
];
/** For buttons that leave the focus in the figure, to go on typing it. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const tenths = (value: number) => Math.round(value * 10) / 10;
// The side of an opening with an odd width is at half a millimetre, which nothing can be moved to fit
const isSame = (a: number, b: number) => Math.abs(a - b) <= 0.5;

/**
 * How fitting the plan moves the opening measured. Left and right depend on which way
 * the wall is faced, so its sides go by what they are measured from, as `nameOf` gives it where that differs between them.
 */
const describeMove = ({ before, after }: Change, nameOf: (side: Side) => string | undefined) => {
  const parts: string[] = [];
  const [from, to] = [after.from - before.from, after.to - before.to];
  const moved = (from + to) / 2;
  const isResized = !isSame(to, from);
  const stays = !isResized ? undefined : isSame(from, 0) ? "left" : isSame(to, 0) ? "right" : undefined;
  if (stays) {
    const name = nameOf(stays);
    parts.push(`its ${name ? `side nearest ${name}` : "placed side"} stays`);
  } else if (isResized && Math.abs(moved) <= 1) parts.push("its middle stays");
  else if (!isSame(moved, 0)) {
    const towards = nameOf(moved > 0 ? "right" : "left");
    const away = nameOf(moved > 0 ? "left" : "right");
    const way = towards ? `towards ${towards}` : away ? `away from ${away}` : "along the wall";
    parts.push(`moves ${tenths(Math.abs(moved))} mm ${way}`);
  }
  const up = after.bottom - before.bottom;
  if (up !== 0) {
    const by = `${up > 0 ? "up" : "down"} ${tenths(Math.abs(up))} mm`;
    if (after.bottom + after.height === before.bottom + before.height) parts.push(`its bottom moves ${by}`);
    else parts.push(parts[0]?.startsWith("moves") ? by : `moves ${by}`);
  }
  return parts.join(", and ");
};

/** How fitting the plan changes the size of an opening. */
const describeSize = ({ before, after }: Change) =>
  [
    { name: "width", by: after.to - after.from - (before.to - before.from) },
    { name: "height", by: after.height - before.height },
  ]
    .filter(({ by }) => !isSame(by, 0))
    .map(({ name, by }) => `${name} ${by > 0 ? "increases" : "decreases"} by ${tenths(Math.abs(by))} mm`)
    .join(", ");

/** What fitting the plan does to another opening, which goes with the one measured. */
const describeOther = (change: Change) => {
  const { opening, before, after } = change;
  const moved = (after.from - before.from + after.to - before.to) / 2;
  const up = after.bottom - before.bottom;
  const parts = [
    describeSize(change),
    isSame(moved, 0) ? "" : `moves ${tenths(Math.abs(moved))} mm along the wall`,
    up === 0 ? "" : `moves ${up > 0 ? "up" : "down"} ${tenths(Math.abs(up))} mm`,
  ];
  return `${itemName(opening)}: ${parts.filter((part) => part !== "").join(", ")}`;
};

/**
 * Enters everything measured of an opening in one go, and shows what changes in the plan to fit it. What isn't measured is
 * left blank, to be suggested again.
 */
export const OpeningMeasurementPanel = ({
  opening,
  face,
  progress,
  editPlan,
  lastMethod,
  phone,
  hasNext,
  onSave,
  onClose,
  onPreview,
  onSheetTop,
}: {
  opening: Opening;
  /** The side of its wall that it is measured from. */
  face: WallFace;
  /** Which it is of the level's openings, such as "3 of 26", if it isn't finished. */
  progress?: string;
  editPlan: PlanEditor;
  /** The method it starts with. */
  lastMethod: MeasurementMethod;
  phone: boolean;
  /** Whether there is another opening to measure after this. */
  hasNext: boolean;
  onSave: (method: MeasurementMethod | undefined, next: boolean) => void;
  onClose: () => void;
  onPreview: (preview: MeasurePreview | undefined) => void;
  /** On a phone, where this covers the bottom of the plan, told where its top is. */
  onSheetTop: (top: number | undefined) => void;
}) => {
  // What was measured before, which the fields start with
  const [initial] = useState(() => {
    const figures = openingFigures(opening, face, { floor: "finished", aboveFloor: asksAboveFloor(opening) });
    const taken = Object.values(figures).flatMap((figure) => (figure?.measurement ? [figure.measurement] : []));
    const floor = taken.flatMap(({ from, to }) => [from, to]).find(isFloor)?.surface ?? "finished";
    return { figures, floor, side: sideToMeasure(opening, figures) };
  });
  const [floor, setFloor] = useState<MeasuredSurface>(initial.floor);
  // Those not in here are measured with the same as the width, or else what was used last
  const [withs, setWiths] = useState<Partial<Record<FigureKind, With>>>(() =>
    Object.fromEntries(
      Object.values(initial.figures).flatMap((figure) =>
        figure?.measurement
          ? [
              [
                figure.kind,
                { method: figure.measurement.method, tolerance: String(figure.measurement.explicitTolerance ?? "") },
              ],
            ]
          : [],
      ),
    ),
  );
  const [aboveFloor, setAboveFloor] = useState(!!initial.figures.aboveFloor);
  const [side, setSide] = useState(initial.side);
  const [values, setValues] = useState<Partial<Record<FigureKind, string>>>(() =>
    Object.fromEntries(
      Object.values(initial.figures).flatMap((figure) =>
        figure?.measurement ? [[figure.kind, String(figure.measurement.distance)]] : [],
      ),
    ),
  );
  // Whether the plan is changed to fit each, where that was chosen here
  const [updates, setUpdates] = useState<Partial<Record<FigureKind, boolean>>>({});
  const [active, setActive] = useState<FigureKind>();
  // The figure whose few digits so far are all of it, as set by leaving it, pausing or saving
  const [finished, setFinished] = useState<FigureKind>();
  // `kind` is the figure whose tolerance it is about
  const [error, setError] = useState<{ field?: FigureKind | "tolerance"; kind?: FigureKind; text: string }>();
  const [options, setOptions] = useState<Options>();
  const panelRef = useRef<HTMLFormElement>(null);
  const inputs = useRef(new Map<FigureKind, HTMLInputElement>());
  // What the number keys type in
  const typedRef = useRef<HTMLInputElement>(null);
  const [typesTolerance, setTypesTolerance] = useState(false);
  useSheetTop(panelRef, phone, onSheetTop);

  const figures = useMemo(
    () => openingFigures(opening, face, { floor, aboveFloor }),
    [opening, face, floor, aboveFloor],
  );
  const shown = (["width", side, "height", "aboveFloor"] as const).flatMap((kind) => {
    const figure = kind && figures[kind];
    return figure ? [figure] : [];
  });
  const other: Side | undefined = side && (side === "left" ? "right" : "left");
  const withOf = (kind: FigureKind): With =>
    withs[kind] ?? { method: withs.width?.method ?? lastMethod, tolerance: "" };
  const explicitTolerance = (kind: FigureKind) => {
    const { tolerance } = withOf(kind);
    return tolerance.trim() === "" ? undefined : numberFrom(tolerance);
  };
  const usualTolerance = (kind: FigureKind) => defaultTolerance(opening.wall?.level, withOf(kind).method);
  const allowed = (kind: FigureKind) => explicitTolerance(kind) ?? usualTolerance(kind);
  const isAllowed = (kind: FigureKind) => Number.isFinite(allowed(kind)) && allowed(kind) >= 0;
  const textOf = (kind: FigureKind) => values[kind]?.trim() ?? "";
  /** The first digits of a distance, which would have the opening changing by metres if they were fitted. */
  const isTyping = ({ kind, span }: OpeningFigure) => {
    const plan = distanceInPlan(span);
    return active === kind && finished !== kind && plan !== undefined && numberFrom(textOf(kind)) < plan / 2;
  };
  const typed = shown.find(isTyping)?.kind;
  useTypingPause(typed && `${typed} ${textOf(typed)}`, () => setFinished(typed));

  const entries: EnteredFigure[] = Object.values(figures).flatMap((figure): EnteredFigure[] => {
    if (!figure) return [];
    const text = textOf(figure.kind);
    const isShown = shown.includes(figure);
    const isKept = text === String(figure.measurement?.distance ?? "");
    if ((text === "" && !figure.measurement) || (isKept && !isShown)) return [];
    if (text === "") return [{ figure }];
    const { method } = withOf(figure.kind);
    return [
      {
        figure,
        distance: numberFrom(text),
        method,
        tolerance: explicitTolerance(figure.kind),
        update: updates[figure.kind],
      },
    ];
  });
  const isValid = (distance: number | undefined) =>
    distance === undefined || (Number.isInteger(distance) && distance > 0);
  const ready = entries.filter(
    ({ figure, distance }) =>
      isValid(distance) && !isTyping(figure) && (distance === undefined || isAllowed(figure.kind)),
  );
  // Worked out on the plan itself, and then put back
  const fit = editPlan.previewOpening(opening, ready, today());
  const activeFigure = shown.find(({ kind }) => kind === active) ?? shown[0];
  const activeKind = activeFigure.kind;
  const activeDistance = numberFrom(textOf(activeFigure.kind));
  const movingKey = fit.changes.map((change) => change.opening.id).join(" ");
  useEffect(() => {
    onPreview({
      span: activeFigure.span,
      distance: isValid(activeDistance) ? activeDistance : undefined,
      moving: [opening, ...fit.changes.map((change) => change.opening).filter((item) => item !== opening)],
      replaces: activeFigure.measurement,
    });
    // `movingKey` stands for what changes, which is worked out again each time
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [onPreview, opening, activeFigure.span, activeFigure.measurement, activeDistance, movingKey]);
  useEffect(() => () => onPreview(undefined), [onPreview]);

  const focus = (kind: FigureKind | undefined) => {
    const input = kind && inputs.current.get(kind);
    input?.focus();
    input?.select();
  };
  useEffect(() => {
    const first = shown.find(({ kind }) => textOf(kind) === "") ?? shown[0];
    focus(first.kind);
    // Only as it opens
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Asked for just now, so it is next to be entered
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (added) focus("aboveFloor");
  }, [added]);

  const save = (next: boolean) => {
    if (typed) {
      // Shows what it would change first
      setFinished(typed);
      return;
    }
    const result = editPlan.measureOpening(opening, entries, today());
    if (result.ok) onSave(withOf("width").method, next);
    else {
      const kind = result.field === "tolerance" ? shown.find((figure) => !isAllowed(figure.kind))?.kind : undefined;
      if (kind && phone) setOptions({ kind, of: "with" });
      setError({ field: result.field, kind, text: result.error });
    }
  };
  const index = shown.findIndex(({ kind }) => kind === active);
  const following = index < 0 ? undefined : shown[index + 1]?.kind;
  /** Goes to the next figure or, after the last, saves them. */
  const advance = () => {
    if (following) focus(following);
    else save(hasNext);
  };
  const changeSide = () => {
    if (!side || !other) return;
    // What was typed for the wrong side goes with it
    if (!figures[side]?.measurement && !figures[other]?.measurement) {
      setValues({ ...values, [side]: undefined, [other]: values[side] });
      setWiths({ ...withs, [side]: undefined, [other]: withs[side] });
      setUpdates({ ...updates, [side]: undefined, [other]: updates[side] });
    }
    setSide(other);
    setActive(other);
    requestAnimationFrame(() => focus(other));
  };

  const seen = (value: Side): Side => (face === "A" ? value : value === "left" ? "right" : "left");
  /** What a side is measured from, such as "Garage wall". */
  const besideName = (kind: Side) => {
    const figure = figures[kind];
    const beside = figure && measuredFrom(opening, face, figure);
    if (!beside) return undefined;
    if ("opening" in beside) return itemPhrase(beside.opening);
    return beside.beyond ? `${beside.beyond.name} wall` : "exterior wall";
  };
  const setWith = (kind: FigureKind, change: Partial<With>) => {
    setWiths({ ...withs, [kind]: { ...withOf(kind), ...change } });
    setError(undefined);
  };
  const describeWith = (kind: FigureKind) => {
    const name = measurementMethods.find(([value]) => value === withOf(kind).method)?.[1];
    return `${name ? `${name} ` : ""}±${isAllowed(kind) ? allowed(kind) : "?"}`;
  };
  const toggleOptions = (kind: FigureKind, of: Options["of"]) => {
    const isOpen = options?.kind === kind && options.of === of;
    // Closes those of any other figure
    focus(kind);
    setOptions(isOpen ? undefined : { kind, of });
  };
  const renderMethods = (kind: FigureKind) => (
    <div className="measurement-methods" role="group" aria-label={`${labels[kind]} measured with`}>
      {measurementMethods.map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={withOf(kind).method === value}
          onMouseDown={keepFocus}
          onClick={() => setWith(kind, { method: value })}
        >
          {label}
        </button>
      ))}
    </div>
  );
  const renderTolerance = (kind: FigureKind) => (
    <label className="measurement-tolerance">
      ±
      <input
        type={phone ? "text" : "number"}
        inputMode={phone ? "none" : "decimal"}
        autoComplete="off"
        aria-label={`${labels[kind]} tolerance in millimetres`}
        value={withOf(kind).tolerance}
        placeholder={String(usualTolerance(kind))}
        aria-invalid={error?.field === "tolerance" && error.kind === kind}
        onFocus={(event) => {
          typedRef.current = event.target;
          setTypesTolerance(true);
          setActive(kind);
          setFinished(kind);
        }}
        onChange={(event) => setWith(kind, { tolerance: event.target.value })}
      />
      {phone && <span className="setting-unit">mm</span>}
    </label>
  );
  const renderFloors = (kind: FigureKind) => (
    <>
      <div className="measurement-methods" role="group" aria-label={`${labels[kind]} measured from`}>
        {measuredFloors.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={floor === value}
            onMouseDown={keepFocus}
            onClick={() => setFloor(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {kind === "height" && (
        <button
          type="button"
          className="link-button"
          title="Also measure how high its bottom is above the floor"
          onClick={() => {
            setAboveFloor(true);
            setAdded(true);
            setOptions(undefined);
          }}
        >
          Not at floor level
        </button>
      )}
    </>
  );
  const renderFigure = (figure: OpeningFigure) => {
    const { kind, span } = figure;
    const text = textOf(kind);
    const distance = numberFrom(text);
    const plan = distanceInPlan(span);
    const exact = text !== "" && isValid(distance) && plan !== undefined ? tenths(distance - plan) : 0;
    const difference = Math.abs(exact) <= 0.5 || isTyping(figure) ? 0 : exact;
    const id = `opening-measurement-${diagramPart(kind)}`;
    const isSide = kind === "left" || kind === "right";
    const isFromFloor = [span.from, span.to].some(isFloor);
    const from = isSide
      ? besideName(kind)
      : isFromFloor
        ? `${floor === "core" ? "bare" : "finished"} floor`
        : undefined;
    const canChange = isFromFloor || (isSide && other && figures[other]);
    const opened = options?.kind === kind ? options.of : undefined;
    return (
      <Fragment key={diagramPart(kind)}>
        <div className="opening-figure-name">
          <label htmlFor={id}>{labels[kind]}</label>
          {from && (
            <span className="opening-figure-from">
              from {from}{" "}
              {canChange && (
                <button
                  type="button"
                  className="link-button"
                  aria-label={`Change what ${labels[kind].toLowerCase()} is measured from`}
                  aria-expanded={isFromFloor ? opened === "floor" : undefined}
                  onMouseDown={keepFocus}
                  onClick={() => (isFromFloor ? toggleOptions(kind, "floor") : changeSide())}
                >
                  change
                </button>
              )}
            </span>
          )}
        </div>
        <input
          ref={(element) => {
            if (!element) return;
            inputs.current.set(kind, element);
            return () => {
              inputs.current.delete(kind);
            };
          }}
          id={id}
          type={phone ? "text" : "number"}
          inputMode={phone ? "none" : "numeric"}
          autoComplete="off"
          value={values[kind] ?? ""}
          aria-invalid={error?.field === kind}
          onFocus={(event) => {
            typedRef.current = event.target;
            setTypesTolerance(false);
            setActive(kind);
            setOptions((current) => (current?.kind === kind ? current : undefined));
          }}
          onChange={(event) => {
            setValues({ ...values, [kind]: event.target.value });
            setFinished(undefined);
            setError(undefined);
          }}
        />
        <span className={`measurement-plan${Math.abs(difference) > allowed(kind) ? " is-out" : ""}`}>
          {plan === undefined ? "Not square" : `${plan < 0 ? "−" : ""}${Math.abs(tenths(plan))}`}
        </span>
        {phone ? (
          <button
            type="button"
            className="opening-figure-with"
            aria-label={`${labels[kind]} measured with ${describeWith(kind)}`}
            aria-expanded={opened === "with"}
            onMouseDown={keepFocus}
            onClick={() => toggleOptions(kind, "with")}
          >
            {describeWith(kind)}
          </button>
        ) : (
          <>
            {renderMethods(kind)}
            {renderTolerance(kind)}
          </>
        )}
        <label className="opening-figure-update">
          <input
            type="checkbox"
            aria-label={`Update the plan’s ${labels[kind].toLowerCase()}`}
            checked={fit.updates[kind] ?? false}
            disabled={fit.updates[kind] === undefined}
            onMouseDown={keepFocus}
            onChange={(event) => setUpdates({ ...updates, [kind]: event.target.checked })}
          />
        </label>
        {opened && (
          <div className="opening-figure-options">
            {opened === "floor" ? (
              renderFloors(kind)
            ) : (
              <>
                {renderMethods(kind)}
                {renderTolerance(kind)}
              </>
            )}
          </div>
        )}
      </Fragment>
    );
  };

  // Both sides can be beside walls of the same room, or outside ones
  const sideName = (kind: Side) => {
    const name = besideName(kind);
    return name === besideName(kind === "left" ? "right" : "left") ? undefined : name;
  };
  const lines = fit.changes
    .toSorted((a, b) => Number(b.opening === opening) - Number(a.opening === opening))
    .flatMap((change) =>
      change.opening === opening ? [describeSize(change), describeMove(change, sideName)] : [describeOther(change)],
    )
    .filter((line) => line !== "");
  return (
    <form
      ref={panelRef}
      className="measurement-panel opening-measurement"
      aria-label={`Measure ${itemName(opening)}`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        advance();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <WindowHeader
        title={capitalise(itemName(opening))}
        context={progress}
        closeLabel="Close measurement"
        onClose={onClose}
      />
      <div className="measurement-body">
        <div className="measurement-fields settings-fields">
          <div className="opening-figures">
            <OpeningDiagram
              opening={opening}
              beside={side && seen(side)}
              raised={!!figures.aboveFloor}
              active={active && diagramPart(active)}
            />
            <div className="opening-figures-table">
              <span />
              <span>Measured</span>
              <span>Plan</span>
              <span>With</span>
              {!phone && <span className="opening-figures-unit">mm</span>}
              <span className="opening-figures-update">Update</span>
              {shown.map(renderFigure)}
            </div>
          </div>
          {(lines.length > 0 || fit.problems.length > 0) && (
            <section className="measurement-fit opening-fit" aria-live="polite">
              {lines.length > 0 && (
                <div>
                  <span>Plan:</span>
                  <div>
                    {lines.map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </div>
                </div>
              )}
              {fit.problems.map(({ kind, error: reason }) => (
                <p key={kind} className="measurement-reason is-notable">
                  {labels[kind]} is recorded, but the plan can’t be changed to fit it. {reason}
                </p>
              ))}
            </section>
          )}
          {error && (
            <p className="setting-error" role="alert">
              {error.text}
            </p>
          )}
        </div>
        <div className={`measurement-end${phone ? " has-keypad" : ""}`}>
          {phone && (
            <NumberKeypad field={typedRef} decimal={typesTolerance && !withOf(activeKind).tolerance.includes(".")} />
          )}
          <footer className="window-footer measurement-footer">
            <button type="button" className="button" onClick={onClose}>
              Cancel
            </button>
            <span />
            {(hasNext || phone) && (
              <button type="button" className="button" onClick={() => save(false)}>
                Save
              </button>
            )}
            {phone ? (
              <button type="submit" className="button is-primary" onMouseDown={(event) => event.preventDefault()}>
                {following ? "Next" : hasNext ? "Save and next" : "Done"}
              </button>
            ) : (
              <button type="button" className="button is-primary" onClick={() => save(hasNext)}>
                {hasNext ? "Save and next" : "Save"}
              </button>
            )}
          </footer>
        </div>
      </div>
    </form>
  );
};
