import { describe, expect, it } from "vitest";
import testPlan from "../../testData/McKeefry.json";
import { applyDelta, makeDelta } from "./delta";
import { randomNumbers } from "./randomNumbers";

const bytes = (text: string) => new TextEncoder().encode(text);

// Much quicker than comparing the arrays item by item
const expectSame = (made: Uint8Array, target: Uint8Array) =>
  expect(new TextDecoder("latin1").decode(made) === new TextDecoder("latin1").decode(target)).toBe(true);

describe("deltas", () => {
  it("make the target again, whatever is changed", () => {
    const random = randomNumbers(1);
    const pick = (count: number) => Math.floor(random() * count);
    const lines = JSON.stringify(testPlan, null, 1).split("\n").slice(0, 1500);
    let before = lines;
    for (let i = 0; i < 400; i++) {
      const after = [...before];
      for (let change = 0; change <= pick(4); change++) {
        const at = pick(after.length);
        const some = after.slice(at, at + pick(30));
        const kind = pick(6);
        if (kind === 0) after.splice(at, some.length);
        else if (kind === 1) after.splice(pick(after.length), 0, ...some);
        else if (kind === 2) after.splice(at, some.length, ...some.reverse());
        else if (kind === 3) after[at] = String(random()).repeat(pick(100));
        else if (kind === 4) after[at] = `${after[at]}é`;
        else after.splice(at, 1);
      }
      const [base, target] = [bytes(before.join("\n")), bytes(after.join("\n"))];
      expectSame(applyDelta(base, makeDelta(base, target)), target);
      before = after.length > 100 ? after : lines;
    }
  });

  it("handle nothing, everything and long runs", () => {
    const long = bytes("0123456789\n".repeat(30_000));
    const cases: [Uint8Array, Uint8Array][] = [
      [bytes(""), bytes("")],
      [bytes(""), long],
      [long, bytes("")],
      [long, long],
      [long, long.slice(5)],
      [long, new Uint8Array([...long, 1, ...long])],
    ];
    for (const [base, target] of cases) expectSame(applyDelta(base, makeDelta(base, target)), target);
  });

  it("take a few bytes for a small change, and for one that moves a lot of lines", () => {
    const text = JSON.stringify(testPlan, null, 1);
    const base = bytes(text);
    const at = text.indexOf("\n", 20_000);
    expect(makeDelta(base, bytes(`${text.slice(0, at)}1${text.slice(at + 1)}`)).length).toBeLessThan(30);
    const moved = text.slice(0, 5_000) + text.slice(9_000, 30_000) + text.slice(5_000, 9_000) + text.slice(30_000);
    expect(makeDelta(base, bytes(moved)).length).toBeLessThan(200);
  });

  it("are refused on the wrong base", () => {
    expect(() => applyDelta(bytes("other"), makeDelta(bytes("base"), bytes("target")))).toThrow("doesn't fit");
  });
});
