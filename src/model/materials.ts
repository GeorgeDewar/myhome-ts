import { colourHex } from "./builtInColours";
import type { Building } from "./Building";
import type { JsonMaterial } from "./json/Document";
import { writeDefault } from "./defaultsFields";
import type { Level } from "./Level";
import type { FloorCovering } from "./levelStructure";
import type { Plan } from "./Plan";
import type { Room } from "./Room";

/** What a floor covering looks like: the hex value of its plain colour, and the material it comes from, if any. */
export const floorCoveringAppearance = (
  plan: Plan,
  covering: FloorCovering,
): { hex: string | undefined; material?: JsonMaterial } => {
  const material = plan.materials.find(({ id }) => id === covering.material);
  return material ? { hex: material.plainColour, material } : { hex: colourHex(plan.colours, covering.colour) };
};

type CoveringOwner = Plan | Building | Level | Room;

/** Everything that holds a floor covering's settings, with a name for each. */
const coveringScopes = (plan: Plan): { owner: CoveringOwner; name: string }[] => [
  { owner: plan, name: "Plan defaults" },
  ...plan.buildings.flatMap((building) => [
    { owner: building, name: `${building.name} defaults` },
    ...building.levels.flatMap((level) => [
      { owner: level, name: `${building.name} ${level.name} defaults` },
      ...level.rooms.map((room) => ({ owner: room, name: room.name })),
    ]),
  ]),
];

const usesMaterial = ({ defaults }: CoveringOwner, { id, type }: JsonMaterial) =>
  defaults?.floor?.covering?.[type]?.material === id;

/** The rooms and the scopes of defaults that use a material. */
export const materialUses = (plan: Plan, material: JsonMaterial): string[] =>
  coveringScopes(plan)
    .filter(({ owner }) => usesMaterial(owner, material))
    .map(({ name }) => name);

/** Leaves whatever uses a material to inherit its look. */
export const removeMaterialReferences = (plan: Plan, material: JsonMaterial) => {
  for (const { owner } of coveringScopes(plan)) {
    if (!usesMaterial(owner, material)) continue;
    owner.defaults = writeDefault(owner.defaults, ["floor", "covering", material.type, "material"], undefined);
  }
};
