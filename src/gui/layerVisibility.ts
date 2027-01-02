export type ViewKind = "2d" | "3d";
export const layerGroups = ["Structure", "Finishes", "Electrical", "Annotations"] as const;
export type LayerGroup = (typeof layerGroups)[number];

/**
 * The layers that can be hidden, each in the views it is in, where it has a setting of its own. A layer that `attachesTo`
 * others, as skirting attaches to wall linings, is shown only while they are; its own setting is kept, so it comes back as
 * it was when they are shown again. A layer it attaches to that isn't in a view has no bearing there. Each layer is listed after the layers it attaches to.
 */
export const layers = [
  { id: "normalWalls", label: "Walls", group: "Structure", views: ["2d"] },
  { id: "virtualWalls", label: "Virtual walls", group: "Structure", views: ["2d"] },
  { id: "atticWalls", label: "Attic walls", group: "Structure", views: ["2d"] },
  // All of them; those that bound a room are also among the virtual walls
  { id: "roofEdges", label: "Roof edges", group: "Structure", views: ["2d"] },
  { id: "doors", label: "Doors", group: "Structure", views: ["2d"] },
  { id: "joists", label: "Joists", group: "Structure", views: ["2d"] },
  { id: "floorStructures", label: "Floor structure", group: "Structure", views: ["3d"] },
  { id: "decking", label: "Floor decking", group: "Structure", views: ["3d"], attachesTo: ["floorStructures"] },
  { id: "roofs", label: "Roofs", group: "Structure", views: ["2d", "3d"] },
  { id: "trusses", label: "Roof framing", group: "Structure", views: ["2d"] },
  { id: "roofFraming", label: "Roof framing", group: "Structure", views: ["3d"] },
  { id: "fences", label: "Fences", group: "Structure", views: ["2d"] },
  // Laid on the decking, so hiding that to see the joists hides it too; the 2D plan has no decking to hide
  { id: "floorCoverings", label: "Floor coverings", group: "Finishes", views: ["2d", "3d"], attachesTo: ["decking"] },
  { id: "wallLinings", label: "Wall linings", group: "Finishes", views: ["2d", "3d"] },
  { id: "skirting", label: "Skirting", group: "Finishes", views: ["3d"], attachesTo: ["wallLinings"] },
  { id: "ceilings", label: "Ceilings", group: "Finishes", views: ["3d"] },
  { id: "cornices", label: "Cornices", group: "Finishes", views: ["3d"], attachesTo: ["wallLinings", "ceilings"] },
  { id: "wallCladding", label: "Wall cladding", group: "Finishes", views: ["2d", "3d"] },
  { id: "lights", label: "Lights", group: "Electrical", views: ["2d", "3d"] },
  { id: "roomLabels", label: "Room labels", group: "Annotations", views: ["2d"] },
  { id: "measurements", label: "Measurements", group: "Annotations", views: ["2d"] },
  { id: "angles", label: "Angles", group: "Annotations", views: ["2d"] },
  { id: "compass", label: "Compass", group: "Annotations", views: ["2d"] },
  { id: "camera", label: "Camera", group: "Annotations", views: ["2d"] },
] as const satisfies readonly {
  id: string;
  label: string;
  group: LayerGroup;
  views: readonly ViewKind[];
  attachesTo?: readonly string[];
}[];

type Layer = (typeof layers)[number];
type LayerId = Layer["id"];
type LayerIn<View extends ViewKind, L extends Layer = Layer> = L extends Layer
  ? View extends L["views"][number]
    ? L["id"]
    : never
  : never;

/** Every layer's own setting, whether or not the layers it attaches to are shown. */
export type LayerVisibility = Record<LayerId, boolean>;
/** The same for the layers in one view. */
export type ViewVisibility<View extends ViewKind = ViewKind> = Record<LayerIn<View>, boolean>;

export const defaultLayerVisibility: LayerVisibility = {
  fences: true,
  normalWalls: true,
  virtualWalls: false,
  atticWalls: false,
  roofEdges: false,
  wallLinings: true,
  wallCladding: true,
  floorCoverings: true,
  ceilings: true,
  floorStructures: true,
  joists: false,
  decking: true,
  skirting: true,
  cornices: true,
  roofs: true,
  // Off in 2D and on in 3D, so each view has its own
  trusses: false,
  roofFraming: true,
  roomLabels: true,
  measurements: true,
  angles: false,
  lights: true,
  doors: true,
  compass: true,
  camera: true,
};

/** Defaults that differ in one view from those above. */
const viewDefaults: { [View in ViewKind]: Partial<LayerVisibility> } = {
  // These cover the plan of the rooms or make it busy; the Roof, Measurement and Light tools show theirs either way
  "2d": { roofs: false, measurements: false, floorCoverings: false, lights: false },
  "3d": {},
};

export const layersIn = (view: ViewKind) =>
  layers.filter((layer) => (layer.views as readonly ViewKind[]).includes(view));

/** A view's layers as set, with the default for any that aren't, as for a layer added since they were saved. */
export const viewVisibility = <View extends ViewKind>(view: View, settings: Partial<LayerVisibility> = {}) =>
  Object.fromEntries(
    layersIn(view).map(({ id }) => [id, settings[id] ?? viewDefaults[view][id] ?? defaultLayerVisibility[id]]),
  ) as ViewVisibility<View>;

const attachesTo = (id: LayerId): readonly LayerId[] => {
  const layer = layers.find((candidate) => candidate.id === id);
  return layer && "attachesTo" in layer ? layer.attachesTo : [];
};

/** What is shown: each layer that is on, and whose layers it attaches to are shown. */
export const shownLayers = <Visibility extends Partial<LayerVisibility>>(visibility: Visibility): Visibility => {
  const shown: Partial<LayerVisibility> = {};
  // In order, each layer's after those it attaches to
  for (const { id } of layers)
    if (id in visibility) shown[id] = visibility[id] && attachesTo(id).every((parent) => shown[parent] ?? true);
  return shown as Visibility;
};

/** The labels of the layers that hide a layer by not being shown. */
export const hiddenBy = (id: LayerId, shown: Partial<LayerVisibility>) =>
  attachesTo(id)
    .filter((parent) => shown[parent] === false)
    .map((parent) => layers.find((layer) => layer.id === parent)!.label);

export const joined = (labels: string[]) =>
  labels.length < 2 ? labels.join("") : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;

/** Layers of a view that the user saved under a name. */
export type LayerPreset<View extends ViewKind = ViewKind> = { name: string; visibility: ViewVisibility<View> };

/** A view's layers, its presets and how its part of the Layers panel is. */
export type ViewLayers<View extends ViewKind = ViewKind> = {
  visibility: ViewVisibility<View>;
  /** The preset last chosen, though layers may have changed since; the default layers when absent. */
  preset?: string;
  presets: LayerPreset<View>[];
  collapsedGroups: LayerGroup[];
};
export type LayerSettings = { [View in ViewKind]: ViewLayers<View> };

export const defaultPresetName = "Default";

export const defaultViewLayers = <View extends ViewKind>(view: View): ViewLayers<View> => ({
  visibility: viewVisibility(view),
  presets: [],
  collapsedGroups: [],
});
export const defaultLayerSettings = (): LayerSettings => ({
  "2d": defaultViewLayers("2d"),
  "3d": defaultViewLayers("3d"),
});

/** Checks of the plan that are shown in the views when on, as for joists that nothing carries at one end. */
export type IntegrityChecks = { unsupportedJoists: boolean };
// Off, as not everyone cares about them, and some can't be fixed until beams are modelled
export const defaultIntegrityChecks: IntegrityChecks = { unsupportedJoists: false };

/** A faded copy of the walls of the level above or below the one shown in the 2D plan, to line things up with. */
export type GhostLevel = { level: "none" | "below" | "above"; opacity: number };
export const defaultGhostLevel: GhostLevel = { level: "none", opacity: 0.35 };
export const ghostOpacityRange = { min: 0.1, max: 0.8 };
