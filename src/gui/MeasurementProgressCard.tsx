import type { ReactNode } from "react";
import type { MeasurementProgress } from "../model/geom/measurementProgress";
import {
  isSuggestedOpening,
  suggestionTypes,
  type MeasuringProgress,
  type Suggestion,
  type SuggestionType,
} from "../model/geom/measurementSuggestions";
import { itemName } from "../model/itemNames";
import { describeCheck, describeGain } from "./describeCheck";
import "./MeasurementProgressCard.css";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const uncapitalise = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const typeNames: Record<SuggestionType, string> = {
  everything: "Everything",
  walls: "Walls",
  openings: "Openings",
  checks: "Checks",
};

/** What to measure next, and where. */
const describeNext = (next: Suggestion): { title: string; detail: string } => {
  if (isSuggestedOpening(next)) {
    const where = next.room ? `From ${next.room.name}, at the dashed line` : "At the dashed line";
    return {
      title: `Next: ${itemName(next.opening)}`,
      detail: next.broken ? `${where}. The plan disagrees with what was measured.` : where,
    };
  }
  if (!next.check)
    return { title: `Next: ${next.room?.name ?? "area without a room"}`, detail: "Along the dashed line" };
  const number = `Optional check ${next.check.number} of ${next.check.total}`;
  const where = `${describeCheck(next)}, along the dashed line. ${describeGain(next.check)}.`;
  return next.check.minor
    ? { title: "Good enough to stop here", detail: `${number}: ${uncapitalise(where)}` }
    : { title: number, detail: where };
};

const describeNone = ({ type, total, done, walls, openings }: MeasuringProgress): { title: string; detail: string } => {
  if (type === "checks") {
    return {
      title: "No checks to suggest",
      detail: walls.done < walls.total ? "Measure more of the walls first" : "No others would help much",
    };
  }
  if (type === "openings") {
    return { title: total === 0 ? "No openings to measure" : "All openings measured", detail: "Sizes and positions" };
  }
  const isDone = done === total;
  const rest = walls.done === walls.total && openings.total > 0 && type === "everything" && walls.angled === 0;
  return {
    title: isDone ? "All measured" : "Nothing to suggest",
    detail: rest ? "Walls and openings" : remainder(walls),
  };
};

/** What to do when no walls are left that can be suggested, though the level may not be finished. */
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
  onChangeType,
  message,
  choosing,
  onMeasure,
  onSkip,
  onCancelChoosing,
  children,
}: {
  levelName: string;
  progress: MeasuringProgress;
  onChangeType: (type: SuggestionType) => void;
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
  const { type, total, done, next } = progress;
  const { title, detail } = next ? describeNext(next) : describeNone(progress);
  // Only a finished level is 100%
  const percent = total === 0 ? 100 : Math.floor((done / total) * 100);
  return (
    <section className="measurement-progress" aria-label="Measuring progress">
      <div className="measurement-progress-count">
        <label>
          Suggest
          <select value={type} onChange={(event) => onChangeType(event.target.value as SuggestionType)}>
            {suggestionTypes.map((value) => (
              <option key={value} value={value}>
                {typeNames[value]}
              </option>
            ))}
          </select>
        </label>
        <span>{type === "checks" ? levelName : `${levelName} · ${done} of ${total} · ${percent}%`}</span>
      </div>
      {type !== "checks" && (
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
      )}
      <div className="measurement-progress-next">
        <div role="status">
          <strong>{choosing ? "Choose the start corner" : title}</strong>
          <span>{message ?? (choosing ? "It is taken as correct, and walls move from it" : detail)}</span>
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
