import { describe, expect, it, vi } from "vitest";
import { applyOpeningDraft, selectItems } from "../gui/openingDraft";
import { defaultsFieldById } from "./defaultsFields";
import type { JsonPlan } from "./json/Document";
import type { Post } from "./Opening";
import { Plan } from "./Plan";
import { PlanEditor } from "./PlanEditor";

const document = (post: object = {}, defaults: JsonPlan["defaults"] = {}): JsonPlan => ({
  colours: [
    { id: "white", name: "White", value: "FFFFFF" },
    { id: "green", name: "Green", value: "00AA00" },
  ],
  defaults,
  buildings: [
    {
      id: "house",
      name: "House",
      levels: [
        {
          id: "ground",
          number: 0,
          name: "Ground",
          walls: [
            {
              id: "wall",
              type: "timberFramed",
              start: [0, 0],
              end: [4000, 0],
              openings: [
                {
                  id: "opening",
                  width: 1000,
                  distanceAlongWall: 2000,
                  contents: [{ id: "post", type: "Post", ...post }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

const setup = (post?: object, defaults?: JsonPlan["defaults"]) => {
  const plan = Plan.fromJson(document(post, defaults));
  const opening = plan.buildings[0].levels[0].walls[0].openings[0];
  return { plan, opening, post: opening.contents[0] as Post };
};

describe("posts", () => {
  it("default to 90mm deep, flush with the exterior, in the lining colour", () => {
    const { opening, post } = setup({}, { openingLining: { colour: "white" } });
    expect(opening.postDepth(post)).toBe(90);
    expect(opening.postSetback(post)).toBe(0);
    expect(opening.postColour(post)).toBe("white");
  });

  it("take post defaults independently of the sash, and their own values over those", () => {
    const defaults = { window: { sash: { depth: 45, setback: 10 } }, post: { depth: 70, colour: "green" } };
    expect(setup({}, defaults).opening.postDepth(setup({}, defaults).post)).toBe(70);
    const { opening, post, plan } = setup({ depth: 60, setback: 5, colour: "white" }, defaults);
    expect([opening.postDepth(post), opening.postSetback(post), opening.postColour(post)]).toEqual([60, 5, "white"]);
    const [saved] = plan.toJson().buildings?.[0].levels[0].walls?.[0].openings ?? [];
    expect(saved?.contents?.[0]).toMatchObject({ type: "Post", colour: "white", depth: 60, setback: 5 });
  });

  it("are ignored with a warning when loading a depth that isn't positive", () => {
    const plan = Plan.fromJson(document({ depth: 0 }));
    expect(plan.buildings[0].levels[0].walls[0].openings[0].contents).toEqual([]);
    expect(plan.loadWarnings.join(" ")).toContain("contents[0]");
  });

  it("are edited through the opening editor's draft, and checked", () => {
    const { plan, opening, post } = setup();
    const notify = vi.fn();
    const editor = new PlanEditor(plan, notify);
    const selection = selectItems([post]);
    expect(applyOpeningDraft(opening, selection, { "post.depth": "-1" }, editor)).toHaveProperty("post.depth");
    expect(applyOpeningDraft(opening, selection, { "post.depth": "80", "post.colour": "green" }, editor)).toEqual({});
    expect([post.depth?.toJson(), post.colour]).toEqual([80, "green"]);
    // Clearing a value inherits it again
    expect(applyOpeningDraft(opening, selection, { "post.depth": "", "post.colour": "" }, editor)).toEqual({});
    expect([post.depth, post.colour]).toEqual([undefined, undefined]);
    expect(editor.updatePost(post, { colour: "missing" })).toMatchObject({ ok: false, field: "colour" });
  });

  it("have defaults in the defaults editor's list", () => {
    expect(defaultsFieldById.get("post.depth")?.path).toEqual(["post", "depth"]);
    expect(defaultsFieldById.get("post.colour")?.section).toBe("post");
  });
});
