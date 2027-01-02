import { X } from "lucide-react";
import type { JsonSuggestion } from "../model/json/Document";
import { suggestionNames, type PlanCompleteness } from "../model/suggestions";
import "./MeasurementProgressCard.css";
import "./SuggestionCard.css";

/** Why to do each thing, or how, and the button that starts it. */
const details: Record<JsonSuggestion, { text: string; action: string }> = {
  walls: { text: "Start with the outside walls, then divide them up inside.", action: "Draw walls" },
  rooms: { text: "Name the areas inside the walls, so each can have its own finishes.", action: "Add rooms" },
  openings: { text: "Place an opening in a wall, then edit it to put a door or window in it.", action: "Add openings" },
  roof: { text: "Pick the areas of the top floor that it covers.", action: "Add roof" },
  cladding: { text: "The outside walls are bare framing until they have some.", action: "Choose" },
  linings: { text: "The rooms show bare framing until they are lined.", action: "Choose" },
  floorStructure: { text: "A concrete slab, or joists with decking on them.", action: "Choose" },
  floorCoverings: { text: "Carpet or vinyl, for the whole plan or room by room.", action: "Choose" },
  lights: { text: "See how each room looks after dark.", action: "Add lights" },
  location: { text: "So that the sun shines from the right direction.", action: "Set location" },
};

/** What to add to the plan next, and how much has been. */
export function SuggestionCard({
  completeness: { done, total },
  suggestion,
  view,
  onStart,
  onSkip,
  onHide,
}: {
  completeness: PlanCompleteness;
  suggestion: JsonSuggestion;
  view: "2d" | "3d";
  onStart: () => void;
  onSkip: () => void;
  onHide: () => void;
}) {
  const { text, action } = details[suggestion];
  const remaining = total - done;
  return (
    <section className={`measurement-progress suggestion-card is-${view}`} aria-label="Suggestion">
      <div className="measurement-progress-count">
        <span>
          {remaining} suggested {remaining === 1 ? "step" : "steps"} remaining ({done} done)
        </span>
        <button
          type="button"
          className="suggestion-card-hide"
          aria-label="Hide suggestions"
          title="Hide suggestions. Show them again from the View menu."
          onClick={onHide}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div
        className="measurement-progress-bar"
        role="progressbar"
        aria-label="Plan completeness"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
      >
        <div style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <div className="measurement-progress-next">
        <div role="status">
          <strong>Suggestion: {suggestionNames[suggestion].replace(/^./, (letter) => letter.toLowerCase())}</strong>
          <span>{text}</span>
        </div>
      </div>
      <div className="suggestion-card-actions">
        <button type="button" className="is-quiet" title="Don't suggest this for this plan again" onClick={onSkip}>
          Skip
        </button>
        <button type="button" onClick={onStart}>
          {action}
        </button>
      </div>
    </section>
  );
}
