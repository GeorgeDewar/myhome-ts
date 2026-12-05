import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";
import type { Change } from "./changeDescriptions";

/**
 * How a plan was replaced. Opening another plan starts afresh; a history change (undo, redo, or
 * a sync) replaces the plan's objects while the views keep going, finding their objects again by path.
 */
export type PlanReplacement = "open" | "history";

/**
 * The plan being edited, and its editor. The plan can be replaced as a whole, so anything that
 * keeps hold of the plan's objects must find them again after a replacement (see `targetPaths`).
 */
export class PlanDocument {
  #plan: Plan;
  #editor: PlanEditor;
  #version = 0;
  #opened = 0;
  #replacements = 0;
  #lastReplacement?: PlanReplacement;
  #lastChange?: Change;
  readonly #listeners = new Set<() => void>();

  constructor(plan: Plan) {
    this.#plan = plan;
    this.#editor = this.#editorFor(plan);
  }

  get plan() {
    return this.#plan;
  }

  get editor() {
    return this.#editor;
  }

  /** Changes whenever the plan is edited or replaced. */
  get version() {
    return this.#version;
  }

  /** Changes only when another plan is opened. */
  get opened() {
    return this.#opened;
  }

  /** Changes whenever the plan is replaced, for any reason. */
  get replacements() {
    return this.#replacements;
  }

  get lastReplacement() {
    return this.#lastReplacement;
  }

  /** What the latest edit did, such as "Move wall1"; undefined after a replacement. */
  get lastChange() {
    return this.#lastChange;
  }

  replace(plan: Plan, replacement: PlanReplacement) {
    this.#plan = plan;
    this.#editor = this.#editorFor(plan);
    this.#lastReplacement = replacement;
    this.#lastChange = undefined;
    this.#replacements++;
    if (replacement === "open") this.#opened++;
    this.#changed();
  }

  /** For `useSyncExternalStore`. */
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  getVersion = () => this.#version;

  #editorFor(plan: Plan) {
    return new PlanEditor(plan, (change) => {
      // Edits made through an editor for a plan that has since been replaced are ignored
      if (plan !== this.#plan) return;
      this.#lastChange = change;
      this.#changed();
    });
  }

  #changed() {
    this.#version++;
    for (const listener of this.#listeners) listener();
  }
}
