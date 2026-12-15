import { afterEach, describe, expect, it, vi } from "vitest";
import { apiKeyTime, automaticApiKey, makeApiKey } from "./linzApiKey";

const day = 24 * 60 * 60 * 1000;

describe("automatic LINZ API key", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const stubStorage = () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    });
    return values;
  };

  it("makes a key in LINZ's format, a 'c' and a lowercase ULID", () => {
    // The time part of the ULID specification's example
    expect(makeApiKey(1469918176385, new Uint8Array(10))).toBe("c01aryz6s410000000000000000");
    expect(makeApiKey(1469918176385, new Uint8Array(10).fill(255))).toBe("c01aryz6s41zzzzzzzzzzzzzzzz");
    const key = makeApiKey(1469918176385);
    expect(key).toMatch(/^c[0-9a-hjkmnp-tv-z]{26}$/);
    expect(apiKeyTime(key)).toBe(1469918176385);
  });

  it("keeps a key until it is 30 days old", () => {
    const values = stubStorage();
    const key = automaticApiKey(1000 * day);
    expect(apiKeyTime(key)).toBe(1000 * day);
    expect(automaticApiKey(1029 * day)).toBe(key);
    const newKey = automaticApiKey(1030 * day);
    expect(apiKeyTime(newKey)).toBe(1030 * day);
    expect([...values.values()]).toEqual([newKey]);
  });

  it("replaces a stored key that isn't valid", () => {
    const values = stubStorage();
    values.set("myhome.linzApiKey", "not-a-key");
    expect(apiKeyTime(automaticApiKey(1000 * day))).toBe(1000 * day);
  });

  it("still makes a key when local storage fails", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("blocked");
        },
      },
    });
    expect(apiKeyTime(automaticApiKey(1000 * day))).toBe(1000 * day);
  });
});
