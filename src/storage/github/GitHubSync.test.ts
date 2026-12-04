// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import testPlan from "../../testData/McKeefry.json";
import { Plan } from "../../model/Plan";
import { PlanDocument } from "../../model/PlanDocument";
import { GitHubSync, PUSH_DELAY_MS } from "./GitHubSync";
import { DivergedError, type PlanRepository } from "./PlanRepository";

/** Stands in for the repository, recording commits and pushes. */
function fakeRepository() {
  const commits: { text: string; message: string }[] = [];
  let pushed = 0;
  const fake = {
    fullName: "owner/plan",
    pushError: undefined as Error | undefined,
    commits,
    get pushed() {
      return pushed;
    },
    async commit(text: string, message: string) {
      if (commits.at(-1)?.text === text) return false;
      commits.push({ text, message });
      return true;
    },
    async hasUnpushed() {
      return commits.length > pushed;
    },
    async push() {
      if (fake.pushError) throw fake.pushError;
      pushed = commits.length;
    },
  };
  return fake;
}

const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await vi.advanceTimersByTimeAsync(0);
};

describe("GitHubSync", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setUp = () => {
    const planDocument = new PlanDocument(Plan.fromJson(testPlan));
    const repository = fakeRepository();
    const sync = new GitHubSync(planDocument, repository as unknown as PlanRepository);
    const building = planDocument.plan.buildings[0];
    const rename = (name: string) => planDocument.editor.updateBuilding(building, { name });
    return { planDocument, repository, sync, rename };
  };

  it("commits each change, and pushes after a pause", async () => {
    const { repository, sync, rename } = setUp();
    rename("First");
    await settle();
    expect(repository.commits).toHaveLength(1);
    expect(repository.commits[0].text).toContain('"name": "First"');
    expect(sync.status.state).toBe("saving");
    expect(repository.pushed).toBe(0);
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(repository.pushed).toBe(1);
    expect(sync.status.state).toBe("synced");
  });

  it("commits changes made during a commit straight after it", async () => {
    const { repository, rename } = setUp();
    rename("First");
    rename("Second");
    rename("Third");
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    expect(repository.commits.at(-1)?.text).toContain('"name": "Third"');
    expect(repository.commits.length).toBeLessThanOrEqual(2);
  });

  it("stops syncing when GitHub has changes from elsewhere", async () => {
    const { repository, sync, rename } = setUp();
    repository.pushError = new DivergedError();
    rename("First");
    await settle();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(sync.status.state).toBe("stopped");
    repository.pushError = undefined;
    await vi.advanceTimersByTimeAsync(10 * PUSH_DELAY_MS);
    expect(repository.pushed).toBe(0);
  });

  it("keeps the commits and tries again when GitHub can't be reached", async () => {
    const { repository, sync, rename } = setUp();
    repository.pushError = new Error("offline");
    rename("First");
    await settle();
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS);
    expect(sync.status.state).toBe("offline");
    repository.pushError = undefined;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(repository.pushed).toBe(1);
    expect(sync.status.state).toBe("synced");
  });

  it("stops when another plan is opened, but follows history changes", async () => {
    const { planDocument, repository, rename } = setUp();
    planDocument.replace(Plan.fromJson({ ...testPlan, buildings: [] }), "history");
    await settle();
    expect(repository.commits).toHaveLength(1);
    expect(repository.commits[0].text).not.toContain('"buildings"');

    planDocument.replace(Plan.fromJson(testPlan), "open");
    await settle();
    rename("Ignored");
    await settle();
    expect(repository.commits).toHaveLength(1);
  });
});
