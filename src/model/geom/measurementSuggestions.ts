import type { Level } from "../Level";
import { suggestCheck } from "./checkSuggestions";
import type { MeasurementProgress, SuggestedSpan } from "./measurementProgress";
import { openingProgress, type OpeningProgress, type SuggestedOpening } from "./openingFigures";

/** What to suggest measuring: everything is the walls, then the openings, and then checks. */
export const suggestionTypes = ["everything", "walls", "openings", "checks"] as const;
export type SuggestionType = (typeof suggestionTypes)[number];

export type Suggestion = SuggestedSpan | SuggestedOpening;
export const isSuggestedOpening = (suggestion: Suggestion): suggestion is SuggestedOpening => "opening" in suggestion;

export type MeasuringProgress = {
  type: SuggestionType;
  /** How many walls and openings of the type chosen there are, and are measured. Checks have none to finish. */
  total: number;
  done: number;
  walls: MeasurementProgress;
  openings: OpeningProgress;
  next?: Suggestion;
};

/** What to measure next on a level of the type chosen, and how much of that is done. */
export const measuringProgress = (
  level: Level,
  walls: MeasurementProgress,
  type: SuggestionType,
  skipped: readonly string[],
): MeasuringProgress => {
  const openings = openingProgress(level, skipped);
  const wall = walls.next?.check ? undefined : walls.next;
  const check = () => (walls.next?.check ? walls.next : suggestCheck(level, skipped));
  const candidates: (Suggestion | undefined)[] =
    type === "walls"
      ? [wall]
      : type === "openings"
        ? [openings.next]
        : type === "checks"
          ? [check()]
          : [wall, openings.next, walls.next?.check && walls.next];
  // One put off comes after those of the other types too
  const [next] = candidates
    .filter((item) => item !== undefined)
    .sort((a, b) => skipped.indexOf(a.key) - skipped.indexOf(b.key));
  const counted =
    type === "walls" ? [walls] : type === "openings" ? [openings] : type === "checks" ? [] : [walls, openings];
  return {
    type,
    total: counted.reduce((sum, { total }) => sum + total, 0),
    done: counted.reduce((sum, { done }) => sum + done, 0),
    walls,
    openings,
    next,
  };
};
