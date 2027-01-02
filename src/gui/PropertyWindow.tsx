import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { floatingJoists, JOIST_END_ALLOWANCE } from "../model/geom/joistSupport";
import type { Room } from "../model/Room";
import { availableColours, findColour } from "../model/builtInColours";
import {
  defaultsFieldById,
  defaultsPageSections,
  glazedMaterialOptions,
  itemSectionNames,
} from "../model/defaultsFields";
import { resolveDefault } from "../model/defaults";
import { hasNoValleys } from "../model/geom/roofFraming";
import { roofGeometry } from "../model/geom/roofGeometry";
import { Distance } from "../model/geom/Distance";
import type { CeilingLightMount, JsonRoofDefaults, RoofEdgeType, WallType } from "../model/json/Document";
import {
  CeilingLight,
  DEFAULT_PENDANT_DROP_MM,
  DEFAULT_WALL_LIGHT_HEIGHT_MM,
  type FixedLight,
  type WallLight,
} from "../model/Light";
import type { SettingSource } from "../model/openingSettings";
import type { WallFace } from "../model/Wall";
import type { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
import {
  BUILT_IN_EAVES_OVERHANG_MM,
  BUILT_IN_GABLE_OVERHANG_MM,
  BUILT_IN_ROOF_PITCH_DEGREES,
  Roof,
  RoofEdge,
} from "../model/Roof";
import { ActiveSettingContext, useActiveSetting } from "./activeSetting";
import { roofHeightSums } from "./roofHeights";
import { RoofEdgeDetails } from "./RoofEdgeDetails";
import { RoofSection } from "./RoofSection";
import type { FieldView } from "./openingDraft";
import {
  applyPropertyDraft,
  changedValues,
  createPropertyDraft,
  inheritedFenceColour,
  inheritedLightSetting,
  inheritedMaterial,
  inheritedWallSetting,
  inheritedWidth,
  type DistanceField as DistanceFieldName,
  type PropertyDraft,
  type PropertyErrors,
  type RoofEdgeValues,
  type PropertyTarget,
} from "./propertyDraft";
import { FrameSection } from "./FrameSection";
import { FieldIdPrefix, fieldId } from "./openingFields";
import { scopeSections } from "./ScopeSettings";
import { FieldGroup, SettingGroups, type OpenDefaults, type SettingSpec } from "./SettingRows";
import { SectionAccordion, SectionNav, SectionPane, type SettingsSection } from "./SettingsSections";
import { useScopeSettings } from "./useScopeSettings";
import { usePhoneLayout } from "./usePhoneLayout";
import { useSections } from "./useSections";
import { WindowFooter, WindowHeader } from "./WindowFrame";
import { MARGIN, placeWindow, type ScreenArea } from "./windowPlacement";
import { Advanced } from "./Advanced";
import { itemName, levelItemNames, nameWithoutOwn } from "../model/itemNames";
import "./PropertyWindow.css";

type PropertyWindowProps = {
  target: PropertyTarget;
  /** The plan, for its colours and defaults. */
  plan: Plan;
  editPlan: PlanEditor;
  onClose: () => void;
  /** On a phone held upright, where this is a sheet over the bottom of the window, told where its top is. */
  onSheetTop?: (top: number | undefined) => void;
  /** Opens the defaults editor, from the link to where an inherited value comes from. */
  onOpenDefaults?: OpenDefaults;
  /** Picks a roof's areas again with the roof tool, closing this window. */
  onChangeRoofOutline?: (roof: Roof) => void;
  /**
   * Set to a check of whether the window can be left for another item or closed, which asks first when that would lose
   * unapplied changes.
   */
  leaveRef?: MutableRefObject<(() => boolean) | undefined>;
  /** Picks a room's areas again with the outline tool, closing this window. */
  onChangeRoomOutline?: (room: Room) => void;
  /** Selects and edits a roof, from one of its edges. */
  onEditRoof?: (roof: Roof) => void;
  /** Where the plan is on the screen and, if it can be seen, the item in it, to open the window where it covers least. */
  findPlace?: () => { view: ScreenArea; item?: ScreenArea } | undefined;
  /** Whether to say how many of a room's joists float: the Unsupported joists plan integrity check. */
  checkJoists?: boolean;
  /** A room's or roof's setting to show and focus when the window opens, by its id in the defaults registry. */
  initialField?: string;
};

// Distinct from the defaults editor's, which can be open over this window with fields for the same settings
const SETTING_ID_PREFIX = "property-setting";
/** The start of the element ids of the item's other fields. */
const ID_PREFIX = "property";
type Values = PropertyDraft["values"];

type FieldsProps = { values: Values; errors: PropertyErrors; onChange: (values: Partial<Values>) => void };

const ErrorText = ({ field, error }: { field: string; error?: string }) =>
  error ? (
    <span className="setting-error" id={`${ID_PREFIX}-${field}-error`} role="alert">
      {error}
    </span>
  ) : null;

/** A field with its name beside it. */
const Field = ({
  field,
  label,
  unit,
  error,
  hint,
  wide = false,
  children,
}: {
  field: string;
  label: string;
  unit?: string;
  error?: string;
  /** Shown below, where it isn't obvious what the field does. */
  hint?: ReactNode;
  /** Whether it holds text or a choice, rather than a number. */
  wide?: boolean;
  children: ReactNode;
}) => {
  const { hover, focus, blur } = useContext(ActiveSettingContext);
  return (
    <div
      className={`setting-row${wide ? " has-select" : ""}`}
      onPointerEnter={(event) => event.pointerType === "mouse" && hover(field)}
      onPointerLeave={(event) => event.pointerType === "mouse" && hover(undefined)}
      onFocus={() => focus(field)}
      onBlur={blur}
    >
      <label htmlFor={`${ID_PREFIX}-${field}`}>
        {label}
        {unit && <span className="setting-unit"> {unit}</span>}
      </label>
      {children}
      {error && (
        <div className="setting-status">
          <ErrorText field={field} error={error} />
        </div>
      )}
      {hint && (
        <span className="setting-description" id={`${ID_PREFIX}-${field}-hint`}>
          {hint}
        </span>
      )}
    </div>
  );
};

/** A field of text, such as a name or an ID. */
const TextField = ({
  field,
  label,
  values,
  errors,
  onChange,
  autoFocus,
  placeholder,
}: FieldsProps & { field: "id" | "name"; label: string; autoFocus?: boolean; placeholder?: string }) => (
  <Field field={field} label={label} error={errors[field]} wide>
    <input
      id={`${ID_PREFIX}-${field}`}
      value={values[field] ?? ""}
      spellCheck={false}
      autoFocus={autoFocus}
      placeholder={placeholder}
      aria-invalid={!!errors[field]}
      aria-describedby={errors[field] ? `${ID_PREFIX}-${field}-error` : undefined}
      onChange={(event) => onChange({ [field]: event.target.value })}
    />
  </Field>
);

/** The item's id, folded away below its other details. */
const AdvancedId = (fields: FieldsProps) => (
  <Advanced failed={!!fields.errors.id}>
    <TextField field="id" label="ID" {...fields} />
  </Advanced>
);

type NumberFieldName = DistanceFieldName | "fontSize" | "rotation" | "pitch" | "overhang" | "eavesHeight";

const NumberField = ({
  field,
  label,
  unit = "mm",
  values,
  errors,
  onChange,
  placeholder,
  hint,
}: FieldsProps & { field: NumberFieldName; label: string; unit?: string; placeholder?: string; hint?: ReactNode }) => (
  <Field field={field} label={label} unit={unit} error={errors[field]} hint={hint}>
    <input
      id={`${ID_PREFIX}-${field}`}
      type="number"
      step="any"
      value={values[field] ?? ""}
      placeholder={placeholder}
      aria-invalid={!!errors[field]}
      aria-describedby={
        [errors[field] && `${ID_PREFIX}-${field}-error`, hint && `${ID_PREFIX}-${field}-hint`]
          .filter(Boolean)
          .join(" ") || undefined
      }
      onChange={(event) => onChange({ [field]: event.target.value })}
    />
  </Field>
);

/** A position in the plan, with X and Y on one line. */
const PositionField = ({
  label,
  name = "",
  x,
  y,
  values,
  errors,
  onChange,
}: FieldsProps & {
  label: string;
  /** What comes before X and Y in the fields' names for assistive technology. */
  name?: string;
  x: "startX" | "endX" | "positionX";
  y: "startY" | "endY" | "positionY";
}) => (
  <div className="setting-row property-position" role="group" aria-label={label}>
    <span>{label}</span>
    {(
      [
        [x, "X"],
        [y, "Y"],
      ] as const
    ).map(([field, axis]) => (
      <span key={field} className="property-axis">
        <span aria-hidden="true">{axis}</span>
        <input
          id={`${ID_PREFIX}-${field}`}
          type="number"
          step="any"
          aria-label={`${name}${axis} (mm)`}
          value={values[field] ?? ""}
          aria-invalid={!!errors[field]}
          aria-describedby={errors[field] ? `${ID_PREFIX}-${field}-error` : undefined}
          onChange={(event) => onChange({ [field]: event.target.value })}
        />
      </span>
    ))}
    {(errors[x] || errors[y]) && (
      <div className="setting-status">
        <ErrorText field={x} error={errors[x]} />
        <ErrorText field={y} error={errors[y]} />
      </div>
    )}
  </div>
);

const CheckField = ({
  label,
  checked,
  hint,
  onChange,
}: {
  label: string;
  checked: boolean;
  hint?: string;
  onChange: (checked: boolean) => void;
}) => {
  const id = `${ID_PREFIX}-${label.toLowerCase().replaceAll(" ", "-")}`;
  return (
    <div className="property-check">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        aria-describedby={hint && `${id}-hint`}
        onChange={(event) => onChange(event.target.checked)}
      />
      <label htmlFor={id}>{label}</label>
      {hint && (
        <span className="setting-description" id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </div>
  );
};

/** How a field that inherits when blank shows: the item's own value, or the one it inherits and where from. */
const inheritedView = (
  value: string | undefined,
  inherited: { value: string | number; source: SettingSource },
  nameOf: (value: string) => string = String,
): FieldView => {
  const own = (value ?? "").trim() !== "";
  const inheritedText = nameOf(String(inherited.value));
  return {
    value: value ?? "",
    valueText: own ? nameOf(value!) : "",
    placeholder: own ? nameOf(value!) : inheritedText,
    mixed: false,
    ownCount: own ? 1 : 0,
    itemCount: 1,
    mixedValues: [],
    // A built-in choice is given by name, which the field already shows
    ...(own
      ? {}
      : {
          source:
            inherited.source.kind === "builtIn" && inherited.source.name === inheritedText
              ? { kind: "builtIn" as const }
              : inherited.source,
        }),
    inherited: inheritedText,
  };
};

/** Fields that inherit when blank, laid out as the settings of rooms and in the defaults are. */
const InheritedFields = ({
  title,
  fields,
  errors,
  onChange,
  onOpenDefaults,
  plan,
}: {
  title: string;
  fields: readonly { setting: SettingSpec; view: FieldView }[];
  errors: PropertyErrors;
  onChange: (values: Partial<Values>) => void;
  onOpenDefaults?: OpenDefaults;
  plan: Plan;
}) => (
  <SettingGroups
    title={title}
    // Described as in the defaults
    settings={fields.map(({ setting }) => ({
      ...setting,
      description: setting.defaultsField && defaultsFieldById.get(setting.defaultsField)?.description,
    }))}
    views={new Map(fields.map(({ setting, view }) => [setting.id, view]))}
    errors={errors}
    setField={(field, value) => onChange({ [field]: value })}
    onOpenDefaults={onOpenDefaults}
    colours={availableColours(plan.colours)}
  />
);

type OwnFieldsProps = FieldsProps & { plan: Plan; onOpenDefaults?: OpenDefaults; autoFocus: boolean };

/** A wall's own fields: what it is, where it is, and its framing, or for a glazed wall, its frame's members. */
const WallFields = ({
  target,
  plan,
  onOpenDefaults,
  autoFocus,
  ...fields
}: OwnFieldsProps & { target: Extract<PropertyTarget, { kind: "wall" }> }) => {
  const { values, errors, onChange } = fields;
  const wall = target.item;
  const choose = (type: WallType) => {
    const losing =
      type === wall.type
        ? undefined
        : type === "glazed"
          ? wall.openings.length > 0
            ? `its ${wall.openings.length === 1 ? "opening" : `${wall.openings.length} openings`}`
            : undefined
          : wall.frame && (wall.frame.rows ?? wall.frame.columns ?? wall.frame.item)
            ? "what its frame holds"
            : undefined;
    if (losing && !window.confirm(`Applying this will remove ${losing}. Continue?`)) return;
    onChange({
      wallType: type,
      // The other type's settings go
      ...(type === "glazed" ? { studCentreSpacing: "", blockingRows: "" } : { material: "", memberWidth: "" }),
    });
  };
  const type = values.wallType ?? wall.type;
  const glazed = type === "glazed";
  // Blank inherits the material
  const material = values.material || inheritedMaterial(target).value;
  const framing = (field: "studCentreSpacing" | "blockingRows" | "memberWidth", label: string) => ({
    setting: {
      id: field,
      label,
      kind: field === "blockingRows" ? ("count" as const) : ("length" as const),
      defaultsField: `wall.${type}.${field}`,
    },
    view: inheritedView(values[field], inheritedWallSetting(target, field, type, material)),
  });
  const width = {
    setting: {
      id: "width",
      label: glazed ? "Depth" : "Width",
      fullLabel: glazed ? "Frame depth" : "Framing width",
      defaultsField: `wall.${type}.width`,
    },
    view: inheritedView(values.width, inheritedWidth(target, type)),
  };
  const materialNames = new Map<string, string>(glazedMaterialOptions);
  // An attic wall is framed where it stands over a roof's gable (`gableWalls`)
  const framed = !values.virtual;
  return (
    <>
      <div className="setting-column">
        <FieldGroup title="Wall">
          <TextField
            field="name"
            label="Name"
            autoFocus={autoFocus}
            placeholder={nameWithoutOwn(target.item)}
            {...fields}
          />
          <Field field="wallType" label="Type" wide>
            <select
              id={`${ID_PREFIX}-wallType`}
              value={type}
              onChange={(event) => choose(event.target.value as WallType)}
            >
              <option value="timberFramed">Timber-framed</option>
              <option value="glazed">Glazed</option>
            </select>
          </Field>
          <CheckField
            label="Virtual"
            checked={values.virtual ?? false}
            hint="Marks the edge of a room or roof, where nothing is built."
            onChange={(virtual) => onChange({ virtual })}
          />
          <CheckField
            label="Attic"
            checked={values.attic ?? false}
            hint="Drawn in 3D only as a gable's own wall, over the wall below. Hidden in 2D unless its layer is shown."
            onChange={(attic) => onChange({ attic })}
          />
          <AdvancedId {...fields} />
        </FieldGroup>
        <EndsFields {...fields} />
      </div>
      <InheritedFields
        title={glazed ? "Frame members" : "Framing"}
        plan={plan}
        errors={errors}
        onChange={onChange}
        onOpenDefaults={onOpenDefaults}
        fields={
          glazed
            ? [
                {
                  setting: {
                    id: "material",
                    label: "Material",
                    fullLabel: "Frame material",
                    kind: "choice",
                    options: glazedMaterialOptions,
                    defaultsField: "wall.glazed.material",
                  },
                  view: inheritedView(
                    values.material,
                    inheritedMaterial(target),
                    (value) => materialNames.get(value) ?? value,
                  ),
                },
                width,
                ...(framed ? [framing("memberWidth", "Member width")] : []),
              ]
            : [
                width,
                ...(framed
                  ? [framing("studCentreSpacing", "Stud centres"), framing("blockingRows", "Blocking rows")]
                  : []),
              ]
        }
      />
    </>
  );
};

/** Where a wall or fence starts and ends. */
const EndsFields = (fields: FieldsProps) => (
  <FieldGroup title="Position" source="mm">
    <PositionField label="Start" name="Start " x="startX" y="startY" {...fields} />
    <PositionField label="End" name="End " x="endX" y="endY" {...fields} />
  </FieldGroup>
);

const FenceFields = ({
  target,
  plan,
  onOpenDefaults,
  autoFocus,
  ...fields
}: OwnFieldsProps & { target: Extract<PropertyTarget, { kind: "fence" }> }) => {
  const { values, errors, onChange } = fields;
  return (
    <>
      <div className="setting-column">
        <FieldGroup title="Fence">
          <TextField
            field="name"
            label="Name"
            autoFocus={autoFocus}
            placeholder={nameWithoutOwn(target.item)}
            {...fields}
          />
          <NumberField field="height" label="Height" placeholder="None" {...fields} />
          <AdvancedId {...fields} />
        </FieldGroup>
        <EndsFields {...fields} />
      </div>
      <InheritedFields
        title="Finish"
        plan={plan}
        errors={errors}
        onChange={onChange}
        onOpenDefaults={onOpenDefaults}
        fields={[
          { setting: { id: "width", label: "Width" }, view: inheritedView(values.width, inheritedWidth(target)) },
          {
            setting: { id: "colour", label: "Colour", kind: "colour", defaultsField: "fence.colour" },
            view: inheritedView(
              values.colour,
              inheritedFenceColour(plan),
              (id) => findColour(plan.colours, id)?.name ?? id,
            ),
          },
        ]}
      />
    </>
  );
};

/** The mountings of a light on a ceiling, and their names. */
const mountOptions = [
  ["surface", "On the ceiling"],
  ["recessed", "Recessed (downlight)"],
  ["pendant", "Pendant"],
] as const;

/** A light's own fields: where it is, how it is mounted, and its brightness and colour. */
const LightFields = ({ light, plan, onOpenDefaults, autoFocus, ...fields }: OwnFieldsProps & { light: FixedLight }) => {
  const { values, errors, onChange } = fields;
  return (
    <>
      <FieldGroup title="Light">
        <TextField field="name" label="Name" placeholder={nameWithoutOwn(light)} {...fields} />
        {light instanceof CeilingLight ? (
          <>
            <Field field="mount" label="Mounting" wide>
              <select
                id={`${ID_PREFIX}-mount`}
                value={values.mount ?? "surface"}
                autoFocus={autoFocus}
                onChange={(event) => onChange({ mount: event.target.value as CeilingLightMount })}
              >
                {mountOptions.map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            {values.mount === "pendant" && (
              <NumberField
                label="Drop below ceiling"
                field="drop"
                placeholder={String(DEFAULT_PENDANT_DROP_MM)}
                {...fields}
              />
            )}
            <PositionField label="Position" x="positionX" y="positionY" {...fields} />
          </>
        ) : (
          <>
            <Field field="wall" label="Wall" wide>
              <input id={`${ID_PREFIX}-wall`} value={light.wall ? itemName(light.wall) : ""} readOnly />
            </Field>
            <Field field="face" label="Face" wide>
              <select
                id={`${ID_PREFIX}-face`}
                value={values.face ?? "A"}
                autoFocus={autoFocus}
                onChange={(event) => onChange({ face: event.target.value as WallFace })}
              >
                <option value="A">A{faceRoomName(light, "A")}</option>
                <option value="B">B{faceRoomName(light, "B")}</option>
              </select>
            </Field>
            <NumberField
              label="Distance along wall"
              field="distanceAlongWall"
              hint="From the wall's start."
              {...fields}
            />
            <NumberField
              label="Height of centre"
              field="distanceFromFloor"
              placeholder={String(DEFAULT_WALL_LIGHT_HEIGHT_MM)}
              {...fields}
            />
          </>
        )}
        <AdvancedId {...fields} />
      </FieldGroup>
      <InheritedFields
        title="Output"
        plan={plan}
        errors={errors}
        onChange={onChange}
        onOpenDefaults={onOpenDefaults}
        fields={[
          {
            setting: { id: "lumens", label: "Brightness", kind: "lumens", defaultsField: "light.lumens" },
            view: inheritedView(values.lumens, inheritedLightSetting(light, "lumens")),
          },
          {
            setting: {
              id: "colourTemperature",
              label: "Colour temperature",
              kind: "kelvin",
              defaultsField: "light.colourTemperature",
            },
            view: inheritedView(values.colourTemperature, inheritedLightSetting(light, "colourTemperature")),
          },
        ]}
      />
    </>
  );
};

/** ", facing the Lounge", for the room against a face of a wall light's wall, where it is. */
const faceRoomName = (light: WallLight, face: WallFace) => {
  const room = light.wall?.roomAgainst(face, light.distanceAlongWall.metres);
  return room ? `, facing the ${room.name}` : ", facing outside";
};

const RoomLabelFields = ({ room, autoFocus, ...fields }: FieldsProps & { room: Room; autoFocus: boolean }) => (
  <>
    <FieldGroup title="Text">
      <Field field="labelText" label="Label text" wide hint="Blank shows the room's name.">
        <textarea
          id={`${ID_PREFIX}-labelText`}
          aria-describedby={`${ID_PREFIX}-labelText-hint`}
          rows={3}
          value={fields.values.labelText ?? ""}
          placeholder={room.name}
          autoFocus={autoFocus}
          onChange={(event) => fields.onChange({ labelText: event.target.value })}
        />
      </Field>
    </FieldGroup>
    <FieldGroup title="Appearance">
      <NumberField
        field="fontSize"
        label="Font size"
        placeholder="Automatic"
        hint="At the plan's scale, so it grows as you zoom in."
        {...fields}
      />
      <NumberField field="rotation" label="Rotation" unit="°" placeholder="0" hint="Anticlockwise." {...fields} />
    </FieldGroup>
  </>
);

/** The pitch and overhangs a roof's edges inherit when neither they nor the roof set them. */
const roofDefaults = (roof: Roof) => {
  const scopes = roof.defaultsScopes();
  return {
    pitch: resolveDefault(scopes, "roof", "pitch") ?? BUILT_IN_ROOF_PITCH_DEGREES,
    eaves: resolveDefault(scopes, "roof", "eavesOverhang") ?? BUILT_IN_EAVES_OVERHANG_MM,
    gable: resolveDefault(scopes, "roof", "gableOverhang") ?? BUILT_IN_GABLE_OVERHANG_MM,
  };
};

/** How many of a room's joists have an end that nothing carries, shown red in the plan and the 3D view. */
const FloatingJoistsWarning = ({ room }: { room: Room }) => {
  const count = useMemo(() => (room.level ? (floatingJoists(room.level).get(room)?.length ?? 0) : 0), [room]);
  if (count === 0) return null;
  return (
    <p className="property-warning" role="note">
      {count === 1 ? "1 joist has" : `${count} joists have`} a floating end: no wall below carries it within{" "}
      {JOIST_END_ALLOWANCE * 1000} mm of the end.
    </p>
  );
};

/** What a roof's eaves height is when it is left blank, and why. */
const blankEaves = (roof: Roof) => {
  if (roof.soffit()?.height) return "Blank is worked out from the soffit height, in Roofing and trim.";
  return roof.placedEavesHeight.metres < roof.level.height.metres
    ? "Blank is the highest that fits the soffit under the trusses."
    : "Blank is the floor of the level above.";
};

/** A roof's shape: its pitch, overhang and eaves height, and each edge's. */
const RoofShapeFields = ({ roof, edited, ...fields }: FieldsProps & { roof: Roof; edited: Roof }) => {
  const names = levelItemNames(roof.level);
  const { values, onChange } = fields;
  const inherited = roofDefaults(roof);
  const placedSoffit = roof.placedSoffitProblem;
  const soffitProblems = [...roof.soffitProblems(), ...(placedSoffit ? [placedSoffit] : [])];
  const eavesLip = Math.round((roof.eavesLip?.metres ?? 0) * 1000);
  const lipDiffers = eavesLip >= 0 && !!roof.eavesLip && eavesLip !== roof.soffit()?.lip.toJson();
  const roofPitch = values.pitch?.trim() ? values.pitch : String(inherited.pitch);
  const roofOverhang = values.overhang?.trim();
  const edges = values.edges ?? [];
  const setEdge = (index: number, change: Partial<RoofEdgeValues>) =>
    onChange({ edges: edges.map((edge, other) => (other === index ? { ...edge, ...change } : edge)) });
  return (
    <>
      <FieldGroup title="Whole roof">
        <NumberField field="pitch" label="Pitch" unit="°" placeholder={String(inherited.pitch)} {...fields} />
        <NumberField
          field="overhang"
          label="Overhang"
          placeholder={
            inherited.eaves === inherited.gable ? String(inherited.eaves) : `${inherited.eaves} / ${inherited.gable}`
          }
          hint="Out from the cladding's face. Blank uses the eaves / verge defaults."
          {...fields}
        />
      </FieldGroup>
      <FieldGroup title="Eaves">
        <NumberField
          field="eavesHeight"
          label="Eaves height"
          placeholder={String(edited.inheritedEavesHeight.toJson())}
          hint={`From the level's floor to the top of the fascia. ${blankEaves(edited)}`}
          {...fields}
        />
        {lipDiffers && (
          <p className="setting-description">
            The fascia's lip below the soffit is {eavesLip} mm, from the eaves and soffit heights.
          </p>
        )}
        {soffitProblems.map((problem) => (
          <p className="property-warning" role="status" key={problem}>
            {problem}
          </p>
        ))}
      </FieldGroup>
      <FieldGroup title="Edges" wide>
        <table className="property-roof-edges">
          <thead>
            <tr>
              <th className="property-roof-edge-wall">Wall</th>
              <th className="property-roof-edge-type">Edge</th>
              <th>Pitch (°)</th>
              <th>Overhang</th>
            </tr>
          </thead>
          <tbody>
            {roof.edges.map((edge, index) => {
              const value = edges[index];
              const wall = names.get(edge.wall) ?? edge.wall.id;
              if (!value) return null;
              return (
                <tr key={index}>
                  <td className="property-roof-edge-wall" title={wall}>
                    {wall}
                  </td>
                  <td>
                    <select
                      aria-label={`Edge on ${wall}`}
                      value={value.type}
                      onChange={(event) => setEdge(index, { type: event.target.value as RoofEdgeType })}
                    >
                      <option value="sloped">Sloped</option>
                      <option value="gable">Gable</option>
                    </select>
                  </td>
                  <td>
                    <input
                      type="number"
                      step="any"
                      aria-label={`Pitch of the edge on ${wall}`}
                      value={value.pitch}
                      disabled={value.type === "gable"}
                      placeholder={value.type === "gable" ? "" : roofPitch}
                      onChange={(event) => setEdge(index, { pitch: event.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      step="1"
                      aria-label={`Overhang of the edge on ${wall}`}
                      value={value.overhang}
                      placeholder={roofOverhang || String(value.type === "gable" ? inherited.gable : inherited.eaves)}
                      onChange={(event) => setEdge(index, { overhang: event.target.value })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="setting-description">Edges in line count as one, set by the longest.</p>
      </FieldGroup>
    </>
  );
};

const SOFFIT_HEIGHT = "roof.soffit.height";

/** A roof as the edits to its settings and shape would leave it, to show the heights worked out from them. */
const editedRoof = (roof: Roof, values: Values, { pending }: ReturnType<typeof useScopeSettings>) => {
  // A number that can't be applied counts as blank
  const number = (text: string | undefined, valid: (value: number) => boolean) => {
    const value = text?.trim() ? Number(text) : NaN;
    return Number.isFinite(value) && valid(value) ? value : undefined;
  };
  const pitch = (text: string | undefined) => number(text, (value) => value > 0 && value < 90);
  const length = (text: string | undefined) => {
    const value = number(text, (value) => value >= 0);
    return value === undefined ? undefined : Distance.fromJson(value);
  };
  return new Roof(
    roof.id,
    roof.name,
    roof.level,
    roof.edges.map((edge, index) => {
      const own = values.edges?.[index];
      return own ? new RoofEdge(edge.wall, own.type, pitch(own.pitch), length(own.overhang)) : edge;
    }),
    pitch(values.pitch),
    length(values.overhang),
    length(values.eavesHeight),
    pending as JsonRoofDefaults | undefined,
  );
};

/** A roof's settings, with the height its soffit is placed at where no soffit height is set. */
const withPlacedSoffit = (edited: Roof, views: ReturnType<typeof useScopeSettings>["views"]) => {
  const view = views.get(SOFFIT_HEIGHT);
  const soffit = edited.soffit();
  // A height set by the level, building or plan is shown as any inherited value is
  if (!view || !soffit || Number.isFinite(Number(view.inherited || NaN))) return views;
  const eaves = edited.eavesHeight ?? edited.placedEavesHeight;
  const placed = String(eaves.minus(edited.fascia().depth).plus(soffit.lip).toJson());
  const lowered = !edited.eavesHeight && edited.placedEavesHeight.metres < edited.level.height.metres;
  const name = lowered ? "as high as fits under the trusses" : "placed down from the eaves";
  return new Map(views).set(SOFFIT_HEIGHT, {
    ...view,
    inherited: placed,
    ...(view.ownCount === 0 ? { placeholder: placed, source: { kind: "builtIn" as const, name } } : {}),
  });
};

/** A note that a roof's trusses aren't drawn, if they can't be. */
const valleyNote = (roof: Roof) => {
  const geometry = roof.framing() && roofGeometry(roof);
  return geometry && !hasNoValleys(geometry) ? (
    <p className="property-warning" role="status">
      Trusses can't yet be drawn under a roof with valleys, so only its purlins are.
    </p>
  ) : undefined;
};

/** A line about a roof's shape, below its section's name. */
const roofShapeSummary = (roof: Roof, values: Values) => {
  const inherited = roofDefaults(roof);
  const shown = (text: string | undefined, fallback: string) => (text?.trim() ? text : fallback);
  return `${shown(values.pitch, String(inherited.pitch))}° · overhang ${shown(
    values.overhang,
    `${inherited.eaves}/${inherited.gable}`,
  )} · ${roof.edges.length} edges`;
};

/** The member width of the frame being edited, in metres: the draft's own, or else what it inherits. */
const frameMember = (target: Extract<PropertyTarget, { kind: "wall" }>, values: Values) => {
  const own = Number((values.memberWidth ?? "").trim());
  if ((values.memberWidth ?? "").trim() !== "" && Number.isFinite(own) && own > 0) return own / 1000;
  const material = values.material || inheritedMaterial(target).value;
  return inheritedWallSetting(target, "memberWidth", "glazed", material).value / 1000;
};

/** What the window is about: the item's name, what it is, and where. */
const describe = (target: PropertyTarget): { title: string; kind: string; place: string } => {
  const placeOf = (level?: { name: string; building?: { name: string } }) =>
    [level?.building?.name, level?.name].filter(Boolean).join(" › ");
  switch (target.kind) {
    case "building":
      return { title: target.item.name, kind: "Building", place: "" };
    case "level":
      return { title: target.item.name, kind: "Level", place: target.item.building?.name ?? "" };
    case "room":
      return { title: target.item.name, kind: "Room", place: placeOf(target.item.level) };
    case "roomLabel":
      return { title: target.item.name, kind: "Room label", place: placeOf(target.item.level) };
    case "roof":
      return { title: target.item.name, kind: "Roof", place: placeOf(target.item.level) };
    case "roofEdge":
      return { title: `Edge of ${target.item.roof.name}`, kind: "Roof edge", place: placeOf(target.item.level) };
    case "wall":
      return { title: itemName(target.item), kind: "Wall", place: placeOf(target.item.level) };
    case "fence":
      return { title: itemName(target.item), kind: "Fence", place: "" };
    case "light": {
      const light = target.item;
      return light instanceof CeilingLight
        ? { title: itemName(light), kind: "Ceiling light", place: placeOf(light.level) }
        : { title: itemName(light), kind: "Wall light", place: placeOf(light.wall?.level) };
    }
  }
};

const sameValues = (a: Values, b: Values) => JSON.stringify(a) === JSON.stringify(b);

export const PropertyWindow = ({
  target,
  plan,
  editPlan,
  onClose,
  onSheetTop,
  onOpenDefaults,
  onChangeRoofOutline,
  onChangeRoomOutline,
  onEditRoof,
  leaveRef,
  findPlace,
  checkJoists = false,
  initialField,
}: PropertyWindowProps) => {
  // A room's and a roof's own settings, such as a room's wall lining and a roof's roofing, beside its other fields
  const settingsOwner = target.kind === "room" || target.kind === "roof" ? target.item : undefined;
  const settings = useScopeSettings(settingsOwner, plan);
  const sectionOf = (field: string | undefined) =>
    field === undefined ? undefined : defaultsFieldById.get(field)?.section;
  // The section shown stays as other items are edited, to set the same things on each
  const { active, open, show, toggle } = useSections(
    sectionOf(initialField) ?? (target.kind === "roof" ? "shape" : "details"),
  );
  const [shown, setShown] = useState({ item: target.item, field: initialField });
  if (shown.item !== target.item || shown.field !== initialField) {
    setShown({ item: target.item, field: initialField });
    const section = sectionOf(initialField);
    if (section) show(section);
  }
  useEffect(() => {
    if (initialField === undefined) return;
    const element = document.getElementById(fieldId(initialField, SETTING_ID_PREFIX));
    element?.focus();
    element?.scrollIntoView?.({ block: "nearest" });
  }, [initialField, target.item]);

  const [editor, setEditor] = useState<{ draft: PropertyDraft; errors: PropertyErrors }>(() => ({
    draft: createPropertyDraft(target),
    errors: {},
  }));
  const { draft, errors } = editor;
  const changed = changedValues(draft).length;
  // Another item starts a new draft, and so does this one changing in the plan while nothing is edited here, as when
  // its ends are dragged
  const current = createPropertyDraft(target);
  if (
    draft.target.item !== target.item ||
    draft.target.kind !== target.kind ||
    (changed === 0 && !sameValues(draft.initialValues, current.initialValues))
  ) {
    setEditor({ draft: current, errors: {} });
  }

  const phone = usePhoneLayout();
  const sheetRef = useRef<HTMLElement>(null);
  const [position, setPosition] = useState({ x: 288, y: 88 });
  const activeSetting = useActiveSetting(initialField);
  const movedRef = useRef(false);
  const findPlaceRef = useRef(findPlace);
  useLayoutEffect(() => {
    findPlaceRef.current = findPlace;
  });
  // Opens where it covers least of the item, unless it has been moved
  useLayoutEffect(() => {
    const window = sheetRef.current;
    const place = findPlaceRef.current?.();
    if (phone || !window || !place || movedRef.current) return;
    setPosition(placeWindow({ width: window.offsetWidth, height: window.offsetHeight }, place.view, place.item));
  }, [phone, target.item]);

  const dragOriginRef = useRef<{ pointerX: number; pointerY: number; windowX: number; windowY: number } | undefined>(
    undefined,
  );
  const dragCleanupRef = useRef<() => void>(() => undefined);
  const startDrag = (event: MouseEvent) => {
    movedRef.current = true;
    dragOriginRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      windowX: position.x,
      windowY: position.y,
    };
    const drag = (moveEvent: globalThis.MouseEvent) => {
      const dragOrigin = dragOriginRef.current;
      if (!dragOrigin) return;
      setPosition({
        x: dragOrigin.windowX + moveEvent.clientX - dragOrigin.pointerX,
        y: dragOrigin.windowY + moveEvent.clientY - dragOrigin.pointerY,
      });
    };
    const stopDrag = () => {
      dragOriginRef.current = undefined;
      window.removeEventListener("mousemove", drag);
      window.removeEventListener("mouseup", stopDrag);
      dragCleanupRef.current = () => undefined;
    };
    dragCleanupRef.current();
    window.addEventListener("mousemove", drag);
    window.addEventListener("mouseup", stopDrag);
    dragCleanupRef.current = stopDrag;
  };

  useEffect(() => () => dragCleanupRef.current(), []);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!phone || !sheet || !onSheetTop) return;
    const report = () => {
      // Held sideways, the sheet only covers one side
      const { top, width } = sheet.getBoundingClientRect();
      onSheetTop(width >= window.innerWidth ? top : undefined);
    };
    const observer = new ResizeObserver(report);
    observer.observe(sheet);
    // The keyboard moves the sheet
    const viewport = window.visualViewport;
    const reportMoved = () => requestAnimationFrame(report);
    viewport?.addEventListener("resize", reportMoved);
    return () => {
      viewport?.removeEventListener("resize", reportMoved);
      observer.disconnect();
      onSheetTop(undefined);
    };
  }, [phone, onSheetTop]);

  const updateValues = (values: Partial<Values>) => {
    setEditor((current) => ({
      draft: { ...current.draft, values: { ...current.draft.values, ...values } },
      errors: Object.fromEntries(Object.entries(current.errors).filter(([field]) => !(field in values))),
    }));
  };

  const apply = (close: boolean) => {
    let errors = applyPropertyDraft(draft, editPlan);
    let settingsApplied = false;
    // A roof's new eaves height may fit only its new soffit height, which is one of its settings
    if (errors.eavesHeight && settings.draft[SOFFIT_HEIGHT] !== undefined && settings.apply(editPlan).ok) {
      settingsApplied = true;
      errors = applyPropertyDraft(draft, editPlan);
    }
    if (Object.keys(errors).length > 0) {
      setEditor({ draft, errors });
      show(errors.pitch || errors.overhang || errors.eavesHeight ? "shape" : "details");
      return;
    }
    const applied = settingsApplied ? { ok: true as const } : settings.apply(editPlan);
    if (!applied.ok) {
      setEditor({ draft: createPropertyDraft(target), errors: {} });
      const section = sectionOf(applied.fields[0]);
      if (section) show(section);
    } else if (close) {
      onClose();
    } else {
      setEditor({ draft: createPropertyDraft(target), errors: {} });
    }
  };
  const revert = () => {
    settings.revert();
    setEditor({ draft: createPropertyDraft(target), errors: {} });
  };

  // Closing or editing something else loses the draft
  const { title, kind, place } = describe(target);
  const changes = changed + Object.keys(settings.draft).length;
  const canLeave = () => changes === 0 || window.confirm(`Discard unapplied changes to ${title}?`);
  const canLeaveRef = useRef(canLeave);
  useEffect(() => {
    canLeaveRef.current = canLeave;
  });
  useEffect(() => {
    if (!leaveRef) return;
    leaveRef.current = () => canLeaveRef.current();
    return () => {
      leaveRef.current = undefined;
    };
  }, [leaveRef]);
  const close = () => {
    if (canLeave()) onClose();
  };

  const { values } = draft;
  const fields = { values, errors, onChange: updateValues };
  const autoFocus = !phone && initialField === undefined;
  const glazed = target.kind === "wall" && values.wallType === "glazed";
  // A glazed wall's window is wider, so one that becomes glazed moves back in from the right of the screen
  useLayoutEffect(() => {
    const width = sheetRef.current?.offsetWidth;
    if (phone || !glazed || !width) return;
    const furthest = Math.max(MARGIN, document.documentElement.clientWidth - MARGIN - width);
    setPosition((from) => (from.x > furthest ? { ...from, x: furthest } : from));
  }, [phone, glazed]);
  const edited = target.kind === "roof" ? editedRoof(target.item, values, settings) : undefined;
  // Shows and focuses the setting or field that a part of the roof's diagram stands for
  const pick = (id: string) => {
    const section = sectionOf(id);
    show(section ?? "shape");
    setTimeout(() => {
      const element = document.getElementById(fieldId(id, section ? SETTING_ID_PREFIX : ID_PREFIX));
      element?.focus();
      element?.scrollIntoView?.({ block: "nearest" });
    });
  };
  const roofDiagram = edited && (
    <RoofDiagram
      roof={edited}
      highlight={activeSetting.highlighted === undefined ? [] : [activeSetting.highlighted]}
      onPick={pick}
    />
  );

  let details: ReactNode;
  const sections: SettingsSection[] = [];
  if (target.kind === "building") {
    details = (
      <FieldGroup>
        <TextField field="name" label="Name" autoFocus={autoFocus} {...fields} />
        <NumberField
          field="heightAboveGround"
          label="Height above ground"
          placeholder="0"
          hint="Up to the lowest level's structural floor."
          {...fields}
        />
        <AdvancedId {...fields} />
      </FieldGroup>
    );
  } else if (target.kind === "level") {
    details = (
      <FieldGroup>
        <TextField field="name" label="Name" autoFocus={autoFocus} {...fields} />
        <NumberField
          field="totalHeight"
          label="Total height"
          placeholder={String(target.item.workedOutHeight.toJson())}
          hint="From this level's structural floor to the next's. Blank works it out from the ceiling and the floor above."
          {...fields}
        />
        {onOpenDefaults && (
          <button type="button" className="button" onClick={() => onOpenDefaults(target.item)}>
            Defaults for this level…
          </button>
        )}
        <AdvancedId {...fields} />
      </FieldGroup>
    );
  } else if (target.kind === "room") {
    details = (
      <>
        <FieldGroup title="Details">
          <TextField field="name" label="Name" autoFocus={autoFocus} {...fields} />
          <CheckField
            label="Outdoors"
            checked={values.outdoor ?? false}
            hint="Like a verandah or deck: walls against it are exterior."
            onChange={(outdoor) => updateValues({ outdoor })}
          />
          <CheckField
            label="Attic space"
            checked={values.attic ?? false}
            hint="Inside the roof: walls against it are exterior."
            onChange={(attic) => updateValues({ attic })}
          />
          {onChangeRoomOutline && (
            <button
              type="button"
              className="button"
              onClick={() => {
                if (canLeave()) onChangeRoomOutline(target.item);
              }}
            >
              Change outline…
            </button>
          )}
          <AdvancedId {...fields} />
        </FieldGroup>
        {checkJoists && <FloatingJoistsWarning room={target.item} />}
      </>
    );
    sections.push({
      id: "details",
      name: "Details",
      summary: values.outdoor ? "Outdoors" : values.attic ? "Attic space" : "Indoors",
      content: details,
    });
  } else if (target.kind === "roof") {
    details = (
      <FieldGroup title="Details">
        <TextField field="name" label="Name" autoFocus={autoFocus} {...fields} />
        {onChangeRoofOutline && (
          <button
            type="button"
            className="button"
            onClick={() => {
              if (canLeave()) onChangeRoofOutline(target.item);
            }}
          >
            Change outline…
          </button>
        )}
        <AdvancedId {...fields} />
      </FieldGroup>
    );
    sections.push(
      { id: "details", name: "Details", summary: "Name and outline", content: details },
      {
        id: "shape",
        name: "Shape",
        summary: roofShapeSummary(target.item, values),
        columns: true,
        content: (
          <>
            {phone && roofDiagram}
            <RoofShapeFields roof={target.item} edited={edited!} {...fields} />
          </>
        ),
      },
    );
  } else if (target.kind === "roofEdge") {
    details = (
      <RoofEdgeDetails
        edge={target.item}
        onEditRoof={
          onEditRoof &&
          ((roof) => {
            // Where its overhangs are, which place its edges
            show("shape");
            onEditRoof(roof);
          })
        }
      />
    );
  } else if (target.kind === "roomLabel") {
    details = <RoomLabelFields room={target.item} autoFocus={autoFocus} {...fields} />;
  } else {
    const own = { ...fields, plan, onOpenDefaults, autoFocus };
    details =
      target.kind === "wall" ? (
        <WallFields target={target} {...own} />
      ) : target.kind === "fence" ? (
        <FenceFields target={target} {...own} />
      ) : (
        <LightFields light={target.item} {...own} />
      );
  }
  if (settingsOwner) {
    sections.push(
      ...scopeSections({
        sections: defaultsPageSections.general,
        sectionNames: itemSectionNames,
        fields: settings.applyingFields,
        notes: { trim: settings.trimNote, framing: target.kind === "roof" ? valleyNote(target.item) : undefined },
        views: edited ? withPlacedSoffit(edited, settings.views) : settings.views,
        errors: settings.errors,
        setField: settings.setField,
        onOpenDefaults,
        colours: availableColours(plan.colours),
        materials: plan.materials,
        tables: !phone,
      }).map((section) => ({
        ...section,
        content: <FieldIdPrefix value={SETTING_ID_PREFIX}>{section.content}</FieldIdPrefix>,
      })),
    );
  }
  const section = sections.find(({ id }) => id === active) ?? sections[0];
  const formError = errors.form ?? settings.errors.form;
  const layout = glazed
    ? "has-frame"
    : section
      ? `has-sections${target.kind === "roof" && !phone ? " has-diagram" : ""}`
      : target.kind === "building" || target.kind === "level" || target.kind === "roofEdge"
        ? "is-small is-one-column"
        : "";

  return (
    <section
      ref={sheetRef}
      className={`property-window settings-fields ${layout}`}
      // Kept above the bottom of the screen, so that its buttons can be reached
      style={
        phone
          ? undefined
          : { left: position.x, top: position.y, maxHeight: `calc(100vh - ${Math.max(0, position.y) + 12}px)` }
      }
      aria-label={`${title}, ${kind.toLowerCase()}`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Only for this window, not also for the selection or the tool in use
        event.stopPropagation();
        close();
      }}
    >
      <WindowHeader
        title={title}
        context={[kind, place].filter(Boolean).join(" · ")}
        closeLabel="Close properties"
        onClose={close}
        onDragStart={phone ? undefined : startDrag}
      />
      <form
        className="property-window-body"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          apply(true);
        }}
      >
        <FieldIdPrefix value={ID_PREFIX}>
          <ActiveSettingContext value={activeSetting.active}>
            {phone ? (
              <div className="property-window-main">
                {details}
                <SectionAccordion
                  sections={sections.filter(({ id }) => id !== "details")}
                  open={open}
                  onToggle={toggle}
                />
                {glazed && <WallFrame target={target} {...fields} />}
              </div>
            ) : (
              <div className="property-window-main">
                {section && <SectionNav label="Sections" sections={sections} active={section.id} onSelect={show} />}
                <SectionPane name={section?.name ?? "Details"} columns={section ? !!section.columns : true}>
                  {section?.content ?? details}
                </SectionPane>
                {roofDiagram}
                {/* Beside the other fields */}
                {glazed && <WallFrame target={target} {...fields} />}
              </div>
            )}
          </ActiveSettingContext>
        </FieldIdPrefix>
        {formError && (
          <p className="setting-error property-form-error" role="alert">
            {formError}
          </p>
        )}
        {target.kind === "roofEdge" ? (
          <footer className="window-footer">
            <span />
            <button type="submit" className="button is-primary">
              Close
            </button>
          </footer>
        ) : (
          <WindowFooter changes={changes} onRevert={revert} onApply={() => apply(false)} />
        )}
      </form>
    </section>
  );
};

/** A section through a roof's eaves, with the sums that give its heights. */
const RoofDiagram = (props: { roof: Roof; highlight: readonly string[]; onPick: (id: string) => void }) => (
  <section className="property-roof-diagram" aria-label="Diagram">
    <h4>Section · eaves</h4>
    <RoofSection {...props} />
    {roofHeightSums(props.roof).map((sum) => (
      <p key={sum}>{sum}</p>
    ))}
    <p className="setting-description">Millimetres above the level's floor, to scale.</p>
  </section>
);

/** What a glazed wall's frame holds. */
const WallFrame = ({
  target,
  values,
  onChange,
}: FieldsProps & { target: Extract<PropertyTarget, { kind: "wall" }> }) => (
  <FrameSection
    wall={target.item}
    member={frameMember(target, values)}
    frame={values.frame ?? {}}
    onChange={(frame) => onChange({ frame })}
  />
);
