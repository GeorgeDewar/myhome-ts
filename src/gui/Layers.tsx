import { hiddenBy, joined, layers, shownLayers, type LayerVisibility } from "./layerVisibility";

export type { LayerVisibility } from "./layerVisibility";

export const Layers = ({
  visibility,
  onChange,
}: {
  visibility: LayerVisibility;
  onChange: (visibility: LayerVisibility) => void;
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
    </section>
  );
};
