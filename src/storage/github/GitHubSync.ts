import type { Plan } from "../../model/Plan";
import type { PlanDocument } from "../../model/PlanDocument";
import { formatPlanJson } from "../../model/json/formatPlanJson";
import { DivergedError, type PlanRepository } from "./PlanRepository";

export type SyncState =
  /** Every change is committed, and GitHub has them all. */
  | "synced"
  /** Committing or pushing, or waiting to push. */
  | "saving"
  /** Committed on this device, but GitHub couldn't be reached. Pushing is tried again later. */
  | "offline"
  /** GitHub has changes this device hasn't, and this device has its own. Nothing more is pushed. */
  | "stopped"
  | "error";

export type SyncStatus = { repository: string; state: SyncState; message?: string };

/** How long after the last commit to push, so that a run of edits goes up together. */
export const PUSH_DELAY_MS = 30_000;
const RETRY_DELAY_MS = 60_000;

/**
 * Commits every change to the document's plan in the repository, and pushes after a pause. It stops
 * when another plan is opened.
 */
export class GitHubSync {
  #plan: Plan;
  #status: SyncStatus;
  #committing = false;
  #again = false;
  #pushTimer?: ReturnType<typeof setTimeout>;
  #pushing?: Promise<void>;
  #stopped = false;
  readonly #listeners = new Set<(status: SyncStatus) => void>();
  readonly #unsubscribe: () => void;
  readonly #onHide = () => {
    if (document.visibilityState === "hidden") void this.pushNow();
  };

  constructor(
    private readonly planDocument: PlanDocument,
    readonly repository: PlanRepository,
  ) {
    this.#plan = planDocument.plan;
    this.#status = { repository: repository.fullName, state: "synced" };
    this.#unsubscribe = planDocument.subscribe(() => this.#changed());
    document.addEventListener("visibilitychange", this.#onHide);
  }

  get status() {
    return this.#status;
  }

  subscribe(listener: (status: SyncStatus) => void) {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  stop() {
    this.#stopped = true;
    this.#unsubscribe();
    document.removeEventListener("visibilitychange", this.#onHide);
    clearTimeout(this.#pushTimer);
  }

  #setStatus(state: SyncState, message?: string) {
    if (this.#status.state === "stopped" && state !== "stopped") return;
    this.#status = { repository: this.repository.fullName, state, message };
    for (const listener of this.#listeners) listener(this.#status);
  }

  #changed() {
    if (this.#stopped) return;
    if (this.planDocument.plan !== this.#plan) {
      // Another plan was opened; a history change (undo, redo) stays with this repository
      if (this.planDocument.lastReplacement === "open") {
        this.stop();
        return;
      }
      this.#plan = this.planDocument.plan;
    }
    void this.commit();
  }

  /** Commits the plan as it is now. Changes made meanwhile are committed straight after. */
  async commit(message = "Edit plan") {
    if (this.#committing) {
      this.#again = true;
      return;
    }
    this.#committing = true;
    this.#setStatus("saving");
    try {
      do {
        this.#again = false;
        const text = await formatPlanJson(this.planDocument.plan);
        await this.repository.commit(text, message);
      } while (this.#again && !this.#stopped);
      this.#schedulePush(PUSH_DELAY_MS);
    } catch (error) {
      console.error("Failed to commit the plan", error);
      this.#setStatus("error", `Couldn't save the change: ${String(error)}`);
    } finally {
      this.#committing = false;
    }
  }

  #schedulePush(delay: number) {
    clearTimeout(this.#pushTimer);
    if (this.#stopped) return;
    this.#pushTimer = setTimeout(() => void this.pushNow(), delay);
  }

  /** Pushes any commits GitHub hasn't got. */
  async pushNow(): Promise<void> {
    clearTimeout(this.#pushTimer);
    if (this.#pushing) return this.#pushing;
    this.#pushing = (async () => {
      try {
        if (!(await this.repository.hasUnpushed())) {
          if (!this.#committing) this.#setStatus("synced");
          return;
        }
        this.#setStatus("saving");
        await this.repository.push();
        console.info("Pushed to GitHub", this.repository.fullName);
        if (!this.#committing) this.#setStatus("synced");
      } catch (error) {
        if (error instanceof DivergedError) {
          this.#setStatus("stopped", error.message);
          clearTimeout(this.#pushTimer);
          return;
        }
        console.warn("Failed to push the plan", error);
        this.#setStatus("offline", `Saved on this device, but couldn't reach GitHub: ${String(error)}`);
        this.#schedulePush(RETRY_DELAY_MS);
      } finally {
        this.#pushing = undefined;
      }
    })();
    return this.#pushing;
  }
}
