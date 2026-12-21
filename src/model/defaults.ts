import type { Building } from "./Building";
import type { JsonDefaults, JsonGlazingBars, JsonLiningSideDefaults, JsonSash, LiningSide } from "./json/Document";
import type { Level } from "./Level";
import type { Plan } from "./Plan";
import type { Roof } from "./Roof";
import type { Room } from "./Room";

/** Something that holds a scope of defaults: the plan, a building, a level, a room or a roof. */
export type DefaultsOwner = Plan | Building | Level | Room | Roof;

/** Defaults set at one level of the hierarchy (room, level, building, plan, or an item's own overrides). */
export type DefaultsScope = JsonDefaults | undefined;

/** Scopes ordered from nearest (most specific) to furthest. */
export type DefaultsScopes = readonly DefaultsScope[];

export const resolveDefault = <E extends keyof JsonDefaults, P extends keyof NonNullable<JsonDefaults[E]>>(
  scopes: DefaultsScopes,
  element: E,
  property: P,
): NonNullable<JsonDefaults[E]>[P] | undefined => {
  for (const scope of scopes) {
    const value = (scope?.[element] as Record<P, unknown> | undefined)?.[property];
    if (value !== undefined) return value as NonNullable<JsonDefaults[E]>[P];
  }
  return undefined;
};

/** The value at a path in the nearest scope that sets one, for values nested more deeply than `resolveDefault` reaches. */
export const resolveDefaultPath = (scopes: DefaultsScopes, path: readonly string[]): unknown => {
  for (const scope of scopes) {
    let value: unknown = scope;
    for (const key of path)
      value = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
    if (value !== undefined) return value;
  }
  return undefined;
};

// Within each scope, a value set for the particular side takes precedence over one set for all sides
export const resolveLiningProperty = <P extends keyof JsonLiningSideDefaults>(
  scopes: DefaultsScopes,
  side: LiningSide,
  property: P,
): JsonLiningSideDefaults[P] | undefined => {
  for (const scope of scopes) {
    const value = scope?.openingLining?.[side]?.[property] ?? scope?.openingLining?.[property];
    if (value !== undefined) return value;
  }
  return undefined;
};

export const resolveSashProperty = <F extends keyof JsonSash>(
  scopes: DefaultsScopes,
  field: F,
): JsonSash[F] | undefined => {
  for (const scope of scopes) {
    const value = scope?.window?.sash?.[field];
    if (value !== undefined) return value;
  }
  return undefined;
};

/** Finds the first scope whose window glazing bar defaults give a value. */
export const resolveGlazingBarProperty = <T>(
  scopes: DefaultsScopes,
  read: (bars: JsonGlazingBars) => T | undefined,
): T | undefined => {
  for (const scope of scopes) {
    const bars = scope?.window?.glazingBars;
    const value = bars === undefined ? undefined : read(bars);
    if (value !== undefined) return value;
  }
  return undefined;
};
