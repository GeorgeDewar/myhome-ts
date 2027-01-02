import { strFromU8, unzipSync } from "fflate";
import { chromium, type Browser } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build, preview, type PreviewServer } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { JsonPlan } from "../model/json/Document";
import planJson from "../testData/McKeefry.json";
import { planDifferences } from "./compare";
import { AppDriver } from "./driver";
import { measurementProgress } from "../model/geom/measurementProgress";
import { agreesWithPlan } from "../model/geom/openingMeasurements";
import { Plan } from "../model/Plan";
import { isMeasured, planMeasurements, roughPlan } from "./measuring";
import {
  buildBuilding,
  buildFences,
  buildLights,
  buildOpenings,
  buildRoofs,
  buildPlanSettings,
  buildRooms,
  buildWalls,
  measureLevel,
  planExtent,
} from "./steps";

const plan = planJson as JsonPlan;
const buildings = plan.buildings ?? [];

let server: PreviewServer;
// How long each step took, and how much of it the page spent in long tasks (over 50ms), in seconds, logged at the end
// to see where the time goes
const timings: [string, number, number][] = [];
let busySeconds = async () => 0;
const timed = async <T>(name: string, step: () => Promise<T>): Promise<T> => {
  const start = performance.now();
  const busy = await busySeconds();
  try {
    return await step();
  } finally {
    timings.push([name, (performance.now() - start) / 1000, (await busySeconds()) - busy]);
  }
};
let outDir: string;
let browser: Browser;

beforeAll(async () => {
  // The built app, as the dev server reloads the page when it first finds dependencies to optimise
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), "myhome-ui-build-"));
  // A production build, as users have: Vitest sets NODE_ENV to test, which would build React's development version
  const nodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await timed("Build the app", () =>
      build({
        configFile: "vite.config.ts",
        mode: "production",
        logLevel: "error",
        build: { outDir, emptyOutDir: true },
      }),
    );
  } finally {
    process.env.NODE_ENV = nodeEnv;
  }
  server = await preview({ configFile: "vite.config.ts", build: { outDir }, preview: { port: 0 }, logLevel: "warn" });
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  await server?.close();
  if (outDir) fs.rmSync(outDir, { recursive: true, force: true });
});

it("builds the test plan through the UI", async () => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  page.setDefaultTimeout(10_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Confirmations, such as switching a window to direct glazing, are accepted; other messages are failures
  page.on("dialog", (dialog) => {
    if (dialog.type() === "confirm") void dialog.accept();
    else {
      errors.push(`${dialog.type()}: ${dialog.message()}`);
      void dialog.dismiss();
    }
  });
  await page.addInitScript(() => {
    const record = window as unknown as { busyMilliseconds: number };
    record.busyMilliseconds = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) record.busyMilliseconds += entry.duration;
    }).observe({ type: "longtask", buffered: true });
  });
  busySeconds = async () =>
    page.isClosed()
      ? 0
      : (await page.evaluate(() => (window as unknown as { busyMilliseconds: number }).busyMilliseconds)) / 1000;
  await page.goto(server.resolvedUrls!.local[0]);
  const app = new AppDriver(page);
  try {
    await buildThroughUi(app);
  } catch (error) {
    // What the page showed, to see why a step failed
    await page.screenshot({ path: path.join(os.tmpdir(), "myhome-ui-build-failure.png") });
    throw error;
  }
  const file = unzipSync(await timed("Download a copy", () => app.downloadCopy()));
  const saved = JSON.parse(strFromU8(file["plan.json"]));
  fs.writeFileSync(path.join(os.tmpdir(), "myhome-ui-build-plan.json"), strFromU8(file["plan.json"]));
  // The app doesn't name the schema in the plans it saves
  const { $schema: _schema, measurements: _own, ...expected } = plan as JsonPlan & { $schema?: string };
  // Nor are measurements part of the plan being built: the test takes its own, which the plan has to agree with
  const { measurements: _measurements, ...built } = withoutStartCorners(saved);
  const differences = planDifferences(withoutStartCorners(expected), built);
  const taken = Plan.fromJson(saved).measurements;
  const broken = taken.filter((measurement) => !agreesWithPlan(measurement)).map(({ id }) => id);
  fs.writeFileSync(path.join(os.tmpdir(), "myhome-ui-build-differences.txt"), differences.join("\n"));
  const report = [
    `Ends typed: ${app.typedEnds} of ${app.drawnEnds}`,
    `Measurements: ${taken.length}, leaving walls up to ${furthestOut(expected, saved)} mm out`,
    "",
    "  total    busy  step",
    ...timings.map(
      ([name, total, busy]) => `${total.toFixed(1).padStart(6)}s ${busy.toFixed(1).padStart(6)}s  ${name}`,
    ),
  ].join("\n");
  // Vitest hides the output of a test that passes
  fs.writeFileSync(path.join(os.tmpdir(), "myhome-ui-build-timings.txt"), report);
  console.log(report);
  expect(errors).toEqual([]);
  expect(differences).toEqual([]);
  expect(taken.length).toBeGreaterThan(0);
  expect(broken).toEqual([]);
});

/** The furthest any end of a wall is from where it should be, across or down the plan, in millimetres. */
const furthestOut = (expected: JsonPlan, actual: JsonPlan) => {
  const places = (json: JsonPlan) =>
    (json.buildings ?? []).flatMap(({ levels }) =>
      levels.flatMap(({ walls }) => (walls ?? []).flatMap(({ start, end }) => [...start, ...end])),
    );
  const wanted = places(expected);
  return Math.max(...places(actual).map((value, index) => Math.abs(value - wanted[index])));
};

/**
 * A plan without the corners that its levels are measured from, and with its rooms in order of ID, as those over roofs are
 * added last.
 */
const withoutStartCorners = (json: JsonPlan): JsonPlan => ({
  ...json,
  buildings: json.buildings?.map((building) => ({
    ...building,
    levels: building.levels.map(({ measurementStart: _corner, ...level }) => ({
      ...level,
      ...(level.rooms && { rooms: [...level.rooms].sort((a, b) => a.id.localeCompare(b.id)) }),
    })),
  })),
});

// While working on the test, UI_BUILD_SKIP=openings (for example) leaves out slow steps; the plans then differ
const skipped = new Set((process.env.UI_BUILD_SKIP ?? "").split(",").filter(Boolean));

/** Builds the plan through the UI, step by step. */
async function buildThroughUi(app: AppDriver) {
  await timed("New plan and layers", async () => {
    await app.newPlan("UI build");
    await app.setLayer("Virtual walls", true);
    await app.setLayer("Attic walls", true);
  });
  await timed("Plan settings", () => buildPlanSettings(app, plan));
  const extent = planExtent(plan);
  const model = Plan.fromJson(planJson as JsonPlan);
  // Laid out roughly first, then measured
  const rough = roughPlan(plan, model);
  const roughModel = Plan.fromJson(rough);
  for (const [index, building] of (rough.buildings ?? []).entries()) {
    await timed(`${building.name}: building and levels`, () => buildBuilding(app, building, index === 0));
    for (const level of building.levels) {
      const walls = level.walls;
      if (!walls) continue;
      await timed(`${building.name}, ${level.name}: ${walls.length} walls`, () =>
        buildWalls(app, { building: building.name, level: level.name }, walls, extent),
      );
    }
  }
  for (const [buildingIndex, building] of buildings.entries()) {
    for (const [levelIndex, level] of building.levels.entries()) {
      const place = { building: building.name, level: level.name };
      const shown = model.buildings[buildingIndex].levels[levelIndex];
      const roughLevel = roughModel.buildings[buildingIndex].levels[levelIndex];
      const where = `${building.name}, ${level.name}`;
      const openings = (level.walls ?? []).reduce((sum, wall) => sum + (wall.openings?.length ?? 0), 0);
      if (!skipped.has("rooms")) {
        await timed(`${where}: ${level.rooms?.length ?? 0} rooms`, () =>
          buildRooms(app, place, level, roughLevel, extent),
        );
        // After the rooms, as a room's lining is part of what is measured
        if (isMeasured(shown)) {
          const measurements = planMeasurements(roughModel, roughLevel, shown);
          const progress = measurementProgress(roughLevel);
          const unmeasured = progress ? progress.total - progress.done : 0;
          await timed(`${where}: ${measurements.length} measurements`, () =>
            measureLevel(app, place, measurements, extent, unmeasured),
          );
        }
      }
      const lights = [...(level.ceilingLights ?? []), ...(level.walls ?? []).flatMap((wall) => wall.lights ?? [])];
      if (!skipped.has("lights") && lights.length > 0) {
        await timed(`${where}: ${lights.length} lights`, () => buildLights(app, place, level, shown, extent));
      }
      if (!skipped.has("openings")) {
        await timed(`${where}: ${openings} openings`, () => buildOpenings(app, place, level, shown, extent));
      }
    }
    if (!skipped.has("roofs")) {
      await timed(`${building.name}: ${building.roofs?.length ?? 0} roofs`, () =>
        buildRoofs(app, building, model.buildings[buildingIndex], extent),
      );
      if (!skipped.has("rooms")) {
        await timed(`${building.name}: rooms over roofs`, async () => {
          for (const [index, level] of building.levels.entries()) {
            const shown = model.buildings[buildingIndex].levels[index];
            await buildRooms(app, { building: building.name, level: level.name }, level, shown, extent, true);
          }
        });
      }
    }
  }
  if (!skipped.has("fences")) await timed(`${plan.fences?.length ?? 0} fences`, () => buildFences(app, plan, extent));
}
