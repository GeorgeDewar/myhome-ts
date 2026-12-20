// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { forgetPlan, loadPlans, planAddress, planName, rememberPlan, renamePlan, type PlanRef } from "./recentPlans";

const repository = { fullName: "owner/home", private: true, defaultBranch: "main" };
const beach: PlanRef = { place: "browser", id: "1", name: "Beach house" };

describe("recent plans", () => {
  beforeEach(() => localStorage.clear());

  it("start with the repository opened last before there was a list", () => {
    localStorage.setItem("myhome.github.repository", JSON.stringify(repository));
    expect(loadPlans().map(planAddress)).toEqual(["github:owner/home"]);
    rememberPlan(beach);
    expect(loadPlans().map(planName).sort()).toEqual(["Beach house", "home"]);
  });

  it("are listed once each, and can be renamed and removed", () => {
    rememberPlan(beach);
    rememberPlan({ place: "GitHub", repository });
    rememberPlan(beach);
    expect(loadPlans()).toHaveLength(2);
    const plan = loadPlans().find((candidate) => candidate.place === "browser")!;
    renamePlan(plan, "Bach");
    expect(loadPlans().map(planName).sort()).toEqual(["Bach", "home"]);
    forgetPlan(plan);
    expect(loadPlans().map(planName)).toEqual(["home"]);
  });

  it("leave out entries that can't be read", () => {
    localStorage.setItem("myhome.plans", JSON.stringify([null, { place: "browser" }, { ...beach, opened: 1 }]));
    expect(loadPlans().map(planName)).toEqual(["Beach house"]);
  });
});
