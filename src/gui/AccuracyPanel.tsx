import { useMemo, useState } from "react";
import type { Level } from "../model/Level";
import { itemPhrase, spanName } from "../model/itemNames";
import type { PlanMeasurement } from "../model/Measurement";
import { fitWalls, type WallsFit } from "../model/geom/crossChecks";
import { measurementAccuracy, type ThicknessCheck } from "../model/geom/measurementNetwork";
import { agreesWithPlan, distanceInPlan, openingsPutOut } from "../model/geom/openingMeasurements";
import type { MeasurementProgress, SuggestedSpan } from "../model/geom/measurementProgress";
import { describeCheck, describeGain } from "./describeCheck";
import { WindowHeader } from "./WindowFrame";
import "./MeasurementPanel.css";
import "./AccuracyPanel.css";

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

const tenths = (value: number) => (Math.round(value * 10) / 10).toFixed(1);

/** The best estimate of a wall thickness, and whether the plan's looks wrong. */
const thicknessResult = ({ found, thickness, framing }: ThicknessCheck) => {
  if (!found) return { text: "Not tested yet", notable: true };
  const { difference, tolerance, checks } = found;
  return {
    text: `${tenths(thickness + difference)} ±${tenths(Math.max(0.1, tolerance))} mm`,
    framing: framing === undefined ? undefined : tenths(framing + difference),
    // One check that disagrees could as well be a mistake in what was measured
    notable: checks > 1 && Math.abs(difference) > tolerance,
  };
};

/** What fitting the walls would do. */
const describeFit = ({ furthest, adjusted, out, mistakes }: Extract<WallsFit, { ok: true }>) => {
  const openings = adjusted.length === 0 ? "" : ` and adjust ${plural(adjusted.length, "opening")}`;
  const wrong = mistakes
    .map(
      ({ measurement, by }) =>
        `${spanName(measurement)} (${measurement.distance}, about ${Math.round(Math.abs(by))} mm out)`,
    )
    .join("; ");
  const without = wrong && ` Leaves out what looks like a mistake: ${wrong}.`;
  const others = out.filter((item) => !mistakes.some(({ measurement }) => measurement === item));
  const left =
    others.length === 0
      ? without
        ? "The others would be within their tolerance."
        : "All measurements would be within their tolerance."
      : `Still out, so worth measuring again: ${others.map((item) => `${spanName(item)} (${item.distance})`).join("; ")}.`;
  return `Fitting the walls to all the measurements would move them by up to ${furthest} mm${openings}.${without} ${left}`;
};

/** How well a level's measurements agree, how accurately they place its walls, and what would help most. */
export const AccuracyPanel = ({
  level,
  progress,
  version,
  onClose,
  onFitWalls,
  onMeasure,
  onStartMeasuring,
  onOpenMeasurement,
  onChangeCorner,
}: {
  level: Level | undefined;
  progress: MeasurementProgress | undefined;
  /** Changes with every edit, as the plan's objects change in place. */
  version: number;
  onClose: () => void;
  /** Moves the walls to fit the measurements, giving an error if it can't. */
  onFitWalls: () => string | undefined;
  onMeasure: (suggested: SuggestedSpan) => void;
  onStartMeasuring: () => void;
  onOpenMeasurement: (measurement: PlanMeasurement) => void;
  onChangeCorner: () => void;
}) => {
  const accuracy = useMemo(
    () => level && measurementAccuracy(level),
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [level, version],
  );
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const fit = useMemo(() => level && fitWalls(level), [level, version]);
  const putOut = useMemo(
    () => (level && fit?.ok ? openingsPutOut(level, fit.changes) : []),
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [level, fit, version],
  );
  const [fitError, setFitError] = useState<string>();
  const header = (
    <WindowHeader title="Accuracy" context={level?.name} closeLabel="Close accuracy report" onClose={onClose} />
  );
  if (!level || !accuracy || !progress || accuracy.measurements === 0) {
    return (
      <section className="measurement-panel accuracy-panel" aria-label="Measurement accuracy">
        {header}
        <div className="measurement-fields">
          <p>{accuracy ? "Nothing is measured on this floor yet." : "This floor has no walls to measure."}</p>
          {accuracy && (
            <button type="button" className="button is-primary" onClick={onStartMeasuring}>
              Start measuring
            </button>
          )}
        </div>
      </section>
    );
  }
  const { measurements, checks, disagreement } = accuracy;
  const thicknesses = accuracy.thicknesses.map((check) => ({ check, ...thicknessResult(check) }));
  const broken = level.measurements.filter((measurement) => !agreesWithPlan(measurement));
  const brokenOpenings = level.openingMeasurements.filter((measurement) => !agreesWithPlan(measurement));
  const next = progress.next?.check && progress.next;
  return (
    <section className="measurement-panel accuracy-panel" aria-label="Measurement accuracy">
      {header}
      <div className="measurement-fields">
        <section>
          <h3>Do the measurements agree?</h3>
          <dl>
            <dt>
              {plural(measurements, "measurement")}, {plural(checks, "check")}
            </dt>
            <dd>{checks === 0 ? "Not checked yet" : `Within ${Math.max(1, Math.round(disagreement))} mm`}</dd>
          </dl>
          <p>
            {checks === 0
              ? "Each one places a wall, so none tests another. Any more will be checks."
              : `${measurements - checks} place the walls. The other ${checks === 1 ? "one tests" : `${checks} test`} them.`}
          </p>
          {fit && (fit.ok ? fit.furthest > 0 : broken.length > 0) && (
            <>
              <p>{fit.ok ? describeFit(fit) : `The walls can't all be moved to fit. ${fit.error}`}</p>
              {putOut.length > 0 && (
                <p>
                  {plural(putOut.length, "measurement")} of openings would then be out:{" "}
                  {putOut.map(({ measurement }) => `${spanName(measurement)} (${measurement.distance})`).join("; ")}.
                </p>
              )}
              {fitError && <p role="alert">{fitError}</p>}
              {fit.ok && (
                <button type="button" className="button" onClick={() => setFitError(onFitWalls())}>
                  Fit walls to measurements
                </button>
              )}
            </>
          )}
          {broken.length > 0 && (
            // Folded when long, as nearly all of them are out once a wall thickness changes
            <details open={broken.length <= 5} key={String(broken.length <= 5)}>
              <summary>
                The plan is out from {broken.length === 1 ? "this one" : `${broken.length} of them`} by more than the
                tolerance
              </summary>
              <ul>
                {broken.map((measurement) => (
                  <li key={measurement.id}>
                    <button type="button" className="link-button" onClick={() => onOpenMeasurement(measurement)}>
                      {spanName(measurement)}
                    </button>{" "}
                    {measurement.distance}, plan {Math.round(distanceInPlan(measurement) ?? 0)}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {brokenOpenings.length > 0 && (
            <details open={brokenOpenings.length <= 5} key={`openings ${brokenOpenings.length <= 5}`}>
              <summary>The plan is out from {plural(brokenOpenings.length, "measurement")} of openings</summary>
              <ul>
                {brokenOpenings.map((measurement) => (
                  <li key={measurement.id}>
                    <button type="button" className="link-button" onClick={() => onOpenMeasurement(measurement)}>
                      {spanName(measurement)}
                    </button>{" "}
                    {measurement.distance}, plan {Math.round(distanceInPlan(measurement) ?? 0)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
        <section>
          <h3>How accurate are the walls?</h3>
          <dl>
            {accuracy.directions
              .map(({ direction, worst }) => ({
                across: Math.abs(direction.towards.x) > Math.abs(direction.towards.y),
                worst,
              }))
              .sort((a, b) => Number(b.across) - Number(a.across))
              .map(({ across, worst }) => (
                <div key={String(across)}>
                  <dt>
                    {across ? "Left to right" : "Top to bottom"}
                    {worst && <small>Least certain: {itemPhrase(worst.line)}</small>}
                  </dt>
                  <dd>{worst ? `±${Math.max(1, Math.round(worst.error))} mm` : "Not measured"}</dd>
                </div>
              ))}
          </dl>
          <p>
            Likely error from the start corner{progress.done < progress.total ? ", of the walls measured so far" : ""}.
            Uneven walls aren't allowed for.
          </p>
        </section>
        {thicknesses.length > 0 && (
          <section>
            <h3>Wall thickness</h3>
            <dl>
              {thicknesses.map(({ check, text, framing, notable }) => (
                <div key={`${check.exterior} ${check.thickness}`}>
                  <dt>
                    {check.exterior ? "Exterior" : "Interior"} walls
                    <small>In the plan: {check.thickness} mm</small>
                    {framing !== undefined && (
                      <small>
                        Framing: {check.framing} mm, best estimate {framing}
                      </small>
                    )}
                  </dt>
                  <dd className={notable ? "is-notable" : undefined}>{text}</dd>
                </div>
              ))}
            </dl>
            {thicknesses.some(({ check }) => check.found) && (
              <p>
                {thicknesses.some(({ check, notable }) => check.found && notable)
                  ? "The best estimate from all the measurements differs from the plan. If you change the thickness, fit the walls again."
                  : "The best estimate from all the measurements. The plan is within what they can tell apart."}
              </p>
            )}
          </section>
        )}
        {next && (
          <section>
            <h3>
              Optional check {next.check!.number} of {next.check!.total}
            </h3>
            <p>{capitalise(spanName(next.span))}</p>
            <p>
              {describeCheck(next)}. {describeGain(next.check!)}.
            </p>
            <button type="button" className="button" onClick={() => onMeasure(next)}>
              Measure
            </button>
          </section>
        )}
        <section>
          <h3>Start corner</h3>
          <p>
            Where {itemPhrase(accuracy.corner.walls[0])} meets {itemPhrase(accuracy.corner.walls[1])}.{" "}
            <button type="button" className="link-button" onClick={onChangeCorner}>
              Change…
            </button>
          </p>
        </section>
      </div>
    </section>
  );
};
