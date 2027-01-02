// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlanContext } from "../context/PlanContext";
import type { SelectionState } from "../gui/selection";
import { Opening } from "../model/Opening";
import { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import type { JsonWall } from "../model/json/Document";
import { PlanView2D, type PlanTool, type RoofPick } from "./PlanView2D";
import type { MeasurePick, MeasureStart } from "./measurementLines";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLCanvasElement.prototype, "setPointerCapture");
  document.body.replaceChildren();
});

const mount = async (
  tool?: PlanTool,
  onPlaceOpening: (...args: unknown[]) => boolean = () => false,
  {
    onPlaceCamera = () => {},
    onContextMenu = () => false,
    onRoofPickChange = () => {},
    onMeasurePick = () => {},
    measurePans,
    measureStart,
    enclosed = false,
  }: {
    onPlaceCamera?: (...args: unknown[]) => void;
    onContextMenu?: (...args: unknown[]) => boolean;
    onRoofPickChange?: (pick: RoofPick | undefined) => void;
    onMeasurePick?: (pick: MeasurePick) => void;
    measureStart?: MeasureStart;
    measurePans?: boolean;
    /** Adds walls that close the first one into a 4m by 3m box */
    enclosed?: boolean;
  } = {},
) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const context = new Proxy({}, { get: () => () => ({ width: 0 }) });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as CanvasRenderingContext2D);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  Object.defineProperty(HTMLCanvasElement.prototype, "setPointerCapture", { configurable: true, value: () => {} });

  const plan = Plan.fromJson({
    buildings: [
      {
        name: "House",
        levels: [
          {
            number: 0,
            name: "Ground",
            walls: [
              { id: "wall", start: [0, 0], end: [4000, 0], width: 100 },
              ...(enclosed
                ? [
                    { id: "east", start: [4000, 0], end: [4000, 3000] },
                    { id: "north", start: [4000, 3000], end: [0, 3000] },
                    { id: "west", start: [0, 3000], end: [0, 0] },
                  ]
                : []),
            ] as JsonWall[],
          },
        ],
      },
    ],
  });
  const wall = plan.buildings[0].levels[0].walls[0];
  const onSelectionChange = vi.fn();
  const onStatusChange = vi.fn();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const Harness = () => {
    const [roofPick, setRoofPick] = useState<RoofPick>();
    const [selection, setSelection] = useState<SelectionState>({ targets: [], activeIndex: -1 });
    return createElement(
      PlanContext.Provider,
      { value: plan },
      createElement(PlanView2D, {
        level: 0,
        layerVisibility: {
          fences: true,
          normalWalls: true,
          virtualWalls: false,
          atticWalls: false,
          roofEdges: false,
          floorCoverings: true,
          wallLinings: true,
          wallCladding: true,
          roomLabels: true,
          measurements: true,
          angles: false,
          lights: true,
          doors: true,
          compass: true,
          camera: true,
          roofs: true,
          joists: false,
          trusses: false,
        },
        onStatusChange,
        selection,
        onSelectionChange: (next) => {
          onSelectionChange(next);
          setSelection(next);
        },
        onToggleRoom: () => {},
        onToggleOpening: () => {},
        onEdit: () => {},
        onContextMenu,
        tool,
        onDrawLine: () => false,
        onPlaceOpening,
        roofPick,
        onRoofPickChange: (pick) => {
          onRoofPickChange(pick);
          setRoofPick(pick);
        },
        onMeasurePick,
        measureStart,
        measurePans,
        editPlan: new PlanEditor(plan, () => {}),
        version: 0,
        onPlaceCamera,
      }),
    );
  };
  await act(() => root.render(createElement(Harness)));
  const canvas = host.querySelector("canvas")!;
  const pointer = (type: string, x: number, y: number, button = 0) =>
    canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button, clientX: x, clientY: y }));
  const touch = (type: string, clientX: number, clientY: number, pointerId: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
    canvas.dispatchEvent(Object.assign(event, { pointerType: "touch", pointerId }));
  };
  const key = (type: string, init: KeyboardEventInit) =>
    canvas.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }));
  return { wall, onSelectionChange, pointer, touch, key, onStatusChange, root };
};

describe("plan pointer gestures", () => {
  it("moves around the plan with the measure tool when dragging is set to, and still measures a tap", async () => {
    const onMeasurePick = vi.fn();
    const { touch, onStatusChange, root } = await mount("measure", undefined, {
      onMeasurePick,
      enclosed: true,
      measurePans: true,
    });
    const { offset, scale } = onStatusChange.mock.lastCall![0];
    await act(() => {
      touch("pointerdown", 200, 200, 1);
      touch("pointermove", 260, 230, 1);
      touch("pointerup", 260, 230, 1);
    });
    const moved = onStatusChange.mock.lastCall![0].offset;
    expect((offset.x - moved.x) * scale).toBeCloseTo(60);
    expect((offset.y - moved.y) * scale).toBeCloseTo(30);
    expect(onMeasurePick).not.toHaveBeenCalled();
    const [x, y] = [(0.8 - moved.x) * scale, (1.5 - moved.y) * scale];
    await act(() => {
      touch("pointerdown", x, y, 1);
      touch("pointerup", x, y, 1);
    });
    expect(onMeasurePick).toHaveBeenCalledOnce();
    await act(() => root.unmount());
  });

  it("measures across a room, or picks the faces of walls, with the measure tool", async () => {
    const picks: MeasurePick[] = [];
    const onMeasurePick = (pick: MeasurePick) => picks.push(pick);
    const { pointer, touch, onStatusChange, root } = await mount("measure", undefined, {
      onMeasurePick,
      enclosed: true,
    });
    const { offset, scale } = onStatusChange.mock.lastCall![0];
    const click = async (x: number, y: number) => {
      const at = [(x - offset.x) * scale, (y - offset.y) * scale] as const;
      await act(() => {
        pointer("pointerdown", ...at);
        pointer("pointerup", ...at);
      });
    };
    await click(0.5, 1.5);
    await click(4, 1);
    expect(picks).toMatchObject([
      { kind: "span", span: { from: { wall: { id: "west" } }, to: { wall: { id: "east" } }, distanceAlongWall: 1500 } },
      { kind: "start", start: { face: { wall: { id: "east" } }, distanceAlongWall: 1000 } },
    ]);
    // Swiping up beside the west wall measures up the room, not across from that wall
    const at = (x: number, y: number) => [(x - offset.x) * scale, (y - offset.y) * scale] as const;
    await act(() => {
      touch("pointerdown", ...at(0.2, 2), 1);
      touch("pointermove", ...at(0.2, 1), 1);
      touch("pointerup", ...at(0.2, 1), 1);
    });
    expect(picks[2]).toMatchObject({
      kind: "span",
      span: { from: { wall: { id: "north" } }, to: { wall: { id: "wall" } } },
    });
    await act(() => root.unmount());
  });

  it("selects on clicks but preserves selection when panning over a wall", async () => {
    const { wall, onSelectionChange, pointer, root } = await mount();

    await act(() => {
      pointer("pointerdown", 200, 200);
      pointer("pointerup", 200, 200);
    });
    expect(onSelectionChange).toHaveBeenLastCalledWith({ targets: [{ kind: "wall", item: wall }], activeIndex: 0 });
    onSelectionChange.mockClear();

    // Dragging the selected wall itself would move it, so start just beside it
    await act(() => {
      pointer("pointerdown", 200, 150);
      pointer("pointermove", 220, 170);
      pointer("pointerup", 220, 170);
    });
    expect(onSelectionChange).not.toHaveBeenCalled();

    // A click that moves a little is still a click, which deselects the wall it is on
    await act(() => {
      pointer("pointerdown", 220, 220);
      pointer("pointerup", 221, 220);
    });
    expect(onSelectionChange).toHaveBeenLastCalledWith({ targets: [], activeIndex: -1 });
    onSelectionChange.mockClear();
    await act(() => {
      pointer("pointerdown", 220, 220);
      pointer("pointerup", 230, 220);
    });
    expect(onSelectionChange).not.toHaveBeenCalled();
    await act(() => root.unmount());
  });

  // The wall runs from (0, 0) to (4m, 0); fitted to the 400px canvas, its end is at about (317, 200)
  it("drags a selected wall's end, and cancels the drag with Escape", async () => {
    const { wall, pointer, key, root } = await mount();
    await act(() => {
      pointer("pointerdown", 200, 200);
      pointer("pointerup", 200, 200);
    });
    await act(() => {
      pointer("pointerdown", 317, 200);
      pointer("pointermove", 330, 200);
      pointer("pointermove", 375.5, 200);
      key("keydown", { key: "Escape" });
      pointer("pointerup", 375.5, 200);
    });
    expect(wall.to.toJson()).toEqual([4000, 0]);
    await act(() => {
      pointer("pointerdown", 317, 200);
      pointer("pointermove", 330, 200);
      pointer("pointermove", 375.5, 202);
      pointer("pointerup", 375.5, 202);
    });
    // Snapped to the wall's direction and a whole number of centimetres
    expect(wall.to.toJson()).toEqual([5000, 0]);
    expect(wall.from.toJson()).toEqual([0, 0]);
    // Arrow keys then nudge the end that was dragged
    await act(() => key("keydown", { key: "ArrowLeft" }));
    expect(wall.to.toJson()).toEqual([4990, 0]);
    await act(() => key("keydown", { key: "ArrowUp", ctrlKey: true }));
    expect(wall.to.toJson()).toEqual([4990, -1]);
    await act(() => root.unmount());
  });

  it("resizes a selected opening about its middle with Alt, then from one end, and cancels with Escape", async () => {
    const { wall, pointer, key, root } = await mount();
    wall.openings.push(Opening.fromJson({ id: "opening", width: 1000, distanceAlongWall: 2000 }));
    const [opening] = wall.openings;
    opening.wall = wall;
    const size = () => [opening.distanceAlongWall.toJson(), opening.width.toJson()];
    await act(() => {
      pointer("pointerdown", 200, 200);
      pointer("pointerup", 200, 200);
    });
    // About 58.5 pixels to the metre, so its right end is at 229
    await act(() => {
      pointer("pointerdown", 230, 200);
      pointer("pointermove", 242, 200);
      key("keydown", { key: "Alt" });
      pointer("pointerup", 242, 200);
    });
    expect(size()).toEqual([2000, 1410]);
    await act(() => {
      pointer("pointerdown", 242, 200);
      pointer("pointermove", 254, 200);
      key("keydown", { key: "Escape" });
      pointer("pointerup", 254, 200);
    });
    expect(size()).toEqual([2000, 1410]);
    await act(() => {
      pointer("pointerdown", 242, 200);
      pointer("pointermove", 254, 200);
      pointer("pointerup", 254, 200);
    });
    expect(size()).toEqual([2105, 1620]);
    await act(() => root.unmount());
  });

  it("places the camera where a right-button drag starts, facing along the drag, without a context menu", async () => {
    const onPlaceCamera = vi.fn();
    const onContextMenu = vi.fn(() => true);
    const { pointer, root } = await mount(undefined, undefined, { onPlaceCamera, onContextMenu });
    await act(() => {
      // The middle of the wall, at (2m, 0)
      pointer("pointerdown", 200, 200, 2);
      pointer("contextmenu", 200, 200, 2);
      pointer("pointermove", 200, 230, 2);
      pointer("pointerup", 200, 260, 2);
    });
    // Placing the camera switches views, so a context menu event after the release may go elsewhere
    const elsewhere = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
    document.body.dispatchEvent(elsewhere);
    expect(elsewhere.defaultPrevented).toBe(true);
    const later = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
    document.body.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
    expect(onPlaceCamera).toHaveBeenCalledOnce();
    const [position, direction] = onPlaceCamera.mock.calls[0] as [{ x: number; y: number }, { x: number; y: number }];
    expect(position.x).toBeCloseTo(2);
    expect(position.y).toBeCloseTo(0);
    expect(direction.x).toBeCloseTo(0);
    expect(direction.y).toBeCloseTo(1);
    expect(onContextMenu).not.toHaveBeenCalled();
    await act(() => root.unmount());
  });

  it("opens the context menu once on a right click without dragging, whichever order the events come in", async () => {
    const onPlaceCamera = vi.fn();
    const onContextMenu = vi.fn(() => true);
    const { wall, pointer, root } = await mount(undefined, undefined, { onPlaceCamera, onContextMenu });
    await act(() => {
      pointer("pointerdown", 200, 200);
      pointer("pointerup", 200, 200);
    });
    await act(() => {
      pointer("pointerdown", 200, 200, 2);
      pointer("contextmenu", 200, 200, 2);
      pointer("pointerup", 200, 200, 2);
    });
    await act(() => {
      pointer("pointerdown", 200, 200, 2);
      pointer("pointerup", 200, 200, 2);
      pointer("contextmenu", 200, 200, 2);
    });
    expect(onContextMenu).toHaveBeenCalledTimes(2);
    expect(onContextMenu).toHaveBeenCalledWith({ kind: "wall", item: wall }, 200, 200);
    expect(onPlaceCamera).not.toHaveBeenCalled();
    await act(() => root.unmount());
  });

  it("places the camera where a held finger starts, facing along its drag", async () => {
    vi.useFakeTimers();
    const onPlaceCamera = vi.fn();
    const onContextMenu = vi.fn(() => true);
    const { touch, root } = await mount(undefined, undefined, { onPlaceCamera, onContextMenu });
    // Nothing is selected, so holding on the wall has no menu to open
    await act(() => touch("pointerdown", 200, 200, 1));
    await act(() => vi.advanceTimersByTime(600));
    await act(() => {
      touch("pointermove", 200, 230, 1);
      touch("pointermove", 200, 260, 1);
      touch("pointerup", 200, 260, 1);
    });
    expect(onContextMenu).not.toHaveBeenCalled();
    expect(onPlaceCamera).toHaveBeenCalledOnce();
    const [position, direction] = onPlaceCamera.mock.calls[0] as [{ x: number; y: number }, { x: number; y: number }];
    expect(position.x).toBeCloseTo(2);
    expect(position.y).toBeCloseTo(0);
    expect(direction.x).toBeCloseTo(0);
    expect(direction.y).toBeCloseTo(1);
    vi.useRealTimers();
    await act(() => root.unmount());
  });

  it("opens the menu when a finger is held on a selected item, and cancels a held finger lifted without aiming", async () => {
    vi.useFakeTimers();
    const onPlaceCamera = vi.fn();
    const onContextMenu = vi.fn(() => true);
    const { wall, touch, root } = await mount(undefined, undefined, { onPlaceCamera, onContextMenu });
    // A finger drifting less than the aiming distance as it lifts doesn't place the camera
    await act(() => touch("pointerdown", 200, 150, 1));
    await act(() => vi.advanceTimersByTime(600));
    await act(() => {
      touch("pointermove", 210, 160, 1);
      touch("pointerup", 210, 160, 1);
    });
    expect(onPlaceCamera).not.toHaveBeenCalled();
    await act(() => {
      touch("pointerdown", 200, 200, 1);
      touch("pointerup", 200, 200, 1);
    });
    await act(() => vi.advanceTimersByTime(600));
    await act(() => touch("pointerdown", 200, 200, 1));
    await act(() => vi.advanceTimersByTime(600));
    await act(() => {
      touch("pointermove", 200, 260, 1);
      touch("pointerup", 200, 260, 1);
    });
    expect(onContextMenu).toHaveBeenCalledExactlyOnceWith({ kind: "wall", item: wall }, 200, 200);
    expect(onPlaceCamera).not.toHaveBeenCalled();
    vi.useRealTimers();
    await act(() => root.unmount());
  });

  it("cancels a drag when a second finger touches, and zooms about the fingers instead", async () => {
    const { wall, pointer, touch, onStatusChange, root } = await mount();
    await act(() => {
      pointer("pointerdown", 200, 200);
      pointer("pointerup", 200, 200);
    });
    const scale = () => onStatusChange.mock.lastCall![0].scale as number;
    const before = scale();
    await act(() => {
      touch("pointerdown", 317, 200, 1);
      touch("pointermove", 350, 200, 1);
      touch("pointerdown", 250, 200, 2);
      touch("pointermove", 150, 200, 2);
      touch("pointerup", 150, 200, 2);
      touch("pointerup", 350, 200, 1);
    });
    expect(wall.to.toJson()).toEqual([4000, 0]);
    expect(scale()).toBeCloseTo(before * 2);
    await act(() => root.unmount());
  });

  it("places an opening where the wall is clicked, and only on a wall", async () => {
    const onPlaceOpening = vi.fn(() => true);
    const { wall, onSelectionChange, pointer, root } = await mount("opening", onPlaceOpening);
    await act(() => {
      pointer("pointerdown", 200, 200);
      pointer("pointerup", 200, 200);
    });
    expect(onPlaceOpening).toHaveBeenCalledWith(wall, expect.closeTo(2000, 0));
    await act(() => {
      pointer("pointerdown", 200, 100);
      pointer("pointerup", 200, 100);
    });
    expect(onPlaceOpening).toHaveBeenCalledOnce();
    expect(onSelectionChange).not.toHaveBeenCalled();
    await act(() => root.unmount());
  });

  it("picks and leaves out areas with the room tool, one at a time", async () => {
    const onRoofPickChange = vi.fn();
    const { onSelectionChange, pointer, root } = await mount("room", undefined, { onRoofPickChange, enclosed: true });
    const click = (x: number, y: number) =>
      act(() => {
        pointer("pointerdown", x, y);
        pointer("pointerup", x, y);
      });
    await click(200, 200);
    expect(onRoofPickChange).toHaveBeenLastCalledWith({ level: expect.anything(), ids: [expect.any(String)] });
    await click(2, 2);
    expect(onRoofPickChange).toHaveBeenCalledOnce();
    await click(200, 200);
    expect(onRoofPickChange).toHaveBeenLastCalledWith(undefined);
    expect(onSelectionChange).not.toHaveBeenCalled();
    await act(() => root.unmount());
  });
});
