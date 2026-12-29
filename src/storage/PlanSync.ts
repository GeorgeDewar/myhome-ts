import { losesDataOnSaving, Plan, PLAN_FORMAT_VERSION } from "../model/Plan";
import type { PlanDocument } from "../model/PlanDocument";
import { change, commitMessage, type Change } from "../model/changeDescriptions";
import type { JsonPlan } from "../model/json/Document";
import { formatPlanJsonText } from "../model/json/formatPlanJson";
import { texturesUsed } from "../model/textureFiles";
import { DivergedError, SignInNeededError, type PlaceName } from "./place";
import type { PlanRepository } from "./PlanRepository";

export type SyncState =
  /** Every change is committed, and the remote, if there is one, has them all. */
  | "synced"
  /** Committing or pushing, or waiting to. */
  | "saving"
  /** Looking for changes on the remote, or bringing them in. */
  | "fetching"
  /** Committed on this device, but the remote couldn't be reached. Pushing is tried again later. */
  | "offline"
  /** Saved on this device, but the remote needs signing in to again. Pushing is tried again later. */
  | "signedOut"
  /** The remote has changes this device hasn't, and this device has its own. Nothing more is pushed. */
  | "stopped"
  | "error"
  /** Another tab or window is syncing the plan, so this one isn't. Set by the app, not by `PlanSync`. */
  | "elsewhere"
  /** The plan was saved by a newer version of the app, which this one may misread, so nothing is saved. */
  | "outdated";

export type SyncStatus = {
  place: PlaceName;
  /** The plan's full name there, such as `owner/name` on GitHub. */
  plan: string;
  state: SyncState;
  /** What went wrong: the error when offline or signed out, or what to do when stopped or not saved. */
  message?: string;
  /** The summary of the action Undo would undo, if there is one. */
  undo?: string;
  /** The summary of the action Redo would redo, if there is one. */
  redo?: string;
};

/**
 * How long changes must pause before they are committed, so that a run of the same action, such as
 * nudging with a held arrow key, makes one commit. A different action commits the one before at once.
 */
export const COMMIT_DELAY_MS = 500;
/** How long after the last commit to push. One push runs at a time; commits made meanwhile follow it. */
export const PUSH_DELAY_MS = 2_000;
/** How often to look for changes from other devices while the page is showing. */
export const FETCH_INTERVAL_MS = 30_000;
const RETRY_DELAY_MS = 60_000;
/** How many commits to read for the undo history when opening. */
const HISTORY_DEPTH = 200;
/** The message for a change from a history replacement made elsewhere. */
const HISTORY_CHANGE = "Return to another version";
/** The message for changes saved on this device earlier but never committed. */
export const UNDESCRIBED_CHANGE = "Save earlier changes";
/** Shown when the plan was saved by a newer version of the app. */
export const OUTDATED_MESSAGE =
  "This plan was saved by a newer version of MyHome, which this version may misread, so nothing is saved. Reload to update.";
/** Shown when the plan has data that this version of the app doesn't read. */
export const INCOMPLETE_MESSAGE =
  "This plan has data that this version of MyHome doesn't read, probably from a newer version, so nothing is saved, to keep from losing it. Reload to update.";
/** The trailer of a commit upgrading the plan's file format, at which undo stops. */
const UPGRADE_TRAILER = "Upgrade";

/** The commit for a plan upgraded from an older file format when read, if it was. */
const upgradeCommit = (plan: Plan): Work | undefined => {
  const format = plan.format;
  if (!format || format.upgrades.length === 0) return undefined;
  const summary = `Upgrade to format ${PLAN_FORMAT_VERSION}`;
  return {
    kind: "commit",
    json: JSON.stringify(plan.toJson()),
    message: [summary, format.upgrades.map((step) => `- ${step}`).join("\n")].join("\n\n"),
    summary,
    trailers: { [UPGRADE_TRAILER]: `${format.from} to ${PLAN_FORMAT_VERSION}` },
  };
};

/** One action's changes, not yet committed: what they did, and the plan after them, as JSON. */
type Action = { changes: Change[]; json: string; alone: boolean };
/** A commit on the undo or redo list. */
type HistoryEntry = { oid: string; parent?: string; summary: string };
type Work =
  /** A commit of a plan, given as JSON. An undo or redo moves its entry between the lists. */
  | {
      kind: "commit";
      json: string;
      message: string;
      summary: string;
      trailers?: Record<string, string>;
      moves?: "undo" | "redo";
    }
  /** An undo or redo asked for when the document was at `version`, done only if it still is. */
  | { kind: "undo" | "redo"; version: number }
  /** Moves this copy's branch to the remote's, whose plan is already shown. */
  | { kind: "fastForward" };

/** The "Key: value" lines that end a commit message, if it has a body. */
export const trailers = (message: string): Record<string, string> => {
  const paragraphs = message.trim().split(/\n\s*\n/);
  if (paragraphs.length < 2) return {};
  const result: Record<string, string> = {};
  for (const line of paragraphs.at(-1)!.split("\n")) {
    const match = /^([A-Za-z][A-Za-z-]*): (.+)$/.exec(line.trim());
    if (!match) return {};
    result[match[1]] = match[2];
  }
  return result;
};

const withTrailers = (message: string, values: Record<string, string> = {}) => {
  const lines = Object.entries(values).map(([key, value]) => `${key}: ${value}`);
  return lines.length > 0 ? `${message}\n\n${lines.join("\n")}` : message;
};

/**
 * Commits each action on the document's plan in the repository, pushes soon after, and brings in changes
 * from other devices while it can; a plan kept only in this browser is just committed. Changes with the same summary in a row, less than `COMMIT_DELAY_MS`
 * apart, are one action. Undo and redo restore earlier versions as new commits. It stops when another plan
 * is opened.
 */
export class PlanSync {
  #plan: Plan;
  #status: SyncStatus;
  /** The action still going on, which is committed once it pauses or another starts. */
  #action?: Action;
  #actionTimer?: ReturnType<typeof setTimeout>;
  /** Work on the repository, in order. Work that fails stays here, to be tried again. */
  #queue: Work[] = [];
  #working?: Promise<void>;
  #undo: HistoryEntry[] = [];
  #redo: HistoryEntry[] = [];
  /** Set while this replaces the document's plan, so that the replacement isn't committed as a change. */
  #replacing = false;
  #pushTimer?: ReturnType<typeof setTimeout>;
  #pushing?: Promise<void>;
  /** Whether this copy has commits the remote hasn't, as far as is known. */
  #unpushed = false;
  /** Why the last push failed, until one succeeds. */
  #pushError?: string;
  /** Why the remote needs signing in to again, until it is used successfully. */
  #signInNeeded?: string;
  /** Why the last work on the repository failed, until it succeeds. */
  #workError?: string;
  /** Set when syncing has stopped for good, saying why. */
  #halted?: { state: "stopped" | "outdated"; message: string };
  /** Set when a push is asked for during one, which may have already looked for commits to push. */
  #pushAgain = false;
  #fetchTimer?: ReturnType<typeof setInterval>;
  #checking = false;
  #stopped = false;
  readonly #listeners = new Set<(status: SyncStatus) => void>();
  readonly #unsubscribe: () => void;
  readonly #onVisibility = () => {
    if (document.visibilityState === "hidden") void this.flush().then(() => this.pushNow());
    else void this.check();
  };
  readonly #onFocus = () => void this.check();

  constructor(
    private readonly planDocument: PlanDocument,
    readonly repository: PlanRepository,
  ) {
    this.#plan = planDocument.plan;
    this.#status = { place: repository.place, plan: repository.fullName, state: "synced" };
    this.#unsubscribe = planDocument.subscribe(() => this.#changed());
    document.addEventListener("visibilitychange", this.#onVisibility);
  }

  get status() {
    return this.#status;
  }

  /** Calls `listener` with the status now, which may have changed since syncing started, and as it changes. */
  subscribe(listener: (status: SyncStatus) => void) {
    this.#listeners.add(listener);
    listener(this.#status);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Reads the undo history, commits the plan as it is now (with `message`, or as changes saved earlier),
   * brings in changes from the remote, pushes, and starts looking for changes from other devices.
   */
  async start(message = UNDESCRIBED_CHANGE) {
    if (losesDataOnSaving(this.planDocument.plan)) {
      this.#outdated(this.planDocument.plan);
      return;
    }
    await this.#loadHistory();
    // An upgrade is committed on its own, before any changes
    const upgrade = upgradeCommit(this.planDocument.plan);
    if (upgrade) this.#queue.push(upgrade);
    await this.commit(message);
    if (this.#stopped || !this.repository.hasRemote) return;
    await this.check();
    this.#fetchTimer = setInterval(() => {
      if (document.visibilityState === "visible") void this.check();
    }, FETCH_INTERVAL_MS);
    window.addEventListener("focus", this.#onFocus);
    void this.pushNow();
  }

  /**
   * Stops syncing at once, dropping changes still waiting, as another tab has taken the plan over and
   * commits from here would clash with its own. Work already started finishes.
   */
  abandon() {
    clearTimeout(this.#actionTimer);
    this.#action = undefined;
    this.#queue.splice(this.#working ? 1 : 0);
    void this.stop();
  }

  /** Stops syncing. Changes still waiting are committed, and pushed when the repository is next opened. */
  stop(): Promise<void> {
    if (this.#stopped) return this.#working ?? Promise.resolve();
    const flushed = this.flush();
    this.#stopped = true;
    this.#unsubscribe();
    document.removeEventListener("visibilitychange", this.#onVisibility);
    window.removeEventListener("focus", this.#onFocus);
    clearTimeout(this.#pushTimer);
    clearInterval(this.#fetchTimer);
    return flushed;
  }

  /** Stops for good, saving nothing more, as `plan` is in a newer format or has data that this app doesn't read. */
  #outdated(plan: Plan) {
    this.#halted ??= { state: "outdated", message: plan.format?.newer ? OUTDATED_MESSAGE : INCOMPLETE_MESSAGE };
    this.abandon();
    this.#notify();
  }

  /** The state, worked out from what is going on, so that it can't be left behind by work that has ended. */
  #state(): Pick<SyncStatus, "state" | "message"> {
    if (this.#halted) return this.#halted;
    if (this.#workError) return { state: "error", message: this.#workError };
    const committing = this.#action !== undefined || this.#queue.some((work) => work.kind !== "fastForward");
    if (committing) return { state: "saving" };
    if (this.#signInNeeded !== undefined) return { state: "signedOut", message: this.#signInNeeded };
    if (this.#unpushed && this.#pushError) return { state: "offline", message: this.#pushError };
    if (this.#unpushed && (this.#pushing || this.#pushTimer)) return { state: "saving" };
    if (this.#checking || this.#queue.length > 0) return { state: "fetching" };
    return { state: "synced" };
  }

  /** Tells listeners the status, with what undo and redo would do now. */
  #notify() {
    const top = this.#undo.at(-1);
    const settled = !this.#action && this.#queue.length === 0;
    this.#status = {
      place: this.repository.place,
      plan: this.repository.fullName,
      ...this.#state(),
      undo: this.#action?.changes[0].summary ?? (settled && top?.parent ? top.summary : undefined),
      redo: settled ? this.#redo.at(-1)?.summary : undefined,
    };
    for (const listener of this.#listeners) listener(this.#status);
  }

  /**
   * Builds the undo and redo lists from the latest commits, whichever device made them, stopping at an
   * undo or redo that doesn't fit.
   */
  async #loadHistory() {
    let undo: HistoryEntry[] = [];
    let redo: HistoryEntry[] = [];
    for (const commit of (await this.repository.log(HISTORY_DEPTH)).reverse()) {
      const values = trailers(commit.message);
      const consistent =
        (values.Undoes === undefined || undo.at(-1)?.oid === values.Undoes) &&
        (values.Redoes === undefined || redo.at(-1)?.oid === values.Redoes);
      // An upgrade wasn't the user's doing, and undoing it would only bring back the old format
      if (!consistent || values[UPGRADE_TRAILER]) {
        undo = [];
        redo = [];
      } else if (values.Undoes) redo.push(undo.pop()!);
      else if (values.Redoes) undo.push(redo.pop()!);
      else {
        undo.push({ oid: commit.oid, parent: commit.parent, summary: commit.message.split("\n")[0] });
        redo = [];
      }
    }
    this.#undo = undo;
    this.#redo = redo;
    this.#notify();
  }

  #changed() {
    if (this.#stopped) return;
    if (this.#replacing) {
      this.#plan = this.planDocument.plan;
      return;
    }
    let latest = this.planDocument.lastChange ?? change(UNDESCRIBED_CHANGE);
    // A history change is never joined with another
    let alone = false;
    if (this.planDocument.plan !== this.#plan) {
      // Another plan was opened; a history change stays with this repository
      if (this.planDocument.lastReplacement === "open") {
        void this.stop();
        return;
      }
      this.#plan = this.planDocument.plan;
      latest = change(HISTORY_CHANGE);
      alone = true;
    }
    // The plan has already changed, so it is kept as it is after each change, for committing the action
    // as it was before another starts
    const json = JSON.stringify(this.#plan.toJson());
    const action = this.#action;
    if (action && !alone && !action.alone && action.changes[0].summary === latest.summary) {
      action.changes.push(latest);
      action.json = json;
    } else {
      this.#queueAction();
      this.#action = { changes: [latest], json, alone };
      if (this.#queue.length > 0) void this.#work();
    }
    clearTimeout(this.#actionTimer);
    this.#actionTimer = setTimeout(() => void this.flush(), COMMIT_DELAY_MS);
    this.#notify();
  }

  #queueAction() {
    clearTimeout(this.#actionTimer);
    this.#actionTimer = undefined;
    const action = this.#action;
    if (!action) return;
    this.#action = undefined;
    this.#queue.push({
      kind: "commit",
      json: action.json,
      message: commitMessage(action.changes) ?? UNDESCRIBED_CHANGE,
      summary: action.changes[0].summary,
    });
  }

  /** Commits the action going on now, and does any other work still waiting. */
  flush(): Promise<void> {
    this.#queueAction();
    return this.#work();
  }

  /** Commits the plan as it is now with a message, after any changes still waiting. */
  commit(message = UNDESCRIBED_CHANGE): Promise<void> {
    this.#queueAction();
    this.#queue.push({ kind: "commit", json: JSON.stringify(this.#plan.toJson()), message, summary: message });
    return this.#work();
  }

  /** Undoes the latest action, after committing any still going on. */
  undo(): Promise<void> {
    return this.#travel("undo");
  }

  /** Redoes the latest action undone. */
  redo(): Promise<void> {
    return this.#travel("redo");
  }

  #travel(kind: "undo" | "redo") {
    if (this.#stopped) return Promise.resolve();
    this.#queueAction();
    this.#queue.push({ kind, version: this.planDocument.version });
    return this.#work();
  }

  #work(): Promise<void> {
    if (this.#working) return this.#working;
    // Started after a tick, so that it is recorded as working before it can finish, even with nothing to do
    const working = Promise.resolve()
      .then(() => this.#runQueue())
      .then((done) => {
        this.#working = undefined;
        this.#notify();
        // Work queued as this was finishing
        if (done && this.#queue.length > 0) return this.#work();
      });
    this.#working = working;
    this.#notify();
    return working;
  }

  /** Does the work queued, returning whether it all succeeded. */
  async #runQueue() {
    try {
      while (this.#queue.length > 0) {
        await this.#do(this.#queue[0]);
        this.#queue.shift();
        this.#workError = undefined;
        this.#notify();
      }
      this.#schedulePush(PUSH_DELAY_MS);
      return true;
    } catch (error) {
      // The work stays queued, and is tried again with the next change or when the page is hidden
      console.error("Failed to commit the plan", error);
      this.#workError = `Couldn't save the change: ${String(error)}`;
      return false;
    }
  }

  async #do(work: Work) {
    if (work.kind === "fastForward") {
      await this.repository.fastForward();
      this.#unpushed = false;
      // The remote's changes are undone like this device's
      await this.#loadHistory();
      return;
    }
    const commit = work.kind === "commit" ? work : await this.#restore(work.kind, work.version);
    if (!commit) return;
    // An undo or redo is done from here as a commit, so that if committing fails it is tried again as one
    this.#queue[0] = commit;
    const result = await this.repository.commit(
      await formatPlanJsonText(commit.json),
      withTrailers(commit.message, commit.trailers),
      texturesUsed(JSON.parse(commit.json) as JsonPlan),
    );
    if (result && this.repository.hasRemote) this.#unpushed = true;
    if (commit.moves === "undo") this.#redo.push(this.#undo.pop()!);
    else if (commit.moves === "redo") this.#undo.push(this.#redo.pop()!);
    else if (commit.trailers?.[UPGRADE_TRAILER]) {
      this.#undo = [];
      this.#redo = [];
    } else if (result) {
      this.#undo.push({ oid: result.oid, parent: result.parent, summary: commit.summary });
      this.#redo = [];
    }
  }

  /**
   * Shows the plan as it was before the latest action (undo), or after the latest undone (redo), and
   * returns the commit to make. Nothing happens if the plan has been edited since it was asked for.
   */
  async #restore(kind: "undo" | "redo", version: number) {
    const entry = (kind === "undo" ? this.#undo : this.#redo).at(-1);
    const oid = kind === "undo" ? entry?.parent : entry?.oid;
    if (!entry || !oid) return;
    const text = await this.repository.planAt(oid);
    if (text === undefined || this.planDocument.version !== version || this.#action) return;
    const plan = Plan.fromJson(JSON.parse(text));
    if (losesDataOnSaving(plan)) {
      this.#outdated(plan);
      return;
    }
    this.#replace(plan);
    const verb = kind === "undo" ? "Undo" : "Redo";
    return {
      kind: "commit" as const,
      // A version in an older format is saved in the current one
      json: plan.format?.upgrades.length ? JSON.stringify(plan.toJson()) : text,
      message: `${verb} ${entry.summary}`,
      trailers: { [kind === "undo" ? "Undoes" : "Redoes"]: entry.oid },
      summary: entry.summary,
      moves: kind,
    };
  }

  /** Shows a version of the plan from the repository, keeping the views and finding the selection again. */
  #replace(plan: Plan) {
    this.#replacing = true;
    try {
      this.planDocument.replace(plan, "history");
    } finally {
      this.#replacing = false;
    }
  }

  /**
   * Fetches the remote's branch, and shows its plan if it has moved on and this device has nothing of its own
   * waiting. If both have moved on, syncing stops.
   */
  async check() {
    if (!this.repository.hasRemote || this.#stopped || this.#halted || this.#checking || this.#busy()) return;
    this.#checking = true;
    this.#notify();
    try {
      const version = this.planDocument.version;
      const relation = await this.repository.fetch();
      this.#signInNeeded = undefined;
      if (relation === "diverged") {
        this.#halted = { state: "stopped", message: new DivergedError(this.repository.place).message };
        return;
      }
      this.#unpushed = relation === "ahead";
      // Commits that were never pushed, for whatever reason, are pushed now
      if (relation === "ahead") void this.pushNow();
      if (relation !== "behind") return;
      const remote = await this.repository.remoteHead();
      const text = remote && (await this.repository.planAt(remote));
      // Edits made meanwhile are left alone; pushing them reports the divergence if there is one
      if (text === undefined || this.#stopped || this.planDocument.version !== version || this.#busy()) return;
      const plan = Plan.fromJson(JSON.parse(text));
      if (losesDataOnSaving(plan)) {
        this.#outdated(plan);
        return;
      }
      this.#replace(plan);
      // Rebuilt from the remote's history once the copy has moved on to it
      this.#undo = [];
      this.#redo = [];
      this.#queue.push({ kind: "fastForward" });
      // Saved by an older version of the app on another device
      const upgrade = upgradeCommit(plan);
      if (upgrade) this.#queue.push(upgrade);
      console.info(`Updated from ${this.repository.place}`, this.repository.fullName);
      await this.#work();
    } catch (error) {
      // Offline, most likely; pushing reports the problems that matter, except signing in, which is needed
      // even without changes to push
      if (error instanceof SignInNeededError) this.#signInNeeded = error.reason ?? "";
      console.warn(`Couldn't check ${this.repository.place} for changes`, error);
      // A file that has gone no longer has the plan, though nothing has changed here
      if (!this.#unpushed && (await this.repository.hasUnpushed().catch(() => false))) {
        this.#unpushed = true;
        this.#pushError ??= error instanceof Error ? error.message : String(error);
      }
    } finally {
      this.#checking = false;
      this.#notify();
    }
  }

  #busy() {
    return this.#uncommitted() || this.#pushing !== undefined;
  }

  #schedulePush(delay: number) {
    clearTimeout(this.#pushTimer);
    this.#pushTimer = undefined;
    if (!this.repository.hasRemote || this.#stopped || this.#halted) return;
    this.#pushTimer = setTimeout(() => void this.pushNow(), delay);
    this.#notify();
  }

  /** Whether changes are waiting to be committed, or being committed. */
  #uncommitted() {
    return this.#action !== undefined || this.#queue.length > 0 || this.#working !== undefined;
  }

  /** Pushes any commits the remote hasn't got, then any made while pushing. */
  pushNow(): Promise<void> {
    clearTimeout(this.#pushTimer);
    this.#pushTimer = undefined;
    if (this.#pushing) {
      this.#pushAgain = true;
      return this.#pushing;
    }
    if (!this.repository.hasRemote || this.#halted) return Promise.resolve();
    this.#pushAgain = false;
    // Started after a tick, so that it is recorded as pushing before it can finish
    const pushing = Promise.resolve()
      .then(() => this.#push())
      .then(() => {
        this.#pushing = undefined;
        this.#notify();
        if (this.#pushAgain && !this.#stopped) return this.pushNow();
      });
    this.#pushing = pushing;
    this.#notify();
    return pushing;
  }

  async #push() {
    try {
      while (await this.repository.hasUnpushed()) {
        this.#unpushed = true;
        this.#notify();
        await this.repository.push();
        this.#signInNeeded = undefined;
        console.info(`Pushed to ${this.repository.place}`, this.repository.fullName);
      }
      this.#unpushed = false;
      this.#pushError = undefined;
    } catch (error) {
      // Pushing is tried again later instead
      this.#pushAgain = false;
      if (error instanceof DivergedError) {
        this.#halted = { state: "stopped", message: error.message };
        return;
      }
      console.warn("Failed to push the plan", error);
      if (error instanceof SignInNeededError) this.#signInNeeded = error.reason ?? "";
      this.#pushError = String(error);
      this.#schedulePush(RETRY_DELAY_MS);
    }
  }
}
