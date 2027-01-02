import type { Locator, Page } from "playwright";
import { defaultsFields, materialValue, type DefaultsField } from "../model/defaultsFields";
import type { JsonFrameItem, JsonFramePart, JsonMaterial } from "../model/json/Document";
import { fillingNames, fillingOf, partName } from "../gui/frameDraft";
import { materialTypeNames } from "../gui/newMaterial";
import { fieldId } from "../gui/openingFields";

/** Plan coordinates in millimetres, as in plan JSON. */
export type Position = readonly [number, number];

/**
 * Drives the app as a user would: through its menus, the 2D plan, the hierarchy and its windows. It knows nothing of
 * the plan being built; `buildPlan.uibuild.ts` says what to build.
 */
/** Where the 2D plan is looking: its scale in pixels a metre, the plan position at its corner, and where it is. */
type PlanView = { scale: number; offset: Position; box: { x: number; y: number; width: number; height: number } };

export class AppDriver {
  /** Ends of walls and fences that clicking didn't put in the right place, and that were typed instead. */
  typedEnds = 0;
  /** The ends of the walls whose ends were checked, out of which `typedEnds` had to be typed. */
  drawnEnds = 0;

  constructor(readonly page: Page) {}

  get canvas(): Locator {
    return this.page.locator("canvas.plan-view-2d");
  }

  /** Chooses an item in a menu of the menu bar, such as Add → Wall. */
  async menu(menu: string, item: string | RegExp) {
    await this.page.getByRole("menuitem", { name: menu, exact: true }).click();
    // Tools are checkbox items
    await this.page.locator("[role=menuitem], [role=menuitemcheckbox]").filter({ hasText: item }).first().click();
  }

  /** Starts a new plan kept in this browser, from the start screen. */
  async newPlan(name: string) {
    await this.page.getByRole("button", { name: /New plan/ }).click();
    await this.page.getByLabel("Name").fill(name);
    await this.page.getByRole("button", { name: "Create" }).click();
    await this.canvas.waitFor();
    // Suggestions would cover a corner of the plan
    await this.page.getByRole("button", { name: "Hide suggestions" }).click();
  }

  /** Ticks or unticks a layer in the Layers panel. */
  async setLayer(name: string, on: boolean) {
    await this.page.getByRole("checkbox", { name, exact: true }).setChecked(on);
  }

  /** Where the 2D plan is looking, from the status bar: its scale in pixels a metre, and the plan position at its corner. */
  async #view(): Promise<{
    scale: number;
    offset: Position;
    box: { x: number; y: number; width: number; height: number };
  }> {
    // In one call, as the test reads it before every click in the plan
    const { text, box } = await this.page.evaluate(() => {
      const rectangle = document.querySelector("canvas.plan-view-2d")!.getBoundingClientRect();
      return {
        text: (document.querySelector(".status-bar") as HTMLElement).innerText,
        box: { x: rectangle.x, y: rectangle.y, width: rectangle.width, height: rectangle.height },
      };
    });
    const scale = /Scale: ([\d.]+)/.exec(text);
    const offset = /Offset: \((-?\d+)mm, (-?\d+)mm\)/.exec(text);
    if (!scale || !offset) throw new Error(`The status bar doesn't show the 2D plan's view: ${text}`);
    return { scale: Number(scale[1]), offset: [Number(offset[1]), Number(offset[2])], box };
  }

  /** Where a plan position is on the screen. */
  async screen(position: Position) {
    return this.#toScreen(await this.#view(), position);
  }

  #toScreen({ scale, offset, box }: PlanView, position: Position) {
    // To a whole pixel, as a mouse goes; between pixels, the browser would take positions that no user could point at
    return {
      x: Math.round(box.x + ((position[0] - offset[0]) / 1000) * scale),
      y: Math.round(box.y + ((position[1] - offset[1]) / 1000) * scale),
    };
  }

  /** Pans the 2D plan, dragging from its middle, so that a plan position is 60 pixels in from its top left. */
  async panTo(topLeft: Position) {
    const box = (await this.canvas.boundingBox())!;
    const at = await this.screen(topLeft);
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await this.page.mouse.move(middle.x, middle.y);
    await this.page.mouse.down();
    await this.page.mouse.move(middle.x + box.x + 60 - at.x, middle.y + box.y + 60 - at.y, { steps: 10 });
    await this.page.mouse.up();
  }

  /**
   * Makes sure plan positions are on the screen with a margin, zooming out with the mouse wheel and panning as a user
   * would. `extent` is the area to show when the view has to change: the plan's walls and fences.
   */
  async ensureVisible(positions: readonly Position[], extent: readonly [Position, Position]) {
    const inside = async () => {
      const view = await this.#view();
      const { box } = view;
      return positions.every((position) => {
        const { x, y } = this.#toScreen(view, position);
        return x >= box.x + 20 && y >= box.y + 20 && x <= box.x + box.width - 20 && y <= box.y + box.height - 20;
      });
    };
    if (await inside()) return;
    await this.fitView(extent);
    if (!(await inside())) throw new Error(`Couldn't show ${JSON.stringify(positions)} in the 2D plan.`);
  }

  /** Zooms in with the mouse wheel on a plan position, which must be on the screen, until the scale is at least `scale`. */
  async zoomTo(position: Position, scale: number) {
    for (let tries = 0; tries < 40 && (await this.#view()).scale < scale; tries++) {
      const { x, y } = await this.screen(position);
      await this.page.mouse.move(x, y);
      await this.page.mouse.wheel(0, -200);
    }
  }

  /** Opens the property window of the wall, fence or light just added, which is selected. */
  async editDrawn() {
    await this.page.keyboard.press("Enter");
    await this.properties.waitFor();
  }

  /** Drags in the 2D plan from one plan position to another. */
  async dragPlan(from: Position, to: Position) {
    const view = await this.#view();
    const start = this.#toScreen(view, from);
    const end = this.#toScreen(view, to);
    await this.page.mouse.move(start.x, start.y);
    await this.page.mouse.down();
    await this.page.mouse.move(end.x, end.y, { steps: 10 });
    await this.page.mouse.up();
  }

  /** Moves what is selected from one plan position to another with the arrow keys: by 10mm, then with Ctrl by 1mm. */
  async nudge(from: Position, to: Position) {
    for (const [axis, back, on] of [
      [0, "ArrowLeft", "ArrowRight"],
      [1, "ArrowUp", "ArrowDown"],
    ] as const) {
      const distance = to[axis] - from[axis];
      const key = distance < 0 ? back : on;
      for (let i = 0; i < Math.floor(Math.abs(distance) / 10); i++) await this.page.keyboard.press(key);
      for (let i = 0; i < Math.abs(distance) % 10; i++) await this.page.keyboard.press(`Control+${key}`);
    }
  }

  /** Zooms and pans the 2D plan so that the area given just fits in it, with a margin. */
  async fitView(extent: readonly [Position, Position]) {
    const { box } = await this.#view();
    const wanted = this.#scaleFitting(extent, box);
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let tries = 0; tries < 60 && (await this.#view()).scale > wanted; tries++) await this.page.mouse.wheel(0, 200);
    // Each step of the wheel zooms by a tenth
    for (let tries = 0; tries < 60 && (await this.#view()).scale * 1.1 <= wanted; tries++) {
      await this.page.mouse.wheel(0, -200);
    }
    await this.panTo(extent[0]);
  }

  #scaleFitting(extent: readonly [Position, Position], box: PlanView["box"]) {
    return Math.min(
      ((box.width - 120) / (extent[1][0] - extent[0][0])) * 1000,
      ((box.height - 120) / (extent[1][1] - extent[0][1])) * 1000,
    );
  }

  async clickPlan(position: Position) {
    const { x, y } = await this.screen(position);
    await this.page.mouse.click(x, y);
  }

  /** The open property window. */
  get properties(): Locator {
    return this.page.locator(".property-window");
  }

  /** Sets text fields of the open property window by their labels, leaving those already right alone. */
  async fill(fields: Record<string, string>, scope: Locator = this.properties) {
    for (const [label, value] of Object.entries(fields)) {
      if (label === "ID") await this.#showAdvanced(scope);
      const input = scope.getByLabel(label, { exact: true });
      if ((await input.inputValue()) !== value) await input.fill(value);
    }
  }

  /** Unfolds the Advanced part of a window, which has the ID. */
  async #showAdvanced(scope: Locator) {
    const advanced = scope.locator("details.advanced");
    if (!(await advanced.evaluate((element) => (element as HTMLDetailsElement).open))) {
      await advanced.locator("summary").click();
    }
  }

  /** Names the room or roof being added, in the dialog that asks, with its ID if that isn't the one made from the name. */
  async nameNew({ name, id }: { name: string; id: string }) {
    const dialog = this.page.getByRole("dialog", { name: /^Add (room|roof)$/ });
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    const field = dialog.getByLabel("ID", { exact: true });
    if ((await field.inputValue()) !== id) {
      await dialog.getByRole("button", { name: /Auto · Edit/ }).click();
      await field.fill(id);
    }
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    if (await dialog.isVisible()) {
      throw new Error(`The name was refused: ${(await dialog.getByRole("alert").allInnerTexts()).join("; ")}`);
    }
  }

  async check(label: string, on: boolean, scope: Locator = this.properties) {
    await scope.getByLabel(label, { exact: true }).setChecked(on);
  }

  /** Presses OK in the property window, failing with the window's errors if it stays open. */
  async ok() {
    await this.properties.getByRole("button", { name: "OK", exact: true }).click();
    if (await this.properties.isVisible()) {
      const errors = await this.properties.getByRole("alert").allInnerTexts();
      throw new Error(`The property window refused the changes: ${errors.join("; ") || "(no message)"}`);
    }
  }

  /** Where the last line ends, once put right, which the next one starts from if the tool is carrying on. */
  #lastEnd?: Position;

  /** What the tool in use says to do next, or nothing when no tool is. */
  async #toolHint() {
    return this.page.evaluate(() => document.querySelector(".tool-hint")?.textContent ?? undefined);
  }

  /** Whether the Wall or Fence tool has a start and is waiting for an end. */
  async #lineStarted() {
    return !!(await this.#toolHint())?.includes("the end point");
  }

  /** Leaves the tool in use, first stopping any line it was carrying on with. */
  async leaveTool() {
    if (await this.#lineStarted()) await this.page.keyboard.press("Escape");
    await this.page.keyboard.press("Escape");
    const hint = await this.#toolHint();
    if (hint) throw new Error(`The tool is still in use: ${hint}`);
  }

  /**
   * Clicks the two ends of a line with the Wall or Fence tool, which must be active. The tool carries on from the last
   * line's end, so only the end is clicked when that's where this one starts.
   */
  async drawLine(start: Position, end: Position, extent: readonly [Position, Position]) {
    await this.ensureVisible([start, end], extent);
    let started = await this.#lineStarted();
    if (started && String(this.#lastEnd) !== String(start)) {
      await this.page.keyboard.press("Escape");
      started = false;
    }
    if (!started) await this.clickPlan(start);
    await this.clickPlan(end);
    this.#lastEnd = end;
  }

  /** A row of the hierarchy, a `<details>` element, found by the text of its own summary within `scope`. */
  #treeGroup(scope: Locator, className: string, text: string | RegExp) {
    const name = typeof text === "string" ? new RegExp(`^${escape(text)}$`) : text;
    return scope
      .locator(`details.${className}`)
      .filter({ has: this.page.locator(":scope > summary", { hasText: name }) })
      .first();
  }

  /**
   * A row of the hierarchy: a building's level's item in a category (Walls or Rooms), or with no building, a category
   * of the plan (Fences). `nth` chooses among rows with the same name.
   */
  async treeRow(place: { building: string; level: string } | undefined, category: string, name: string, nth = 0) {
    let scope = this.tree;
    if (place) {
      scope = this.#treeGroup(scope, "tree-building", place.building);
      scope = this.#treeGroup(scope, "tree-level", place.level);
    }
    const group = this.#treeGroup(scope, "tree-category", new RegExp(`^${escape(category)}\\d*$`));
    if (!(await group.evaluate((element) => (element as HTMLDetailsElement).open))) {
      await group.locator(":scope > summary").click();
    }
    return group
      .locator(":is(summary, .tree-room, .tree-item)")
      .filter({ hasText: new RegExp(`^${escape(name)}$`) })
      .nth(nth);
  }

  /** Opens an item's property window by double-clicking it in the hierarchy. */
  async editInTree(place: { building: string; level: string } | undefined, category: string, name: string, nth = 0) {
    await (await this.treeRow(place, category, name, nth)).dblclick();
    await this.properties.waitFor();
  }

  /**
   * Types a wall's or fence's ends into its open property window where the clicks didn't put them exactly, counting
   * them in `typedEnds`.
   */
  async fixEnds(start: Position, end: Position) {
    const fields: Record<string, string> = {};
    for (const [name, position] of [
      ["Start", start],
      ["End", end],
    ] as const) {
      const x = this.properties.getByLabel(`${name} X (mm)`, { exact: true });
      const y = this.properties.getByLabel(`${name} Y (mm)`, { exact: true });
      this.drawnEnds++;
      if ((await x.inputValue()) !== String(position[0]) || (await y.inputValue()) !== String(position[1])) {
        this.typedEnds++;
        fields[`${name} X (mm)`] = String(position[0]);
        fields[`${name} Y (mm)`] = String(position[1]);
      }
    }
    await this.fill(fields);
  }

  /** Makes a level active by its button beside the Building drop-down, choosing the building first. */
  async chooseLevel(building: string, level: string) {
    const select = this.page.getByRole("combobox", { name: "Building" });
    if ((await select.inputValue()) !== building) await select.selectOption({ label: building });
    await this.page
      .getByRole("group", { name: "Active level" })
      .getByRole("button", { name: level, exact: true })
      .click();
  }

  /** The hierarchy in the Plan panel. */
  get tree(): Locator {
    return this.page
      .locator("nav")
      .filter({ has: this.page.locator(".tree-group") })
      .first();
  }

  /** Opens a building's or a level's property window by double-clicking it in the hierarchy. */
  async editTreeParent(building: string, level?: string) {
    let group = this.#treeGroup(this.tree, "tree-building", building);
    if (level !== undefined) group = this.#treeGroup(group, "tree-level", level);
    await group.locator(":scope > summary").dblclick();
    await this.properties.waitFor();
  }

  /** Sets the plan's location: the latitude and longitude of its origin, typed in while the plan is empty, and a bearing. */
  async alignMap(latitude: number, longitude: number, bearing: number) {
    const panel = this.page
      .locator("section")
      .filter({ has: this.page.getByRole("button", { name: "Start alignment" }) });
    await panel.getByLabel("Latitude").fill(String(latitude));
    await panel.getByLabel("Longitude").fill(String(longitude));
    await panel.getByRole("button", { name: "Start alignment" }).click();
    await this.page.getByLabel("Bearing (degrees)").fill(String(bearing));
    await this.page.getByRole("button", { name: "Apply alignment" }).click();
  }

  /** Adds a colour in Edit → Colours…, or customises the built-in colour with its ID. */
  async addColour(colour: { id: string; name: string; value: string; description?: string }) {
    const dialog = this.page.locator("dialog.colours-dialog");
    if (!(await dialog.isVisible())) await this.menu("Edit", /^Colours/);
    const builtIn = dialog.getByRole("list", { name: "Built-in colours" }).getByRole("button", { name: colour.name });
    if ((await builtIn.count()) > 0 && colour.id === colour.name.toLowerCase()) {
      await builtIn.first().click();
      await dialog.getByRole("button", { name: "Customise" }).click();
    } else {
      await dialog.getByRole("button", { name: "+ Add colour" }).click();
      await dialog.getByLabel("Name", { exact: true }).fill(colour.name);
    }
    const id = dialog.getByLabel("ID", { exact: true });
    if ((await id.inputValue()) !== colour.id) {
      const edit = dialog.getByRole("button", { name: /Auto · Edit/ });
      if (await edit.isVisible()) await edit.click();
      await id.fill(colour.id);
    }
    const hex = dialog.getByLabel("Hex value", { exact: true });
    if ((await hex.inputValue()).toUpperCase() !== colour.value.toUpperCase()) await hex.fill(colour.value);
    await dialog.getByLabel("Description", { exact: true }).fill(colour.description ?? "");
    const apply = dialog.getByRole("button", { name: "Apply" });
    if (await apply.isEnabled()) await apply.click();
  }

  async closeColours() {
    await this.page.locator("dialog.colours-dialog").getByRole("button", { name: "Close", exact: true }).click();
  }

  /**
   * Makes a material in Edit → Materials… from a picture of its texture, used as a photo of the floor whose size is known,
   * then gives it its own name, description and size. The texture made is near the picture, but not the same.
   */
  async addMaterial({ name, id, type, description, texture }: JsonMaterial, picture: string) {
    const dialog = this.page.locator("dialog.materials-dialog");
    if (!(await dialog.isVisible())) await this.menu("Edit", /^Materials/);
    const chooser = this.page.waitForEvent("filechooser");
    await dialog.getByRole("button", { name: "+ New from photo…" }).click();
    await (await chooser).setFiles(picture);
    const photo = this.page.locator("dialog.photo-dialog");
    await photo.locator(".photo-corner").first().waitFor();
    await photo.getByRole("button", { name: materialTypeNames[type], exact: true }).click();
    await photo.getByRole("button", { name: "Other", exact: true }).click();
    // Without paper in the photo, the corners start at 0.35 and 0.65 of the way across it, and 0.3 and 0.7 down
    await photo.getByLabel("Width").fill(String(texture.width * 0.3));
    await photo.getByLabel("Length").fill(String(texture.height * 0.4));
    const next = photo.getByRole("button", { name: "Next", exact: true });
    await next.click();
    await photo.locator(".photo-line-up").waitFor();
    await next.click();
    // Without looking for tiles or boards in it, as the picture is of a pattern's repeat already
    await photo.getByRole("button", { name: "Plain", exact: true }).click();
    // The ID comes from the name, and stays when that is changed later
    const words = id.replace(/-\d+$/, "");
    await photo.getByLabel("Name", { exact: true }).fill(words[0].toUpperCase() + words.slice(1).replaceAll("-", " "));
    const save = photo.getByRole("button", { name: "Save", exact: true });
    await save.click();
    await photo.waitFor({ state: "detached" });
    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByLabel("Repeat width", { exact: true }).fill(String(texture.width));
    await dialog.getByLabel("Repeat length", { exact: true }).fill(String(texture.height));
    await dialog.getByLabel("Description", { exact: true }).fill(description ?? "");
    const apply = dialog.getByRole("button", { name: "Apply" });
    if (await apply.isEnabled()) await apply.click();
  }

  async closeMaterials() {
    await this.page.locator("dialog.materials-dialog").getByRole("button", { name: "Close", exact: true }).click();
  }

  /** Sets a wall's own width, of its framing or its frame, in its open property window. */
  async setWallWidth(width: number) {
    await this.properties.locator(`#${fieldId("width", "property")}`).fill(String(width));
  }

  /** Makes the wall in the open property window a glazed one, with its depth and what its frame holds. */
  async makeGlazed({ width, frame }: { width?: number; frame?: JsonFramePart }) {
    await this.properties.getByLabel("Type", { exact: true }).selectOption("glazed");
    if (width !== undefined) await this.setWallWidth(width);
    if (frame) await this.setFrame(frame);
  }

  /**
   * Lays out a glazed wall's frame in its open property window: splits it into rows and columns as `frame` is, from the
   * whole down, with their sizes, and fills the parts that aren't split.
   */
  async setFrame(frame: JsonFramePart) {
    const section = this.properties.getByRole("region", { name: "What the frame holds" });
    // As it is so far, which the parts are named by
    const built: JsonFramePart = {};
    const lay = async (wanted: JsonFramePart, now: JsonFramePart, path: string) => {
      if (path !== "")
        await section.getByRole("button", { name: `${partName(built, path)}: Glass`, exact: true }).click();
      if (wanted.size !== undefined) await section.getByLabel(/^(Height|Width) \(mm\)/).fill(String(wanted.size));
      const direction = wanted.rows ? "rows" : "columns";
      const parts = wanted[direction];
      if (!parts) {
        if (wanted.item) await this.#fillPart(section, wanted.item);
        return;
      }
      await section.getByLabel("Split into").fill(String(parts.length));
      await section.getByRole("button", { name: wanted.rows ? "Rows" : "Columns", exact: true }).click();
      const children: JsonFramePart[] = parts.map(() => ({}));
      now[direction] = children;
      for (const [index, part] of parts.entries()) {
        await lay(part, children[index], path === "" ? `${index}` : `${path}.${index}`);
      }
    };
    await lay(frame, built, "");
  }

  /** Fills the selected part of a frame with a window or door, and sets it. */
  async #fillPart(section: Locator, item: JsonFrameItem) {
    // A drop-down's label has its choices in it too, so only how it starts is matched
    const choose = (label: string) =>
      section.locator("select").and(section.getByLabel(new RegExp(`^${escape(label)}`)));
    await choose("Fill").selectOption({ label: fillingNames[fillingOf({ item })] });
    const { type: _type, ...settings } = item;
    for (const [path, value] of leaves(settings)) {
      const name = path.join(".");
      if (name === "windowType") continue;
      const label = frameItemLabels[name];
      if (!label) throw new Error(`No step sets ${name} on a ${item.type} in a frame.`);
      if (typeof value === "number") await section.getByLabel(label, { exact: true }).fill(String(value));
      else await choose(label).selectOption(String(value));
    }
  }

  /** The panel that a measurement is entered in. */
  get measurementPanel(): Locator {
    return this.page.getByRole("form", { name: "New measurement" });
  }

  /**
   * Takes a measurement with the Measurement tool, which must be active: the one suggested, with Measure on the progress
   * card, or one of the user's own by dragging along `swipe`. Checks that it is the one expected, types what it reads
   * and saves it with what the panel chooses to move.
   */
  async measure(expected: { swipe?: [Position, Position]; name: string; before: number; distance: number }) {
    const panel = this.measurementPanel;
    if (expected.swipe) await this.dragPlan(...expected.swipe);
    else await this.page.locator(".measurement-progress").getByRole("button", { name: "Measure", exact: true }).click();
    await panel.waitFor();
    const name = await panel.locator(".window-context").innerText();
    // Without how far off the measured distance is, which starts as the plan's to a whole millimetre
    const before = (await panel.locator(".measurement-plan").innerText()).replace(/ \([+−][\d.]+\)$/, "");
    const wanted = `Plan ${Math.round(expected.before * 10) / 10}`;
    if (name !== expected.name || before !== wanted) {
      throw new Error(`Expected to measure ${expected.name} (${wanted}), but got ${name} (${before}).`);
    }
    await panel.getByRole("button", { name: "Laser", exact: true }).click();
    await panel.locator("#measurement-distance").fill(String(expected.distance));
    await panel.getByRole("button", { name: "Save", exact: true }).click();
    if (await panel.isVisible()) {
      throw new Error(`The measurement was refused: ${(await panel.getByRole("alert").allInnerTexts()).join("; ")}`);
    }
  }

  /** How many lines of walls the Measurement tool says are measured, and out of how many. */
  async measuredLines(): Promise<[number, number]> {
    const text = await this.page.locator(".measurement-progress-count").innerText();
    const count = /(\d+) of (\d+) measured/.exec(text);
    if (!count) throw new Error(`The progress card doesn't say how much is measured: ${text}`);
    return [Number(count[1]), Number(count[2])];
  }

  /** The open defaults dialog. */
  get defaultsDialog(): Locator {
    return this.page.locator("dialog.defaults-dialog");
  }

  /**
   * Sets a scope's defaults in the open defaults dialog, choosing the scope in its list by the names of the rows
   * leading to it (as ["House", "Floor 0"]), with `nth` choosing among rows of the same name.
   */
  async setDefaults(defaults: object, scope?: { names: string[]; nth?: number }) {
    const dialog = this.defaultsDialog;
    if (scope) await this.#chooseScope(scope.names, scope.nth ?? 0);
    const settings = leaves(defaults).map(([path, value]) => settingFor(path, value));
    for (const [field, value] of settings) await this.#setSetting(dialog, field, value, "defaults-field");
    await dialog.getByRole("button", { name: "Apply", exact: true }).click();
    const errors = await dialog.getByRole("alert").allInnerTexts();
    if (errors.length > 0) throw new Error(`The defaults dialog refused the changes: ${errors.join("; ")}`);
  }

  /** Sets a room's or roof's own settings in its open property window. */
  async setItemSettings(settings: object) {
    const fields = leaves(settings).map(([path, value]) => settingFor(path, value));
    // Types first, as a type's settings show only once it's chosen, but "none" last, as it hides those not yet set
    const order = ([field, value]: readonly [DefaultsField, unknown]) =>
      field.path.at(-1) !== "type" ? 1 : value === "none" ? 2 : 0;
    fields.sort((a, b) => order(a) - order(b));
    for (const [field, value] of fields) await this.#setSetting(this.properties, field, value, "property-setting");
  }

  /** Shows a section of the defaults dialog, the opening editor or a room's or roof's property window. */
  async showSection(section: string, scope: Locator = this.properties) {
    const item = scope.locator(`.settings-nav [data-section="${section}"]`);
    if ((await item.getAttribute("aria-current")) !== "true") await item.click();
  }

  /** Sets one setting, showing its section first, in the defaults dialog or a room's or roof's property window. */
  async #setSetting(scope: Locator, field: DefaultsField, value: unknown, idPrefix: string) {
    await this.showSection(field.section, scope);
    const input = scope.locator(`#${fieldId(field.id, idPrefix)}`);
    if (field.materialType) {
      await input.click();
      await scope.locator(`.look-list [data-value="${String(value)}"]`).click();
    } else if (field.kind === "colour" || field.kind === "choice") await input.selectOption(String(value));
    else await input.fill(String(value));
  }

  async #chooseScope(names: string[], nth: number) {
    const list = this.defaultsDialog.getByRole("navigation", { name: "Defaults scopes" });
    await list
      .getByRole("button", { name: names.at(-1)!, exact: true })
      .nth(nth)
      .click();
  }

  async closeDefaults() {
    await this.defaultsDialog.getByRole("button", { name: "Close defaults" }).click();
  }

  /** The open opening editor. */
  get openingEditor(): Locator {
    return this.page.locator("dialog.opening-editor");
  }

  /** Opens the opening just added, which is selected, in the opening editor. */
  async editNewOpening() {
    await this.page.keyboard.press("Enter");
    await this.openingEditor.waitFor();
  }

  /**
   * Sets fields of the opening editor's selection: its essentials by their ids (as "openingWidth") and inherited
   * settings by the setting's id (as "sash.widthBottom"), showing the section each is in. A blank value clears a field,
   * so that it inherits or takes its default. Then applies them.
   */
  async setOpeningFields(fields: Record<string, string>, sections: Record<string, string> = {}) {
    const editor = this.openingEditor;
    // Section by section, but in the order given otherwise, as setting some fields shows others
    const bySection = new Map<string, [string, string][]>();
    for (const entry of Object.entries(fields)) {
      const section = sections[entry[0]] ?? "details";
      bySection.set(section, [...(bySection.get(section) ?? []), entry]);
    }
    for (const [section, entries] of bySection) {
      await this.showSection(section, editor);
      if (entries.some(([field]) => field === "openingId" || field === "itemId")) await this.#showAdvanced(editor);
      // What each field shows, read in one call rather than field by field
      const shown = await editor.evaluate(
        (element, ids) =>
          ids.map((id) => {
            const input = element.querySelector<HTMLInputElement | HTMLSelectElement>(`#${CSS.escape(id)}`);
            return input && { select: input.tagName === "SELECT", value: input.value };
          }),
        entries.map(([field]) => fieldId(field)),
      );
      for (const [index, [field, value]] of entries.entries()) {
        const input = editor.locator(`#${fieldId(field)}`);
        // A field shown by one set just now wasn't there to read
        const before = shown[index] ?? {
          select: (await input.evaluate((element) => element.tagName)) === "SELECT",
          value: await input.inputValue(),
        };
        if (before.value === value) continue;
        if (before.select) await input.selectOption(value);
        else await input.fill(value);
      }
    }
    const apply = editor.getByRole("button", { name: "Apply", exact: true });
    if (await apply.isEnabled()) await apply.click();
    const errors = await editor.getByRole("alert").allInnerTexts();
    if (errors.length > 0) throw new Error(`The opening editor refused the changes: ${errors.join("; ")}`);
  }

  /**
   * Adds an item to the open opening by clicking the face-on view at a point (millimetres from the opening's top left)
   * and choosing its type for the space highlighted.
   */
  async addOpeningItem(point: Position, type: "Window" | "StandardDoor" | "SlidingDoor" | "Post") {
    const editor = this.openingEditor;
    const svg = editor.getByRole("group", { name: "Opening outline" });
    const at = await svg.evaluate((element, [x, y]) => {
      const matrix = (element as SVGSVGElement).getScreenCTM()!;
      const screen = new DOMPoint(x, y).matrixTransform(matrix);
      return { x: screen.x, y: screen.y };
    }, point);
    await this.page.mouse.click(at.x, at.y);
    const name = { Window: "window", StandardDoor: "door", SlidingDoor: "sliding door", Post: "post" }[type];
    await editor.getByRole("button", { name: `Add ${name} here`, exact: true }).click();
  }

  /** Selects the opening itself in the open opening editor, rather than one of its items. */
  async selectWholeOpening() {
    await this.openingEditor.locator(".opening-editor-item-opening").click();
  }

  async closeOpeningEditor() {
    await this.openingEditor.getByRole("button", { name: "Close opening editor" }).click();
  }

  /** Downloads a copy of the plan with File → Download a copy…, returning the file's bytes. */
  async downloadCopy(): Promise<Uint8Array> {
    await this.page.locator(".sync-indicator-button[data-state=synced]").waitFor({ timeout: 30_000 });
    await this.menu("File", /Download a copy/);
    const download = this.page.waitForEvent("download");
    await this.page
      .getByRole("dialog")
      .getByRole("button", { name: /Download/ })
      .click();
    const file = await download;
    const stream = await file.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    return new Uint8Array(Buffer.concat(chunks));
  }
}

/** What the frame editor calls each setting of a window or door in a frame. */
const frameItemLabels: Record<string, string> = {
  hingeSide: "Hinges",
  swingDirection: "Opens",
  thickness: "Door thickness (mm)",
  "lites.columns": "Lite columns",
  "lites.rows": "Lite rows",
  "glazing.type": "Glass",
  "glazing.lites.columns": "Lite columns",
  "glazing.lites.rows": "Lite rows",
  "glazing.widthTop": "Top rail (mm)",
  "glazing.widthBottom": "Bottom rail (mm)",
  "glazing.widthLeft": "Left stile (mm)",
  "glazing.widthRight": "Right stile (mm)",
  "glazing.midRail.height": "Middle rail height (mm)",
  "glazing.midRail.width": "Middle rail width (mm)",
};

/** The setting at a path in some defaults, and its value. A covering's material is chosen in the same field as its colour. */
const settingFor = (path: string[], value: unknown): readonly [DefaultsField, unknown] => {
  const isMaterial = path.at(-1) === "material";
  const wanted = path.join(".");
  const field = defaultsFields.find((candidate) =>
    isMaterial && candidate.materialType
      ? [...candidate.path.slice(0, -1), "material"].join(".") === wanted
      : candidate.path.join(".") === wanted,
  );
  if (!field) throw new Error(`There is no setting for ${wanted}.`);
  return [field, field.materialType && isMaterial ? materialValue(String(value)) : value];
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every value in an object of settings, with the path to it. */
export const leaves = (value: object, path: string[] = []): [string[], unknown][] =>
  Object.entries(value).flatMap(([key, child]) =>
    child !== null && typeof child === "object" && !Array.isArray(child)
      ? leaves(child as object, [...path, key])
      : [[[...path, key], child] as [string[], unknown]],
  );
