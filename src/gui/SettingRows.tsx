import { RotateCcw } from "lucide-react";
import { Fragment, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { colourChoiceName } from "../model/builtInColours";
import type { DefaultsOwner } from "../model/defaults";
import type { JsonColour, JsonMaterial, MaterialType } from "../model/json/Document";
import type { SettingSource } from "../model/openingSettings";
import { ActiveSettingContext } from "./activeSetting";
import { LookSelect } from "./LookSelect";
import type { FieldView } from "./openingDraft";
import { FieldIdPrefix, fieldId } from "./openingFields";
import { usePhoneLayout } from "./usePhoneLayout";
import "./SettingRows.css";

/** Opens the defaults editor at a scope, with a field focused. */
export type OpenDefaults = (owner: DefaultsOwner, field?: string) => void;

/** A setting as its window shows it. */
export type SettingSpec = {
  id: string;
  label: string;
  /** What it is called away from its group, such as in a table's cell or where it is described. */
  fullLabel?: string;
  description?: string;
  kind?: "length" | "angle" | "count" | "colour" | "choice" | "lumens" | "kelvin";
  options?: readonly (readonly [string, string])[];
  /** For what a covering looks like, the type of material it can be instead of a colour. */
  materialType?: MaterialType;
  /** The heading it is under. */
  group?: string;
  /** The setting in the defaults that it inherits, when its id isn't the same. */
  defaultsField?: string;
};

export type SettingErrors = Partial<Record<string, string>>;

/** What every row of a list of settings needs. */
export type SettingListProps = {
  views: Map<string, FieldView>;
  errors: SettingErrors;
  setField: (field: string, value: string) => void;
  onOpenDefaults?: OpenDefaults;
  colours?: readonly JsonColour[];
  materials?: readonly JsonMaterial[];
  /** Whether several items are edited together, so that a value can be set on only some. */
  multiple?: boolean;
};

/** Where an inherited value comes from; a scope of defaults links to it when `onOpenDefaults` is given. */
export const SourceText = ({
  source,
  field,
  onOpenDefaults,
}: {
  source?: SettingSource;
  field: string;
  onOpenDefaults?: OpenDefaults;
}) => {
  if (!source) return null;
  if (source.kind === "defaults") {
    const { owner } = source;
    return owner && onOpenDefaults ? (
      <span>
        from{" "}
        <button type="button" className="link-button" onClick={() => onOpenDefaults(owner, field)}>
          {source.name}
        </button>
      </span>
    ) : (
      <span>from {source.name}</span>
    );
  }
  if (source.kind === "allSides") return <span>from {source.name ?? "all sides"}</span>;
  if (source.kind === "eachSide") return <span>from the door defaults for each side</span>;
  return <span>{source.kind === "builtIn" ? (source.name ?? "built-in") : ""}</span>;
};

export const FieldError = ({ field, error }: { field: string; error?: string }) => {
  const prefix = useContext(FieldIdPrefix);
  return error ? (
    <span className="setting-error" id={`${fieldId(field, prefix)}-error`} role="alert">
      {error}
    </span>
  ) : null;
};

const isColourOrChoice = (kind: SettingSpec["kind"]) => kind === "colour" || kind === "choice";

const unitOf = (kind: SettingSpec["kind"]) =>
  kind === "count" || isColourOrChoice(kind)
    ? undefined
    : kind === "angle"
      ? "°"
      : kind === "lumens"
        ? "lm"
        : kind === "kelvin"
          ? "K"
          : "mm";

/** A number, or blank to inherit, with the value it then has as its placeholder. */
export const NumberInput = ({
  field,
  view,
  error,
  setField,
  step = "any",
  label,
}: {
  field: string;
  view: FieldView;
  error?: string;
  setField: (field: string, value: string) => void;
  step?: string;
  /** Its name, where it has no label of its own. */
  label?: string;
}) => {
  const id = fieldId(field, useContext(FieldIdPrefix));
  const { focus, blur } = useContext(ActiveSettingContext);
  return (
    <input
      id={id}
      type="number"
      step={step}
      aria-label={label}
      className={view.ownCount > 0 ? "is-own" : undefined}
      value={view.value}
      placeholder={view.placeholder}
      aria-invalid={!!error}
      aria-describedby={error ? `${id}-error` : undefined}
      onChange={(event) => setField(field, event.target.value)}
      onFocus={() => focus(field)}
      onBlur={blur}
    />
  );
};

/** One of a setting's options, or for a colour, one of the plan's or the built-in ones, or blank to inherit. */
const OptionSelect = ({
  setting,
  view,
  error,
  colours = [],
  setField,
  label,
}: {
  setting: SettingSpec;
  view: FieldView;
  error?: string;
  colours?: readonly JsonColour[];
  setField: (field: string, value: string) => void;
  label?: string;
}) => {
  const id = fieldId(setting.id, useContext(FieldIdPrefix));
  const { focus, blur } = useContext(ActiveSettingContext);
  const isColour = setting.kind === "colour";
  const options = isColour
    ? colours.map((colour) => [colour.id, colourChoiceName(colour)] as const)
    : (setting.options ?? []);
  const value = view.mixed ? "" : view.value;
  const inherited = view.mixed ? "mixed" : `${view.inherited || view.placeholder || "none"} (inherited)`;
  const swatch = isColour
    ? colours.find((colour) => colour.id === value || (value === "" && colour.name === view.inherited))?.value
    : undefined;
  return (
    <span className="setting-select">
      {isColour && (
        <span
          className={`setting-swatch${swatch ? "" : " is-empty"}`}
          style={swatch && /^[0-9a-fA-F]{6}$/.test(swatch) ? { background: `#${swatch}` } : undefined}
          aria-hidden="true"
        />
      )}
      <select
        id={id}
        aria-label={label}
        title={value === "" ? inherited : view.valueText}
        className={`${view.ownCount > 0 ? "is-own" : ""}${value === "" ? " is-inherited" : ""}`}
        value={value}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => setField(setting.id, event.target.value)}
        onFocus={() => focus(setting.id)}
        onBlur={blur}
      >
        <option value="">{inherited}</option>
        {options.map(([option, name]) => (
          <option key={option} value={option}>
            {name}
          </option>
        ))}
        {value !== "" && !options.some(([option]) => option === value) && <option value={value}>{value}</option>}
      </select>
    </span>
  );
};

/** A setting's field on its own, for a row or a table's cell. */
export const SettingInput = ({
  setting,
  view,
  error,
  colours,
  materials,
  setField,
  label,
}: {
  setting: SettingSpec;
  view: FieldView;
  error?: string;
  colours?: readonly JsonColour[];
  materials?: readonly JsonMaterial[];
  setField: (field: string, value: string) => void;
  label?: string;
}) =>
  setting.materialType ? (
    <LookSelect
      field={setting.id}
      name={setting.label}
      materialType={setting.materialType}
      view={view}
      error={error}
      colours={colours}
      materials={materials}
      setField={setField}
    />
  ) : isColourOrChoice(setting.kind) ? (
    <OptionSelect setting={setting} view={view} error={error} colours={colours} setField={setField} label={label} />
  ) : (
    <NumberInput field={setting.id} view={view} error={error} setField={setField} label={label} />
  );

/** Describes the setting in use at the bottom of its window: what it is, and what it would be if it weren't set. */
export const SettingDescription = ({
  setting,
  view,
  setField,
  onOpenDefaults,
}: { setting: SettingSpec; view: FieldView } & Pick<SettingListProps, "setField" | "onOpenDefaults">) => {
  const { described, host } = useContext(ActiveSettingContext);
  if (described !== setting.id || !host) return null;
  return createPortal(
    <>
      <strong>{setting.fullLabel ?? setting.label}</strong>
      {setting.description && <span>{setting.description}</span>}
      {view.ownCount > 0 ? (
        <span>
          <span className="setting-own">Set here</span>, in place of {view.inherited || "none"}.{" "}
          <button type="button" className="link-button" onClick={() => setField(setting.id, "")}>
            Reset
          </button>
        </span>
      ) : (
        view.source && (
          <SourceText
            source={view.source}
            field={setting.defaultsField ?? setting.id}
            onOpenDefaults={onOpenDefaults}
          />
        )
      )}
    </>,
    host,
  );
};

/** What sources of inherited values have to share to be given once, in their group's heading. */
const sourceKey = (source: SettingSource | undefined) =>
  source?.kind === "defaults" ? `defaults ${source.name}` : source?.kind === "builtIn" && !source.name ? "builtIn" : "";

/** The source most of a group's values are inherited from, and the first setting inherited from it. */
const commonSource = (settings: readonly SettingSpec[], views: Map<string, FieldView>) => {
  const found = new Map<string, { count: number; source: SettingSource; setting: SettingSpec }>();
  for (const setting of settings) {
    const view = views.get(setting.id);
    const key = sourceKey(view?.source);
    if (!view?.source || view.ownCount > 0 || view.mixed || !key) continue;
    const entry = found.get(key);
    if (entry) entry.count++;
    else found.set(key, { count: 1, source: view.source, setting });
  }
  return [...found.values()].reduce<{ count: number; source: SettingSource; setting: SettingSpec } | undefined>(
    (most, entry) => (!most || entry.count > most.count ? entry : most),
    undefined,
  );
};

/** One setting: its name, its field, and below them only what the group's heading doesn't already say. */
export const SettingRow = ({
  setting,
  view,
  error,
  multiple = false,
  setField,
  onOpenDefaults,
  note,
  colours,
  materials,
  groupSource,
}: {
  setting: SettingSpec;
  view: FieldView;
  error?: string;
  /** Shown below the field, such as the items that set their own value. */
  note?: ReactNode;
  /** The source given in the group's heading. */
  groupSource?: SettingSource;
} & Omit<SettingListProps, "views" | "errors">) => {
  const prefix = useContext(FieldIdPrefix);
  const phone = usePhoneLayout();
  const { hover } = useContext(ActiveSettingContext);
  const unit = unitOf(setting.kind);
  const own = view.ownCount > 0;
  const inherited = view.inherited || "none";
  const reset = () => setField(setting.id, "");
  // A phone has no description at the bottom, and no pointer to see a tooltip with
  const resetText = (label: string) => (
    <button type="button" className="link-button" onClick={reset}>
      {label} {inherited}
    </button>
  );
  let status: ReactNode;
  if (error) status = <FieldError field={setting.id} error={error} />;
  else if (view.mixed) {
    status = (
      <>
        <span className="setting-mixed">
          mixed: {view.mixedValues.map(([value, count]) => `${value || "–"} on ${count}`).join(", ")}
        </span>
        {own && resetText("Reset all to")}
      </>
    );
  } else if (own) {
    if (multiple || phone) {
      status = (
        <>
          <span className="setting-own">● set here{multiple ? ` on ${view.ownCount} of ${view.itemCount}` : ""}</span>
          {phone && resetText("Reset to")}
        </>
      );
    }
  } else if (!sourceKey(view.source) || sourceKey(view.source) !== sourceKey(groupSource)) {
    status = view.source && (
      <SourceText source={view.source} field={setting.defaultsField ?? setting.id} onOpenDefaults={onOpenDefaults} />
    );
  }
  return (
    <div
      className={`setting-row${isColourOrChoice(setting.kind) ? " has-select" : ""}`}
      onPointerEnter={(event) => event.pointerType === "mouse" && hover(setting.id)}
      onPointerLeave={(event) => event.pointerType === "mouse" && hover(undefined)}
    >
      <label htmlFor={fieldId(setting.id, prefix)}>
        {setting.label}
        {unit && <span className="setting-unit"> {unit}</span>}
        {phone && setting.description && <span className="setting-description">{setting.description}</span>}
      </label>
      {own && !phone && (
        <button
          type="button"
          className="setting-reset"
          title={`Reset to ${inherited}`}
          aria-label={`Reset ${setting.fullLabel ?? setting.label} to ${inherited}`}
          onClick={reset}
        >
          <RotateCcw size={14} aria-hidden="true" />
        </button>
      )}
      <SettingInput
        setting={setting}
        view={view}
        error={error}
        colours={colours}
        materials={materials}
        setField={setField}
      />
      {status && <div className="setting-status">{status}</div>}
      {note && <div className="setting-note">{note}</div>}
      <SettingDescription setting={setting} view={view} setField={setField} onOpenDefaults={onOpenDefaults} />
    </div>
  );
};

/** A group of fields under a heading. */
export const FieldGroup = ({
  title,
  source,
  wide = false,
  children,
}: {
  title?: string;
  /** Where its values come from, at the end of the heading. */
  source?: ReactNode;
  /** Across both columns. */
  wide?: boolean;
  children?: ReactNode;
}) => (
  <section className={`setting-group${wide ? " is-wide" : ""}`}>
    {title && (
      <h4>
        {title}
        {source && <span className="setting-group-source">{source}</span>}
      </h4>
    )}
    {children}
  </section>
);

/**
 * Settings in their groups, side by side where there is room. Each group's heading says where its values are inherited
 * from, and a setting that inherits from elsewhere says so itself.
 */
export const SettingGroups = ({
  title,
  settings,
  views,
  errors,
  noteFor = () => undefined,
  visible = () => true,
  after = {},
  wideGroup,
  ...rows
}: {
  /** The heading of settings without a group of their own. */
  title: string;
  settings: readonly SettingSpec[];
  noteFor?: (setting: SettingSpec) => ReactNode;
  visible?: (setting: SettingSpec) => boolean;
  /** Shown after a setting, whether or not it is shown, such as fields that belong with it but aren't inherited. */
  after?: Partial<Record<string, ReactNode>>;
  /** A group that goes across both columns. */
  wideGroup?: string;
} & SettingListProps) => {
  const groups: { name: string; settings: SettingSpec[] }[] = [];
  for (const setting of settings) {
    if (!visible(setting) && !after[setting.id]) continue;
    const name = setting.group || title;
    if (groups.at(-1)?.name !== name) groups.push({ name, settings: [] });
    groups.at(-1)!.settings.push(setting);
  }
  return (
    <>
      {groups.map(({ name, settings: members }, index) => {
        const common = commonSource(members.filter(visible), views);
        return (
          <FieldGroup
            key={`${name}-${index}`}
            title={name}
            wide={name === wideGroup}
            source={
              common && (
                <SourceText
                  source={common.source}
                  field={common.setting.defaultsField ?? common.setting.id}
                  onOpenDefaults={rows.onOpenDefaults}
                />
              )
            }
          >
            {members.map((setting) => (
              <Fragment key={setting.id}>
                {visible(setting) && (
                  <SettingRow
                    setting={setting}
                    view={views.get(setting.id)!}
                    error={errors[setting.id]}
                    groupSource={common?.source}
                    note={noteFor(setting)}
                    {...rows}
                  />
                )}
                {after[setting.id]}
              </Fragment>
            ))}
          </FieldGroup>
        );
      })}
    </>
  );
};

/**
 * Settings that repeat for each side of something, such as an opening's lining, as a table with a row for each side
 * and a column for each setting. The settings' groups are the sides.
 */
export const SettingTable = ({
  title,
  settings,
  views,
  errors,
  columns,
  visible = () => true,
  ...rows
}: {
  title: string;
  settings: readonly SettingSpec[];
  /** Each column's heading, with whether a setting is in it. */
  columns: readonly { name: string; holds: (setting: SettingSpec) => boolean }[];
  visible?: (setting: SettingSpec) => boolean;
} & SettingListProps) => {
  const { hover } = useContext(ActiveSettingContext);
  const shown = settings.filter(visible);
  const sides = [...new Set(shown.map((setting) => setting.group ?? ""))];
  const shownColumns = columns.filter(({ holds }) => shown.some(holds));
  const common = commonSource(shown, views);
  return (
    <FieldGroup
      title={title}
      wide
      source={
        common && <SourceText source={common.source} field={common.setting.id} onOpenDefaults={rows.onOpenDefaults} />
      }
    >
      <table className="setting-table">
        <thead>
          <tr>
            <th scope="col">Side</th>
            {shownColumns.map(({ name, holds }, index) => (
              <th
                key={index}
                scope="col"
                className={isColourOrChoice(shown.find(holds)?.kind) ? "setting-table-choice" : "setting-table-number"}
              >
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sides.map((side) => {
            const members = shown.filter((setting) => (setting.group ?? "") === side);
            const failed = members.filter((setting) => errors[setting.id]);
            return (
              <Fragment key={side}>
                <tr>
                  <th scope="row">{side}</th>
                  {shownColumns.map(({ holds }, index) => {
                    const setting = members.find(holds);
                    const view = setting && views.get(setting.id);
                    return (
                      <td
                        key={index}
                        onPointerEnter={(event) => setting && event.pointerType === "mouse" && hover(setting.id)}
                        onPointerLeave={(event) => event.pointerType === "mouse" && hover(undefined)}
                      >
                        {setting && view && (
                          <>
                            <SettingInput
                              setting={setting}
                              view={view}
                              error={errors[setting.id]}
                              colours={rows.colours}
                              setField={rows.setField}
                              label={setting.fullLabel ?? `${side} ${setting.label.toLowerCase()}`}
                            />
                            <SettingDescription setting={setting} view={view} {...rows} />
                          </>
                        )}
                      </td>
                    );
                  })}
                </tr>
                {failed.map((setting) => (
                  <tr key={setting.id}>
                    <td colSpan={shownColumns.length + 1}>
                      <FieldError field={setting.id} error={errors[setting.id]} />
                    </td>
                  </tr>
                ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </FieldGroup>
  );
};
