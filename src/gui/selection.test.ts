import { describe, expect, it } from "vitest";
import { Plan } from "../model/Plan";
import { noSelection, tapSelection, type SelectionState } from "./selection";

const plan = Plan.fromJson({
  buildings: [
    {
      name: "House",
      levels: [
        {
          number: 0,
          name: "Ground",
          walls: [
            { id: "a", start: [0, 0], end: [4000, 0], width: 100 },
            { id: "b", start: [4000, 0], end: [4000, 3000], width: 100 },
          ],
        },
      ],
    },
  ],
});
const [a, b] = plan.buildings[0].levels[0].walls;
const selecting = (wall: typeof a): SelectionState => ({ targets: [{ kind: "wall", item: wall }], activeIndex: 0 });

describe("tapSelection", () => {
  it("deselects the selected item when it is tapped again", () => {
    expect(tapSelection(selecting(a), selecting(a))).toEqual(noSelection);
  });

  it("selects what is tapped otherwise", () => {
    expect(tapSelection(noSelection, selecting(a))).toEqual(selecting(a));
    expect(tapSelection(selecting(a), selecting(b))).toEqual(selecting(b));
    expect(tapSelection(selecting(a), noSelection)).toEqual(noSelection);
  });
});
