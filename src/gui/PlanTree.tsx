import { useEffect, useRef, type MouseEvent } from "react";
import type { Level } from "../model/Level";
import type { PlanMeasurement } from "../model/Measurement";
import type { Plan } from "../model/Plan";
import {
  selectionTargetForOpeningItem,
  selectionTargetNames,
  isSelectionTarget,
  type SelectionTarget,
} from "./selection";
import { PressTracker } from "./touchGestures";
import type { FixedLight } from "../model/Light";
import { fenceNames, measurementNames, levelItemNames } from "../model/itemNames";

/** A level's lights: those on its ceilings, then those on its walls. */
const lightsOf = (level: Level): FixedLight[] => [
  ...level.ceilingLights,
  ...level.walls.flatMap((wall) => wall.lights),
];
import "./PlanTree.css";

// The left padding and the arrow of a building's or level's row, in pixels
const ARROW_WIDTH = 30;

type PlanTreeProps = {
  plan: Plan;
  activeLevel?: Level;
  selectedTargets: SelectionTarget[];
  activeTarget?: SelectionTarget;
  onSelect: (target: SelectionTarget, toggle?: boolean) => void;
  onEdit: (target: SelectionTarget) => void;
  onDeselect: () => void;
  onContextMenu: (target: SelectionTarget, x: number, y: number, select: boolean) => boolean;
};

export const PlanTree = ({
  plan,
  activeLevel,
  selectedTargets = [],
  activeTarget,
  onSelect,
  onEdit,
  onContextMenu,
  onDeselect,
}: PlanTreeProps) => {
  const rowClassName = (target?: SelectionTarget) =>
    `tree-row${target && selectedTargets.some((selectedTarget) => isSelectionTarget(selectedTarget, target)) ? " is-selected" : ""}${target && activeTarget && isSelectionTarget(activeTarget, target) ? " is-active" : ""}`;
  const select = (target: SelectionTarget, toggle = false) => onSelect(target, toggle);
  const edit = (target: SelectionTarget) => {
    select(target);
    onEdit(target);
  };
  const contextMenu = (event: MouseEvent, target: SelectionTarget) => {
    if (onContextMenu(target, event.clientX, event.clientY, true)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  // Only the arrow of a building or level opens and closes it; clicking it again deselects it
  const selectParent = (event: MouseEvent, target: SelectionTarget, deselect = true) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX - bounds.left <= ARROW_WIDTH) return;
    event.preventDefault();
    if (deselect && activeTarget && isSelectionTarget(activeTarget, target)) onDeselect();
    else select(target);
  };

  // Not all browsers send a context menu event for a long press, so one is sent here. Any sent by the browser as well
  // opens the same menu.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current!;
    const press = new PressTracker();
    let longPressed = false;
    const down = (event: PointerEvent) => {
      longPressed = false;
      if (event.pointerType !== "touch") return;
      const { target, clientX, clientY } = event;
      press.down(event, () => {
        const menu = new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY });
        longPressed = !target?.dispatchEvent(menu);
        return longPressed;
      });
    };
    const move = (event: PointerEvent) => press.move(event);
    const up = (event: PointerEvent) => void press.up(event);
    const cancel = () => press.cancel();
    const click = (event: Event) => {
      if (!longPressed) return;
      longPressed = false;
      event.preventDefault();
      event.stopPropagation();
    };
    nav.addEventListener("pointerdown", down);
    nav.addEventListener("pointermove", move);
    nav.addEventListener("pointerup", up);
    nav.addEventListener("pointercancel", cancel);
    nav.addEventListener("click", click, true);
    return () => {
      press.cancel();
      nav.removeEventListener("pointerdown", down);
      nav.removeEventListener("pointermove", move);
      nav.removeEventListener("pointerup", up);
      nav.removeEventListener("pointercancel", cancel);
      nav.removeEventListener("click", click, true);
    };
  }, []);

  const measurementGroup = (
    title: string,
    measurements: readonly PlanMeasurement[],
    names: ReadonlyMap<object, string>,
  ) =>
    measurements.length > 0 && (
      <details className="tree-group tree-category">
        <summary className="tree-row">
          <span>{title}</span>
          <span className="tree-count">{measurements.length}</span>
        </summary>
        {measurements.map((measurement) => (
          <div
            className={`${rowClassName({ kind: "measurement", item: measurement })} tree-room`}
            key={measurement.id}
            onClick={() => select({ kind: "measurement", item: measurement })}
            onDoubleClick={() => edit({ kind: "measurement", item: measurement })}
            onContextMenu={(event) => contextMenu(event, { kind: "measurement", item: measurement })}
          >
            <span>{`${measurement.distance} mm, ${names.get(measurement)}`}</span>
          </div>
        ))}
      </details>
    );

  const fences = fenceNames(plan.fences);
  return (
    <nav ref={navRef}>
      <details className="tree-group tree-category">
        <summary className="tree-row">
          <span>Fences</span>
          <span className="tree-count">{plan.fences.length}</span>
        </summary>
        {plan.fences.map((fence) => (
          <div
            className={`${rowClassName({ kind: "fence", item: fence })} tree-item`}
            key={fence.id}
            onClick={() => select({ kind: "fence", item: fence })}
            onDoubleClick={() => edit({ kind: "fence", item: fence })}
            onContextMenu={(event) => contextMenu(event, { kind: "fence", item: fence })}
          >
            <span>{fences.get(fence)}</span>
          </div>
        ))}
      </details>
      {plan.buildings.map((building) => (
        <details className="tree-group tree-building" key={building.id} open>
          <summary
            className={`${rowClassName({ kind: "building", item: building })} tree-parent${activeLevel?.building === building ? " is-building-active" : ""}`}
            onClick={(event) => selectParent(event, { kind: "building", item: building })}
            onDoubleClick={() => edit({ kind: "building", item: building })}
            onContextMenu={(event) => contextMenu(event, { kind: "building", item: building })}
          >
            <span>{building.name}</span>
          </summary>
          {building.levels.map((level) => {
            const names = levelItemNames(level);
            return (
              <details className="tree-group tree-level" key={level.id} open>
                <summary
                  className={`${rowClassName({ kind: "level", item: level })}${level === activeLevel ? " is-level-active" : ""}`}
                  // One selected earlier that isn't the active level now is made active again, rather than deselected
                  onClick={(event) => selectParent(event, { kind: "level", item: level }, level === activeLevel)}
                  onDoubleClick={() => edit({ kind: "level", item: level })}
                  onContextMenu={(event) => contextMenu(event, { kind: "level", item: level })}
                >
                  <span>{level.name}</span>
                </summary>
                <details className="tree-group tree-category">
                  <summary className="tree-row">
                    <span>Walls</span>
                    <span className="tree-count">{level.walls.length}</span>
                  </summary>
                  {level.walls.map((wall) => (
                    <details className="tree-group tree-wall" key={wall.id}>
                      <summary
                        className={rowClassName({ kind: "wall", item: wall })}
                        onClick={() => select({ kind: "wall", item: wall })}
                        onDoubleClick={() => edit({ kind: "wall", item: wall })}
                        onContextMenu={(event) => contextMenu(event, { kind: "wall", item: wall })}
                      >
                        <span>{names.get(wall)}</span>
                      </summary>
                      {wall.openings.map((opening) => (
                        <details className="tree-group tree-opening" key={opening.id}>
                          <summary
                            className={rowClassName({ kind: "opening", item: opening })}
                            onClick={(event) =>
                              select({ kind: "opening", item: opening }, event.ctrlKey || event.metaKey)
                            }
                            onDoubleClick={() => edit({ kind: "opening", item: opening })}
                            onContextMenu={(event) => contextMenu(event, { kind: "opening", item: opening })}
                          >
                            <span>{names.get(opening)}</span>
                          </summary>
                          {opening.contents.map((content) => {
                            const target = selectionTargetForOpeningItem(content, opening);
                            return (
                              <div
                                className={`${rowClassName(target)} tree-item`}
                                key={content.id}
                                onClick={() => select(target)}
                                onDoubleClick={() => edit(target)}
                                onContextMenu={(event) => contextMenu(event, target)}
                              >
                                <span>{selectionTargetNames[target.kind]}</span>
                              </div>
                            );
                          })}
                        </details>
                      ))}
                    </details>
                  ))}
                </details>
                <details className="tree-group tree-category">
                  <summary className="tree-row">
                    <span>Rooms</span>
                    <span className="tree-count">{level.rooms.length}</span>
                  </summary>
                  {level.rooms.map((room) => (
                    <div
                      className={`${rowClassName({ kind: "room", item: room })} tree-room`}
                      key={room.id}
                      onClick={(event) => select({ kind: "room", item: room }, event.ctrlKey || event.metaKey)}
                      onDoubleClick={() => edit({ kind: "room", item: room })}
                      onContextMenu={(event) => contextMenu(event, { kind: "room", item: room })}
                    >
                      <span>{room.name}</span>
                    </div>
                  ))}
                </details>
                {lightsOf(level).length > 0 && (
                  <details className="tree-group tree-category">
                    <summary className="tree-row">
                      <span>Lights</span>
                      <span className="tree-count">{lightsOf(level).length}</span>
                    </summary>
                    {lightsOf(level).map((light) => (
                      <div
                        className={`${rowClassName({ kind: "light", item: light })} tree-room`}
                        key={light.id}
                        onClick={() => select({ kind: "light", item: light })}
                        onDoubleClick={() => edit({ kind: "light", item: light })}
                        onContextMenu={(event) => contextMenu(event, { kind: "light", item: light })}
                      >
                        <span>{names.get(light)}</span>
                      </div>
                    ))}
                  </details>
                )}
                {measurementGroup("Measurements", [...level.measurements, ...level.openingMeasurements], names)}
                {building.roofs.some((roof) => roof.level === level) && (
                  <details className="tree-group tree-category">
                    <summary className="tree-row">
                      <span>Roofs</span>
                      <span className="tree-count">{building.roofs.filter((roof) => roof.level === level).length}</span>
                    </summary>
                    {building.roofs
                      .filter((roof) => roof.level === level)
                      .map((roof) => (
                        <div
                          className={`${rowClassName({ kind: "roof", item: roof })} tree-room`}
                          key={roof.id}
                          onClick={() => select({ kind: "roof", item: roof })}
                          onDoubleClick={() => edit({ kind: "roof", item: roof })}
                          onContextMenu={(event) => contextMenu(event, { kind: "roof", item: roof })}
                        >
                          <span>{roof.name}</span>
                        </div>
                      ))}
                  </details>
                )}
              </details>
            );
          })}
          {measurementGroup(
            "Measurements between levels",
            building.measurementsBetweenLevels,
            measurementNames(building.measurementsBetweenLevels),
          )}
        </details>
      ))}
    </nav>
  );
};
