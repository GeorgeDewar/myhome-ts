import type { ReactNode } from "react";
import { defaultsSectionNames, type DefaultsField, type DefaultsSection } from "../model/defaultsFields";
import type { FieldView } from "./openingDraft";
import { sectionSummary } from "./openingFields";
import { SettingGroups, SettingTable, type SettingListProps, type SettingSpec } from "./SettingRows";
import type { SettingsSection } from "./SettingsSections";

// A summary of a section's values, shown beside its name
const summaryOf = (section: DefaultsSection, views: Map<string, FieldView>) => {
  const value = (id: string) => views.get(id)?.placeholder || "–";
  const lower = (id: string) => value(id).toLowerCase();
  const has = (id: string) => views.has(id);
  switch (section) {
    case "sash":
    case "glazingBars":
    case "profiles":
      return section === "glazingBars"
        ? `${value("glazingBar.barWidth")} × ${value("glazingBar.barDepth")}`
        : sectionSummary(section, views);
    case "post":
      return `${value("post.depth")} deep · setback ${value("post.setback")}`;
    case "lining":
      return `${value("openingLining.thickness")} thick · projection ${value("openingLining.interiorProjection")} in, ${value("openingLining.exteriorProjection")} out`;
    case "walls":
      return [
        has("wall.timberFramed.width") ? `framing ${value("wall.timberFramed.width")}` : "",
        `lining ${lower("interiorWall.lining.type")}`,
        // Unpainted is the usual case, and goes without saying
        has("interiorWall.colour") && !["–", "none"].includes(value("interiorWall.colour"))
          ? `painted ${lower("interiorWall.colour")}`
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
    case "cladding":
      return lower("exteriorWall.cladding.type");
    case "ceiling":
      return `${value("ceiling.height")} high · lining ${lower("ceiling.lining.type")}`;
    case "floor": {
      const type = value("floor.structure.type");
      const structure =
        type === "Joists"
          ? `joists ${value("floor.structure.joists.depth")} × ${value("floor.structure.joists.width")} at ${value("floor.structure.joists.centreSpacing")} · ${lower("floor.structure.joists.decking.type")}`
          : type === "Concrete slab"
            ? `slab ${value("floor.structure.slab.thickness")}`
            : type.toLowerCase();
      const covering = has("floor.covering.type") ? lower("floor.covering.type") : "none";
      const floor =
        covering === "none" ? structure : `${covering} on ${structure === "none" ? "no structure" : structure}`;
      const offset = has("floor.offset") ? value("floor.offset") : "0";
      return offset === "0" || offset === "–" ? floor : `${floor} · lowered ${offset}`;
    }
    case "trim":
      return (["skirting", "cornice"] as const)
        .map((element) => {
          const type = value(`interiorTrim.${element}.type`);
          const size = `${value(`interiorTrim.${element}.height`)} × ${value(`interiorTrim.${element}.${element === "skirting" ? "thickness" : "depth"}`)}`;
          return type === "None" ? `no ${element}` : `${element} ${size}`;
        })
        .join(" · ");
    case "roof": {
      const gutter = lower("roof.gutter.type");
      return [
        // A roof's own window has its pitch in another section
        has("roof.pitch") ? `${value("roof.pitch")}°` : "",
        lower("roof.roofing.type") === "none" ? "no roofing" : lower("roof.roofing.type"),
        gutter === "none" ? "no gutters" : `${gutter} gutters`,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    case "framing": {
      const type = lower("roof.framing.type");
      return type === "none" ? "none" : `${type} at ${value("roof.framing.trusses.centreSpacing")}`;
    }
    case "doors":
      return `${value("door.thickness")} thick`;
    case "fences":
      return lower("fence.colour");
    case "lights":
      return `${value("light.lumens")} lm · ${value("light.colourTemperature")} K · default lighting ${lower("defaultLighting")}`;
    case "measurements":
      return `tape ±${value("measurement.tape.tolerance")} · laser ±${value("measurement.laser.tolerance")}`;
  }
};

const specOf = ({
  id,
  label,
  overrideLabel,
  description,
  kind,
  options,
  group,
  groupDescription,
  materialType,
}: DefaultsField): SettingSpec => ({
  id,
  label,
  fullLabel: overrideLabel,
  description,
  kind,
  options,
  group,
  groupDescription,
  materialType,
});

const liningColumns = [
  { name: "Colour", holds: ({ id }: SettingSpec) => id.endsWith(".colour") },
  { name: "Thick", holds: ({ id }: SettingSpec) => id.endsWith(".thickness") },
  { name: "Inside", holds: ({ id }: SettingSpec) => id.endsWith(".interiorProjection") },
  { name: "Outside", holds: ({ id }: SettingSpec) => id.endsWith(".exteriorProjection") },
];

/** A scope's settings in sections, each with a summary and how many of its settings the scope sets. */
export const scopeSections = ({
  sections,
  sectionNames = {},
  fields,
  onlySet = false,
  noteFor,
  notes = {},
  tables,
  ...list
}: {
  sections: readonly DefaultsSection[];
  /** Names to use in place of the defaults editor's. */
  sectionNames?: Partial<Record<DefaultsSection, string>>;
  fields: readonly DefaultsField[];
  /** Whether to leave out what is inherited. */
  onlySet?: boolean;
  noteFor?: (field: string) => ReactNode;
  /** Shown at the top of a section, even when none of its fields are. */
  notes?: Partial<Record<DefaultsSection, ReactNode>>;
  /** Whether there is room for a table of the lining's sides. */
  tables: boolean;
} & SettingListProps): SettingsSection[] => {
  const isSet = (id: string) => (list.views.get(id)?.ownCount ?? 0) > 0;
  const visible = ({ id }: { id: string }) => !onlySet || isSet(id) || !!list.errors[id];
  return sections.flatMap((section) => {
    const members = fields.filter((target) => target.section === section);
    if (!notes[section] && !members.some(visible)) return [];
    const name = sectionNames[section] ?? defaultsSectionNames[section];
    const settings = members.map(specOf);
    return [
      {
        id: section,
        name,
        summary: summaryOf(section, list.views),
        columns: section === "trim" || section === "roof" || section === "framing" || section === "doors",
        count: members.filter(({ id }) => isSet(id)).length,
        content: (
          <>
            {notes[section]}
            {section === "lining" && tables ? (
              <SettingTable
                title={name}
                description="Inside and Outside are how far the lining stands out past the wall's finished faces."
                settings={settings}
                columns={liningColumns}
                visible={visible}
                {...list}
              />
            ) : (
              <SettingGroups
                title={name}
                settings={settings}
                visible={visible}
                // Above the skirting and cornice, which go side by side
                wideGroup={section === "trim" ? "Colours" : undefined}
                noteFor={noteFor && ((setting) => noteFor(setting.id))}
                {...list}
              />
            )}
          </>
        ),
      },
    ];
  });
};
