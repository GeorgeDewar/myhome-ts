import { useEffect, useMemo, useRef, useState } from "react";
import type { MeasurePreview } from "../graphics2d/measurementLines";
import {
  fitChoices,
  withinTolerance,
  type FitChoice,
  type MeasurementFit,
  type OpeningAdjustment,
} from "../model/geom/measurements";
import { fitMeasurement } from "../model/geom/crossChecks";
import {
  distanceInPlan,
  fitOpeningMeasurement,
  openingFitChoices,
  openingsPutOut,
  type OpeningFitChoice,
  type OpeningMeasurementFit,
} from "../model/geom/openingMeasurements";
import { openingSize } from "../model/geom/openingArrangement";
import type { JsonPosition, MeasuredSurface, MeasurementMethod } from "../model/json/Document";
import type { Level } from "../model/Level";
import { itemPhrase, spanName } from "../model/itemNames";
import {
  defaultTolerance,
  isFloor,
  isHeightSpan,
  isOpeningSide,
  isWallSpan,
  Measurement,
  measuringScope,
  type AnySpan,
  type MeasuredSpan,
  type PlanMeasurement,
} from "../model/Measurement";
import type { MeasurementField, PlanEditor } from "../model/PlanEditor";
import { Advanced } from "./Advanced";
import { measurementMethods, numberFrom, today, useSheetTop, useTypingPause } from "./measuringHelpers";
import { NumberKeypad } from "./NumberKeypad";
import { WindowHeader } from "./WindowFrame";
import "./MeasurementPanel.css";

/** The room a span is across, when both of its ends are in the same one. */
const spanRoom = (span: AnySpan) => {
  if (!isWallSpan(span)) return undefined;
  const { from, to } = span;
  const room = from.wall.roomAgainst(from.face);
  return room && room === to.wall.roomAgainst(to.face) ? room.name : undefined;
};

/** "25 mm right", for walls that move along the plan's axes. */
const describeMove = ([x, y]: JsonPosition) => {
  if (x !== 0 && y !== 0) return `${Math.round(Math.hypot(x, y))} mm`;
  return x === 0 ? `${Math.abs(y)} mm ${y > 0 ? "down" : "up"}` : `${Math.abs(x)} mm ${x > 0 ? "right" : "left"}`;
};

/** What fitting an opening to its measurement does to the one chosen, and to others that go with it. */
const describeOpeningFit = (choice: FitChoice, span: AnySpan, fit: OpeningMeasurementFit) => {
  const end = choice === "from" ? span.from : span.to;
  const opening = isOpeningSide(end) ? end.opening : undefined;
  if (!opening) return "";
  const change = fit.ok ? fit.changes.find((item) => item.opening === opening) : undefined;
  const resized = change && change.width !== opening.width.toJson();
  const name = itemPhrase(opening);
  const heights = change?.heights;
  const others = fit.ok ? fit.changes.length - (change ? 1 : 0) : 0;
  const more = others > 0 ? ` and ${others} more` : "";
  if (isHeightSpan(span)) {
    const resizes = choice === "width" || (heights && heights.height !== openingSize(opening).height);
    if (resizes) return `Change the height of ${name}${heights ? ` to ${heights.height} mm` : ""}${more}`;
    const up = heights ? heights.bottom - (opening.distanceFromFloor?.toJson() ?? 0) : 0;
    return `Move ${name}${up === 0 ? "" : ` ${up > 0 ? "up" : "down"} by ${Math.abs(up)} mm`}${more}`;
  }
  if (resized || choice === "width")
    return `Change the width of ${name}${change ? ` to ${change.width} mm` : ""}${more}`;
  const by = change ? Math.abs(change.distanceAlongWall - opening.distanceAlongWall.toJson()) : 0;
  return `Move ${name}${by > 0 ? ` by ${by} mm` : ""}${more}`;
};

const isOpeningFit = (
  fit: MeasurementFit | OpeningMeasurementFit,
): fit is Extract<OpeningMeasurementFit, { ok: true }> => fit.ok && fit.kind === "openings";

const describeFit = (choice: FitChoice, span: AnySpan, fit: MeasurementFit | OpeningMeasurementFit) => {
  if (!isWallSpan(span)) return describeOpeningFit(choice, span, fit as OpeningMeasurementFit);
  return describeWallFit(choice, span, fit as MeasurementFit);
};

const describeWallFit = (choice: FitChoice, span: MeasuredSpan, fit: MeasurementFit) => {
  if (choice === "spread" || (fit.ok && fit.kind === "spread")) return "Share the difference";
  if (!fit.ok) return choice === "width" ? "Change the wall's width" : `Move ${itemPhrase(span[choice].wall)}`;
  if (fit.kind === "width") return `Change the wall's framing to ${fit.width} mm`;
  const others = fit.moving.length - 1;
  const name = `${itemPhrase(span[choice === "from" ? "from" : "to"].wall)}${others > 0 ? ` and ${others} more` : ""}`;
  return `Move ${name} ${describeMove(fit.delta)}`;
};

/** What sharing out a difference does, or that it is too small to move anything. */
const describeSpread = ({ measurements, most, furthest }: Extract<MeasurementFit, { kind: "spread" }>) => {
  const each = `Shared by ${measurements} measurements, each now within ${Math.round(most * 10) / 10} mm of the plan.`;
  return furthest === 0 ? `${each} No walls need to move.` : `${each} Walls move by up to ${furthest} mm.`;
};

const describeAdjustment = ({ opening, delta, narrowed, width }: OpeningAdjustment) => {
  const moves = delta[0] !== 0 || delta[1] !== 0 ? [`moves ${describeMove(delta)}`] : [];
  const narrows = narrowed > 0 ? [`narrows by ${narrowed} mm to ${width} mm`] : [];
  const name = itemPhrase(opening);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${[...moves, ...narrows].join(" and ")} to fit`;
};

/** Warns of a measured opening that moving walls would put out. */
const describePutOut = ({ measurement, by }: ReturnType<typeof openingsPutOut>[number]) =>
  `${spanName(measurement)} is measured as ${measurement.distance} mm, and would be ${by === undefined ? "" : `${by} mm `}out`;

type Choice = FitChoice | "leave";

/**
 * Enters what was measured across a span, or changes a measurement taken before, and chooses what moves to fit it. It is
 * beside the plan rather than over it, as the walls that would move are shown there.
 */
export const MeasurementPanel = ({
  level,
  span,
  measurement,
  editPlan,
  lastMethod,
  phone,
  onSave,
  onDelete,
  onClose,
  onPreview,
  onSheetTop,
}: {
  level: Level;
  span: AnySpan;
  /** The measurement being changed, or none for a new one. */
  measurement?: PlanMeasurement;
  editPlan: PlanEditor;
  /** The method a new measurement starts with. */
  lastMethod: MeasurementMethod;
  phone: boolean;
  onSave: (saved: PlanMeasurement, method: MeasurementMethod | undefined) => void;
  onDelete?: () => void;
  onClose: () => void;
  onPreview: (preview: MeasurePreview | undefined) => void;
  /** On a phone, where this covers the bottom of the plan, told where its top is. */
  onSheetTop: (top: number | undefined) => void;
}) => {
  const [distance, setDistance] = useState(() =>
    String(measurement?.distance ?? Math.max(1, Math.round(distanceInPlan(span) ?? 1))),
  );
  const [method, setMethod] = useState(measurement ? measurement.method : lastMethod);
  const [tolerance, setTolerance] = useState(String(measurement?.explicitTolerance ?? ""));
  const [surfaces, setSurfaces] = useState({ from: span.from.surface, to: span.to.surface });
  const [note, setNote] = useState(measurement?.note ?? "");
  const [id, setId] = useState(measurement?.id ?? "");
  const [chosen, setChosen] = useState<Choice>();
  // Set by saving a distance that looked half typed, or a pause in typing it, to choose what moves for it after all
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState<{ field?: MeasurementField | "id"; text: string }>();
  const formRef = useRef<HTMLFormElement>(null);
  const distanceRef = useRef<HTMLInputElement>(null);
  const toleranceRef = useRef<HTMLInputElement>(null);
  // On a phone, the field the number keys type in, or none while its keyboard is open for the note
  const [keypadField, setKeypadField] = useState<"distance" | "tolerance" | undefined>("distance");

  const measured = numberFrom(distance);
  const isBetweenLevels = isWallSpan(span) && span.from.wall.level !== span.to.wall.level;
  const usualTolerance = defaultTolerance(measuringScope(span), method);
  const valid = Number.isInteger(measured) && measured > 0;
  const allowed = tolerance.trim() === "" ? usualTolerance : numberFrom(tolerance);
  const drawn = useMemo(
    (): AnySpan => ({
      ...("distanceAlongWall" in span ? { distanceAlongWall: span.distanceAlongWall } : {}),
      from: { ...span.from, surface: surfaces.from },
      to: { ...span.to, surface: surfaces.to },
    }),
    [span, surfaces],
  );
  const plan = distanceInPlan(drawn);
  const exact = valid && plan !== undefined ? Math.round((measured - plan) * 10) / 10 : 0;
  // The side of an opening with an odd width is at half a millimetre, which nothing can be moved to fit
  const difference = !isWallSpan(span) && Math.abs(exact) <= 0.5 ? 0 : exact;
  // The first digits of a distance would have walls moving by metres, so nothing is offered until it is about as long as
  // the plan's
  const typing = !finished && valid && plan !== undefined && measured < plan / 2;
  useTypingPause(typing ? String(measured) : undefined, () => setFinished(true));
  const holds = valid && withinTolerance(plan, measured, allowed);
  const wallMeasurement = measurement instanceof Measurement ? measurement : undefined;
  const choices = useMemo<FitChoice[]>(
    () => (isWallSpan(drawn) ? fitChoices(level, drawn, wallMeasurement) : openingFitChoices(drawn, measurement)),
    [level, drawn, measurement, wallMeasurement],
  );
  const fits = useMemo(
    () =>
      choices.map((choice) => {
        if (!isWallSpan(drawn)) {
          return { choice, fit: fitOpeningMeasurement(drawn, measured, choice as OpeningFitChoice, measurement) };
        }
        const entered = { distance: measured, tolerance: allowed };
        const fit = fitMeasurement(level, drawn, entered, choice, wallMeasurement);
        return { choice, fit, putOut: fit.ok && fit.kind !== "width" ? openingsPutOut(level, fit.changes) : [] };
      }),
    [choices, level, drawn, measured, allowed, measurement, wallMeasurement],
  );
  // Within its tolerance, the plan is as good as the measurement, so the walls stay unless asked to move
  const possible = fits.filter(({ fit }) => fit.ok);
  const choice: Choice =
    difference === 0 || !valid || typing
      ? "leave"
      : chosen === "leave" || possible.some((item) => item.choice === chosen)
        ? chosen!
        : // The other end may be the start corner's, which is taken as correct, so it moves only when chosen
          // A check is shared out even within its tolerance, as that makes every wall it checks more accurate
          (holds && fits[0]?.choice !== "spread") || !fits[0]?.fit.ok
          ? "leave"
          : fits[0].choice;

  const fit = fits.find((item) => item.choice === choice)?.fit;
  useEffect(() => {
    onPreview({
      span: drawn,
      distance: valid ? measured : undefined,
      moving:
        choice !== "leave" && fit?.ok
          ? isOpeningFit(fit)
            ? fit.changes.map(({ opening }) => opening)
            : fit.kind === "width"
              ? [fit.wall]
              : fit.moving
          : [],
      replaces: measurement,
    });
  }, [onPreview, drawn, valid, measured, choice, fit, measurement]);
  useEffect(() => () => onPreview(undefined), [onPreview]);

  useEffect(() => {
    // Typing replaces the plan's distance, and Enter confirms it as it is
    distanceRef.current?.focus();
    distanceRef.current?.select();
  }, []);

  useSheetTop(formRef, phone, onSheetTop);

  const save = () => {
    if (typing) {
      setFinished(true);
      return;
    }
    const values = {
      distance: measured,
      method: method ?? null,
      tolerance: tolerance.trim() === "" ? null : numberFrom(tolerance),
      note,
      surfaces,
      // A distance measured again is dated again
      ...(measurement?.distance === measured ? {} : { date: today() }),
    };
    const fitted = choice === "leave" ? undefined : choice;
    if (!measurement) {
      const result = editPlan.addMeasurement(level, span, values, fitted);
      if (result.ok) onSave(result.item, method);
      else setError({ field: "field" in result ? result.field : undefined, text: result.error });
      return;
    }
    const identified = editPlan.updateId(measurement, id.trim());
    if (!identified.ok) {
      setError({ field: "id", text: identified.error });
      return;
    }
    const result = editPlan.updateMeasurement(measurement, values, fitted);
    if (result.ok) onSave(measurement, method);
    else setError({ field: result.field, text: result.error });
  };

  const room = spanRoom(span);
  // For a height above the floor, it is which floor that matters
  const floor = (["from", "to"] as const).find((end) => isFloor(span[end]));
  const surface = floor ? surfaces[floor] : surfaces.from === surfaces.to ? surfaces.from : "";
  return (
    <form
      ref={formRef}
      className="measurement-panel"
      aria-label={measurement ? "Measurement" : "New measurement"}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <WindowHeader
        title={room ?? "Measurement"}
        context={spanName(span)}
        closeLabel="Close measurement"
        onClose={onClose}
      />
      <div className="measurement-body">
        <div className="measurement-fields settings-fields">
          <div className="measurement-row">
            <label htmlFor="measurement-distance">
              Measured <span className="setting-unit">mm</span>
            </label>
            <input
              ref={distanceRef}
              id="measurement-distance"
              type={phone ? "text" : "number"}
              inputMode={phone ? "none" : "numeric"}
              autoComplete="off"
              onFocus={() => setKeypadField("distance")}
              value={distance}
              aria-invalid={error?.field === "distance"}
              onChange={(event) => {
                setDistance(event.target.value);
                setFinished(false);
                setError(undefined);
              }}
            />
            <span className={`measurement-plan${valid && !typing && !holds ? " is-out" : ""}`} role="status">
              {plan === undefined
                ? isWallSpan(span)
                  ? "Not parallel"
                  : "Not square"
                : `Plan ${Math.round(plan * 10) / 10}`}
              {difference !== 0 && !typing && ` (${difference > 0 ? "+" : "−"}${Math.abs(difference)})`}
            </span>
          </div>
          <div className="measurement-row">
            <span id="measurement-method">With</span>
            <div className="measurement-methods" role="group" aria-labelledby="measurement-method">
              {measurementMethods.map(([value, label]) => (
                <button key={value} type="button" aria-pressed={method === value} onClick={() => setMethod(value)}>
                  {label}
                </button>
              ))}
            </div>
            <label className="measurement-tolerance">
              ±
              <input
                ref={toleranceRef}
                type={phone ? "text" : "number"}
                inputMode={phone ? "none" : "decimal"}
                autoComplete="off"
                onFocus={() => setKeypadField("tolerance")}
                aria-label="Tolerance in millimetres"
                value={tolerance}
                placeholder={String(usualTolerance)}
                aria-invalid={error?.field === "tolerance"}
                onChange={(event) => {
                  setTolerance(event.target.value);
                  setError(undefined);
                }}
              />
              <span className="setting-unit">mm</span>
            </label>
          </div>
          <div className="measurement-row">
            <label htmlFor="measurement-surface">{floor ? "From" : "Between"}</label>
            <select
              id="measurement-surface"
              className="measurement-wide"
              value={surface}
              onChange={(event) => {
                const value = event.target.value as MeasuredSurface;
                setSurfaces(floor ? { ...surfaces, [floor]: value } : { from: value, to: value });
              }}
            >
              {surface === "" && <option value="">A finished surface and framing</option>}
              <option value="finished">{floor ? "Finished floor" : "Finished surfaces"}</option>
              <option value="core">{floor ? "Bare floor" : "Bare framing"}</option>
            </select>
          </div>
          {measurement && (
            <div className="measurement-row">
              <label htmlFor="measurement-note">Note</label>
              <input
                id="measurement-note"
                className="measurement-wide"
                type="text"
                value={note}
                onFocus={() => setKeypadField(undefined)}
                onChange={(event) => setNote(event.target.value)}
              />
            </div>
          )}
          {measurement && (
            <Advanced failed={error?.field === "id"}>
              <div className="measurement-row">
                <label htmlFor="measurement-id">ID</label>
                <input
                  id="measurement-id"
                  className="measurement-wide"
                  type="text"
                  spellCheck={false}
                  value={id}
                  aria-invalid={error?.field === "id"}
                  onFocus={() => setKeypadField(undefined)}
                  onChange={(event) => {
                    setId(event.target.value);
                    setError(undefined);
                  }}
                />
              </div>
            </Advanced>
          )}
          {isBetweenLevels && (
            <p className="measurement-reason">
              These walls are on different levels, so neither moves to fit. The measurement is only compared with the
              plan.
            </p>
          )}
          {difference !== 0 && !typing && plan !== undefined && !isBetweenLevels && (
            <fieldset className="measurement-fit">
              <legend>{choices[0] === "spread" ? "This checks other measurements" : "To fit the plan to it"}</legend>
              {fits.map(({ choice: value, fit: result, putOut }) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="measurement-fit"
                    checked={choice === value}
                    disabled={!result.ok}
                    onChange={() => setChosen(value)}
                  />
                  <span>
                    {describeFit(value, span, result)}
                    {!result.ok && <span className="measurement-reason">{result.error}</span>}
                    {result.ok && result.kind === "spread" && (
                      <span className="measurement-reason">{describeSpread(result)}</span>
                    )}
                    {result.ok &&
                      result.kind !== "width" &&
                      result.kind !== "openings" &&
                      result.adjusted.map((adjustment) => (
                        <span key={adjustment.opening.id} className="measurement-reason is-notable">
                          {describeAdjustment(adjustment)}
                        </span>
                      ))}
                    {putOut?.map((item) => (
                      <span key={item.measurement.id} className="measurement-reason is-notable">
                        {describePutOut(item)}
                      </span>
                    ))}
                  </span>
                </label>
              ))}
              <label>
                <input
                  type="radio"
                  name="measurement-fit"
                  checked={choice === "leave"}
                  onChange={() => setChosen("leave")}
                />
                <span>Leave the plan as it is</span>
              </label>
            </fieldset>
          )}
          {error && (
            <p className="setting-error" role="alert">
              {error.text}
            </p>
          )}
        </div>
        <div className={`measurement-end${phone && keypadField ? " has-keypad" : ""}`}>
          {phone && keypadField && (
            <NumberKeypad
              field={keypadField === "distance" ? distanceRef : toleranceRef}
              decimal={keypadField === "tolerance" && !tolerance.includes(".")}
            />
          )}
          <footer className="window-footer measurement-footer">
            {onDelete && (
              <button type="button" className="button" onClick={onDelete}>
                Delete
              </button>
            )}
            <span />
            <button type="button" className="button" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button is-primary">
              Save
            </button>
          </footer>
        </div>
      </div>
    </form>
  );
};
