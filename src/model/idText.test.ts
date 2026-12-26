import { describe, expect, it } from "vitest";
import { slugify, nameId } from "./idText";

describe("IDs from names", () => {
  it("generates lowercase hyphenated IDs from names, dropping accents and punctuation", () => {
    expect(slugify("Fence Brown")).toBe("fence-brown");
    expect(slugify("  Sage Green (Exterior)! ")).toBe("sage-green-exterior");
    expect(slugify("Crème Brûlée")).toBe("creme-brulee");
    expect(slugify("!!!")).toBe("");
  });

  it("makes generated IDs unique", () => {
    expect(nameId("Fence Brown", ["fence-brown", "fence-brown-2"])).toBe("fence-brown-3");
    expect(nameId("Fence Brown", ["other"])).toBe("fence-brown");
    expect(nameId("???", [])).toBe("");
  });
});
