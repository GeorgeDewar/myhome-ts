// @vitest-environment jsdom
import { act, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { JsonPlan } from "../model/json/Document";
import { Plan } from "../model/Plan";
import { ScheduleWindow } from "./ScheduleWindow";
import { defaultScheduleView, type ScheduleView } from "./scheduleView";
import type { SelectionTarget } from "./selection";

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const wall = (id: string, start: [number, number], end: [number, number], extra: object = {}) => ({
  id,
  type: "timberFramed",
  start,
  end,
  ...extra,
});
const refs = ["a", "b", "c", "d"].map((ref) => ({ ref }));
const fixedWindow = (id: string, x: number) => ({ id, type: "Window", windowType: "fixed", x, width: 600 });
const awning = { type: "Window", windowType: "awning" };

const plan = () =>
  Plan.fromJson({
    formatVersion: 6,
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
              wall("a", [0, 0], [4000, 0], {
                openings: [
                  {
                    id: "opening",
                    distanceAlongWall: 2000,
                    width: 1200,
                    height: 1000,
                    distanceFromFloor: 1000,
                    contents: [fixedWindow("one", 0), fixedWindow("two", 600)],
                  },
                ],
              }),
              wall("b", [4000, 0], [4000, 3000], {
                type: "glazed",
                frame: { columns: [{ item: awning }, { item: awning }] },
              }),
              wall("c", [4000, 3000], [0, 3000]),
              wall("d", [0, 3000], [0, 0]),
            ],
            rooms: [{ id: "lounge", name: "Lounge", walls: refs }],
          },
          { id: "upper", number: 1, name: "Upper" },
        ],
      },
    ],
  } as JsonPlan);

const setup = async (start: Partial<ScheduleView>) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const onEdit = vi.fn();
  const onClose = vi.fn();
  const shown = plan();
  let select: (target: SelectionTarget) => void = () => undefined;
  const Harness = () => {
    const [view, setView] = useState<ScheduleView>({ ...defaultScheduleView, ...start });
    const [target, setTarget] = useState<SelectionTarget>();
    useEffect(() => {
      select = setTarget;
    }, []);
    return (
      <ScheduleWindow
        plan={shown}
        planName="Test"
        version={0}
        view={view}
        onViewChange={setView}
        selectedTargets={target ? [target] : []}
        activeTarget={target}
        onSelect={setTarget}
        onDeselect={() => setTarget(undefined)}
        onEdit={onEdit}
        onContextMenu={() => true}
        onClose={onClose}
      />
    );
  };
  const root = createRoot(host);
  await act(async () => root.render(<Harness />));
  const rows = () => [...host.querySelectorAll<HTMLElement>("tbody tr")];
  const marks = (of: string) =>
    rows()
      .filter((row) => row.classList.contains(of))
      .map((row) => row.querySelector("td")!.textContent);
  return { host, root, rows, marks, onEdit, onClose, shown, select: (target: SelectionTarget) => select(target) };
};

const click = (element: Element, detail = 1) =>
  act(async () => void element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail })));
const press = (element: Element, key: string) =>
  act(async () => void element.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key })));

it("selects a row's window, deselects it when clicked again, and moves with the arrow keys", async () => {
  const { rows, marks, onEdit, root, shown } = await setup({ schedule: "windows" });
  expect(rows()).toHaveLength(4);
  await click(rows()[0]);
  expect(marks("is-active")).toEqual(["W01"]);
  await click(rows()[0]);
  expect(marks("is-selected")).toEqual([]);

  await click(rows()[0]);
  await press(rows()[0], "ArrowDown");
  expect(marks("is-active")).toEqual(["W02"]);
  await press(rows()[1], "Enter");
  const opening = shown.buildings[0].levels[0].walls[0].openings[0];
  expect(onEdit).toHaveBeenCalledExactlyOnceWith({ kind: "window", item: opening.contents[1], opening });
  await act(async () => root.unmount());
});

it("shows what is selected elsewhere: every item in an opening, or in a glazed wall's frame", async () => {
  const { rows, marks, root, select, shown } = await setup({ schedule: "windows" });
  const [timber, glazed] = shown.buildings[0].levels[0].walls;
  await act(async () => select({ kind: "opening", item: timber.openings[0] }));
  expect(marks("is-selected")).toEqual(["W01", "W02"]);
  // One in a frame selects its wall, and the row clicked is still told apart
  await click(rows()[3]);
  expect(marks("is-selected")).toEqual(["W03", "W04"]);
  expect(marks("is-active")).toEqual(["W04"]);
  await press(rows()[3], "ArrowUp");
  expect(marks("is-active")).toEqual(["W03"]);
  await act(async () => select({ kind: "wall", item: glazed }));
  expect(marks("is-active")).toEqual(["W03"]);
  await act(async () => root.unmount());
});

it("shows one level at a time, and closes with Escape without reaching the plan", async () => {
  const { host, rows, onClose, root } = await setup({ level: "upper" });
  expect(rows()).toHaveLength(0);
  expect(host.textContent).toContain("No rooms here.");
  const reached = vi.fn();
  window.addEventListener("keydown", reached);
  await press(host.querySelector("select")!, "Escape");
  window.removeEventListener("keydown", reached);
  expect(onClose).toHaveBeenCalledOnce();
  expect(reached).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});
