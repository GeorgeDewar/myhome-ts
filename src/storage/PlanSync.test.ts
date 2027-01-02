// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import testPlan from "../testData/McKeefry.json";
import { Plan } from "../model/Plan";
import { formatPlanJson } from "../model/json/formatPlanJson";
import { PlanDocument } from "../model/PlanDocument";
import { COMMIT_DELAY_MS, FETCH_INTERVAL_MS, PlanSync, INCOMPLETE_MESSAGE, PUSH_DELAY_MS, trailers } from "./PlanSync";
import { DivergedError, SignInNeededError } from "./place";
import type { PlanRepository, Relation } from "./PlanRepository";
import { PLAN_FORMAT_VERSION } from "../model/Plan";

type FakeCommit = { oid: string; parent?: string; text: string; message: string };

/** Stands in for the repository: a branch on this device, and GitHub's. */
function fakeRepository() {
  let local: FakeCommit[] = [];
  let github: FakeCommit[] = [];
  let fetched: string | undefined;
  let next = 1;
  const make = (text: string, message: string, parent?: string) => ({ oid: `c${next++}`, parent, text, message });
  const fake = {
    place: "GitHub" as const,
    hasRemote: true,
    fullName: "owner/plan",
    pushError: undefined as Error | undefined,
    commitError: undefined as Error | undefined,
    /** This device's commits, oldest first. */
    get commits() {
      return local;
    },
    /** How many commits GitHub has. */
    get pushed() {
      return github.length;
    },
    /** Another device pushes a plan. */
    pushFromElsewhere(text: string, message = "Elsewhere") {
      github = [...github, make(text, message, github.at(-1)?.oid)];
    },
    async commit(text: string, message: string) {
      if (fake.commitError) throw fake.commitError;
      const parent = local.at(-1);
      if (parent?.text === text) return undefined;
      const commit = make(text, message, parent?.oid);
      local = [...local, commit];
      return { oid: commit.oid, parent: parent?.oid };
    },
    async hasUnpushed() {
      return local.length > 0 && local.at(-1)!.oid !== fetched;
    },
    async push() {
      if (fake.pushError) throw fake.pushError;
      if (github.length > 0 && !local.some((commit) => commit.oid === github.at(-1)!.oid))
        throw new DivergedError("GitHub");
      github = [...local];
      fetched = github.at(-1)?.oid;
    },
    async fetch() {
      fetched = github.at(-1)?.oid;
      return fake.relation();
    },
    async remoteHead() {
      return fetched;
    },
    async relation(): Promise<Relation> {
      const head = local.at(-1)?.oid;
      if (head === fetched) return "same";
      if (!fetched || local.some((commit) => commit.oid === fetched)) return "ahead";
      if (!head || github.some((commit) => commit.oid === head)) return "behind";
      return "diverged";
    },
    async fastForward() {
      local = [...github];
    },
    async planAt(oid: string) {
      return [...local, ...github].find((commit) => commit.oid === oid)?.text;
    },
    async log(depth: number) {
      return local
        .slice(-depth)
        .reverse()
        .map(({ oid, parent, message }) => ({ oid, parent, message }));
    },
  };
  return fake;
}

/** A commit message without its trailers. */
const withoutTrailers = (message: string) => message.replace(/\n\n([A-Za-z-]+: .+\n?)+$/, "");

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
};

/** Waits for changes to pause long enough to be committed. */
const committed = () => vi.advanceTimersByTimeAsync(COMMIT_DELAY_MS);

describe("PlanSync", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  // For tests where a failure is logged on purpose
  const expectLogged = (method: "error" | "warn") => vi.spyOn(console, method).mockImplementation(() => undefined);

  const setUp = (repository = fakeRepository(), plan: unknown = testPlan) => {
    const planDocument = new PlanDocument(Plan.fromJson(plan));
    const sync = new PlanSync(planDocument, repository as unknown as PlanRepository);
    const building = () => planDocument.plan.buildings[0];
    const rename = (name: string) => planDocument.editor.updateBuilding(building(), { name });
    const nudge = () => planDocument.editor.moveBuilding(building(), [10, 0]);
    const text = () => formatPlanJson(planDocument.plan);
    return { planDocument, repository, sync, rename, nudge, text };
  };

  it("commits changes once they pause, and pushes soon after", async () => {
    const { repository, sync, rename } = setUp();
    rename("First");
    await settle();
    expect(repository.commits).toHaveLength(0);
    expect(sync.status.state).toBe("saving");
    await committed();
    expect(repository.commits).toHaveLength(1);
    expect(repository.commits[0].text).toContain('"name": "First"');
    expect(trailers(repository.commits[0].message)).toEqual({});
    expect(repository.pushed).toBe(0);
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(repository.pushed).toBe(1);
    expect(sync.status.state).toBe("synced");
  });

  it("pushes commits GitHub hasn't got when it checks for changes", async () => {
    const { repository, sync, rename } = setUp();
    const logged = expectLogged("warn");
    repository.pushError = new Error("offline");
    rename("First");
    await committed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    repository.pushError = undefined;
    await sync.check();
    await settle();
    expect(repository.pushed).toBe(1);
    expect(sync.status.state).toBe("synced");
    expect(logged).toHaveBeenCalled();
  });

  it("carries on saving after being asked to save with nothing waiting, as when the page is hidden", async () => {
    const { repository, sync, rename } = setUp();
    await sync.start("Add plan");
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    await sync.flush();
    rename("First");
    await committed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(repository.commits.map((commit) => commit.message.split("\n")[0])).toEqual([
      "Add plan",
      "Rename House to First",
    ]);
    expect(sync.status.state).toBe("synced");
  });

  it("only commits a plan kept in the browser, which has nowhere to push to", async () => {
    const { repository, sync, rename } = setUp(Object.assign(fakeRepository(), { hasRemote: false }));
    await sync.start("New plan");
    rename("First");
    await committed();
    expect(sync.status.state).toBe("synced");
    await vi.advanceTimersByTimeAsync(FETCH_INTERVAL_MS);
    expect(repository.commits).toHaveLength(2);
    expect(repository.pushed).toBe(0);
  });

  it("makes one commit for a run of the same action", async () => {
    const { repository, nudge, text } = setUp();
    for (let i = 1; i <= 20; i++) {
      nudge();
      await vi.advanceTimersByTimeAsync(COMMIT_DELAY_MS / 10);
    }
    await committed();
    expect(repository.commits).toHaveLength(1);
    expect(withoutTrailers(repository.commits[0].message)).toBe("Move House\n\n- Move building House");
    expect(repository.commits[0].text).toBe(await text());
  });

  it("commits each action on its own, as the plan was after it", async () => {
    const { repository, rename, nudge, text } = setUp();
    const before = await text();
    rename("First");
    nudge();
    rename("Second");
    await committed();
    expect(repository.commits.map((commit) => withoutTrailers(commit.message))).toEqual([
      "Rename House to First\n\n- Rename building House to First",
      "Move First\n\n- Move building First",
      "Rename First to Second\n\n- Rename building First to Second",
    ]);
    // The first commit is the rename alone, without the move made straight after it
    expect(repository.commits[0].text).toBe(before.replace('"name": "House"', '"name": "First"'));
    expect(repository.commits[2].text).toBe(await text());
  });

  it("keeps a commit that failed, and makes it with the next change", async () => {
    const { repository, sync, rename, nudge } = setUp();
    const logged = expectLogged("error");
    repository.commitError = new Error("quota exceeded");
    rename("First");
    await committed();
    expect(repository.commits).toHaveLength(0);
    expect(sync.status.state).toBe("error");
    repository.commitError = undefined;
    nudge();
    await committed();
    expect(repository.commits.map((commit) => commit.message.split("\n")[0])).toEqual([
      "Rename House to First",
      "Move First",
    ]);
    expect(logged).toHaveBeenCalled();
  });

  it("stops syncing when GitHub has changes from elsewhere", async () => {
    const { repository, sync, rename } = setUp();
    repository.pushError = new DivergedError("GitHub");
    rename("First");
    await committed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(sync.status.state).toBe("stopped");
    repository.pushError = undefined;
    await vi.advanceTimersByTimeAsync(10 * PUSH_DELAY_MS);
    expect(repository.pushed).toBe(0);
  });

  it("asks to sign in again when GitHub turns the sign-in down, until it is used again", async () => {
    const { repository, sync, rename } = setUp();
    expectLogged("warn");
    repository.pushError = new SignInNeededError("GitHub", "GitHub sign-in failed: bad_refresh_token");
    rename("First");
    await committed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(sync.status).toMatchObject({ state: "signedOut", message: "GitHub sign-in failed: bad_refresh_token" });
    repository.pushError = undefined;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sync.status.state).toBe("synced");
  });

  it("keeps the commits and tries again when GitHub can't be reached", async () => {
    const { repository, sync, rename } = setUp();
    const logged = expectLogged("warn");
    repository.pushError = new Error("offline");
    rename("First");
    await committed();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(sync.status.state).toBe("offline");
    repository.pushError = undefined;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(repository.pushed).toBe(1);
    expect(sync.status.state).toBe("synced");
    expect(logged).toHaveBeenCalled();
  });

  it("drops changes still waiting when abandoned for another tab", async () => {
    const { repository, sync, rename } = setUp();
    await sync.start("Add plan");
    rename("First");
    sync.abandon();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(repository.commits.map((commit) => commit.message)).toEqual(["Add plan"]);
    expect(repository.pushed).toBe(1);
  });

  it("stops when another plan is opened", async () => {
    const { planDocument, repository, rename } = setUp();
    planDocument.replace(Plan.fromJson(testPlan), "open");
    await committed();
    rename("Ignored");
    await committed();
    expect(repository.commits).toHaveLength(0);
  });

  it("commits a change still waiting when another plan is opened", async () => {
    const { planDocument, repository, rename } = setUp();
    rename("Last");
    planDocument.replace(Plan.fromJson({ ...testPlan, buildings: [] }), "open");
    await committed();
    expect(repository.commits).toHaveLength(1);
    expect(repository.commits[0].text).toContain('"name": "Last"');
  });

  describe("undo and redo", () => {
    const started = async () => {
      const setup = setUp();
      await setup.sync.start("Add plan");
      return setup;
    };

    it("restore earlier versions as new commits, naming the commit they act on", async () => {
      const { repository, sync, rename, nudge, text } = await started();
      const original = await text();
      expect(sync.status.undo).toBeUndefined();
      rename("First");
      await committed();
      const renamed = await text();
      nudge();
      await committed();
      const moved = await text();
      expect(sync.status).toMatchObject({ undo: "Move First", redo: undefined });

      await sync.undo();
      expect(await text()).toBe(renamed);
      expect(sync.status).toMatchObject({ undo: "Rename House to First", redo: "Move First" });
      await sync.redo();
      expect(await text()).toBe(moved);
      await sync.undo();
      await sync.undo();
      expect(await text()).toBe(original);
      expect(sync.status).toMatchObject({ undo: undefined, redo: "Rename House to First" });

      const [, rename1, move1, ...travels] = repository.commits;
      expect(travels.map((commit) => [commit.message.split("\n")[0], trailers(commit.message)])).toEqual([
        ["Undo Move First", { Undoes: move1.oid }],
        ["Redo Move First", { Redoes: move1.oid }],
        ["Undo Move First", { Undoes: move1.oid }],
        ["Undo Rename House to First", { Undoes: rename1.oid }],
      ]);
    });

    it("commit an action still going on before undoing it, and forget redo after a new action", async () => {
      const { sync, rename, nudge, text } = await started();
      const original = await text();
      rename("First");
      expect(sync.status.undo).toBe("Rename House to First");
      await sync.undo();
      expect(await text()).toBe(original);
      nudge();
      await committed();
      expect(sync.status).toMatchObject({ undo: "Move House", redo: undefined });
    });

    it("carry on from the history when the repository is opened again", async () => {
      const { repository, sync, rename, nudge } = await started();
      rename("First");
      await committed();
      nudge();
      await committed();
      await sync.undo();
      await sync.stop();

      const reopened = setUp(repository, JSON.parse(repository.commits.at(-1)!.text));
      await reopened.sync.start();
      expect(reopened.sync.status).toMatchObject({ undo: "Rename House to First", redo: "Move First" });
    });
  });

  describe("file formats", () => {
    // The test plan as format 1 had it, when a plan had no measurements of its own and roofs didn't give their
    // levels by ID
    const { openingLining, ...otherDefaults } = testPlan.defaults;
    const { measurements: _measurements, ...unmeasured } = testPlan;
    // Without roofs, there are no rooms bounded by their edges
    const buildings = testPlan.buildings.map(({ roofs: _roofs, ...building }) => ({
      ...building,
      levels: building.levels.map((level) => ({
        ...level,
        ...("rooms" in level && {
          rooms: level.rooms?.filter((room) => !room.walls.some(({ ref }) => ref.includes("."))),
        }),
      })),
    }));
    const formatOne = {
      ...unmeasured,
      buildings,
      formatVersion: 1,
      defaults: { ...otherDefaults, lining: openingLining },
    };
    const newer = { ...testPlan, formatVersion: PLAN_FORMAT_VERSION + 1 };

    it("commit an upgrade on its own when opening an older plan, and undo stops there", async () => {
      const { repository, sync, rename } = setUp(fakeRepository(), formatOne);
      await sync.start();
      const [upgrade] = repository.commits;
      expect(withoutTrailers(upgrade.message)).toBe(
        `Upgrade to format ${PLAN_FORMAT_VERSION}\n\n- Rename the opening lining defaults from lining to openingLining\n` +
          "- Give every wall a type (timber framed), and keep wall widths under the type in the defaults\n" +
          "- Allow colours to refer to the built-in colours (white, grey and pine)\n" +
          "- Make the interior door colour the colour of all doors, with the exterior colour for exterior faces\n" +
          "- Give everything an ID that is unique for its type, and names to items whose IDs were chosen\n" +
          "- Move measurements from levels to the plan, with where they were taken on the face they start from",
      );
      expect(trailers(upgrade.message)).toEqual({ Upgrade: `1 to ${PLAN_FORMAT_VERSION}` });
      expect(JSON.parse(upgrade.text)).toMatchObject({
        formatVersion: PLAN_FORMAT_VERSION,
        defaults: { openingLining: {} },
      });
      expect(sync.status.undo).toBeUndefined();

      rename("First");
      await committed();
      await sync.undo();
      expect(sync.status).toMatchObject({ undo: undefined, redo: "Rename House to First" });
      await sync.stop();
      const reopened = setUp(repository, JSON.parse(repository.commits.at(-1)!.text));
      await reopened.sync.start();
      expect(reopened.sync.status).toMatchObject({ undo: undefined, redo: "Rename House to First" });
    });

    it("save nothing for a plan saved by a newer version", async () => {
      const { repository, sync, rename } = setUp(fakeRepository(), newer);
      await sync.start();
      rename("First");
      await committed();
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      expect(repository.commits).toHaveLength(0);
      expect(sync.status.state).toBe("outdated");
    });

    it("stop when GitHub has a plan saved by a newer version", async () => {
      const { planDocument, repository, sync } = setUp();
      await sync.start("Add plan");
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      const shown = planDocument.plan;
      repository.pushFromElsewhere(JSON.stringify(newer));
      await sync.check();
      expect(sync.status.state).toBe("outdated");
      expect(planDocument.plan).toBe(shown);
      expect(repository.commits).toHaveLength(1);
    });

    it("save nothing for a plan with data this version doesn't read, and stop if GitHub has one", async () => {
      // As when a property is added without changing the format and an older version opens the plan
      const unread = { ...testPlan, georeference: { ...testPlan.georeference, accuracy: 5 } };
      const opened = setUp(fakeRepository(), unread);
      await opened.sync.start();
      opened.rename("First");
      await committed();
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      expect(opened.repository.commits).toHaveLength(0);
      expect(opened.sync.status).toMatchObject({ state: "outdated", message: INCOMPLETE_MESSAGE });

      const { planDocument, repository, sync } = setUp();
      await sync.start("Add plan");
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      const shown = planDocument.plan;
      repository.pushFromElsewhere(JSON.stringify(unread));
      await sync.check();
      expect(sync.status.state).toBe("outdated");
      expect(planDocument.plan).toBe(shown);
      expect(repository.commits).toHaveLength(1);
    });

    it("upgrade a plan brought in from a device with an older version", async () => {
      const { planDocument, repository, sync } = setUp();
      await sync.start("Add plan");
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      repository.pushFromElsewhere(JSON.stringify(formatOne));
      await sync.check();
      expect(planDocument.plan.defaults?.openingLining).toBeDefined();
      expect(repository.commits.at(-1)!.message.split("\n")[0]).toBe(`Upgrade to format ${PLAN_FORMAT_VERSION}`);
    });
  });

  describe("changes from other devices", () => {
    it("are shown when GitHub has moved on and this device has nothing waiting", async () => {
      const { planDocument, repository, sync } = setUp();
      await sync.start("Add plan");
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      const elsewhere = await formatPlanJson(Plan.fromJson({ ...testPlan, buildings: [] }));
      repository.pushFromElsewhere(elsewhere);
      await vi.advanceTimersByTimeAsync(FETCH_INTERVAL_MS);
      expect(planDocument.plan.buildings).toHaveLength(0);
      expect(planDocument.lastReplacement).toBe("history");
      expect(repository.commits.at(-1)?.text).toBe(elsewhere);
      expect(sync.status).toMatchObject({ state: "synced", undo: "Elsewhere" });
    });

    it("show as fetching, not saving, while being looked for and brought in", async () => {
      const { repository, sync } = setUp();
      await sync.start("Add plan");
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      const states: string[] = [];
      sync.subscribe((status) => states.push(status.state));
      repository.pushFromElsewhere(await formatPlanJson(Plan.fromJson({ ...testPlan, buildings: [] })));
      await sync.check();
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      expect(new Set(states)).toEqual(new Set(["fetching", "synced"]));
      expect(sync.status.state).toBe("synced");
    });

    it("can be undone and redone like this device's", async () => {
      const { planDocument, repository, sync, rename, text } = setUp();
      await sync.start("Add plan");
      rename("First");
      await committed();
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      const renamed = await text();
      const elsewhere = await formatPlanJson(Plan.fromJson({ ...testPlan, buildings: [] }));
      repository.pushFromElsewhere(elsewhere, "Delete House");
      await sync.check();
      expect(sync.status).toMatchObject({ undo: "Delete House", redo: undefined });

      await sync.undo();
      expect(await text()).toBe(renamed);
      expect(sync.status).toMatchObject({ undo: "Rename House to First", redo: "Delete House" });
      await sync.redo();
      expect(planDocument.plan.buildings).toHaveLength(0);
      expect(withoutTrailers(repository.commits.at(-1)!.message)).toBe("Redo Delete House");
    });

    it("are brought in as soon as syncing starts, after opening this device's copy", async () => {
      const first = setUp();
      await first.sync.start("Add plan");
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      await first.sync.stop();
      const elsewhere = await formatPlanJson(Plan.fromJson({ ...testPlan, buildings: [] }));
      first.repository.pushFromElsewhere(elsewhere);

      const { planDocument, repository, sync } = setUp(
        first.repository,
        JSON.parse(first.repository.commits.at(-1)!.text),
      );
      await sync.start();
      expect(planDocument.plan.buildings).toHaveLength(0);
      expect(repository.commits.at(-1)?.text).toBe(elsewhere);
    });

    it("stop syncing when this device has changes of its own", async () => {
      const { repository, sync, rename } = setUp();
      const logged = expectLogged("warn");
      await sync.start("Add plan");
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      repository.pushError = new Error("offline");
      rename("First");
      await committed();
      await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
      repository.pushError = undefined;
      repository.pushFromElsewhere("{}");
      await sync.check();
      expect(sync.status.state).toBe("stopped");
      expect(logged).toHaveBeenCalled();
    });
  });
});
