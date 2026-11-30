import { expect, it } from "vitest";
import mcKeefry from "../testData/McKeefry.json";
import type { JsonPlan } from "./json/Document";
import { bevelFields, glazingBarFields, sashSizeFields } from "./Opening";
import { inheritedSettings, resolveSetting, settingById } from "./openingSettings";
import { Plan } from "./Plan";

it("resolves the same values as the model does for every item in a real plan", () => {
  const plan = Plan.fromJson(mcKeefry as JsonPlan);
  let checked = 0;
  for (const building of plan.buildings) {
    for (const level of building.levels) {
      for (const wall of level.walls) {
        for (const opening of wall.openings) {
          for (const item of opening.contents) {
            const value = (id: string) => resolveSetting(settingById.get(id)!, opening, item as never).value;
            if (item.type === "Window") {
              for (const field of sashSizeFields)
                expect(value(`sash.${field}`)).toBe(opening.sashDimension(item, field));
              expect(value("sash.setback")).toBe(opening.sashSetback(item));
              expect(value("sash.glassInset")).toBe(opening.glassInset(item));
              for (const field of bevelFields) {
                expect(value(`sashBevel.${field}`)).toBe(opening.sashBevelDimension(item, field));
              }
              for (const field of glazingBarFields) {
                expect(value(`glazingBar.${field}`)).toBe(opening.glazingBarDimension(item, field));
              }
              checked++;
            } else if (item.type !== "Post") {
              expect(value("door.thickness")).toBe(opening.doorThickness(item).toJson());
              checked++;
            }
          }
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(10);
});

it("describes each setting once with a unique id", () => {
  expect(new Set(inheritedSettings.map((setting) => setting.id)).size).toBe(inheritedSettings.length);
});
