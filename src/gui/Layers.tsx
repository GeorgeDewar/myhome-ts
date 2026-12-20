import * as Menubar from "@radix-ui/react-menubar";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  defaultPresetName,
  ghostOpacityRange,
  hiddenBy,
  joined,
  layerGroups,
  layersIn,
  shownLayers,
  viewVisibility,
  type GhostLevel,
  type LayerGroup,
  type LayerVisibility,
  type ViewKind,
  type ViewLayers,
} from "./layerVisibility";
import "./Layers.css";

const PresetItem = ({
  chosen = false,
  onSelect,
  children,
}: {
  chosen?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) => (
  <Menubar.Item className="menu-item" onSelect={onSelect}>
    <span className="menu-item-indicator">{chosen && <Check size={14} aria-label="Chosen" />}</span>
    <span className="layer-preset-name">{children}</span>
  </Menubar.Item>
);

const Presets = ({
  view,
  layers,
  onChange,
}: {
  view: ViewKind;
  layers: ViewLayers;
  onChange: (layers: ViewLayers) => void;
}) => {
  const { visibility, presets } = layers;
  const chosen = presets.find(({ name }) => name === layers.preset);
  const chosenName = chosen?.name ?? defaultPresetName;
  const original: Partial<LayerVisibility> = chosen?.visibility ?? viewVisibility(view);
  const current: Partial<LayerVisibility> = visibility;
  const changed = layersIn(view).some(({ id }) => current[id] !== original[id]);

  /** Asks for a name that no other preset has, offering to replace one that does. */
  const askName = (question: string, initial = "") => {
    const name = window.prompt(question, initial)?.trim();
    if (!name || name === initial) return undefined;
    if (name.toLowerCase() === defaultPresetName.toLowerCase()) {
      window.alert(`“${defaultPresetName}” is the app's own layers. Choose another name.`);
      return undefined;
    }
    if (presets.some((preset) => preset.name === name) && !window.confirm(`Replace the preset “${name}”?`))
      return undefined;
    return name;
  };
  const saveAs = () => {
    const name = askName("Name for these layers");
    if (!name) return;
    const preset = { name, visibility };
    onChange({
      ...layers,
      preset: name,
      presets: presets.some((other) => other.name === name)
        ? presets.map((other) => (other.name === name ? preset : other))
        : [...presets, preset],
    });
  };
  const rename = () => {
    const name = askName("Rename the preset", chosenName);
    if (!name) return;
    onChange({
      ...layers,
      preset: name,
      presets: presets
        .filter((other) => other.name !== name)
        .map((other) => (other === chosen ? { ...other, name } : other)),
    });
  };

  return (
    <Menubar.Root className="layer-presets" aria-label="Layer presets">
      <Menubar.Menu>
        <Menubar.Trigger className="layer-preset-trigger">
          <span className="layer-preset-name">{chosenName}</span>
          {changed && <span className="layer-preset-changed">(changed)</span>}
          <ChevronDown size={14} aria-hidden="true" />
        </Menubar.Trigger>
        <Menubar.Portal>
          <Menubar.Content className="menu-content layer-preset-menu" align="start" sideOffset={4}>
            <PresetItem
              chosen={!chosen}
              onSelect={() => onChange({ ...layers, preset: undefined, visibility: viewVisibility(view) })}
            >
              {defaultPresetName}
            </PresetItem>
            {presets.map((preset) => (
              <PresetItem
                key={preset.name}
                chosen={preset === chosen}
                onSelect={() => onChange({ ...layers, preset: preset.name, visibility: preset.visibility })}
              >
                {preset.name}
              </PresetItem>
            ))}
            <Menubar.Separator className="menu-separator" />
            {chosen && changed && (
              <PresetItem
                onSelect={() =>
                  onChange({
                    ...layers,
                    presets: presets.map((preset) => (preset === chosen ? { ...preset, visibility } : preset)),
                  })
                }
              >
                Update “{chosenName}”
              </PresetItem>
            )}
            <PresetItem onSelect={saveAs}>Save as new preset…</PresetItem>
            {chosen && (
              <>
                <PresetItem onSelect={rename}>Rename “{chosenName}”…</PresetItem>
                <PresetItem
                  onSelect={() => {
                    if (window.confirm(`Delete the preset “${chosenName}”?`))
                      onChange({
                        ...layers,
                        preset: undefined,
                        presets: presets.filter((preset) => preset !== chosen),
                      });
                  }}
                >
                  Delete “{chosenName}”…
                </PresetItem>
              </>
            )}
          </Menubar.Content>
        </Menubar.Portal>
      </Menubar.Menu>
    </Menubar.Root>
  );
};

/** The layers of the view shown, which has settings and presets of its own. */
export const Layers = ({
  view,
  layers,
  onChange,
  ghost,
  onGhostChange,
}: {
  view: ViewKind;
  layers: ViewLayers;
  onChange: (layers: ViewLayers) => void;
  ghost: GhostLevel;
  onGhostChange: (ghost: GhostLevel) => void;
}) => {
  const visibility: Partial<LayerVisibility> = layers.visibility;
  const shown = shownLayers(visibility);
  // Each group's layers as they were before its checkbox hid them, to bring back
  const [beforeHiding, setBeforeHiding] = useState<
    Partial<Record<`${ViewKind} ${LayerGroup}`, Partial<LayerVisibility>>>
  >({});
  const change = (changes: Partial<LayerVisibility>) =>
    onChange({ ...layers, visibility: { ...layers.visibility, ...changes } });

  return (
    <section aria-label={`Layers in the ${view.toUpperCase()} view`}>
      <Presets view={view} layers={layers} onChange={onChange} />
      {layerGroups.map((group) => {
        const members = layersIn(view).filter((layer) => layer.group === group);
        if (members.length === 0) return null;
        const on = members.filter(({ id }) => visibility[id]).length;
        const collapsed = layers.collapsedGroups.includes(group);
        const settings = (from: (id: keyof LayerVisibility) => boolean | undefined) =>
          Object.fromEntries(members.map(({ id }) => [id, from(id)])) as Partial<LayerVisibility>;
        return (
          <div className="layer-group" role="group" aria-label={group} key={group}>
            <div className="layer-group-header">
              <input
                type="checkbox"
                aria-label={`Show ${group.toLowerCase()}`}
                checked={on === members.length}
                ref={(input) => {
                  if (input) input.indeterminate = on > 0 && on < members.length;
                }}
                onChange={() => {
                  if (on > 0) {
                    setBeforeHiding({ ...beforeHiding, [`${view} ${group}`]: settings((id) => visibility[id]) });
                    change(settings(() => false));
                  } else {
                    const defaults: Partial<LayerVisibility> = viewVisibility(view);
                    change(beforeHiding[`${view} ${group}`] ?? settings((id) => defaults[id]));
                  }
                }}
              />
              <button
                type="button"
                aria-expanded={!collapsed}
                onClick={() =>
                  onChange({
                    ...layers,
                    collapsedGroups: collapsed
                      ? layers.collapsedGroups.filter((other) => other !== group)
                      : [...layers.collapsedGroups, group],
                  })
                }
              >
                {collapsed ? (
                  <ChevronRight size={14} aria-hidden="true" />
                ) : (
                  <ChevronDown size={14} aria-hidden="true" />
                )}
                {group}
                {collapsed && (
                  <span className="layer-group-count">
                    {on} of {members.length}
                  </span>
                )}
              </button>
            </div>
            {!collapsed && (
              <div className="layer-list">
                {members.map((layer) => {
                  const hiding = hiddenBy(layer.id, shown);
                  const note = hiding.length > 0 ? `Hidden with ${joined(hiding)}` : undefined;
                  return (
                    <label key={layer.id} className={note ? "is-hidden-with" : undefined} title={note}>
                      <input
                        type="checkbox"
                        checked={visibility[layer.id]}
                        disabled={note !== undefined}
                        onChange={(event) => change({ [layer.id]: event.target.checked })}
                      />
                      <span>
                        {layer.label}
                        {note && <span className="layer-note">{note}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {view === "2d" && (
        <div className="ghost-level">
          <label className="ghost-level-choice">
            Ghost level
            <select
              value={ghost.level}
              onChange={(event) => onGhostChange({ ...ghost, level: event.target.value as GhostLevel["level"] })}
            >
              <option value="none">None</option>
              <option value="below">Level below</option>
              <option value="above">Level above</option>
            </select>
          </label>
          {ghost.level !== "none" && (
            <label>
              Ghost opacity {Math.round(ghost.opacity * 100)}%
              <input
                type="range"
                min={ghostOpacityRange.min}
                max={ghostOpacityRange.max}
                step="0.05"
                value={ghost.opacity}
                onChange={(event) => onGhostChange({ ...ghost, opacity: Number(event.target.value) })}
              />
            </label>
          )}
        </div>
      )}
    </section>
  );
};
