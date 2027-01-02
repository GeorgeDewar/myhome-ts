import * as Menubar from "@radix-ui/react-menubar";
import {
  ArrowUpFromLine,
  BrickWall,
  Check,
  DoorOpen,
  Download,
  FilePlus2,
  FolderInput,
  FolderOpen,
  Focus,
  House,
  Layers,
  Menu as MenuGlyph,
  PanelLeft,
  Merge,
  Minus,
  Palette,
  Pencil,
  Redo2,
  Ruler,
  RotateCcw,
  SlidersHorizontal,
  SquareDashedMousePointer,
  SwatchBook,
  Tent,
  Lightbulb,
  Trash2,
  Undo2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { PlanTool } from "../graphics2d/PlanView2D";
import { gridSpacings, type GridSpacing } from "../graphics2d/planView2DHelpers";
import type { IntegrityChecks } from "./layerVisibility";
import type { Building } from "../model/Building";
import type { Level } from "../model/Level";
import { panelIds, panelTitles, defaultPanelLayout, type PanelId, type PanelLayout } from "./panelLayout";
import "./MenuBar.css";

export type MenuBarProps = {
  onNew: () => void;
  onOpen: () => void;
  /** Keeps the plan that's open somewhere else; left out when there is nowhere else. */
  onKeepElsewhere?: () => void;
  onDownload: () => void;
  /** What Undo would undo, such as "Move wall12". */
  undoLabel?: string;
  onUndo?: () => void;
  redoLabel?: string;
  onRedo?: () => void;
  onEditSelected?: () => void;
  onDeleteSelected?: () => void;
  onMergeRooms?: () => void;
  onMergeOpenings?: () => void;
  onManageColours: () => void;
  onManageMaterials: () => void;
  onPlanDefaults: () => void;
  tool?: PlanTool;
  disabledTools: Record<Exclude<PlanTool, "outline">, boolean>;
  onToolChange: (tool?: PlanTool) => void;
  layout: PanelLayout;
  onLayoutChange: (layout: PanelLayout) => void;
  lockedPanels: Partial<Record<PanelId, boolean>>;
  buildings: Building[];
  activeLevel?: Level;
  onLevelSelect: (level: Level) => void;
  onAddBuilding: () => void;
  /** Adds a level above the active building's top level; unavailable without an active building. */
  onAddLevel?: () => void;
  gridSpacing: GridSpacing;
  onGridSpacingChange: (spacing: GridSpacing) => void;
  integrityChecks: IntegrityChecks;
  onIntegrityChecksChange: (checks: IntegrityChecks) => void;
  /** Puts the view shown back to how it starts: the 2D plan fitted to the view, or the 3D camera above a corner. */
  /** Opens the report on how accurate measurements make the current level; left out when it can't. */
  onShowAccuracy?: () => void;
  onResetView: () => void;
  /** Opens or closes the window of schedules: tables of the plan's rooms, doors, windows and walls. */
  schedulesOpen: boolean;
  onSchedulesOpenChange: (open: boolean) => void;
  suggestionsShown: boolean;
  /** Shows or hides suggestions of what to add next; left out when nothing is left to suggest. */
  onSuggestionsShownChange?: (shown: boolean) => void;
  /** On a phone, the bar is compact: one menu, a button for the panels, a drop-down for the floor and a view switch. */
  phone?: {
    panelsOpen: boolean;
    onTogglePanels: () => void;
    views: { id: string; label: string }[];
    activeView: string;
    onViewChange: (id: string) => void;
  };
  /** Whether the plan is saved, at the end of the bar. */
  sync?: ReactNode;
};

const gridSpacingLabels: Record<GridSpacing, string> = { auto: "Auto", 1000: "1000 mm", 100: "100 mm" };
const gridSpacingHints: Partial<Record<GridSpacing, string>> = { auto: "100 mm when zoomed in" };

const Menu = ({ label, children }: { label: string; children: ReactNode }) => (
  <Menubar.Menu>
    <Menubar.Trigger className="menubar-trigger">{label}</Menubar.Trigger>
    <Menubar.Portal>
      <Menubar.Content className="menu-content" align="start" sideOffset={4}>
        {children}
      </Menubar.Content>
    </Menubar.Portal>
  </Menubar.Menu>
);

const MenuIcon = ({ icon: Icon }: { icon?: LucideIcon }) => (
  <span className="menu-item-icon">{Icon && <Icon size={15} aria-hidden="true" />}</span>
);

const Item = ({
  onSelect,
  shortcut,
  icon,
  children,
}: {
  onSelect?: () => void;
  shortcut?: string;
  icon?: LucideIcon;
  children: ReactNode;
}) => (
  <Menubar.Item className="menu-item" disabled={!onSelect} onSelect={onSelect}>
    <MenuIcon icon={icon} />
    {children}
    {shortcut && <span className="menu-item-hint">{shortcut}</span>}
  </Menubar.Item>
);

const CheckItem = ({
  checked,
  disabled,
  onCheckedChange,
  hint,
  icon,
  children,
}: {
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  hint?: string;
  icon?: LucideIcon;
  children: ReactNode;
}) => (
  <Menubar.CheckboxItem className="menu-item" checked={checked} disabled={disabled} onCheckedChange={onCheckedChange}>
    <span className="menu-item-indicator">
      <Menubar.ItemIndicator>
        <Check size={14} aria-hidden="true" />
      </Menubar.ItemIndicator>
    </span>
    {icon && <MenuIcon icon={icon} />}
    {children}
    {hint && <span className="menu-item-hint">{hint}</span>}
  </Menubar.CheckboxItem>
);

export const MenuBar = ({
  onNew,
  onOpen,
  onKeepElsewhere,
  onDownload,
  undoLabel,
  onUndo,
  redoLabel,
  onRedo,
  onEditSelected,
  onDeleteSelected,
  onMergeRooms,
  onMergeOpenings,
  onManageColours,
  onManageMaterials,
  onPlanDefaults,
  tool,
  disabledTools,
  onToolChange,
  layout,
  onLayoutChange,
  lockedPanels,
  buildings,
  activeLevel,
  onLevelSelect,
  onAddBuilding,
  onAddLevel,
  gridSpacing,
  onGridSpacingChange,
  integrityChecks,
  onIntegrityChecksChange,
  onResetView,
  onShowAccuracy,
  schedulesOpen,
  onSchedulesOpenChange,
  suggestionsShown,
  onSuggestionsShownChange,
  phone,
  sync,
}: MenuBarProps) => {
  const activeBuilding = activeLevel?.building;
  const levels = activeBuilding?.levels ?? [];
  const toolItem = (kind: Exclude<PlanTool, "outline">, label: string, hint: string, icon: LucideIcon) => (
    <CheckItem
      checked={tool === kind}
      disabled={disabledTools[kind]}
      hint={phone ? undefined : hint}
      icon={icon}
      onCheckedChange={(checked) => onToolChange(checked ? kind : undefined)}
    >
      {label}
    </CheckItem>
  );
  const fileItems = (
    <>
      <Item onSelect={onNew} icon={FilePlus2}>
        New…
      </Item>
      <Item onSelect={onOpen} icon={FolderOpen}>
        Open…
      </Item>
      <Item onSelect={onKeepElsewhere} icon={FolderInput}>
        Keep somewhere else…
      </Item>
      <Item onSelect={onDownload} icon={Download}>
        Download a copy…
      </Item>
    </>
  );
  const editItems = (
    <>
      <Item onSelect={onUndo} shortcut={phone ? undefined : "Ctrl+Z"} icon={Undo2}>
        {onUndo && undoLabel ? `Undo ${undoLabel}` : "Undo"}
      </Item>
      <Item onSelect={onRedo} shortcut={phone ? undefined : "Ctrl+Y"} icon={Redo2}>
        {onRedo && redoLabel ? `Redo ${redoLabel}` : "Redo"}
      </Item>
      <Menubar.Separator className="menu-separator" />
      <Item onSelect={onEditSelected} shortcut={phone ? undefined : "Enter"} icon={Pencil}>
        Edit selected…
      </Item>
      <Item onSelect={onDeleteSelected} shortcut={phone ? undefined : "Del"} icon={Trash2}>
        Delete selected
      </Item>
      <Item onSelect={onMergeRooms} icon={Merge}>
        Merge rooms
      </Item>
      <Item onSelect={onMergeOpenings} icon={Merge}>
        Merge openings
      </Item>
      <Menubar.Separator className="menu-separator" />
      <Item onSelect={onManageColours} icon={Palette}>
        Colours…
      </Item>
      <Item onSelect={onManageMaterials} icon={SwatchBook}>
        Materials…
      </Item>
      <Item onSelect={onPlanDefaults} icon={SlidersHorizontal}>
        Plan defaults…
      </Item>
    </>
  );
  const addItems = (
    <>
      {toolItem("wall", "Wall", "click start, end", BrickWall)}
      {toolItem("fence", "Fence", "click start, end", Minus)}
      {toolItem("opening", "Opening", "click on a wall", DoorOpen)}
      {toolItem("room", "Room", "click inside walls", SquareDashedMousePointer)}
      {toolItem("roof", "Roof", "click an outline of walls", Tent)}
      {toolItem("light", "Light", "click in a room or by a wall", Lightbulb)}
      {toolItem("measure", "Measurement", "drag across a room", Ruler)}
      <Menubar.Separator className="menu-separator" />
      <Item onSelect={onAddBuilding} icon={House}>
        Building…
      </Item>
      <Item onSelect={onAddLevel} icon={ArrowUpFromLine}>
        Level…
      </Item>
    </>
  );
  const resetViewItem = (
    <Item onSelect={onResetView} icon={Focus}>
      Reset view
    </Item>
  );
  const accuracyItem = (
    <Item onSelect={onShowAccuracy} icon={Ruler}>
      Measurement accuracy
    </Item>
  );
  const schedulesItem = (
    <CheckItem checked={schedulesOpen} onCheckedChange={onSchedulesOpenChange} hint="rooms, doors, windows, walls">
      Schedules
    </CheckItem>
  );
  const suggestionsItem = (
    <CheckItem
      checked={suggestionsShown}
      disabled={!onSuggestionsShownChange}
      onCheckedChange={(shown) => onSuggestionsShownChange?.(shown)}
      hint={onSuggestionsShownChange ? "what to add next" : "nothing left to add"}
    >
      Suggestions
    </CheckItem>
  );
  const gridItems = (
    <>
      <Menubar.Label className="menu-label">2D grid</Menubar.Label>
      <Menubar.RadioGroup
        value={String(gridSpacing)}
        onValueChange={(value) =>
          onGridSpacingChange(gridSpacings.find((spacing) => String(spacing) === value) ?? "auto")
        }
      >
        {gridSpacings.map((spacing) => (
          <Menubar.RadioItem key={spacing} className="menu-item" value={String(spacing)}>
            <span className="menu-item-indicator">
              <Menubar.ItemIndicator>
                <Check size={14} aria-hidden="true" />
              </Menubar.ItemIndicator>
            </span>
            {gridSpacingLabels[spacing]}
            {gridSpacingHints[spacing] && <span className="menu-item-hint">{gridSpacingHints[spacing]}</span>}
          </Menubar.RadioItem>
        ))}
      </Menubar.RadioGroup>
    </>
  );
  const checkItems = (
    <>
      <Menubar.Label className="menu-label">Plan integrity checks</Menubar.Label>
      <CheckItem
        checked={integrityChecks.unsupportedJoists}
        hint="shown red"
        onCheckedChange={(unsupportedJoists) => onIntegrityChecksChange({ ...integrityChecks, unsupportedJoists })}
      >
        Unsupported joists
      </CheckItem>
    </>
  );
  const allLevels = buildings.flatMap((building) => building.levels);
  if (phone) {
    const section = (label: string, items: ReactNode) => (
      <>
        <Menubar.Label className="menu-label">{label}</Menubar.Label>
        {items}
      </>
    );
    return (
      <header className="menubar-bar" aria-label="Plan menu">
        <Menubar.Root className="menubar">
          <Menubar.Menu>
            <Menubar.Trigger className="menubar-trigger menubar-icon" aria-label="Menu">
              <MenuGlyph size={22} aria-hidden="true" />
            </Menubar.Trigger>
            <Menubar.Portal>
              <Menubar.Content className="menu-content menu-content-phone" align="start" sideOffset={4}>
                {section("File", fileItems)}
                <Menubar.Separator className="menu-separator" />
                {section("Edit", editItems)}
                <Menubar.Separator className="menu-separator" />
                {section("Add", addItems)}
                <Menubar.Separator className="menu-separator" />
                {section(
                  "View",
                  <>
                    {resetViewItem}
                    {accuracyItem}
                    {schedulesItem}
                    {suggestionsItem}
                  </>,
                )}
                {gridItems}
                {checkItems}
              </Menubar.Content>
            </Menubar.Portal>
          </Menubar.Menu>
        </Menubar.Root>
        <button
          type="button"
          className="menubar-trigger menubar-icon"
          aria-label="Panels"
          aria-expanded={phone.panelsOpen}
          onClick={phone.onTogglePanels}
        >
          <PanelLeft size={22} aria-hidden="true" />
        </button>
        <select
          className="building-switcher"
          aria-label="Floor"
          value={allLevels.findIndex((level) => level === activeLevel)}
          onChange={(event) => {
            const level = allLevels[Number(event.target.value)];
            if (level) onLevelSelect(level);
          }}
        >
          {allLevels.length === 0 && <option value={-1}>No levels</option>}
          {allLevels.map((level, index) => (
            <option key={index} value={index}>
              {buildings.length > 1 ? `${level.building?.name} › ${level.name}` : level.name}
            </option>
          ))}
        </select>
        <div className="level-switcher" role="group" aria-label="View">
          <div className="level-switcher-buttons">
            {phone.views.map((view) => (
              <button
                key={view.id}
                type="button"
                aria-pressed={view.id === phone.activeView}
                onClick={() => phone.onViewChange(view.id)}
              >
                {view.label}
              </button>
            ))}
          </div>
        </div>
        {sync}
      </header>
    );
  }
  return (
    <header className="menubar-bar" aria-label="Plan menu">
      <div className="menubar-brand">
        <Layers aria-hidden="true" size={18} strokeWidth={2.4} />
        <span>MyHome</span>
      </div>
      <Menubar.Root className="menubar">
        <Menu label="File">{fileItems}</Menu>
        <Menu label="Edit">{editItems}</Menu>
        <Menu label="Add">{addItems}</Menu>
        <Menu label="View">
          <Menubar.Label className="menu-label">Plan view</Menubar.Label>
          {resetViewItem}
          {accuracyItem}
          {schedulesItem}
          {suggestionsItem}
          <Menubar.Separator className="menu-separator" />
          <Menubar.Label className="menu-label">Side panels</Menubar.Label>
          {panelIds.map((id) => (
            <CheckItem
              key={id}
              checked={layout[id].open || !!lockedPanels[id]}
              disabled={lockedPanels[id]}
              hint={layout[id].open && layout[id].collapsed ? "minimised" : undefined}
              onCheckedChange={(open) => onLayoutChange({ ...layout, [id]: { ...layout[id], open } })}
            >
              {panelTitles[id]}
            </CheckItem>
          ))}
          <Menubar.Separator className="menu-separator" />
          {gridItems}
          <Menubar.Separator className="menu-separator" />
          {checkItems}
          <Menubar.Separator className="menu-separator" />
          <Item onSelect={() => onLayoutChange(defaultPanelLayout())} icon={RotateCcw}>
            Reset panel layout
          </Item>
        </Menu>
      </Menubar.Root>
      <div className="menubar-divider" />
      <div className="level-switcher" role="group" aria-label="Active level">
        {buildings.length > 0 && (
          <>
            <span className="level-switcher-label">Building</span>
            <select
              className="building-switcher"
              aria-label="Building"
              value={activeBuilding ? buildings.indexOf(activeBuilding) : ""}
              onChange={(event) => {
                const level = buildings[Number(event.target.value)]?.levelNumbered(activeLevel?.number ?? 0);
                if (level) onLevelSelect(level);
              }}
            >
              {buildings.map((building, index) => (
                <option key={index} value={index}>
                  {building.name}
                </option>
              ))}
            </select>
          </>
        )}
        <span className="level-switcher-label">Floor</span>
        <div className="level-switcher-buttons">
          {levels.map((level, index) => (
            <button key={index} type="button" aria-pressed={level === activeLevel} onClick={() => onLevelSelect(level)}>
              {level.name}
            </button>
          ))}
          {levels.length === 0 && <span className="level-switcher-label">No levels</span>}
        </div>
      </div>
      {sync && <div className="menubar-end">{sync}</div>}
    </header>
  );
};
