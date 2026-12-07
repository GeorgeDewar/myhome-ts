import { expect, it } from "vitest";
import mcKeefry from "../testData/McKeefry.json";
import type { JsonPlan } from "./json/Document";
import { bevelFields, glazingBarFields, liningSides, sashSizeFields } from "./Opening";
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
              expect(value("window.sash.colour")).toBe(opening.sashColour(item));
              expect(value("window.glazingBars.colour")).toBe(opening.glazingBarColour(item));
            } else if (item.type === "Post") {
              expect(value("post.colour")).toBe(opening.postColour(item));
            } else {
              expect(value("door.thickness")).toBe(opening.doorThickness(item).toJson());
              // Where the sides differ, the registry describes them instead of giving one colour
              const colour = value("door.colour");
              if (colour !== undefined) {
                expect(colour).toBe(opening.doorColour(item, "A"));
                expect(colour).toBe(opening.doorColour(item, "B"));
              }
              checked++;
            }
          }
          const own = (id: string) => resolveSetting(settingById.get(id)!, opening, opening).value;
          for (const side of liningSides) {
            expect(own(`openingLining.${side}.colour`)).toBe(opening.liningColour(side));
            expect(own(`openingLining.${side}.thickness`)).toBe(opening.liningThickness(side));
            expect(own(`openingLining.${side}.projectionA`)).toBe(opening.liningProjection(side, "A"));
            expect(own(`openingLining.${side}.projectionB`)).toBe(opening.liningProjection(side, "B"));
          }
          expect(own("faceA.trim.colour")).toBe(opening.trimColour("A"));
          expect(own("faceB.trim.colour")).toBe(opening.trimColour("B"));
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(10);
});

it("describes each setting once with a unique id", () => {
  expect(new Set(inheritedSettings.map((setting) => setting.id)).size).toBe(inheritedSettings.length);
});
