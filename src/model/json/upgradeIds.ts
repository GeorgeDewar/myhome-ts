// The step that brings a plan to format 6 (docs/ids-and-names.md). Like every step, it isn't changed once released, so it
// has its own copies of anything the app might change, such as how ids are made from names.

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const objects = (value: unknown): JsonObject[] => (Array.isArray(value) ? value.filter(isObject) : []);

const slug = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const CHARACTERS = "23456789abcdefghjkmnpqrstuvwxyz";

/**
 * An id that looks generated but always comes out the same for the same text, so that copies of a plan upgraded on
 * different devices still match. The characters are from a 32-bit FNV-1a hash.
 */
const idFrom = (prefix: string, text: string) => {
  let hash = 0x811c9dc5;
  for (const character of text) hash = Math.imul(hash ^ character.codePointAt(0)!, 0x01000193) >>> 0;
  let characters = "";
  for (let index = 0; index < 6; index++) {
    characters += CHARACTERS[hash % CHARACTERS.length];
    hash = Math.floor(hash / CHARACTERS.length);
  }
  return `${prefix}-${characters}`;
};

/** Takes ids, giving each the next free number if it is taken. */
const idSet = () => {
  const taken = new Set<string>();
  return (id: string) => {
    let unique = id;
    for (let suffix = 2; taken.has(unique); suffix++) unique = `${id}-${suffix}`;
    taken.add(unique);
    return unique;
  };
};

/** Puts an object's id first, then its name if it is given one, as the app writes them. */
const setId = (object: JsonObject, id: string, name?: string) => {
  const { id: _id, ...rest } = object;
  for (const key of Object.keys(object)) delete object[key];
  Object.assign(object, { id, ...(name === undefined ? {} : { name }) }, rest);
};

const GENERATED = /^(wall|opening|fence|light|roof|measurement|door|window|post)[-_]?\d*$/i;
const ABBREVIATIONS: Record<string, string> = { ext: "exterior", int: "interior", dbl: "double" };
const FIRST_ABBREVIATIONS: Record<string, string> = { ds: "downstairs", us: "upstairs" };

/** An id chosen by hand as a name, such as "Lounge front window", with rooms spelled as they are named. */
const nameFromId = (id: string, rooms: ReadonlyMap<string, string>): string | undefined => {
  if (GENERATED.test(id)) return undefined;
  const words = id
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");
  const parts: string[] = [];
  for (let start = 0; start < words.length;) {
    let end = words.length;
    while (end > start && !rooms.has(words.slice(start, end).join("").toLowerCase())) end--;
    if (end > start) {
      parts.push(rooms.get(words.slice(start, end).join("").toLowerCase())!);
      start = end;
      continue;
    }
    const word = words[start];
    const lower = word.toLowerCase();
    parts.push(
      (start === 0 ? FIRST_ABBREVIATIONS[lower] : undefined) ??
        ABBREVIATIONS[lower] ??
        (/^[A-Z]{2,}$/.test(word) ? word : lower),
    );
    start++;
  }
  const name = parts.join(" ");
  return name === "" ? undefined : name[0].toUpperCase() + name.slice(1);
};

/** Ids could be any text; they can now only have letters, numbers, hyphens and underscores. */
const cleanId = (id: string, prefix: string) => {
  const clean = id
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^[-_]+|-+$/g, "");
  return clean || idFrom(prefix, id);
};

/** Keeps an item's id unless it clashes, returning what it was, or undefined if the item has none. */
const keepId = (
  object: JsonObject,
  prefix: string,
  take: (id: string) => string,
  rooms?: ReadonlyMap<string, string>,
): string | undefined => {
  if (typeof object.id !== "string") return undefined;
  const id = object.id;
  setId(object, take(cleanId(id, prefix)), rooms && nameFromId(id, rooms));
  return id;
};

const idFromName = (object: JsonObject, prefix: string, take: (id: string) => string) => {
  if (typeof object.name !== "string") return;
  setId(object, take(slug(object.name) || idFrom(prefix, object.name)));
};

const itemPrefixes: Record<string, string> = {
  StandardDoor: "door",
  SlidingDoor: "door",
  Window: "window",
  Post: "post",
};

export const giveIdsAndNames = (plan: JsonObject) => {
  const buildings = objects(plan.buildings);
  const levels = buildings.flatMap((building) => objects(building.levels));
  const allRooms = levels.flatMap((level) => objects(level.rooms));
  const rooms = new Map<string, string>();
  for (const { name } of allRooms) {
    if (typeof name === "string" && slug(name)) rooms.set(slug(name).replaceAll("-", ""), name);
  }

  const take = {
    building: idSet(),
    level: idSet(),
    room: idSet(),
    roof: idSet(),
    wall: idSet(),
    opening: idSet(),
    item: idSet(),
    fence: idSet(),
    light: idSet(),
    measurement: idSet(),
  };
  for (const building of buildings) idFromName(building, "building", take.building);
  for (const level of levels) idFromName(level, "level", take.level);
  for (const room of allRooms) idFromName(room, "room", take.room);
  for (const fence of objects(plan.fences)) keepId(fence, "fence", take.fence, rooms);

  for (const building of buildings) {
    const wallIds = new Map<JsonObject, Map<string, string>>();
    for (const level of objects(building.levels)) {
      const renamed = new Map<string, string>();
      wallIds.set(level, renamed);
      for (const wall of objects(level.walls)) {
        const before = keepId(wall, "wall", take.wall, rooms);
        if (before !== undefined && !renamed.has(before)) renamed.set(before, wall.id as string);
        for (const opening of objects(wall.openings)) {
          keepId(opening, "opening", take.opening, rooms);
          objects(opening.contents).forEach((item, index) => {
            const prefix = itemPrefixes[String(item.type)];
            if (prefix) setId(item, take.item(idFrom(prefix, `${String(opening.id)}/${index}`)));
          });
        }
        for (const light of objects(wall.lights)) keepId(light, "light", take.light, rooms);
      }
      for (const light of objects(level.ceilingLights)) keepId(light, "light", take.light, rooms);
      const refer = (object: JsonObject, key: string) => {
        const id = renamed.get(object[key] as string);
        if (id !== undefined) object[key] = id;
      };
      for (const room of objects(level.rooms)) for (const wall of objects(room.walls)) refer(wall, "ref");
      for (const measurement of objects(level.measurements)) {
        keepId(measurement, "measurement", take.measurement);
        for (const end of [measurement.from, measurement.to]) if (isObject(end)) refer(end, "wall");
      }
    }
    for (const roof of objects(building.roofs)) {
      keepId(roof, "roof", take.roof);
      const level = objects(building.levels).find((candidate) => candidate.number === roof.level);
      if (!level || typeof level.id !== "string") continue;
      roof.level = level.id;
      for (const edge of objects(roof.edges)) {
        const id = wallIds.get(level)?.get(edge.ref as string);
        if (id !== undefined) edge.ref = id;
      }
    }
  }
};
