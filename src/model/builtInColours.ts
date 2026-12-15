import type { JsonColour } from "./json/Document";

/**
 * Colours every plan can use without defining them, and which the built-in defaults use. A plan colour with the same
 * id takes a built-in colour's place throughout the plan. Built-in colours are not saved in plans.
 */
export const BUILT_IN_COLOURS: readonly JsonColour[] = [
  { id: "white", name: "White", value: "FFFFFF" },
  { id: "grey", name: "Grey", description: "Bare plasterboard", value: "D0D0CC" },
  { id: "pine", name: "Pine", description: "Bare timber framing", value: "E6D994" },
  { id: "brown", name: "Brown", description: "Fences", value: "8B5A2B" },
  { id: "concrete", name: "Concrete", description: "Bare concrete", value: "B4B1A9" },
];

/** Ids of the built-in colours that the built-in defaults use. */
export const WHITE = "white";
export const GREY = "grey";
export const PINE = "pine";
export const BROWN = "brown";
export const CONCRETE = "concrete";

export const builtInColour = (id: string) => BUILT_IN_COLOURS.find((colour) => colour.id === id);

/** The colours a plan can use: its own, then the built-in colours it doesn't replace. */
export const availableColours = (planColours: readonly JsonColour[]): JsonColour[] => [
  ...planColours,
  ...BUILT_IN_COLOURS.filter((builtIn) => !planColours.some((colour) => colour.id === builtIn.id)),
];

/** The colour with the given id: the plan's own, or else a built-in colour. */
export const findColour = (planColours: readonly JsonColour[], id: string | undefined): JsonColour | undefined =>
  id === undefined ? undefined : (planColours.find((colour) => colour.id === id) ?? builtInColour(id));

/** A colour's six-digit hex value (without #), if the id names a colour with a valid value. */
export const colourHex = (planColours: readonly JsonColour[], id: string | undefined): string | undefined => {
  const value = findColour(planColours, id)?.value;
  return value !== undefined && /^[0-9a-fA-F]{6}$/.test(value) ? value : undefined;
};

/** The ids that colour references in a plan can use. */
export const knownColourIds = (planColours: readonly JsonColour[]): Set<string> =>
  new Set(availableColours(planColours).map((colour) => colour.id));

/** Whether a colour from `availableColours` is a built-in colour that the plan doesn't replace. */
export const isBuiltInColour = (colour: JsonColour) => BUILT_IN_COLOURS.includes(colour);

/** A colour's name for a list of choices, marking built-in colours. */
export const colourChoiceName = (colour: JsonColour) =>
  isBuiltInColour(colour) ? `${colour.name} (built-in)` : colour.name;
