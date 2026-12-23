import { colourChoiceName } from "../model/builtInColours";
import { Fragment, useContext, type ReactNode } from "react";
import type { DefaultsOwner } from "../model/defaults";
import { defaultsSectionNames, type DefaultsField, type DefaultsSection } from "../model/defaultsFields";
import type { Plan } from "../model/Plan";
import type { FieldView } from "./openingDraft";
import { FieldError, SettingRow, SourceText } from "./OpeningEditor";
import { FieldIdPrefix, fieldId, sectionSummary } from "./openingFields";
import type { ScopeErrors } from "./useScopeSettings";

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
      const offset = has("floor.offset") ? value("floor.offset") : "0";
      return offset === "0" || offset === "–" ? structure : `${structure} · lowered ${offset}`;
    }
    case "trim":
      return (["skirting", "cornice"] as const)
        .map((element) => {
          const type = value(`interiorTrim.${element}.type`);
          const size = `${value(`interiorTrim.${element}.height`)} × ${value(`interiorTrim.${element}.${element === "skirting" ? "thickness" : "depth"}`)}`;
          return type === "None" ? `no ${element}` : `${element} ${size}`;
        })
        .join(" · ");
    case "roofShape":
      return `${value("roof.pitch")}° · eaves ${value("roof.eavesOverhang")} · verges ${value("roof.gableOverhang")}`;
    case "roofing":
      return lower("roof.roofing.type");
    case "roofTrim":
      return `fascia ${value("roof.fascia.depth")} · soffit ${lower("roof.soffit.type")}`;
    case "gutters":
      return lower("roof.gutter.type");
    case "doors":
      return `${value("door.thickness")} thick`;
    case "fences":
      return lower("fence.colour");
    case "lights":
      return `${value("light.lumens")} lm · ${value("light.colourTemperature")} K · default lighting ${lower("defaultLighting")}`;
  }
};

/** A scope's settings in collapsible sections, each with a summary and how many of its settings the scope sets. */
export const SectionList = ({
  sections,
  sectionNames = {},
  fields,
  views,
  errors,
  hideInherited = false,
  openSections,
  onToggle,
  setField,
  onFocusField = () => {},
  onOpenDefaults,
  noteFor = () => undefined,
  notes = {},
  colours,
}: {
  sections: DefaultsSection[];
  /** Names to use in place of the defaults editor's. */
  sectionNames?: Partial<Record<DefaultsSection, string>>;
  fields: readonly DefaultsField[];
  views: Map<string, FieldView>;
  errors: ScopeErrors;
  hideInherited?: boolean;
  openSections: ReadonlySet<DefaultsSection>;
  onToggle: (section: DefaultsSection, open: boolean) => void;
  setField: (field: string, value: string) => void;
  onFocusField?: (fields: string[]) => void;
  onOpenDefaults?: (owner: DefaultsOwner, field?: string) => void;
  noteFor?: (field: DefaultsField) => ReactNode;
  /** Shown at the top of a section, even when none of its fields are. */
  notes?: Partial<Record<DefaultsSection, ReactNode>>;
  colours: Plan["colours"];
}) => {
  const visible = (target: DefaultsField) =>
    !hideInherited || (views.get(target.id)?.ownCount ?? 0) > 0 || !!errors[target.id];
  const shown = sections
    .map((section) => ({ section, fields: fields.filter((target) => target.section === section) }))
    .filter((entry) => notes[entry.section] || (entry.fields.length > 0 && entry.fields.some(visible)));
  if (shown.length === 0) {
    return <p className="opening-editor-note">Nothing on this page is set here. Everything is inherited.</p>;
  }
  return (
    <>
      {shown.map(({ section, fields: sectionFields }) => {
        const count = sectionFields.filter((target) => (views.get(target.id)?.ownCount ?? 0) > 0).length;
        const rows: ReactNode[] = notes[section] ? [<Fragment key="note">{notes[section]}</Fragment>] : [];
        let group: string | undefined;
        for (const target of sectionFields.filter(visible)) {
          if (target.group !== group) {
            group = target.group;
            if (group) rows.push(<h4 key={`group-${group}`}>{group}</h4>);
          }
          const view = views.get(target.id)!;
          rows.push(
            target.kind === "colour" || target.kind === "choice" ? (
              <ColourRow
                key={target.id}
                field={target}
                view={view}
                error={errors[target.id]}
                colours={colours}
                setField={setField}
                onFocusField={onFocusField}
                onOpenDefaults={onOpenDefaults}
                note={noteFor(target)}
              />
            ) : (
              <SettingRow
                key={target.id}
                setting={{
                  id: target.id,
                  label: target.label,
                  description: target.description,
                  ...(target.kind === "angle" ||
                  target.kind === "count" ||
                  target.kind === "lumens" ||
                  target.kind === "kelvin"
                    ? { kind: target.kind }
                    : {}),
                }}
                view={view}
                error={errors[target.id]}
                multiple={false}
                setField={setField}
                onFocusField={onFocusField}
                onOpenDefaults={onOpenDefaults}
                note={noteFor(target)}
              />
            ),
          );
        }
        return (
          <details
            key={section}
            className="opening-editor-settings"
            open={openSections.has(section) || hideInherited}
            onToggle={(event) => {
              if (!hideInherited) onToggle(section, event.currentTarget.open);
            }}
          >
            <summary>
              <span className="opening-editor-settings-name">
                {sectionNames[section] ?? defaultsSectionNames[section]}
              </span>
              <span className={`opening-editor-count${count === 0 ? " is-none" : ""}`}>
                {count === 0 ? "inherited" : `${count} set here`}
              </span>
              <span className="opening-editor-settings-summary">{summaryOf(section, views)}</span>
            </summary>
            <div className="opening-editor-settings-rows">{rows}</div>
          </details>
        );
      })}
    </>
  );
};

const ColourRow = ({
  field,
  view,
  error,
  colours,
  setField,
  onFocusField,
  onOpenDefaults,
  note,
}: {
  field: DefaultsField;
  view: FieldView;
  error?: string;
  colours: Plan["colours"];
  setField: (field: string, value: string) => void;
  onFocusField: (fields: string[]) => void;
  onOpenDefaults?: (owner: DefaultsOwner, field?: string) => void;
  note?: ReactNode;
}) => {
  const prefix = useContext(FieldIdPrefix);
  const own = view.value;
  const choice = field.kind === "choice";
  const options: readonly (readonly [string, string])[] =
    field.options ?? colours.map((colour) => [colour.id, colourChoiceName(colour)] as const);
  const swatch = choice
    ? undefined
    : colours.find((colour) => colour.id === own || (own === "" && colour.name === view.inherited))?.value;
  let status: ReactNode;
  if (error) status = <FieldError field={field.id} error={error} />;
  else if (view.ownCount > 0) {
    status = (
      <>
        <span className="opening-editor-own">● set here</span>
        <button type="button" onClick={() => setField(field.id, "")}>
          Reset to {view.inherited || "none"}
        </button>
      </>
    );
  } else status = <SourceText source={view.source} field={field.id} onOpenDefaults={onOpenDefaults} />;
  return (
    <div
      className="opening-editor-setting defaults-dialog-colour"
      onPointerEnter={(event) => event.pointerType === "mouse" && onFocusField([field.id])}
      onPointerLeave={(event) => event.pointerType === "mouse" && onFocusField([])}
    >
      <label htmlFor={fieldId(field.id, prefix)}>
        {field.label}
        {field.description && <span className="opening-editor-setting-description">{field.description}</span>}
      </label>
      <span className="defaults-dialog-swatch-select">
        {!choice && (
          <span
            className={`defaults-dialog-swatch${swatch ? "" : " is-empty"}`}
            style={swatch && /^[0-9a-fA-F]{6}$/.test(swatch) ? { background: `#${swatch}` } : undefined}
            aria-hidden="true"
          />
        )}
        <select
          id={fieldId(field.id, prefix)}
          className={own ? "is-own" : undefined}
          value={own}
          aria-invalid={!!error}
          onChange={(event) => setField(field.id, event.target.value)}
          onFocus={() => onFocusField([field.id])}
          onBlur={() => onFocusField([])}
        >
          <option value="">{view.inherited ? `${view.inherited} (inherited)` : "none (inherited)"}</option>
          {options.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
          {own !== "" && !options.some(([value]) => value === own) && <option value={own}>{own}</option>}
        </select>
      </span>
      <div className="opening-editor-source">{status}</div>
      {note && <div className="opening-editor-note-row">{note}</div>}
    </div>
  );
};
