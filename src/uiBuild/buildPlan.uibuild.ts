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
import { Plan } from "../model/Plan";
import {
  buildBuilding,
  buildFences,
  buildOpenings,
  buildRoofs,
  buildPlanSettings,
  buildRooms,
  buildWalls,
  planExtent,
} from "./steps";

const plan = planJson as JsonPlan;
const buildings = plan.buildings ?? [];

let server: PreviewServer;
let outDir: string;
let browser: Browser;

beforeAll(async () => {
  // The built app, as the dev server reloads the page when it first finds dependencies to optimise
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), "myhome-ui-build-"));
  await build({ configFile: "vite.config.ts", logLevel: "error", build: { outDir, emptyOutDir: true } });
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
  await page.goto(server.resolvedUrls!.local[0]);
  const app = new AppDriver(page);
  try {
    await buildThroughUi(app);
  } catch (error) {
    // What the page showed, to see why a step failed
    await page.screenshot({ path: path.join(os.tmpdir(), "myhome-ui-build-failure.png") });
    throw error;
  }
  const file = unzipSync(await app.downloadCopy());
  const saved = JSON.parse(strFromU8(file["plan.json"]));
  fs.writeFileSync(path.join(os.tmpdir(), "myhome-ui-build-plan.json"), strFromU8(file["plan.json"]));
  // The app doesn't name the schema in the plans it saves
  const { $schema: _schema, ...expected } = plan as JsonPlan & { $schema?: string };
  const differences = planDifferences(expected, saved);
  fs.writeFileSync(path.join(os.tmpdir(), "myhome-ui-build-differences.txt"), differences.join("\n"));
  console.log(`Ends typed: ${app.typedEnds}. Differences: ${differences.length}`);
  expect(errors).toEqual([]);
  expect(differences).toEqual([]);
});

// While working on the test, UI_BUILD_SKIP=openings (for example) leaves out slow steps; the plans then differ
const skipped = new Set((process.env.UI_BUILD_SKIP ?? "").split(",").filter(Boolean));

/** Builds the plan through the UI, step by step. */
async function buildThroughUi(app: AppDriver) {
  await app.newPlan("UI build");
  await app.setLayer("Virtual walls", true);
  await app.setLayer("Attic walls", true);
  await buildPlanSettings(app, plan);
  const extent = planExtent(plan);
  const model = Plan.fromJson(planJson as JsonPlan);
  for (const [index, building] of buildings.entries()) {
    await buildBuilding(app, building, index === 0);
    for (const level of building.levels) {
      if (level.walls) await buildWalls(app, { building: building.name, level: level.name }, level.walls, extent);
    }
  }
  for (const [buildingIndex, building] of buildings.entries()) {
    for (const [levelIndex, level] of building.levels.entries()) {
      const place = { building: building.name, level: level.name };
      const shown = model.buildings[buildingIndex].levels[levelIndex];
      if (!skipped.has("rooms")) await buildRooms(app, place, level, shown, extent);
      if (!skipped.has("openings")) await buildOpenings(app, place, level, shown, extent);
    }
    if (!skipped.has("roofs")) await buildRoofs(app, building, model.buildings[buildingIndex], extent);
  }
  if (!skipped.has("fences")) await buildFences(app, plan, extent);
}
