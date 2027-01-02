import type { ReactNode } from "react";
import type { MeasurementProgress } from "../model/geom/measurementProgress";
import { describeCheck, describeGain } from "./describeCheck";
import "./MeasurementProgressCard.css";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const uncapitalise = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** What to do when nothing is left that can be suggested, though the level may not be finished. */
const remainder = ({ total, done, angled, broken }: MeasurementProgress) => {
  if (done === total) {
    return angled > 0
      ? `Wall positions only, without ${plural(angled, "line", "lines")} of walls at an angle`
      : "Wall positions only";
  }
  if (broken > 0) return `The plan disagrees with ${plural(broken, "measurement", "measurements")}, shown in red`;
  return "The walls left can't be reached across a room, but you can still measure to them";
};

/** How much of a level is measured, and what to measure next, shown while the Measure tool is in use. */
export function MeasurementProgressCard({
  levelName,
  progress,
  openings,
  message,
  choosing,
  onMeasure,
  onSkip,
  onCancelChoosing,
  children,
}: {
  levelName: string;
  progress: MeasurementProgress;
  /** How many of the level's openings are measured, which is apart from its walls. */
  openings: { total: number; done: number };
  /** Shown instead of where to measure, for a measurement already begun. */
  message?: string;
  /** Whether the corner to start from is being chosen on the plan. */
  choosing: boolean;
  onMeasure: () => void;
  onSkip: () => void;
  onCancelChoosing: () => void;
  /** Buttons for the tool itself. */
  children?: ReactNode;
}) {
  const { total, done, next } = progress;
  // Only a finished level is 100%
  const percent = total === 0 ? 100 : Math.floor((done / total) * 100);
  return (
    <section className="measurement-progress" aria-label="Measuring progress">
      <div className="measurement-progress-count">
        <span>
          {levelName} · {done} of {total} measured
        </span>
        <span>{percent}%</span>
      </div>
      <div
        className="measurement-progress-bar"
        role="progressbar"
        aria-label={`${levelName} measured`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div style={{ width: `${percent}%` }} />
      </div>
      {openings.total > 0 && (
        <div className="measurement-progress-openings">
          Openings · {openings.done} of {openings.total} measured
        </div>
      )}
      <div className="measurement-progress-next">
        <div role="status">
          <strong>
            {choosing
              ? "Choose the start corner"
              : next?.check
                ? next.check.minor
                  ? "Good enough to stop here"
                  : `Optional check ${next.check.number} of ${next.check.total}`
                : next
                  ? `Next: ${next.room?.name ?? "area without a room"}`
                  : done === total
                    ? "All measured"
                    : "Nothing to suggest"}
          </strong>
          <span>
            {message ??
              (choosing
                ? "It is taken as correct, and walls move from it"
                : next?.check
                  ? `${next.check.minor ? `Optional check ${next.check.number} of ${next.check.total}: ${uncapitalise(describeCheck(next))}` : describeCheck(next)}, along the dashed line. ${describeGain(next.check)}.`
                  : next
                    ? "Along the dashed line"
                    : remainder(progress))}
          </span>
        </div>
        {choosing ? (
          <button type="button" onClick={onCancelChoosing}>
            Cancel
          </button>
        ) : (
          next && (
            <>
              <button type="button" className="is-quiet" title="Leave this one until later" onClick={onSkip}>
                Skip
              </button>
              <button type="button" onClick={onMeasure}>
                Measure
              </button>
            </>
          )
        )}
      </div>
      {!choosing && children && <div className="measurement-progress-tools">{children}</div>}
    </section>
  );
}
