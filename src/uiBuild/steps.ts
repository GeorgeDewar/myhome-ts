import type { JsonBuilding, JsonLevel, JsonOpening, JsonPlan, JsonWall } from "../model/json/Document";
import { itemRectangle } from "../model/geom/openingArrangement";
import { inheritedSettings } from "../model/openingSettings";
import type { Level } from "../model/Level";
import { defaultLabelPosition } from "../model/geom/labelPosition";
import { roomPolygon, wallsPolygon } from "../model/geom/roomPolygon";
import { areasWithin, wallAreas, type WallArea } from "../model/geom/enclosedSpaces";
import type { Building } from "../model/Building";
import type { AppDriver, Position } from "./driver";

/** The area that the plan's walls and fences cover, with a margin. */
export const planExtent = (plan: JsonPlan): [Position, Position] => {
  const points = [
    ...(plan.buildings ?? []).flatMap((building) => building.levels.flatMap((level) => level.walls ?? [])),
    ...(plan.fences ?? []),
  ].flatMap((line) => [line.start, line.end]);
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  return [
    [Math.min(...xs) - 1000, Math.min(...ys) - 1000],
    [Math.max(...xs) + 1000, Math.max(...ys) + 1000],
  ];
};

type Place = { building: string; level: string };

/**
 * Draws a level's walls with the Wall tool, roughly where they go, putting each right in its property window before
 * drawing the next: its ID, whether it's virtual or an attic wall, and its ends where they aren't exact. The walls drawn
 * after it then snap to where it really is.
 */
export async function buildWalls(
  app: AppDriver,
  place: Place,
  walls: readonly JsonWall[],
  extent: readonly [Position, Position],
) {
  await app.chooseLevel(place.building, place.level);
  // Close enough that the shortest walls are longer than the reach of snapping
  await app.fitView(extent);
  await app.menu("Add", /^Wall/);
  for (const wall of walls) {
    await app.drawLine(wall.start, wall.end, extent);
    await app.editDrawn();
    await app.fill({ ID: wall.id });
    await app.check("Virtual", !!wall.virtual);
    await app.check("Attic", !!wall.attic);
    await app.fixEnds(wall.start, wall.end);
    await app.ok();
  }
  await app.leaveTool();
}

/** The plan's own settings, set first while it's empty: its location, colours and defaults. */
export async function buildPlanSettings(app: AppDriver, plan: JsonPlan) {
  if (plan.georeference) {
    const { latitude, longitude, bearing } = plan.georeference;
    await app.alignMap(latitude, longitude, bearing);
    // The basemap is for lining the plan up. Drawn in software, as in a headless browser, it slows every change down
    // so much that the test would take several times as long with it showing
    await app.setLayer("Show basemap", false);
  }
  if (plan.colours?.length) {
    for (const colour of plan.colours) await app.addColour(colour);
    await app.closeColours();
  }
  if (plan.defaults) {
    await app.menu("Edit", /^Plan defaults/);
    await app.setDefaults(plan.defaults);
    await app.closeDefaults();
  }
}

/**
 * A building's name, height and levels, with the levels' names, added with Add → Level…, and their defaults and the
 * building's. The first building is the one a new plan starts with; others are added with Add → Building….
 */
export async function buildBuilding(app: AppDriver, building: JsonBuilding, first: boolean) {
  const [lowest, ...others] = building.levels;
  if (first) {
    await app.editTreeParent("House");
    await app.fill({ Name: building.name });
    await app.ok();
    await app.editTreeParent(building.name, "Ground");
    await app.fill({ Name: lowest.name });
    await app.ok();
  } else {
    await app.menu("Add", /^Building/);
    const dialog = app.page.locator("dialog.add-building-dialog");
    await dialog.getByLabel("Name", { exact: true }).fill(building.name);
    await dialog.getByLabel("First floor", { exact: true }).fill(lowest.name);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
  }
  if (building.heightAboveGround !== undefined) {
    await app.editTreeParent(building.name);
    await app.fill({ "Height above ground mm": String(building.heightAboveGround) });
    await app.ok();
  }
  for (const level of others) {
    await app.chooseLevel(building.name, lowest.name);
    await app.menu("Add", /^Level/);
    const dialog = app.page.locator("dialog.add-building-dialog");
    await dialog.getByLabel("Name", { exact: true }).fill(level.name);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
  }
  const scopes: [object | undefined, string[]][] = [
    [building.defaults, [building.name]],
    ...building.levels.map((level): [object | undefined, string[]] => [level.defaults, [building.name, level.name]]),
  ];
  if (scopes.some(([defaults]) => defaults)) {
    await app.menu("Edit", /^Plan defaults/);
    for (const [defaults, names] of scopes) if (defaults) await app.setDefaults(defaults, { names });
    await app.closeDefaults();
  }
}

/** Where a room is clicked with the Room tool, and where its label goes unless placed: as far inside it as can be. */
export const roomPoint = (level: Level, index: number): Position => {
  const corners = roomPolygon(level.rooms[index]);
  const { x, y } = defaultLabelPosition(corners);
  return [Math.round(x * 1000), Math.round(y * 1000)];
};

/**
 * Adds a level's rooms with the Room tool, clicking inside each, then sets each one's name, whether it's outdoors or
 * an attic space, and its label: text, size and rotation in the label's property window, and its place by dragging it.
 * Its own settings, such as its lining, are set afterwards, in its property window again.
 */
export async function buildRooms(
  app: AppDriver,
  place: Place,
  json: JsonLevel,
  level: Level,
  extent: readonly [Position, Position],
) {
  const rooms = json.rooms ?? [];
  if (rooms.length === 0) return;
  await app.chooseLevel(place.building, place.level);
  await app.menu("Add", /^Room/);
  for (const index of rooms.keys()) {
    const point = roomPoint(level, index);
    await app.ensureVisible([point], extent);
    await app.clickPlan(point);
  }
  await app.page.keyboard.press("Escape");
  for (const [index, room] of rooms.entries()) {
    await app.editInTree(place, "Rooms", `Room ${index + 1}`);
    await app.fill({ Name: room.name });
    await app.check("Outdoors", !!room.outdoor);
    await app.check("Attic space", !!room.attic);
    await app.ok();
  }
  for (const index of rooms.keys()) await changeRoomOutline(app, place, level, index, extent);
  for (const [index, room] of rooms.entries()) {
    const label = room.label;
    if (!label) continue;
    const nth = rooms.slice(0, index).filter((other) => other.name === room.name).length;
    const at = roomPoint(level, index);
    await app.ensureVisible([at], extent);
    // Close enough to place a label within a few millimetres
    await app.zoomTo(at, 150);
    await (await app.treeRow(place, "Rooms", room.name, nth)).click();
    await app.clickPlan(at);
    if (label.text !== undefined || label.fontSize !== undefined || label.rotation !== undefined) {
      await app.page.keyboard.press("Enter");
      await app.properties.waitFor();
      if (label.text !== undefined) await app.fill({ "Label text": label.text });
      if (label.fontSize !== undefined) await app.fill({ "Font size mm": String(label.fontSize) });
      if (label.rotation !== undefined) await app.fill({ "Rotation °": String(label.rotation) });
      await app.ok();
    }
    if (label.position) {
      const target = label.position as Position;
      // A drag shorter than the drag slop is a click, so a label going only a little way is nudged
      if (Math.hypot(target[0] - at[0], target[1] - at[1]) < 100) await app.nudge(at, target);
      else await app.dragPlan(at, target);
    }
    await app.page.keyboard.press("Escape");
  }
  // After Outdoors is applied, as it decides which settings a room has
  for (const [index, room] of rooms.entries()) {
    if (!room.defaults) continue;
    const nth = rooms.slice(0, index).filter((other) => other.name === room.name).length;
    await app.editInTree(place, "Rooms", room.name, nth);
    await app.setItemSettings(room.defaults);
    await app.ok();
  }
}

type JsonItem = NonNullable<JsonOpening["contents"]>[number];

/** Which of the opening editor's sections each setting is in, by the id of each inherited setting the plan uses. */
const settingSections = Object.fromEntries(inheritedSettings.map((setting) => [setting.id, setting.section]));

/** An item's fields in the opening editor: its essentials, and the inherited settings it sets. */
const itemFields = (item: JsonItem): Record<string, string> => {
  const fields: Record<string, string> = {};
  const set = (field: string, value: unknown) => (fields[field] = value === undefined ? "" : String(value));
  for (const field of ["x", "y", "width", "height"] as const) set(field, item[field]);
  const known = new Set(["type", "x", "y", "width", "height"]);
  switch (item.type) {
    case "Window":
      set("windowType", item.windowType);
      set("liteColumns", item.lites?.columns);
      set("liteRows", item.lites?.rows);
      for (const [key, value] of Object.entries(item.sash ?? {})) set(`sash.${key}`, value);
      ["windowType", "lites", "sash"].forEach((key) => known.add(key));
      break;
    case "StandardDoor":
      set("hingeSide", item.hingeSide);
      set("swingDirection", item.swingDirection);
      set("openAngle", item.openAngle);
      ["hingeSide", "swingDirection", "openAngle"].forEach((key) => known.add(key));
      doorFields(item, set, known);
      break;
    case "SlidingDoor":
      doorFields(item, set, known);
      break;
    case "Post":
      break;
  }
  const unknown = Object.keys(item).filter((key) => !known.has(key));
  if (unknown.length > 0) throw new Error(`No step sets ${unknown.join(", ")} on a ${item.type}.`);
  return fields;
};

/** The settings both kinds of door have. */
const doorFields = (
  item: Extract<JsonItem, { type: "StandardDoor" | "SlidingDoor" }>,
  set: (field: string, value: unknown) => void,
  known: Set<string>,
) => {
  if (item.colour !== undefined) set("door.colour", item.colour);
  if (item.glazing) {
    set("door.glazing.type", item.glazing.type);
    if (item.glazing.type === "glazed") {
      set("liteColumns", item.glazing.lites?.columns);
      set("liteRows", item.glazing.lites?.rows);
      set("midRailHeight", item.glazing.midRail?.height);
      // Its field shows once the rail has a height
      if (item.glazing.midRail) set("midRailWidth", item.glazing.midRail.width);
    }
  }
  ["colour", "glazing"].forEach((key) => known.add(key));
};

/**
 * Adds a level's openings with the Opening tool, clicking each one's wall where its middle is, then sets each in the
 * opening editor: its ID, shape, size and place and lining, then its windows, doors and posts, each added by clicking
 * the space it goes in, with their settings.
 */
export async function buildOpenings(
  app: AppDriver,
  place: Place,
  json: JsonLevel,
  level: Level,
  extent: readonly [Position, Position],
) {
  await app.chooseLevel(place.building, place.level);
  for (const [wallIndex, wall] of (json.walls ?? []).entries()) {
    const model = level.walls[wallIndex];
    for (const [openingIndex, opening] of (wall.openings ?? []).entries()) {
      const [sx, sy] = model.from.toJson();
      const [ex, ey] = model.to.toJson();
      const fraction = opening.distanceAlongWall / Math.hypot(ex - sx, ey - sy);
      const point: Position = [Math.round(sx + (ex - sx) * fraction), Math.round(sy + (ey - sy) * fraction)];
      await app.ensureVisible([point], extent);
      await app.menu("Add", /^Opening/);
      await app.clickPlan(point);
      await app.page.keyboard.press("Escape");
      // The app names a new opening with the first number its wall's openings don't use
      const taken = (wall.openings ?? []).slice(0, openingIndex).map((other) => other.id);
      let number = 1;
      while (taken.includes(`opening${number}`)) number++;
      await app.editOpening(place, wall.id, `opening${number}`);
      const known = new Set([
        "id",
        "shape",
        "width",
        "height",
        "distanceAlongWall",
        "distanceFromFloor",
        "lining",
        "contents",
      ]);
      const unknown = Object.keys(opening).filter((key) => !known.has(key));
      if (unknown.length > 0) throw new Error(`No step sets ${unknown.join(", ")} on an opening.`);
      const fields: Record<string, string> = {
        openingId: opening.id,
        shape: opening.shape ?? "rectangle",
        openingWidth: String(opening.width),
        openingHeight: opening.height === undefined ? "" : String(opening.height),
        distanceAlongWall: String(opening.distanceAlongWall),
        distanceFromFloor: opening.distanceFromFloor === undefined ? "" : String(opening.distanceFromFloor),
      };
      for (const [key, value] of Object.entries(opening.lining ?? {})) {
        if (typeof value === "object") throw new Error(`No step sets the lining's ${key} on an opening.`);
        fields[`openingLining.${key}`] = String(value);
      }
      await app.setOpeningFields(fields, settingSections);
      const shown = level.walls[wallIndex].openings[openingIndex];
      for (const [itemIndex, item] of (opening.contents ?? []).entries()) {
        const rectangle = itemRectangle(shown, shown.contents[itemIndex]);
        await app.addOpeningItem([rectangle.x + rectangle.width / 2, rectangle.y + rectangle.height / 2], item.type);
        // A door's lites and middle rail are with its glass, and a window's with its type
        const lites = item.type === "Window" ? "details" : "doorGlazing";
        await app.setOpeningFields(itemFields(item), {
          ...settingSections,
          liteColumns: lites,
          liteRows: lites,
          midRailHeight: "doorGlazing",
          midRailWidth: "doorGlazing",
        });
      }
      await app.closeOpeningEditor();
    }
  }
}

const inside = (point: { x: number; y: number }, polygon: readonly { x: number; y: number }[]) => {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) {
      result = !result;
    }
  }
  return result;
};

/** A point well inside an area the Room and Roof tools offer, in millimetres. */
const areaPoint = (area: WallArea): Position => {
  const { x, y } = defaultLabelPosition(area.polygon);
  return [Math.round(x * 1000), Math.round(y * 1000)];
};

/**
 * With the Roof tool or a Change outline… pick under way, clicks the areas whose picking must change, from those
 * picked (`picked`) to those wanted, then presses Enter to add the roof or change the outline.
 */
async function pickAreas(
  app: AppDriver,
  areas: readonly WallArea[],
  picked: ReadonlySet<string>,
  wanted: ReadonlySet<string>,
  extent: readonly [Position, Position],
) {
  for (const area of areas) {
    if (picked.has(area.id) === wanted.has(area.id)) continue;
    const point = areaPoint(area);
    await app.ensureVisible([point], extent);
    await app.clickPlan(point);
  }
  await app.page.keyboard.press("Enter");
}

/** The areas a room's or roof's walls go round, as the Room and Roof tools offer them. */
const areasFor = (level: Level, corners: { x: number; y: number }[]) => {
  const { areas } = wallAreas(level);
  return { areas, wanted: new Set(areasWithin(areas, corners)) };
};

/**
 * Gives a room that covers more than one of the areas the Room tool offers, such as one across a virtual wall, its
 * whole outline with Change outline… in its property window. The Room tool gave it the area clicked in.
 */
export async function changeRoomOutline(
  app: AppDriver,
  place: Place,
  level: Level,
  index: number,
  extent: readonly [Position, Position],
) {
  const room = level.rooms[index];
  const { areas, wanted } = areasFor(level, roomPolygon(room));
  if (wanted.size <= 1) return;
  const clicked = roomPoint(level, index);
  const picked = new Set(
    areas.filter((area) => inside({ x: clicked[0] / 1000, y: clicked[1] / 1000 }, area.polygon)).map(({ id }) => id),
  );
  const nth = level.rooms.slice(0, index).filter((other) => other.name === room.name).length;
  await app.editInTree(place, "Rooms", room.name, nth);
  await app.properties.getByRole("button", { name: "Change outline…" }).click();
  await pickAreas(app, areas, picked, wanted, extent);
}

/**
 * Adds a building's roofs with the Roof tool: a click in one of the areas under the roof picks the areas of its group
 * of walls, and further clicks leave out or put back areas until they're those under the roof. Then it sets each
 * roof's name, pitch, overhang, eaves height edges and own settings in its property window.
 */
export async function buildRoofs(
  app: AppDriver,
  building: JsonBuilding,
  model: Building,
  extent: readonly [Position, Position],
) {
  const roofs = building.roofs ?? [];
  for (const [index, roof] of roofs.entries()) {
    const shown = model.roofs[index];
    const level = shown.level;
    await app.chooseLevel(building.name, level.name);
    const { areas, wanted } = areasFor(level, wallsPolygon(shown.edges.map((edge) => edge.wall)));
    const first = areas.find((area) => wanted.has(area.id));
    if (!first) throw new Error(`No area is under ${roof.name}.`);
    await app.menu("Add", /^Roof/);
    const point = areaPoint(first);
    await app.ensureVisible([point], extent);
    await app.clickPlan(point);
    const picked = new Set(areas.filter((area) => area.group === first.group).map(({ id }) => id));
    await pickAreas(app, areas, picked, wanted, extent);
    // The app names a new roof with the first number its building's roof names don't use
    const names = roofs.slice(0, index).map((other) => other.name);
    let number = 1;
    while (names.includes(`Roof ${number}`)) number++;
    const made = `Roof ${number}`;
    await app.editInTree({ building: building.name, level: level.name }, "Roofs", made);
    const known = new Set(["id", "name", "level", "pitch", "overhang", "eavesHeight", "edges", "defaults"]);
    const unknown = Object.keys(roof).filter((key) => !known.has(key));
    if (unknown.length > 0) throw new Error(`No step sets ${unknown.join(", ")} on a roof.`);
    await app.showSection("details");
    await app.fill({ Name: roof.name });
    await app.showSection("shape");
    await app.fill({
      "Pitch °": roof.pitch === undefined ? "" : String(roof.pitch),
      "Overhang mm": roof.overhang === undefined ? "" : String(roof.overhang),
      "Eaves height mm": roof.eavesHeight === undefined ? "" : String(roof.eavesHeight),
    });
    for (const edge of roof.edges) {
      const type = app.properties.getByLabel(`Edge on ${edge.ref}`, { exact: true });
      await type.selectOption(edge.type ?? "sloped");
      await app.fill({
        [`Pitch of the edge on ${edge.ref}`]: edge.pitch === undefined ? "" : String(edge.pitch),
        [`Overhang of the edge on ${edge.ref}`]: edge.overhang === undefined ? "" : String(edge.overhang),
      });
    }
    if (roof.defaults) await app.setItemSettings(roof.defaults);
    await app.ok();
  }
}

/** Draws the fences with the Fence tool, giving each its ID and exact ends in its property window as it goes. */
export async function buildFences(app: AppDriver, plan: JsonPlan, extent: readonly [Position, Position]) {
  const fences = plan.fences ?? [];
  if (fences.length === 0) return;
  await app.menu("Add", /^Fence/);
  for (const fence of fences) {
    await app.drawLine(fence.start, fence.end, extent);
    await app.editDrawn();
    await app.fill({ ID: fence.id });
    await app.fixEnds(fence.start, fence.end);
    await app.ok();
  }
  await app.leaveTool();
}
