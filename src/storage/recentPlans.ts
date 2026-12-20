import type { GitHubRepository } from "./github/api";

/** A plan, by where it is kept. */
export type PlanRef =
  { place: "browser"; id: string; name: string } | { place: "GitHub"; repository: GitHubRepository };

/** A plan opened on this device, with when it last was, in milliseconds since the epoch. */
export type RecentPlan = PlanRef & { opened: number };

const PLANS_KEY = "myhome.plans";
/** Where the last repository was kept before there was a list. */
const LAST_REPOSITORY_KEY = "myhome.github.repository";

/** Names a plan uniquely, as the address and its lock do. */
export const planAddress = (plan: PlanRef) =>
  plan.place === "browser" ? `browser:${plan.id}` : `github:${plan.repository.fullName}`;

export const planName = (plan: PlanRef) =>
  plan.place === "browser" ? plan.name : (plan.repository.fullName.split("/").at(-1) ?? plan.repository.fullName);

const isRecentPlan = (value: unknown): value is RecentPlan => {
  const plan = value as Partial<{ place: string; id: string; name: string; repository: GitHubRepository }> | null;
  if (plan?.place === "browser") return typeof plan.id === "string" && typeof plan.name === "string";
  return plan?.place === "GitHub" && typeof plan.repository?.fullName === "string";
};

/**
 * The plans opened on this device, latest first. For those kept in the browser it is the only list of them,
 * so they stay on it until they are deleted.
 */
export function loadPlans(): RecentPlan[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(PLANS_KEY) ?? "null");
    if (Array.isArray(stored)) return stored.filter(isRecentPlan).sort((a, b) => b.opened - a.opened);
    const repository = JSON.parse(localStorage.getItem(LAST_REPOSITORY_KEY) ?? "null") as GitHubRepository | null;
    return repository ? [{ place: "GitHub", repository, opened: Date.now() }] : [];
  } catch {
    return [];
  }
}

// Read again before each change, as another tab may have changed the list. Throws if it can't be stored.
const change = (plan: PlanRef, changed?: RecentPlan) => {
  const others = loadPlans().filter((other) => planAddress(other) !== planAddress(plan));
  localStorage.setItem(PLANS_KEY, JSON.stringify(changed ? [changed, ...others] : others));
};

/** Puts a plan at the top of the list, as it has just been opened. Throws if the list can't be stored. */
export const rememberPlan = (plan: PlanRef) => change(plan, { ...plan, opened: Date.now() });

export const renamePlan = (plan: RecentPlan & { place: "browser" }, name: string) => change(plan, { ...plan, name });

export const forgetPlan = (plan: PlanRef) => change(plan);
