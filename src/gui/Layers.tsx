import {
  ghostOpacityRange,
  hiddenBy,
  joined,
  layers,
  shownLayers,
  type GhostLevel,
  type LayerVisibility,
} from "./layerVisibility";

export type { GhostLevel, LayerVisibility } from "./layerVisibility";

export const Layers = ({
  visibility,
  onChange,
  ghost,
  onGhostChange,
}: {
  visibility: LayerVisibility;
  onChange: (visibility: LayerVisibility) => void;
  ghost: GhostLevel;
  onGhostChange: (ghost: GhostLevel) => void;
}) => {
  const shown = shownLayers(visibility);
  return (
    <section aria-label="Layers">
      <div className="layer-description">2D plan visibility</div>
      <div className="layer-list">
        {layers.map((layer) => {
          const hiding = hiddenBy(layer.id, shown);
          const note = hiding.length > 0 ? `Hidden with ${joined(hiding)}` : undefined;
          return (
            <label key={layer.id} className={note ? "is-hidden-with" : undefined} title={note}>
              <input
                type="checkbox"
                checked={visibility[layer.id]}
                disabled={note !== undefined}
                onChange={(event) => onChange({ ...visibility, [layer.id]: event.target.checked })}
              />
              <span>
                {"views" in layer ? `${layer.label} (${layer.views})` : layer.label}
                {note && <span className="layer-note">{note}</span>}
              </span>
            </label>
          );
        })}
      </div>
      <div className="ghost-level">
        <label>
          Ghost level (2D)
          <select
            value={ghost.level}
            onChange={(event) => onGhostChange({ ...ghost, level: event.target.value as GhostLevel["level"] })}
          >
            <option value="none">None</option>
            <option value="below">Level below</option>
            <option value="above">Level above</option>
          </select>
        </label>
        <label className={ghost.level === "none" ? "is-hidden-with" : undefined}>
          Ghost opacity {Math.round(ghost.opacity * 100)}%
          <input
            type="range"
            min={ghostOpacityRange.min}
            max={ghostOpacityRange.max}
            step="0.05"
            value={ghost.opacity}
            disabled={ghost.level === "none"}
            onChange={(event) => onGhostChange({ ...ghost, opacity: Number(event.target.value) })}
          />
        </label>
      </div>
    </section>
  );
};
