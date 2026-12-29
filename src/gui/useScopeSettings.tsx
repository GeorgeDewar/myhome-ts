import { findColour } from "../model/builtInColours";
import { useState } from "react";
import type { DefaultsOwner } from "../model/defaults";
import {
  booleanOptions,
  defaultsFieldById,
  isRoomOwner,
  materialIdOf,
  ownerFields,
  readField,
  resolveDefaultField,
  writeField,
  type DefaultsField,
} from "../model/defaultsFields";
import { soffitWouldCross } from "../model/geom/roofFinishes";
import { roofGeometry } from "../model/geom/roofGeometry";
import type { JsonDefaults } from "../model/json/Document";
import { trimHasLinings, type TrimElementName } from "../model/interiorTrim";
import type { SettingSource } from "../model/openingSettings";
import type { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
import type { FieldView } from "./openingDraft";

/**
 * Editing the settings that one scope holds: the plan's, a building's or a level's defaults in the defaults editor, or a
 * room's or a roof's own settings in its properties window. Each is blank to inherit, as for the settings of walls and
 * openings.
 */

export type ScopeDraft = Partial<Record<string, string>>;
export type ScopeErrors = Partial<Record<string, string>> & { form?: string };

const optionName = (field: DefaultsField, value: string | number) =>
  field.options?.find(([option]) => option === value)?.[1];

const parse = (field: DefaultsField, text: string): { value?: string | number | boolean; error?: string } => {
  if (text.trim() === "") return {};
  if (field.options === booleanOptions) return { value: text === "true" };
  if (field.kind === "colour" || field.kind === "choice") return { value: text };
  const number = Number(text);
  if (field.kind === "lumens" || field.kind === "kelvin") {
    const unit = field.kind === "lumens" ? "lumens" : "kelvin";
    const { min, max } = field.range ?? { min: 0, max: Infinity };
    if (!Number.isFinite(number) || number <= 0 || number < min || number > max) {
      return {
        error: field.range
          ? `Enter a number of ${unit} from ${min} to ${max}, or leave it blank to inherit.`
          : `Enter a positive number of ${unit}, or leave it blank to inherit.`,
      };
    }
    return { value: number };
  }
  if (field.kind === "count") {
    return Number.isInteger(number) && number >= 0
      ? { value: number }
      : { error: "Enter a whole number from 0, or leave it blank to inherit." };
  }
  if (field.kind === "angle") {
    const maximum = field.maximumAngle ?? 180;
    const positive = field.minimum === "positive";
    return Number.isFinite(number) && (positive ? number > 0 : number >= 0) && number < maximum
      ? { value: number }
      : {
          error: `Enter an angle ${positive ? "over" : "from"} 0 up to, but not including, ${maximum} degrees, or leave it blank to inherit.`,
        };
  }
  if (!Number.isFinite(number) || (field.minimum === "zero" ? number < 0 : number <= 0)) {
    return {
      error:
        field.minimum === "zero"
          ? "Enter zero or a positive number of millimetres, or leave it blank to inherit."
          : "Enter a positive number of millimetres, or leave it blank to inherit.",
    };
  }
  return { value: number };
};

/**
 * The state of the settings a scope holds while they're edited: the edits, the values they show and where inherited
 * values come from, and applying them. Edits are dropped when the scope changes.
 */
export const useScopeSettings = (owner: DefaultsOwner | undefined, plan: Plan) => {
  const [state, setState] = useState<{ owner?: DefaultsOwner; edits: ScopeDraft; errors: ScopeErrors }>({
    owner,
    edits: {},
    errors: {},
  });
  if (state.owner !== owner) setState({ owner, edits: {}, errors: {} });
  const { edits, errors } = state.owner === owner ? state : { edits: {}, errors: {} };
  const setErrors = (next: ScopeErrors) => setState((current) => ({ ...current, errors: next }));

  const own = owner?.defaults;
  const fields = owner ? ownerFields(owner) : [];
  const scopes = owner?.defaultsScopes() ?? [];
  const parentScopes = scopes.slice(1);
  const names = owner?.defaultsScopeNames() ?? [];
  const name = names[0] ?? "";
  const parentNames = names.slice(1);
  const parentOwners = owner?.defaultsOwners().slice(1) ?? [];

  // The scope's settings with the valid edits of a draft applied
  const pendingWith = (changes: ScopeDraft) => {
    let result: JsonDefaults | undefined = structuredClone(own) as JsonDefaults | undefined;
    for (const [id, text] of Object.entries(changes)) {
      const target = defaultsFieldById.get(id);
      if (!target || text === undefined) continue;
      const parsed = parse(target, text);
      if (!parsed.error) result = writeField(result, target, parsed.value);
    }
    return result;
  };
  // In a room, skirting needs a wall lining and a cornice a ceiling lining too, as the edits leave them, or for a
  // cornice, an eaves soffit carried across the room in its place. Without them, their fields are hidden, and applying
  // removes any the room sets.
  const underSoffit =
    owner !== undefined &&
    isRoomOwner(owner) &&
    (owner.level?.building?.roofs ?? []).some((roof) => {
      const geometry = roof.level === owner.level ? roofGeometry(roof) : undefined;
      return geometry !== undefined && soffitWouldCross(geometry, owner);
    });
  const missingTrim =
    owner && isRoomOwner(owner)
      ? (["skirting", "cornice"] as const).filter((element) => {
          const scopes = [pendingWith(edits), ...parentScopes];
          return !trimHasLinings(scopes, element) && !(underSoffit && trimHasLinings(scopes, "skirting"));
        })
      : [];
  const trimHidden = (target: DefaultsField) =>
    target.path[0] === "interiorTrim" && missingTrim.includes(target.path[1] as TrimElementName);
  const draft: ScopeDraft = Object.fromEntries([
    ...Object.entries(edits).filter(([id]) => {
      const target = defaultsFieldById.get(id);
      return !target || !trimHidden(target);
    }),
    ...fields
      .filter((target) => trimHidden(target) && readField(own, target) !== undefined)
      .map((target) => [target.id, ""]),
  ]);
  const dirty = Object.keys(draft).length > 0;
  const pending = pendingWith(draft);

  const storedText = (target: DefaultsField) => {
    const value = readField(own, target);
    return value === undefined ? "" : String(value);
  };
  // The name of a colour, or for what a covering looks like, of a material
  const colourName = (value: string | number | undefined) => {
    if (value === undefined) return undefined;
    const material = materialIdOf(value);
    return material === undefined
      ? (findColour(plan.colours, String(value))?.name ?? String(value))
      : (plan.materials.find(({ id }) => id === material)?.name ?? material);
  };
  const effectiveNumber = (id: string): number | undefined => {
    const target = defaultsFieldById.get(id);
    if (!target) return undefined;
    const value = readField(pending, target);
    if (typeof value === "number") return value;
    const inherited = resolved(target).value;
    return typeof inherited === "number" ? inherited : undefined;
  };
  const resolved = (target: DefaultsField) =>
    resolveDefaultField(
      target,
      parentScopes,
      parentNames,
      parentOwners,
      effectiveNumber,
      owner ? { defaults: pending, name, owner } : undefined,
    );
  const show = (target: DefaultsField, value: string | number | undefined, source: SettingSource) =>
    value === undefined
      ? source.kind === "builtIn"
        ? (source.name ?? "")
        : ""
      : target.kind === "colour"
        ? (colourName(value) ?? "")
        : target.kind === "choice"
          ? (optionName(target, value) ?? String(value))
          : String(value);

  const viewOf = (target: DefaultsField): FieldView => {
    const value = draft[target.id] ?? storedText(target);
    const inherited = resolved(target);
    const inheritedText = show(target, inherited.value, inherited.source);
    const ownText =
      target.kind === "colour"
        ? (colourName(value) ?? value)
        : target.kind === "choice"
          ? (optionName(target, value) ?? value)
          : value;
    return {
      value,
      valueText: ownText,
      placeholder: value === "" ? inheritedText : ownText,
      mixed: false,
      ownCount: value === "" ? 0 : 1,
      itemCount: 1,
      mixedValues: [],
      // A built-in choice or colour is given by name, which the field already shows
      ...(value === ""
        ? {
            source:
              inherited.source.kind === "builtIn" && inherited.source.name === inheritedText
                ? { kind: "builtIn" as const }
                : inherited.source,
          }
        : {}),
      inherited: inheritedText,
      inheritedValue: inherited.value === undefined ? undefined : String(inherited.value),
    };
  };
  // Hidden skirting and cornices are none, whatever they inherit
  const views = new Map(
    fields.map((target) => {
      const view = viewOf(target);
      return [target.id, trimHidden(target) && target.path.at(-1) === "type" ? { ...view, placeholder: "None" } : view];
    }),
  );

  // The value a choice takes, as stored, even when it is built in, as built-in values are given by name
  const choiceValue = (target: DefaultsField): string | undefined => {
    const value = readField(pending, target) ?? resolved(target).value;
    if (value !== undefined) return String(value);
    const name = target.builtIn(effectiveNumber).name;
    return target.options?.find(([, option]) => option === name)?.[0];
  };
  /**
   * Whether a field applies, given the types chosen above it: polycarbonate roofing's settings don't when the roofing
   * is profiled metal, and nothing under a type does when it is none. A value set here always shows, to be seen and
   * reset.
   */
  const applies = (target: DefaultsField) => {
    if ((views.get(target.id)?.ownCount ?? 0) > 0) return true;
    for (let index = 1; index < target.path.length - 1; index++) {
      const type = defaultsFieldById.get([...target.path.slice(0, index), "type"].join("."));
      if (!type || type === target) continue;
      const chosen = choiceValue(type);
      if (chosen === "none") return false;
      if (type.options?.some(([option]) => option === target.path[index]) && chosen !== target.path[index])
        return false;
    }
    return true;
  };

  const setField = (id: string, value: string) => {
    const target = defaultsFieldById.get(id);
    if (!target) return;
    setState((current) => {
      const { [id]: _previous, ...rest } = current.edits;
      const { [id]: _error, form: _form, ...remaining } = current.errors;
      return { ...current, edits: value === storedText(target) ? rest : { ...rest, [id]: value }, errors: remaining };
    });
  };

  const revert = () => setState({ owner, edits: {}, errors: {} });

  /**
   * Applies the edits, returning the fields with errors, if any, or a message for the form when the editor refuses
   * them.
   */
  const apply = (editor: PlanEditor): { ok: true } | { ok: false; fields: string[] } => {
    if (!owner || !dirty) return { ok: true };
    const found: ScopeErrors = {};
    let next = structuredClone(own) as JsonDefaults | undefined;
    for (const [id, text] of Object.entries(draft)) {
      const target = defaultsFieldById.get(id);
      if (!target || text === undefined) continue;
      const parsed = parse(target, text);
      if (parsed.error) found[id] = parsed.error;
      else next = writeField(next, target, parsed.value);
    }
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return { ok: false, fields: Object.keys(found) };
    }
    const result = editor.updateDefaults(owner, next);
    if (!result.ok) {
      setErrors({ form: result.error });
      return { ok: false, fields: [] };
    }
    setState({ owner, edits: {}, errors: {} });
    return { ok: true };
  };

  const removedTrim = Object.keys(draft).some((id) => {
    const target = defaultsFieldById.get(id);
    return target !== undefined && trimHidden(target);
  });
  const trimNote =
    missingTrim.length === 0 ? undefined : (
      <p className="settings-note">
        {missingTrim.length === 2
          ? "This room has no wall lining, so it has no skirting or cornice."
          : "This room has no ceiling lining, so it has no cornice."}
        {removedTrim && " Applying removes the settings it has for them."}
      </p>
    );

  return {
    name,
    fields,
    shownFields: fields.filter((target) => !trimHidden(target)),
    /** For one item's settings, only those that apply to it. */
    applyingFields: fields.filter((target) => !trimHidden(target) && applies(target)),
    views,
    draft,
    dirty,
    errors,
    pending,
    parentScopes,
    parentNames,
    parentOwners,
    effectiveNumber,
    setField,
    revert,
    apply,
    trimNote,
  };
};
