import { GripVertical, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type MutableRefObject } from "react";
import { floatingJoists, JOIST_END_ALLOWANCE } from "../model/geom/joistSupport";
import type { Room } from "../model/Room";
import { availableColours, colourChoiceName, findColour } from "../model/builtInColours";
import {
  defaultsFieldById,
  defaultsPageSections,
  glazedMaterialOptions,
  itemSectionNames,
  WALL_WIDTH_DESCRIPTION,
  type DefaultsSection,
} from "../model/defaultsFields";
import { resolveDefault } from "../model/defaults";
import type { CeilingLightMount, GlazedMaterial, RoofEdgeType, WallType } from "../model/json/Document";
import {
  CeilingLight,
  DEFAULT_PENDANT_DROP_MM,
  DEFAULT_WALL_LIGHT_HEIGHT_MM,
  type FixedLight,
  type WallLight,
} from "../model/Light";
import type { WallFace } from "../model/Wall";
import type { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
import {
  BUILT_IN_EAVES_OVERHANG_MM,
  BUILT_IN_GABLE_OVERHANG_MM,
  BUILT_IN_ROOF_PITCH_DEGREES,
  type Roof,
} from "../model/Roof";
import { SourceText, type OpenDefaults } from "./OpeningEditor";
import {
  applyPropertyDraft,
  createPropertyDraft,
  frameChanged,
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
  type WallFramingField,
} from "./propertyDraft";
import { FrameSection } from "./FrameSection";
import { FieldIdPrefix, fieldId } from "./openingFields";
import { SectionList } from "./ScopeSettings";
import { toggled, useScopeSettings } from "./useScopeSettings";
import { selectionTargetNames } from "./selection";
import { usePhoneLayout } from "./usePhoneLayout";
import "./OpeningEditor.css";
import "./DefaultsDialog.css";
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
   * changes to a glazed wall's frame.
   */
  leaveRef?: MutableRefObject<(() => boolean) | undefined>;
  /** Picks a room's areas again with the outline tool, closing this window. */
  onChangeRoomOutline?: (room: Room) => void;
  /** Whether to say how many of a room's joists float: the Unsupported joists plan integrity check. */
  checkJoists?: boolean;
  /** A room's or roof's setting to show and focus when the window opens, by its id in the defaults registry. */
  initialField?: string;
};

// Distinct from the defaults editor's, which can be open over this window with fields for the same settings
const SETTING_ID_PREFIX = "property-setting";
type Values = PropertyDraft["values"];

const IdField = ({
  label,
  values,
  error,
  onChange,
}: {
  label: string;
  values: { id?: string };
  error?: string;
  onChange: (values: { id: string }) => void;
}) => (
  <label>
    {label}
    <input
      value={values.id ?? ""}
      spellCheck={false}
      aria-invalid={!!error}
      aria-describedby={error ? "property-id-error" : undefined}
      onChange={(event) => onChange({ id: event.target.value })}
    />
    {error && (
      <span className="property-error" id="property-id-error" role="alert">
        {error}
      </span>
    )}
  </label>
);

const DistanceField = ({
  label,
  field,
  values,
  errors,
  onChange,
  placeholder,
}: {
  label: string;
  field: DistanceFieldName;
  values: Values;
  errors: PropertyErrors;
  onChange: (values: Partial<Values>) => void;
  placeholder?: string;
}) => (
  <label>
    {label}
    <input
      type="number"
      step="any"
      value={values[field] ?? ""}
      placeholder={placeholder}
      aria-invalid={!!errors[field]}
      aria-describedby={errors[field] ? `property-${field}-error` : undefined}
      onChange={(event) => onChange({ [field]: event.target.value })}
    />
    {errors[field] && (
      <span className="property-error" id={`property-${field}-error`} role="alert">
        {errors[field]}
      </span>
    )}
  </label>
);

/**
 * A wall's or fence's width, which is inherited when blank: the inherited value shows as the placeholder, with where it
 * comes from, or "set here" with a reset when the item has its own.
 */
const WidthField = ({
  target,
  values,
  errors,
  onChange,
  onOpenDefaults,
}: {
  target: Extract<PropertyTarget, { kind: "wall" | "fence" }>;
  values: Values;
  errors: PropertyErrors;
  onChange: (values: Partial<Values>) => void;
  onOpenDefaults?: OpenDefaults;
}) => {
  const type = target.kind === "wall" ? (values.wallType ?? target.item.type) : "timberFramed";
  const inherited = inheritedWidth(target, type);
  const own = (values.width ?? "").trim() !== "";
  const wall = target.kind === "wall";
  const glazed = type === "glazed";
  return (
    <div className="property-field">
      <label htmlFor="property-width">{glazed ? "Frame depth (mm)" : wall ? "Framing width (mm)" : "Width (mm)"}</label>
      {wall && !glazed && (
        <span className="property-hint" id="property-width-description">
          {WALL_WIDTH_DESCRIPTION}
        </span>
      )}
      <input
        id="property-width"
        type="number"
        step="any"
        className={own ? "is-own" : undefined}
        value={values.width ?? ""}
        placeholder={String(inherited.value)}
        aria-invalid={!!errors.width}
        aria-describedby={
          [wall ? "property-width-description" : "", errors.width ? "property-width-error" : ""]
            .filter(Boolean)
            .join(" ") || undefined
        }
        onChange={(event) => onChange({ width: event.target.value })}
      />
      {errors.width ? (
        <span className="property-error" id="property-width-error" role="alert">
          {errors.width}
        </span>
      ) : (
        <span className="property-source">
          {own ? (
            <>
              <span className="property-own">● set here</span>
              <button type="button" onClick={() => onChange({ width: "" })}>
                Reset to {inherited.value}
              </button>
            </>
          ) : (
            <SourceText
              source={inherited.source}
              field={target.kind === "wall" ? `wall.${type}.width` : "width"}
              onOpenDefaults={onOpenDefaults}
            />
          )}
        </span>
      )}
    </div>
  );
};

/**
 * A framing setting of a wall, which is inherited when blank, like its width: stud centres in millimetres, or rows of
 * blocking.
 */
const WallFramingSettingField = ({
  target,
  field,
  values,
  errors,
  onChange,
  onOpenDefaults,
}: {
  target: Extract<PropertyTarget, { kind: "wall" }>;
  field: WallFramingField;
  values: Values;
  errors: PropertyErrors;
  onChange: (values: Partial<Values>) => void;
  onOpenDefaults?: OpenDefaults;
}) => {
  const type = values.wallType ?? target.item.type;
  // Blank inherits the material
  const material = values.material || inheritedMaterial(target).value;
  const inherited = inheritedWallSetting(target, field, type, material);
  const own = (values[field] ?? "").trim() !== "";
  const id = `property-${field}`;
  const error = errors[field];
  return (
    <div className="property-field">
      <label htmlFor={id}>
        {field === "studCentreSpacing"
          ? "Stud centres (mm)"
          : field === "memberWidth"
            ? "Member width (mm)"
            : "Blocking rows"}
      </label>
      <input
        id={id}
        type="number"
        step={field === "blockingRows" ? 1 : "any"}
        min={field === "blockingRows" ? 0 : undefined}
        className={own ? "is-own" : undefined}
        value={values[field] ?? ""}
        placeholder={String(inherited.value)}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange({ [field]: event.target.value })}
      />
      {error ? (
        <span className="property-error" id={`${id}-error`} role="alert">
          {error}
        </span>
      ) : (
        <span className="property-source">
          {own ? (
            <>
              <span className="property-own">● set here</span>
              <button type="button" onClick={() => onChange({ [field]: "" })}>
                Reset to {inherited.value}
              </button>
            </>
          ) : (
            <SourceText source={inherited.source} field={`wall.${type}.${field}`} onOpenDefaults={onOpenDefaults} />
          )}
        </span>
      )}
    </div>
  );
};

/**
 * A wall's type. Switching drops what the other type has, a timber-framed wall's openings and framing settings or a
 * glazed wall's frame, so it asks first when there is something to lose.
 */
const WallTypeField = ({
  target,
  values,
  onChange,
}: {
  target: Extract<PropertyTarget, { kind: "wall" }>;
  values: Values;
  onChange: (values: Partial<Values>) => void;
}) => {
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
  return (
    <div className="property-field">
      <label htmlFor="property-wallType">Type</label>
      <select
        id="property-wallType"
        value={values.wallType ?? wall.type}
        onChange={(event) => choose(event.target.value as WallType)}
      >
        <option value="timberFramed">Timber-framed</option>
        <option value="glazed">Glazed</option>
      </select>
    </div>
  );
};

/** A glazed wall's frame material, which is inherited when blank. */
const WallMaterialField = ({
  target,
  values,
  onChange,
  onOpenDefaults,
}: {
  target: Extract<PropertyTarget, { kind: "wall" }>;
  values: Values;
  onChange: (values: Partial<Values>) => void;
  onOpenDefaults?: OpenDefaults;
}) => {
  const inherited = inheritedMaterial(target);
  const value = values.material ?? "";
  const name = (material: GlazedMaterial) => glazedMaterialOptions.find(([id]) => id === material)![1];
  return (
    <div className="property-field">
      <label htmlFor="property-material">Frame material</label>
      <select
        id="property-material"
        className={value !== "" ? "is-own" : undefined}
        value={value}
        onChange={(event) => onChange({ material: event.target.value as "" | GlazedMaterial })}
      >
        <option value="">{name(inherited.value)} (inherited)</option>
        {glazedMaterialOptions.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      {value === "" && (
        <span className="property-source">
          <SourceText source={inherited.source} field="wall.glazed.material" onOpenDefaults={onOpenDefaults} />
        </span>
      )}
    </div>
  );
};

/**
 * A light's lumens or colour temperature, which is inherited when blank, like a wall's width: the inherited value shows
 * as the placeholder, with where it comes from, or "set here" with a reset when the light has its own.
 */
const LightSettingField = ({
  light,
  field,
  values,
  errors,
  onChange,
  onOpenDefaults,
}: {
  light: FixedLight;
  field: "lumens" | "colourTemperature";
  values: Values;
  errors: PropertyErrors;
  onChange: (values: Partial<Values>) => void;
  onOpenDefaults?: OpenDefaults;
}) => {
  const inherited = inheritedLightSetting(light, field);
  const own = (values[field] ?? "").trim() !== "";
  const id = `property-${field}`;
  return (
    <div className="property-field">
      <label htmlFor={id}>{field === "lumens" ? "Brightness (lm)" : "Colour temperature (K)"}</label>
      {field === "colourTemperature" && (
        <span className="property-hint" id={`${id}-description`}>
          From warm (low) to cool (high): 2700 K is warm white, 4000 K cool white.
        </span>
      )}
      <input
        id={id}
        type="number"
        step="any"
        className={own ? "is-own" : undefined}
        value={values[field] ?? ""}
        placeholder={String(inherited.value)}
        aria-invalid={!!errors[field]}
        aria-describedby={
          [field === "colourTemperature" ? `${id}-description` : "", errors[field] ? `${id}-error` : ""]
            .filter(Boolean)
            .join(" ") || undefined
        }
        onChange={(event) => onChange({ [field]: event.target.value })}
      />
      {errors[field] ? (
        <span className="property-error" id={`${id}-error`} role="alert">
          {errors[field]}
        </span>
      ) : (
        <span className="property-source">
          {own ? (
            <>
              <span className="property-own">● set here</span>
              <button type="button" onClick={() => onChange({ [field]: "" })}>
                Reset to {inherited.value}
              </button>
            </>
          ) : (
            <SourceText source={inherited.source} field={`light.${field}`} onOpenDefaults={onOpenDefaults} />
          )}
        </span>
      )}
    </div>
  );
};

/** The mountings of a light on a ceiling, and their names. */
const mountOptions = [
  ["surface", "On the ceiling"],
  ["recessed", "Recessed (downlight)"],
  ["pendant", "Pendant"],
] as const;

/** A light's own fields: where it is, how it is mounted, and its brightness and colour. */
const LightFields = ({
  light,
  values,
  errors,
  onChange,
  onOpenDefaults,
  autoFocus,
}: {
  light: FixedLight;
  values: Values;
  errors: PropertyErrors;
  onChange: (values: Partial<Values>) => void;
  onOpenDefaults?: OpenDefaults;
  autoFocus: boolean;
}) => (
  <>
    <IdField label="Light ID" values={values} error={errors.id} onChange={onChange} />
    {light instanceof CeilingLight ? (
      <>
        <label>
          Mounting
          <select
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
        </label>
        {values.mount === "pendant" && (
          <DistanceField
            label="Drop below ceiling (mm)"
            field="drop"
            placeholder={String(DEFAULT_PENDANT_DROP_MM)}
            values={values}
            errors={errors}
            onChange={onChange}
          />
        )}
        <DistanceField label="X (mm)" field="positionX" values={values} errors={errors} onChange={onChange} />
        <DistanceField label="Y (mm)" field="positionY" values={values} errors={errors} onChange={onChange} />
      </>
    ) : (
      <>
        <label>
          Wall
          <input value={light.wall?.id ?? ""} readOnly />
        </label>
        <label>
          Face
          <select
            value={values.face ?? "A"}
            autoFocus={autoFocus}
            onChange={(event) => onChange({ face: event.target.value as WallFace })}
          >
            <option value="A">A{faceRoomName(light, "A")}</option>
            <option value="B">B{faceRoomName(light, "B")}</option>
          </select>
        </label>
        <DistanceField
          label="Distance along wall (mm)"
          field="distanceAlongWall"
          values={values}
          errors={errors}
          onChange={onChange}
        />
        <DistanceField
          label="Height of centre (mm)"
          field="distanceFromFloor"
          placeholder={String(DEFAULT_WALL_LIGHT_HEIGHT_MM)}
          values={values}
          errors={errors}
          onChange={onChange}
        />
      </>
    )}
    {(["lumens", "colourTemperature"] as const).map((field) => (
      <LightSettingField
        key={field}
        light={light}
        field={field}
        values={values}
        errors={errors}
        onChange={onChange}
        onOpenDefaults={onOpenDefaults}
      />
    ))}
  </>
);

/** ", facing the Lounge", for the room against a face of a wall light's wall, where it is. */
const faceRoomName = (light: WallLight, face: WallFace) => {
  const room = light.wall?.roomAgainst(face, light.distanceAlongWall.metres);
  return room ? `, facing the ${room.name}` : ", facing outside";
};

/**
 * A fence's colour, which is inherited when blank: the inherited colour is the first choice, with where it comes from,
 * or "set here" with a reset when the fence has its own.
 */
const FenceColourField = ({
  plan,
  values,
  errors,
  onChange,
  onOpenDefaults,
}: {
  plan: Plan;
  values: Values;
  errors: PropertyErrors;
  onChange: (values: Partial<Values>) => void;
  onOpenDefaults?: OpenDefaults;
}) => {
  const colours = availableColours(plan.colours);
  const inherited = inheritedFenceColour(plan);
  const inheritedName = findColour(plan.colours, inherited.value)?.name ?? inherited.value;
  const value = values.colour ?? "";
  return (
    <div className="property-field">
      <label htmlFor="property-colour">Colour</label>
      <select
        id="property-colour"
        className={value !== "" ? "is-own" : undefined}
        value={value}
        aria-invalid={!!errors.colour}
        aria-describedby={errors.colour ? "property-colour-error" : undefined}
        onChange={(event) => onChange({ colour: event.target.value })}
      >
        <option value="">{inheritedName} (inherited)</option>
        {colours.map((colour) => (
          <option key={colour.id} value={colour.id}>
            {colourChoiceName(colour)}
          </option>
        ))}
        {value !== "" && !colours.some((colour) => colour.id === value) && <option value={value}>{value}</option>}
      </select>
      {errors.colour ? (
        <span className="property-error" id="property-colour-error" role="alert">
          {errors.colour}
        </span>
      ) : (
        <span className="property-source">
          {value !== "" ? (
            <>
              <span className="property-own">● set here</span>
              <button type="button" onClick={() => onChange({ colour: "" })}>
                Reset to {inheritedName}
              </button>
            </>
          ) : (
            <SourceText source={inherited.source} field="fence.colour" onOpenDefaults={onOpenDefaults} />
          )}
        </span>
      )}
    </div>
  );
};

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

/** A roof's shape: its pitch, overhang and eaves height, and each edge's. */
const RoofShapeFields = ({
  roof,
  values,
  errors,
  open,
  onToggle,
  onChange,
}: {
  roof: Roof;
  values: Values;
  errors: PropertyErrors;
  open: boolean;
  onToggle: (open: boolean) => void;
  onChange: (values: Partial<Values>) => void;
}) => {
  const inherited = roofDefaults(roof);
  const roofPitch = values.pitch?.trim() ? values.pitch : String(inherited.pitch);
  const roofOverhang = values.overhang?.trim();
  const edges = values.edges ?? [];
  const setEdge = (index: number, change: Partial<RoofEdgeValues>) =>
    onChange({ edges: edges.map((edge, other) => (other === index ? { ...edge, ...change } : edge)) });
  const error = (field: "pitch" | "overhang" | "eavesHeight") =>
    errors[field] && (
      <span className="property-error" id={`property-${field}-error`} role="alert">
        {errors[field]}
      </span>
    );
  const shown = (text: string | undefined, fallback: string) => (text?.trim() ? text : fallback);
  const summary = `${shown(values.pitch, String(inherited.pitch))}° · overhang ${shown(
    values.overhang,
    `${inherited.eaves}/${inherited.gable}`,
  )} · ${roof.edges.length} edges`;
  return (
    <details
      className="opening-editor-settings property-roof-shape"
      open={open}
      onToggle={(event) => onToggle(event.currentTarget.open)}
    >
      <summary>
        <span className="opening-editor-settings-name">{itemSectionNames.roofShape}</span>
        <span className="opening-editor-settings-summary">{summary}</span>
      </summary>
      <div className="opening-editor-settings-rows">
        <label>
          Pitch (°)
          <input
            type="number"
            step="any"
            value={values.pitch ?? ""}
            placeholder={String(inherited.pitch)}
            aria-invalid={!!errors.pitch}
            onChange={(event) => onChange({ pitch: event.target.value })}
          />
          {error("pitch")}
        </label>
        <label>
          Overhang (mm)
          <input
            type="number"
            step="1"
            value={values.overhang ?? ""}
            placeholder={`Eaves ${inherited.eaves}, gables ${inherited.gable}`}
            aria-invalid={!!errors.overhang}
            onChange={(event) => onChange({ overhang: event.target.value })}
          />
          {error("overhang")}
        </label>
        <label>
          Eaves height (mm)
          <input
            type="number"
            step="1"
            value={values.eavesHeight ?? ""}
            placeholder={String(roof.level.height.toJson())}
            aria-invalid={!!errors.eavesHeight}
            aria-describedby="property-eaves-height-description"
            onChange={(event) => onChange({ eavesHeight: event.target.value })}
          />
          {error("eavesHeight")}
        </label>
        <span className="property-hint" id="property-eaves-height-description">
          From the level's floor to the top of the fascia. Blank is the floor of the level above, as on joists carried
          out over the walls; set it for a lean-to lower than that.
        </span>
        <span className="property-hint">
          Blank uses the defaults. Each edge can set its own below; edges in line, as a wall and the virtual wall
          carrying on from it, are one edge, set by the longest.
        </span>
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
              if (!value) return null;
              return (
                <tr key={index}>
                  <td className="property-roof-edge-wall" title={edge.wall.id}>
                    {edge.wall.id}
                  </td>
                  <td>
                    <select
                      aria-label={`Edge on ${edge.wall.id}`}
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
                      aria-label={`Pitch of the edge on ${edge.wall.id}`}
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
                      aria-label={`Overhang of the edge on ${edge.wall.id}`}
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
      </div>
    </details>
  );
};

/** The member width of the frame being edited, in metres: the draft's own, or else what it inherits. */
const frameMember = (target: Extract<PropertyTarget, { kind: "wall" }>, values: Values) => {
  const own = Number((values.memberWidth ?? "").trim());
  if ((values.memberWidth ?? "").trim() !== "" && Number.isFinite(own) && own > 0) return own / 1000;
  const material = values.material || inheritedMaterial(target).value;
  return inheritedWallSetting(target, "memberWidth", "glazed", material).value / 1000;
};

// The widths of a room's or roof's properties window, and of a glazed wall's, as in the CSS
const WIDE_WINDOW_PIXELS = 420;
const FRAME_WINDOW_PIXELS = 820;

export const PropertyWindow = ({
  target,
  plan,
  editPlan,
  onClose,
  onSheetTop,
  onOpenDefaults,
  onChangeRoofOutline,
  onChangeRoomOutline,
  leaveRef,
  checkJoists = false,
  initialField,
}: PropertyWindowProps) => {
  // A room's and a roof's own settings, such as a room's wall lining and a roof's roofing, below its other fields
  const settingsOwner = target.kind === "room" || target.kind === "roof" ? target.item : undefined;
  const settings = useScopeSettings(settingsOwner, plan);
  const sectionsFor = (item: unknown, field: string | undefined) => {
    const section = field === undefined ? undefined : defaultsFieldById.get(field)?.section;
    return {
      item,
      open: new Set<DefaultsSection | "shape">(section ? [section] : target.kind === "roof" ? ["shape"] : []),
    };
  };
  // Which sections are open, which starts again for another item, opening the section of the field asked for
  const [sections, setSections] = useState(() => sectionsFor(target.item, initialField));
  const [shownField, setShownField] = useState(initialField);
  if (sections.item !== target.item || shownField !== initialField) {
    setShownField(initialField);
    setSections(
      sections.item !== target.item
        ? sectionsFor(target.item, initialField)
        : { item: target.item, open: new Set([...sections.open, ...sectionsFor(target.item, initialField).open]) },
    );
  }
  const openSections = sections.open;
  const setOpenSections = (
    change: (current: ReadonlySet<DefaultsSection | "shape">) => ReadonlySet<DefaultsSection | "shape">,
  ) => setSections((current) => ({ item: current.item, open: new Set(change(current.open)) }));
  useEffect(() => {
    if (initialField === undefined) return;
    const element = document.getElementById(fieldId(initialField, SETTING_ID_PREFIX));
    element?.focus();
    element?.scrollIntoView?.({ block: "nearest" });
  }, [initialField, target.item]);
  const [position, setPosition] = useState({
    x: Math.max(12, Math.min(288, (globalThis.innerWidth ?? 1024) - 292)),
    y: 88,
  });
  const [editor, setEditor] = useState<{ draft: PropertyDraft; errors: PropertyErrors }>(() => ({
    draft: createPropertyDraft(target),
    errors: {},
  }));
  if (editor.draft.target.item !== target.item || editor.draft.target.kind !== target.kind) {
    setEditor({ draft: createPropertyDraft(target), errors: {} });
  }
  const { draft, errors } = editor;
  const dragOriginRef = useRef<{ pointerX: number; pointerY: number; windowX: number; windowY: number } | undefined>(
    undefined,
  );
  const phone = usePhoneLayout();
  const sheetRef = useRef<HTMLElement>(null);
  const dragCleanupRef = useRef<() => void>(() => undefined);
  const title =
    target.kind === "light"
      ? `${target.item instanceof CeilingLight ? "Ceiling" : "Wall"} Light Properties`
      : `${selectionTargetNames[target.kind]} Properties`;

  const startDrag = (event: MouseEvent<HTMLDivElement>) => {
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
    const errors = applyPropertyDraft(draft, editPlan);
    if (Object.keys(errors).length > 0) {
      setEditor({ draft, errors });
      return;
    }
    const applied = settings.apply(editPlan);
    if (!applied.ok) {
      setEditor({ draft: createPropertyDraft(target), errors: {} });
      const first = applied.fields[0] === undefined ? undefined : defaultsFieldById.get(applied.fields[0]);
      if (first) setOpenSections((current) => new Set([...current, first.section]));
    } else if (close) {
      onClose();
    } else {
      setEditor({ draft: createPropertyDraft(target), errors: {} });
    }
  };

  // Closing or editing something else loses the draft; a frame is too much work to lose without asking
  const canLeave = () =>
    !(draft.target.kind === "wall" && draft.values.wallType === "glazed" && frameChanged(draft)) ||
    window.confirm("Discard unapplied changes to the frame?");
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

  // A room's and a roof's windows are wider, for their settings and a roof's table of edges, and a glazed wall's has its
  // frame beside its other fields; all are kept on the screen
  const glazed = target.kind === "wall" && draft.values.wallType === "glazed";
  const wide = settingsOwner !== undefined;
  const windowWidth = glazed ? FRAME_WINDOW_PIXELS : wide ? WIDE_WINDOW_PIXELS : undefined;
  const left = windowWidth
    ? Math.max(12, Math.min(position.x, (globalThis.innerWidth ?? 1024) - windowWidth - 12))
    : position.x;
  return (
    <section
      ref={sheetRef}
      className={`property-window${wide ? " is-wide" : ""}${glazed ? " has-frame" : ""}`}
      // Kept above the bottom of the screen, so that its buttons can be reached
      style={
        phone ? undefined : { left, top: position.y, maxHeight: `calc(100vh - ${Math.max(0, position.y) + 12}px)` }
      }
      aria-label={title}
    >
      <header className="property-window-titlebar" onMouseDown={phone ? undefined : startDrag}>
        {!phone && <GripVertical size={16} aria-hidden="true" />}
        <span>{title}</span>
        <button
          type="button"
          className="property-window-close"
          aria-label="Close properties"
          onClick={() => {
            if (canLeave()) onClose();
          }}
        >
          <X size={16} />
        </button>
      </header>
      <form
        className="property-window-body"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          apply(true);
        }}
      >
        <div className="property-window-fields">
          {(target.kind === "building" || target.kind === "level") && (
            <label>
              Name
              <input
                value={draft.values.name ?? ""}
                spellCheck={false}
                autoFocus={!phone}
                aria-invalid={!!errors.name}
                aria-describedby={errors.name ? "property-name-error" : undefined}
                onChange={(event) => updateValues({ name: event.target.value })}
              />
              {errors.name && (
                <span className="property-error" id="property-name-error" role="alert">
                  {errors.name}
                </span>
              )}
            </label>
          )}
          {target.kind === "building" && (
            <DistanceField
              label="Height above ground (mm)"
              field="heightAboveGround"
              placeholder="0"
              values={draft.values}
              errors={errors}
              onChange={updateValues}
            />
          )}
          {target.kind === "level" && (
            <>
              <DistanceField
                label="Total height (mm)"
                field="totalHeight"
                placeholder={String(target.item.workedOutHeight.toJson())}
                values={draft.values}
                errors={errors}
                onChange={updateValues}
              />
              <span className="property-hint">
                From this level's structural floor surface to the next level's. Blank works it out from the ceiling
                height, the ceiling lining and the floor structure of the level above.
              </span>
              {onOpenDefaults && (
                <button type="button" className="property-wide-button" onClick={() => onOpenDefaults(target.item)}>
                  Defaults for this level…
                </button>
              )}
            </>
          )}
          {target.kind === "room" && (
            <>
              <label>
                Name
                <input
                  value={draft.values.name ?? ""}
                  onChange={(event) => updateValues({ name: event.target.value })}
                  autoFocus={!phone}
                />
              </label>
              <label className="property-checkbox">
                <input
                  type="checkbox"
                  checked={draft.values.outdoor ?? false}
                  aria-describedby="property-outdoor-description"
                  onChange={(event) => updateValues({ outdoor: event.target.checked })}
                />
                Outdoors
              </label>
              <span className="property-hint" id="property-outdoor-description">
                Like a verandah or deck: the faces of walls against it count as exterior.
              </span>
              <label className="property-checkbox">
                <input
                  type="checkbox"
                  checked={draft.values.attic ?? false}
                  aria-describedby="property-attic-description"
                  onChange={(event) => updateValues({ attic: event.target.checked })}
                />
                Attic space
              </label>
              <span className="property-hint" id="property-attic-description">
                Inside the roof: the faces of walls against it count as exterior, as windows in them look out above the
                roof.
              </span>
              {checkJoists && <FloatingJoistsWarning room={target.item} />}
              {onChangeRoomOutline && (
                <button type="button" className="property-wide-button" onClick={() => onChangeRoomOutline(target.item)}>
                  Change outline…
                </button>
              )}
            </>
          )}
          {target.kind === "roof" && (
            <>
              <label>
                Name
                <input
                  value={draft.values.name ?? ""}
                  spellCheck={false}
                  autoFocus={!phone}
                  aria-invalid={!!errors.name}
                  aria-describedby={errors.name ? "property-name-error" : undefined}
                  onChange={(event) => updateValues({ name: event.target.value })}
                />
                {errors.name && (
                  <span className="property-error" id="property-name-error" role="alert">
                    {errors.name}
                  </span>
                )}
              </label>
              {onChangeRoofOutline && (
                <button type="button" className="property-wide-button" onClick={() => onChangeRoofOutline(target.item)}>
                  Change outline…
                </button>
              )}
              <RoofShapeFields
                roof={target.item}
                values={draft.values}
                errors={errors}
                open={openSections.has("shape")}
                onToggle={(open) => setOpenSections((current) => toggled(current, "shape", open))}
                onChange={updateValues}
              />
            </>
          )}
          {settingsOwner && (
            <FieldIdPrefix value={SETTING_ID_PREFIX}>
              <div className="property-settings">
                <SectionList
                  sections={defaultsPageSections.general}
                  sectionNames={itemSectionNames}
                  fields={settings.applyingFields}
                  notes={{ trim: settings.trimNote }}
                  views={settings.views}
                  errors={settings.errors}
                  openSections={openSections as ReadonlySet<DefaultsSection>}
                  onToggle={(section, open) => setOpenSections((current) => toggled(current, section, open))}
                  setField={settings.setField}
                  onOpenDefaults={onOpenDefaults}
                  colours={availableColours(plan.colours)}
                />
                {settings.errors.form && (
                  <p className="property-error" role="alert">
                    {settings.errors.form}
                  </p>
                )}
              </div>
            </FieldIdPrefix>
          )}
          {target.kind === "roomLabel" && (
            <>
              <label>
                Room name
                <input value={target.item.name} readOnly />
              </label>
              <label>
                Label text (optional)
                <textarea
                  value={draft.values.labelText ?? ""}
                  placeholder="Uses room name"
                  onChange={(event) => updateValues({ labelText: event.target.value })}
                  autoFocus={!phone}
                />
              </label>
              <label>
                Font size (mm)
                <input
                  type="number"
                  step="1"
                  min="1"
                  value={draft.values.fontSize ?? ""}
                  placeholder="Automatic"
                  aria-invalid={!!errors.fontSize}
                  aria-describedby={errors.fontSize ? "property-fontSize-error" : undefined}
                  onChange={(event) => updateValues({ fontSize: event.target.value })}
                />
                {errors.fontSize && (
                  <span className="property-error" id="property-fontSize-error" role="alert">
                    {errors.fontSize}
                  </span>
                )}
              </label>
              <label>
                Rotation (degrees)
                <input
                  type="number"
                  step="any"
                  value={draft.values.rotation ?? ""}
                  placeholder="0"
                  aria-invalid={!!errors.rotation}
                  aria-describedby={errors.rotation ? "property-rotation-error" : undefined}
                  onChange={(event) => updateValues({ rotation: event.target.value })}
                />
                {errors.rotation && (
                  <span className="property-error" id="property-rotation-error" role="alert">
                    {errors.rotation}
                  </span>
                )}
              </label>
            </>
          )}
          {target.kind === "wall" && (
            <>
              <IdField label="Wall ID" values={draft.values} error={errors.id} onChange={updateValues} />
              <label className="property-checkbox">
                <input
                  type="checkbox"
                  checked={draft.values.virtual ?? false}
                  onChange={(event) => updateValues({ virtual: event.target.checked })}
                />
                Virtual
              </label>
              <label className="property-checkbox">
                <input
                  type="checkbox"
                  checked={draft.values.attic ?? false}
                  onChange={(event) => updateValues({ attic: event.target.checked })}
                />
                Attic
              </label>
              <WallTypeField target={target} values={draft.values} onChange={updateValues} />
              {draft.values.wallType === "glazed" && (
                <WallMaterialField
                  target={target}
                  values={draft.values}
                  onChange={updateValues}
                  onOpenDefaults={onOpenDefaults}
                />
              )}
              <WidthField
                target={target}
                values={draft.values}
                errors={errors}
                onChange={updateValues}
                onOpenDefaults={onOpenDefaults}
              />
              {/* Virtual and attic walls have no framing */}
              {!draft.values.virtual &&
                !draft.values.attic &&
                (draft.values.wallType === "glazed"
                  ? (["memberWidth"] as const)
                  : (["studCentreSpacing", "blockingRows"] as const)
                ).map((field) => (
                  <WallFramingSettingField
                    key={field}
                    target={target}
                    field={field}
                    values={draft.values}
                    errors={errors}
                    onChange={updateValues}
                    onOpenDefaults={onOpenDefaults}
                  />
                ))}
            </>
          )}
          {target.kind === "light" && (
            <LightFields
              light={target.item}
              values={draft.values}
              errors={errors}
              onChange={updateValues}
              onOpenDefaults={onOpenDefaults}
              autoFocus={!phone}
            />
          )}
          {target.kind === "fence" && (
            <>
              <IdField label="Fence ID" values={draft.values} error={errors.id} onChange={updateValues} />
              <WidthField target={target} values={draft.values} errors={errors} onChange={updateValues} />
              <DistanceField
                label="Height (mm, optional)"
                field="height"
                values={draft.values}
                errors={errors}
                onChange={updateValues}
              />
              <FenceColourField
                plan={plan}
                values={draft.values}
                errors={errors}
                onChange={updateValues}
                onOpenDefaults={onOpenDefaults}
              />
            </>
          )}
          {(target.kind === "wall" || target.kind === "fence") && (
            <>
              <DistanceField
                label="Start X (mm)"
                field="startX"
                values={draft.values}
                errors={errors}
                onChange={updateValues}
              />
              <DistanceField
                label="Start Y (mm)"
                field="startY"
                values={draft.values}
                errors={errors}
                onChange={updateValues}
              />
              <DistanceField
                label="End X (mm)"
                field="endX"
                values={draft.values}
                errors={errors}
                onChange={updateValues}
              />
              <DistanceField
                label="End Y (mm)"
                field="endY"
                values={draft.values}
                errors={errors}
                onChange={updateValues}
              />
            </>
          )}
        </div>
        {/* Beside the other fields, where there's room */}
        {glazed && (
          <FrameSection
            wall={target.item}
            member={frameMember(target, draft.values)}
            frame={draft.values.frame ?? {}}
            onChange={(frame) => updateValues({ frame })}
          />
        )}
        {errors.form && (
          <div className="property-error" role="alert">
            {errors.form}
          </div>
        )}
        <div className="property-window-actions">
          <button type="button" onClick={() => apply(false)}>
            Apply
          </button>
          <button type="submit">OK</button>
        </div>
      </form>
    </section>
  );
};
