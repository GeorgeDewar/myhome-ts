// The text of ids: made from an item's name, or generated for an item without one (docs/ids-and-names.md)

/** A name as an id: lower case, with hyphens between words, and without accents or apostrophes; it can be empty. */
export const slugify = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** An id made from a name, with a number after it if that is taken, or empty if the name has no letters or numbers. */
export const nameId = (name: string, takenIds: readonly string[]) => {
  const base = slugify(name);
  if (!base) return "";
  let id = base;
  for (let suffix = 2; takenIds.includes(id); suffix++) id = `${base}-${suffix}`;
  return id;
};

// Without 0, 1, i, l and o, which are easily mistaken for each other
const ID_CHARACTERS = "23456789abcdefghjkmnpqrstuvwxyz";

/** A new id for an item without a name, such as `wall-7k2m9x`, so that two devices adding items don't pick the same. */
export const generatedId = (prefix: string, takenIds: readonly string[] = []): string => {
  const characters = Array.from({ length: 6 }, () => ID_CHARACTERS[Math.floor(Math.random() * ID_CHARACTERS.length)]);
  const id = `${prefix}-${characters.join("")}`;
  return takenIds.includes(id) ? generatedId(prefix, takenIds) : id;
};
