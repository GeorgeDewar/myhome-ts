import * as Menubar from "@radix-ui/react-menubar";
import { ArrowDown, ArrowUp, ChevronDown, ClipboardCopy, FileSpreadsheet, FileText } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { Building } from "../model/Building";
import type { Level } from "../model/Level";
import { Opening } from "../model/Opening";
import type { Plan } from "../model/Plan";
import { Room } from "../model/Room";
import { Wall } from "../model/Wall";
import { schedules } from "../model/schedules";
import type { PlacedItem } from "../model/schedules/glazing";
import {
  cellText,
  columnHeading,
  isNumeric,
  scheduleTable,
  sortedRows,
  type ScheduleId,
  type ScheduleRow,
  type ScheduleTable,
} from "../model/schedules/schedule";
import type { ScheduleView } from "./scheduleView";
import { isSelectionTarget, selectionTargetForOpeningItem, type SelectionTarget } from "./selection";
import { usePhoneLayout } from "./usePhoneLayout";
import { WindowHeader } from "./WindowFrame";
import "./ScheduleWindow.css";

const MARGIN = 12;
/** How much of the title bar stays on the screen when the window is dragged, in pixels. */
const REACHABLE = 80;

const isPlaced = (row: ScheduleRow): row is ScheduleRow & PlacedItem => "inFrame" in row;

/** What a row selects: its item, or for one in a glazed wall's frame, the wall. */
const rowTarget = (row: ScheduleRow): SelectionTarget | undefined => {
  if (row.item instanceof Room) return { kind: "room", item: row.item };
  if (row.item instanceof Wall) return { kind: "wall", item: row.item };
  if (!isPlaced(row)) return undefined;
  return row.inFrame ? { kind: "wall", item: row.wall } : selectionTargetForOpeningItem(row.item, row.opening);
};

/** Whether something selected in the plan is what a row is about, or the opening it is in. */
const isRowSelected = (row: ScheduleRow, selected: readonly SelectionTarget[]) => {
  const target = rowTarget(row);
  return selected.some(
    (candidate) =>
      (target && isSelectionTarget(candidate, target)) ||
      (candidate.item instanceof Opening && isPlaced(row) && candidate.item === row.opening),
  );
};

const localDate = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
};

// Characters that file names can't have on some systems
const fileName = (text: string) => text.replace(/[\\/:*?"<>|]/g, "-");

export const ScheduleWindow = ({
  plan,
  planName,
  version,
  view,
  onViewChange,
  selectedTargets,
  activeTarget,
  onSelect,
  onDeselect,
  onEdit,
  onContextMenu,
  onClose,
  onSheetTop,
}: {
  plan: Plan;
  planName: string;
  /** Changes with every edit, as the plan's objects change in place. */
  version: number;
  view: ScheduleView;
  onViewChange: (view: ScheduleView) => void;
  selectedTargets: SelectionTarget[];
  activeTarget?: SelectionTarget;
  onSelect: (target: SelectionTarget, toggle?: boolean) => void;
  onDeselect: () => void;
  onEdit: (target: SelectionTarget) => void;
  onContextMenu: (target: SelectionTarget, x: number, y: number, select: boolean) => boolean;
  onClose: () => void;
  /** On a phone, where the sheet it is shown as starts down the screen, in pixels, so that the plan can keep clear. */
  onSheetTop?: (top: number | undefined) => void;
}) => {
  const phone = usePhoneLayout();
  const schedule = schedules.find(({ id }) => id === view.schedule) ?? schedules[0];
  const sort = view.sorts[schedule.id];
  const building: Building | undefined = plan.buildings.find(({ id }) => id === view.building);
  const level: Level | undefined = plan.buildings.flatMap(({ levels }) => levels).find(({ id }) => id === view.level);
  const isShown = (row: ScheduleRow) => (level ? row.level === level : !building || row.building === building);

  const whole = useMemo(
    () => scheduleTable(schedule, plan),
    // The version changes with every edit, as the plan's objects change in place
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [schedule, plan, version],
  );
  const table: ScheduleTable = { ...whole, rows: sortedRows(whole, sort).filter(isShown) };
  const { columns, rows } = table;

  // The row clicked, to tell it from others in the same glazed wall's frame, which are selected with it
  const [clicked, setClicked] = useState<object>();
  const selectedRows = rows.filter((row) => isRowSelected(row, selectedTargets));
  const activeRow =
    selectedRows.find((row) => row.item === clicked) ??
    selectedRows.find((row) => row.item === activeTarget?.item) ??
    selectedRows[0];

  const windowRef = useRef<HTMLElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const activeItem = activeRow?.item;
  useEffect(() => {
    if (activeItem) tableRef.current?.querySelector("tr.is-active")?.scrollIntoView?.({ block: "nearest" });
  }, [activeItem, schedule]);

  // Opens along the bottom of the view, unless it has been put somewhere. Its size is the browser's to change after that.
  const [box, setBox] = useState(view.box);
  useLayoutEffect(() => {
    if (phone || box) return;
    const area = document.querySelector(".view-panel[data-state=active]")?.getBoundingClientRect() ?? {
      left: 0,
      top: 0,
      right: window.innerWidth,
      bottom: window.innerHeight,
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const width = Math.min(1160, area.width - 2 * MARGIN);
    const height = Math.min(340, area.height - 2 * MARGIN);
    setBox({ x: area.left + MARGIN, y: area.bottom - MARGIN - height, width, height });
  }, [phone, box]);

  useEffect(() => {
    const sheet = windowRef.current;
    if (!phone || !sheet || !onSheetTop) return;
    const observer = new ResizeObserver(() => onSheetTop(sheet.getBoundingClientRect().top));
    observer.observe(sheet);
    return () => {
      observer.disconnect();
      onSheetTop(undefined);
    };
  }, [phone, onSheetTop]);

  const stopDragRef = useRef<() => void>(undefined);
  useEffect(() => () => stopDragRef.current?.(), []);
  const startDrag = (event: MouseEvent) => {
    const bounds = windowRef.current!.getBoundingClientRect();
    const grip = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    const drag = (move: globalThis.MouseEvent) => {
      const x = Math.min(window.innerWidth - REACHABLE, Math.max(REACHABLE - bounds.width, move.clientX - grip.x));
      const y = Math.min(window.innerHeight - 40, Math.max(0, move.clientY - grip.y));
      setBox({ x, y, width: bounds.width, height: bounds.height });
    };
    const stop = () => {
      window.removeEventListener("mousemove", drag);
      window.removeEventListener("mouseup", stop);
      stopDragRef.current = undefined;
    };
    stopDragRef.current?.();
    window.addEventListener("mousemove", drag);
    window.addEventListener("mouseup", stop);
    stopDragRef.current = stop;
  };

  const close = () => {
    const bounds = windowRef.current?.getBoundingClientRect();
    if (!phone && bounds)
      onViewChange({ ...view, box: { x: bounds.left, y: bounds.top, width: bounds.width, height: bounds.height } });
    onClose();
  };

  const select = (row: ScheduleRow, toggle = false) => {
    const target = rowTarget(row);
    if (!target) return;
    setClicked(row.item);
    onSelect(target, toggle && target.kind === "room");
  };
  const edit = (row: ScheduleRow) => {
    const target = rowTarget(row);
    if (!target) return;
    select(row);
    onEdit(target);
  };
  const click = (event: MouseEvent, row: ScheduleRow) => {
    // The second click of a double click edits it
    if (event.detail > 1) return;
    const toggle = event.ctrlKey || event.metaKey;
    if (!toggle && row === activeRow) onDeselect();
    else select(row, toggle);
  };

  const keyDown = (event: KeyboardEvent) => {
    const target = event.target as Element;
    const inTable = !!tableRef.current?.contains(target) && !target.closest("button");
    // For this window only, not also for what is selected in the plan or the tool in use. The Export menu's keys come
    // here too, though it is drawn outside the window.
    if (event.key === "Escape") {
      event.stopPropagation();
      if (windowRef.current?.contains(target)) close();
    } else if (event.key === "Enter") {
      event.stopPropagation();
      if (inTable && activeRow) edit(activeRow);
    } else if (inTable && (event.key === "ArrowDown" || event.key === "ArrowUp") && rows.length > 0) {
      event.preventDefault();
      const at = activeRow ? rows.indexOf(activeRow) : -1;
      const next = event.key === "ArrowDown" ? at + 1 : at < 0 ? rows.length - 1 : at - 1;
      select(rows[Math.max(0, Math.min(rows.length - 1, next))]);
    }
  };

  const sortBy = (column: string) => {
    // Up, then down, then back to the plan's order
    const next =
      sort?.column !== column
        ? { column, descending: false }
        : sort.descending
          ? undefined
          : { column, descending: true };
    onViewChange({ ...view, sorts: { ...view.sorts, [schedule.id]: next } });
  };

  const place = level
    ? plan.buildings.length > 1
      ? `${level.building?.name}, ${level.name}`
      : level.name
    : (building?.name ?? "All levels");

  const save = async (kind: "csv" | "xlsx", tables: readonly ScheduleTable[]) => {
    try {
      const { downloadFile } = await import("../storage/file/downloadFile");
      const what = tables.length === 1 ? `${tables[0].schedule.one} schedule` : "schedules";
      const name = fileName(`${planName} ${what} ${localDate()}.${kind}`);
      if (kind === "csv") {
        const { scheduleCsv } = await import("../export/csv");
        downloadFile(new TextEncoder().encode(scheduleCsv(tables[0])), name, "text/csv");
        return;
      }
      const { schedulesWorkbook, XLSX_FILE_TYPE } = await import("../export/xlsx");
      const notes = new Set(tables.flatMap(({ schedule: { note } }) => note ?? []));
      const about = [
        ["Plan", planName],
        ["Exported", localDate()],
        ["Showing", place],
        ...[...notes].map((note) => ["Note", note] as const),
      ] as const;
      downloadFile(schedulesWorkbook(tables, about), name, XLSX_FILE_TYPE);
    } catch (error) {
      console.error("Failed to export the schedule", error);
      window.alert(`Could not export the schedule: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const saveAll = () =>
    save(
      "xlsx",
      schedules.map((each) => {
        const all = scheduleTable(each, plan);
        return { ...all, rows: sortedRows(all, view.sorts[each.id]).filter(isShown) };
      }),
    );
  const copy = async () => {
    try {
      const { scheduleText } = await import("../export/csv");
      await navigator.clipboard.writeText(scheduleText(table));
    } catch (error) {
      console.error("Failed to copy the schedule", error);
      window.alert("Could not copy the schedule, as the browser didn't allow it. Export it as CSV instead.");
    }
  };

  const count = `${rows.length} ${rows.length === 1 ? schedule.one : schedule.many}`;
  return (
    <section
      ref={windowRef}
      className="schedule-window"
      style={!phone && box ? { left: box.x, top: box.y, width: box.width, height: box.height } : undefined}
      aria-label={`${schedule.name}, schedule`}
      onKeyDown={keyDown}
    >
      <WindowHeader
        title={schedule.name}
        context={`Schedule · ${place}`}
        closeLabel="Close schedules"
        onClose={close}
        onDragStart={phone ? undefined : startDrag}
      />
      <div className="schedule-toolbar">
        <select
          aria-label="Schedule"
          value={schedule.id}
          onChange={(event) => onViewChange({ ...view, schedule: event.target.value as ScheduleId })}
        >
          {schedules.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Show"
          value={level ? `level:${level.id}` : building ? `building:${building.id}` : ""}
          onChange={(event) => {
            const [kind, id] = event.target.value.split(":");
            onViewChange({
              ...view,
              building: kind === "building" ? id : undefined,
              level: kind === "level" ? id : undefined,
            });
          }}
        >
          <option value="">All levels</option>
          {plan.buildings.flatMap((each) => [
            ...(plan.buildings.length > 1
              ? [
                  <option key={`building:${each.id}`} value={`building:${each.id}`}>
                    {each.name}
                  </option>,
                ]
              : []),
            ...each.levels.map((candidate) => (
              <option key={`level:${candidate.id}`} value={`level:${candidate.id}`}>
                {plan.buildings.length > 1 ? `${each.name} › ${candidate.name}` : candidate.name}
              </option>
            )),
          ])}
        </select>
        <Menubar.Root className="schedule-export">
          <Menubar.Menu>
            <Menubar.Trigger className="button schedule-export-button">
              Export
              <ChevronDown size={14} aria-hidden="true" />
            </Menubar.Trigger>
            <Menubar.Portal>
              <Menubar.Content className="menu-content" align="end" sideOffset={4}>
                <Menubar.Item className="menu-item" onSelect={() => void save("xlsx", [table])}>
                  <FileSpreadsheet size={15} aria-hidden="true" />
                  Excel workbook
                  <span className="menu-item-hint">.xlsx</span>
                </Menubar.Item>
                <Menubar.Item className="menu-item" onSelect={() => void saveAll()}>
                  <FileSpreadsheet size={15} aria-hidden="true" />
                  Excel workbook, all schedules
                  <span className="menu-item-hint">.xlsx</span>
                </Menubar.Item>
                <Menubar.Item className="menu-item" onSelect={() => void save("csv", [table])}>
                  <FileText size={15} aria-hidden="true" />
                  CSV file
                  <span className="menu-item-hint">.csv</span>
                </Menubar.Item>
                <Menubar.Separator className="menu-separator" />
                <Menubar.Item className="menu-item" onSelect={() => void copy()}>
                  <ClipboardCopy size={15} aria-hidden="true" />
                  Copy the table
                </Menubar.Item>
              </Menubar.Content>
            </Menubar.Portal>
          </Menubar.Menu>
        </Menubar.Root>
      </div>
      <div className="schedule-scroll">
        <table ref={tableRef} className="schedule-table">
          <thead>
            <tr>
              {columns.map((column) => {
                const sorted = sort?.column === column.id ? sort : undefined;
                const Arrow = sorted?.descending ? ArrowDown : ArrowUp;
                return (
                  <th
                    key={column.id}
                    className={isNumeric(column) ? "is-number" : undefined}
                    aria-sort={sorted ? (sorted.descending ? "descending" : "ascending") : undefined}
                  >
                    <button type="button" title={column.description} onClick={() => sortBy(column.id)}>
                      {columnHeading(column)}
                      {sorted && <Arrow size={12} aria-hidden="true" />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr
                key={row.item.id}
                className={`${selectedRows.includes(row) ? "is-selected" : ""}${row === activeRow ? " is-active" : ""}`}
                aria-selected={selectedRows.includes(row)}
                // One row takes the Tab key, and the arrow keys move from it
                tabIndex={row === activeRow || (!activeRow && index === 0) ? 0 : -1}
                onClick={(event) => click(event, row)}
                onDoubleClick={() => edit(row)}
                onContextMenu={(event) => {
                  const target = rowTarget(row);
                  setClicked(row.item);
                  if (target && onContextMenu(target, event.clientX, event.clientY, true)) event.preventDefault();
                }}
              >
                {columns.map((column) => {
                  const value = column.value(row);
                  return (
                    <td
                      key={column.id}
                      className={`${isNumeric(column) ? "is-number" : ""}${value !== undefined && column.inherited?.(row) ? " is-inherited" : ""}`}
                      title={value !== undefined && column.inherited?.(row) ? "From the defaults" : undefined}
                    >
                      {cellText(column, value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                {columns.map((column, index) => (
                  <td key={column.id} className={isNumeric(column) ? "is-number" : undefined}>
                    {index === 0 ? count : column.total?.(rows)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
        {rows.length === 0 && (
          <p className="schedule-empty">
            {whole.rows.length === 0 ? `The plan has no ${schedule.many} yet.` : `No ${schedule.many} here.`}
          </p>
        )}
      </div>
      {/* Always there, as the corner that resizes the window would otherwise be over the table's scroll bars */}
      <p className="schedule-note">{schedule.note}</p>
    </section>
  );
};
