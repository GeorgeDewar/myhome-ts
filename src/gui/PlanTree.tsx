import { useEffect, useRef, type MouseEvent } from "react";
import type { Level } from "../model/Level";
import type { Plan } from "../model/Plan";
import {
  selectionTargetForOpeningItem,
  selectionTargetNames,
  isSelectionTarget,
  type SelectionTarget,
} from "./selection";
import { PressTracker } from "./touchGestures";
import "./PlanTree.css";

// The row's left padding and its arrow, in pixels
const BUILDING_ARROW_WIDTH = 30;

type PlanTreeProps = {
  plan: Plan;
  activeLevel?: Level;
  selectedTargets: SelectionTarget[];
  activeTarget?: SelectionTarget;
  onLevelSelect: (level: Level) => void;
  onSelect: (target: SelectionTarget, toggle?: boolean) => void;
  onEdit: (target: SelectionTarget) => void;
  onDeselect: () => void;
  onLevelContextMenu: (level: Level, x: number, y: number) => void;
  onContextMenu: (target: SelectionTarget, x: number, y: number, select: boolean) => boolean;
};

export const PlanTree = ({
  plan,
  activeLevel,
  selectedTargets = [],
  activeTarget,
  onLevelSelect,
  onSelect,
  onEdit,
  onContextMenu,
  onDeselect,
  onLevelContextMenu,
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
            <span>{fence.id}</span>
          </div>
        ))}
      </details>
      {plan.buildings.map((building, buildingIndex) => (
        <details className="tree-group tree-building" key={buildingIndex} open>
          <summary
            className={`${rowClassName({ kind: "building", item: building })} tree-parent${activeLevel?.building === building ? " is-building-active" : ""}`}
            onClick={(event) => {
              // Only the arrow opens and closes the building; clicking it again deselects it
              const bounds = event.currentTarget.getBoundingClientRect();
              if (event.clientX - bounds.left <= BUILDING_ARROW_WIDTH) return;
              event.preventDefault();
              if (activeTarget?.kind === "building" && activeTarget.item === building) onDeselect();
              else select({ kind: "building", item: building });
            }}
            onDoubleClick={() => edit({ kind: "building", item: building })}
            onContextMenu={(event) => contextMenu(event, { kind: "building", item: building })}
          >
            <span>{building.name}</span>
          </summary>
          {building.levels.map((level) => (
            <details className="tree-group tree-level" key={level.number} open>
              <summary
                className={`tree-row ${level === activeLevel ? "is-level-active" : ""}`}
                onClick={() => onLevelSelect(level)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onLevelContextMenu(level, event.clientX, event.clientY);
                }}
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
                      <span>{wall.id}</span>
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
                          <span>{opening.id}</span>
                        </summary>
                        {opening.contents.map((content, index) => {
                          const target = selectionTargetForOpeningItem(content, opening);
                          return (
                            <div
                              className={`${rowClassName(target)} tree-item`}
                              key={`${opening.id}-${index}`}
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
                {level.rooms.map((room, index) => (
                  <div
                    className={`${rowClassName({ kind: "room", item: room })} tree-room`}
                    key={`${room.name}-${index}`}
                    onClick={(event) => select({ kind: "room", item: room }, event.ctrlKey || event.metaKey)}
                    onDoubleClick={() => edit({ kind: "room", item: room })}
                    onContextMenu={(event) => contextMenu(event, { kind: "room", item: room })}
                  >
                    <span>{room.name}</span>
                  </div>
                ))}
              </details>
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
          ))}
        </details>
      ))}
    </nav>
  );
};
