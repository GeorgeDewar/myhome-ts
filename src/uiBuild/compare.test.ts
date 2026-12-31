import { describe, expect, it } from "vitest";
import { planDifferences } from "./compare";

describe("planDifferences", () => {
  it("names where values differ, including ones missing on either side", () => {
    expect(
      planDifferences(
        { buildings: [{ name: "House", levels: [{ number: 0 }] }], fences: [] },
        { buildings: [{ name: "Home", levels: [{ number: 0, name: "Ground" }] }] },
      ),
    ).toEqual([
      '.buildings[0].name: expected "House", got "Home"',
      '.buildings[0].levels[0].name: expected nothing, got "Ground"',
      ".fences: expected [], got nothing",
    ]);
  });

  it("takes a room's walls from any wall, in either direction", () => {
    const room = (...refs: string[]) => ({ rooms: [{ walls: refs.map((ref) => ({ ref })) }] });
    expect(planDifferences(room("a", "b", "c", "d"), room("c", "d", "a", "b"))).toEqual([]);
    expect(planDifferences(room("a", "b", "c", "d"), room("b", "a", "d", "c"))).toEqual([]);
    expect(planDifferences(room("a", "b", "c", "d"), room("a", "c", "b", "d"))).toHaveLength(1);
  });

  it("lets a material's texture be made again, with another file name and a plain colour near the plan's", () => {
    const material = (file: string, plainColour: string, width = 500) => ({
      materials: [{ plainColour, texture: { file, width } }],
    });
    const wanted = material("vinyl-214632c7.jpg", "A19283");
    expect(planDifferences(wanted, material("vinyl-3b546766.jpg", "9D8E80"))).toEqual([]);
    expect(planDifferences(wanted, material("carpet-3b546766.jpg", "9D8E80"))).toHaveLength(1);
    expect(planDifferences(wanted, material("vinyl-3b546766.jpg", "9D8E70"))).toHaveLength(1);
    expect(planDifferences(wanted, material("vinyl-3b546766.jpg", "9D8E80", 510))).toHaveLength(1);
  });

  it("lets walls be up to 6mm out, room labels up to 20mm, and the location differ by rounding", () => {
    const wall = (start: number[]) => ({ walls: [{ start }] });
    expect(planDifferences({ level: wall([1000, 2000]) }, { level: wall([1006, 1994]) })).toEqual([]);
    expect(planDifferences({ level: wall([1000, 2000]) }, { level: wall([1007, 2000]) })).toHaveLength(1);
    const label = (position: number[]) => ({ rooms: [{ label: { position } }] });
    expect(planDifferences(label([1000, 2000]), label([1012, 2016]))).toEqual([]);
    expect(planDifferences(label([1000, 2000]), label([1015, 2016]))).toHaveLength(1);
    const place = (latitude: number) => ({ georeference: { latitude, longitude: 174, bearing: 279 } });
    expect(planDifferences(place(-41.17785183616714), place(-41.177851836167))).toEqual([]);
    expect(planDifferences(place(-41.17785183616714), place(-41.1778519))).toHaveLength(1);
  });
});
