import * as Menubar from "@radix-ui/react-menubar";
import {
  BrickWall,
  Check,
  DoorOpen,
  Download,
  House,
  Layers,
  Merge,
  Minus,
  Palette,
  Pencil,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { PlanTool } from "../graphics2d/PlanView2D";
import { gridSpacings, type GridSpacing } from "../graphics2d/planView2DHelpers";
import type { Building } from "../model/Building";
import type { Level } from "../model/Level";
import { panelIds, panelTitles, defaultPanelLayout, type PanelId, type PanelLayout } from "./panelLayout";
import "./MenuBar.css";

export type MenuBarProps = {
  onDownload: () => void;
  onEditSelected?: () => void;
  onDeleteSelected?: () => void;
  onMergeRooms?: () => void;
  onMergeOpenings?: () => void;
  onManageColours: () => void;
  onPlanDefaults: () => void;
  tool?: PlanTool;
  disabledTools: Record<PlanTool, boolean>;
  onToolChange: (tool?: PlanTool) => void;
  layout: PanelLayout;
  onLayoutChange: (layout: PanelLayout) => void;
  lockedPanels: Partial<Record<PanelId, boolean>>;
  buildings: Building[];
  activeLevel?: Level;
  onLevelSelect: (level: Level) => void;
  onAddBuilding: () => void;
  gridSpacing: GridSpacing;
  onGridSpacingChange: (spacing: GridSpacing) => void;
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
  onDownload,
  onEditSelected,
  onDeleteSelected,
  onMergeRooms,
  onMergeOpenings,
  onManageColours,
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
  gridSpacing,
  onGridSpacingChange,
}: MenuBarProps) => {
  const activeBuilding = activeLevel?.building;
  const levels = activeBuilding?.levels ?? [];
  const toolItem = (kind: PlanTool, label: string, hint: string, icon: LucideIcon) => (
    <CheckItem
      checked={tool === kind}
      disabled={disabledTools[kind]}
      hint={hint}
      icon={icon}
      onCheckedChange={(checked) => onToolChange(checked ? kind : undefined)}
    >
      {label}
    </CheckItem>
  );
  return (
    <header className="menubar-bar" aria-label="Plan menu">
      <div className="menubar-brand">
        <Layers aria-hidden="true" size={18} strokeWidth={2.4} />
        <span>OpenHome</span>
      </div>
      <Menubar.Root className="menubar">
        <Menu label="File">
          <Item onSelect={onDownload} icon={Download}>
            Download JSON
          </Item>
        </Menu>
        <Menu label="Edit">
          <Item onSelect={onEditSelected} shortcut="Enter" icon={Pencil}>
            Edit selected…
          </Item>
          <Item onSelect={onDeleteSelected} shortcut="Del" icon={Trash2}>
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
          <Item onSelect={onPlanDefaults} icon={SlidersHorizontal}>
            Plan defaults…
          </Item>
        </Menu>
        <Menu label="Add">
          {toolItem("wall", "Wall", "click start, end", BrickWall)}
          {toolItem("fence", "Fence", "click start, end", Minus)}
          {toolItem("opening", "Opening", "click on a wall", DoorOpen)}
          <Menubar.Separator className="menu-separator" />
          <Item onSelect={onAddBuilding} icon={House}>
            Building…
          </Item>
        </Menu>
        <Menu label="View">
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
    </header>
  );
};
