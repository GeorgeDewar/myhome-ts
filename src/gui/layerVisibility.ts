/**
 * The layers that can be hidden. A layer that `attachesTo` others, as skirting attaches to wall linings, is shown only
 * while they are; its own setting is kept, so it comes back as it was when they are shown again. Each layer is listed
 * after the layers it attaches to.
 */
export const layers = [
  { id: "fences", label: "Fences" },
  { id: "normalWalls", label: "Walls, normal" },
  { id: "virtualWalls", label: "Walls, virtual" },
  { id: "atticWalls", label: "Walls, attic" },
  { id: "wallLinings", label: "Wall linings", views: "2D and 3D" },
  { id: "skirting", label: "Skirting", views: "3D", attachesTo: ["wallLinings"] },
  { id: "ceilings", label: "Ceilings", views: "3D" },
  { id: "cornices", label: "Cornices", views: "3D", attachesTo: ["wallLinings", "ceilings"] },
  { id: "wallCladding", label: "Wall cladding", views: "2D and 3D" },
  { id: "floorStructures", label: "Floor structure", views: "3D" },
  { id: "decking", label: "Floor decking", views: "3D", attachesTo: ["floorStructures"] },
  { id: "joists", label: "Joists", views: "2D" },
  { id: "roofs", label: "Roofs", views: "2D and 3D" },
  { id: "roomLabels", label: "Room labels" },
  { id: "doors", label: "Doors" },
  { id: "compass", label: "Compass" },
  { id: "camera", label: "Camera" },
] as const satisfies readonly { id: string; label: string; views?: string; attachesTo?: readonly string[] }[];

type LayerId = (typeof layers)[number]["id"];

/** Each layer's own setting, whether or not the layers it attaches to are shown. */
export type LayerVisibility = Record<LayerId, boolean>;

const attachesTo = (id: LayerId): readonly LayerId[] => {
  const layer = layers.find((candidate) => candidate.id === id);
  return layer && "attachesTo" in layer ? layer.attachesTo : [];
};

/** What is shown: each layer that is on, and whose layers it attaches to are shown. */
export const shownLayers = (visibility: LayerVisibility): LayerVisibility => {
  const shown = {} as LayerVisibility;
  // In order, each layer's after those it attaches to
  for (const { id } of layers) shown[id] = visibility[id] && attachesTo(id).every((parent) => shown[parent]);
  return shown;
};

/** The labels of the layers that hide a layer by not being shown. */
export const hiddenBy = (id: LayerId, shown: LayerVisibility) =>
  attachesTo(id)
    .filter((parent) => !shown[parent])
    .map((parent) => layers.find((layer) => layer.id === parent)!.label);

export const joined = (labels: string[]) =>
  labels.length < 2 ? labels.join("") : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;

/** Checks of the plan that are shown in the views when on, as for joists that nothing carries at one end. */
export type IntegrityChecks = { unsupportedJoists: boolean };
// Off, as not everyone cares about them, and some can't be fixed until beams are modelled
export const defaultIntegrityChecks: IntegrityChecks = { unsupportedJoists: false };

/** A faded copy of the walls of the level above or below the one shown in the 2D plan, to line things up with. */
export type GhostLevel = { level: "none" | "below" | "above"; opacity: number };
export const defaultGhostLevel: GhostLevel = { level: "none", opacity: 0.35 };
export const ghostOpacityRange = { min: 0.1, max: 0.8 };
