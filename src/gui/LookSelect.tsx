import { ChevronDown } from "lucide-react";
import { useContext, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { colourChoiceName } from "../model/builtInColours";
import { materialIdOf, materialValue } from "../model/defaultsFields";
import type { JsonColour, JsonMaterial, MaterialType } from "../model/json/Document";
import { ActiveSettingContext } from "./activeSetting";
import { canTakePhoto, materialTypeNames, NewMaterialContext } from "./newMaterial";
import type { FieldView } from "./openingDraft";
import { FieldIdPrefix, fieldId } from "./openingFields";
import { usePhoneLayout } from "./usePhoneLayout";
import { useTextureUrl } from "./useTextureUrl";
import "./LookSelect.css";

type Look = { colour?: JsonColour; material?: JsonMaterial };

const LookSwatch = ({ look, className }: { look: Look; className: string }) => {
  const url = useTextureUrl(look.material?.texture.file);
  const hex = look.material?.plainColour ?? look.colour?.value;
  return (
    <span
      className={`${className}${hex ? "" : " is-empty"}`}
      style={
        hex && /^[0-9a-fA-F]{6}$/.test(hex)
          ? { background: url ? `#${hex} url(${url}) center / cover` : `#${hex}` }
          : undefined
      }
      aria-hidden="true"
    />
  );
};

const GAP = 4;

/** What a covering looks like: one of the plan's materials of its type, a plain colour, or the look it inherits. */
export const LookSelect = ({
  field,
  name,
  materialType,
  view,
  error,
  described = false,
  colours = [],
  materials = [],
  setField,
}: {
  field: string;
  name: string;
  materialType: MaterialType;
  view: FieldView;
  error?: string;
  /** Whether it has a `SettingDescription`. */
  described?: boolean;
  colours?: readonly JsonColour[];
  materials?: readonly JsonMaterial[];
  setField: (field: string, value: string) => void;
}) => {
  const id = fieldId(field, useContext(FieldIdPrefix));
  const listId = useId();
  const phone = usePhoneLayout();
  const { focus, blur } = useContext(ActiveSettingContext);
  const newMaterial = useContext(NewMaterialContext);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>();

  const lookOf = (value: string | undefined): Look => {
    const material = materialIdOf(value);
    return material === undefined
      ? { colour: colours.find((colour) => colour.id === value) }
      : { material: materials.find((candidate) => candidate.id === material) };
  };
  const inherited = view.inherited || "none";
  const { source } = view;
  const own = view.ownCount > 0;

  const close = () => {
    listRef.current?.hidePopover();
    buttonRef.current?.focus();
  };
  const choose = (value: string) => {
    setField(field, value);
    close();
  };
  // Under the field, or over it where there is more room; a phone has it at the bottom of the screen
  const beforeToggle = (opening: boolean) => {
    setOpen(opening);
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!opening || !rect) return;
    const below = window.innerHeight - rect.bottom - 2 * GAP;
    const above = rect.top - 2 * GAP;
    const over = below < 320 && above > below;
    setPlace({
      right: Math.max(GAP, window.innerWidth - rect.right),
      maxHeight: over ? above : below,
      ...(over ? { bottom: window.innerHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
    });
  };
  const moveFocus = (event: KeyboardEvent) => {
    // Only closes the list, not also the window it is in
    if (event.key === "Escape") event.stopPropagation();
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const buttons = [...listRef.current!.querySelectorAll("button")];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[Math.min(buttons.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))].focus();
  };

  const option = (value: string, look: Look, label: string, note?: ReactNode) => (
    <button
      key={value}
      type="button"
      role="option"
      aria-selected={view.value === value}
      data-value={value}
      className="look-option"
      onClick={() => choose(value)}
    >
      <LookSwatch look={look} className="setting-swatch" />
      <span>
        {label}
        {note && <small>{note}</small>}
      </span>
    </button>
  );
  const addButton = (label: string, camera: boolean) => (
    <button
      type="button"
      className="look-option look-add"
      onClick={() => {
        close();
        newMaterial?.({ type: materialType, camera, onAdd: (material) => setField(field, materialValue(material.id)) });
      }}
    >
      {label}
    </button>
  );
  const members = materials.filter(({ type }) => type === materialType);
  const typeName = materialTypeNames[materialType];

  return (
    <span className="setting-select">
      <LookSwatch look={lookOf(view.value || view.inheritedValue)} className="setting-swatch" />
      <button
        ref={buttonRef}
        id={id}
        type="button"
        className={`look-button${own ? " is-own" : " is-inherited"}`}
        popoverTarget={listId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={!!error}
        aria-describedby={
          [error && `${id}-error`, described && `${id}-description`].filter(Boolean).join(" ") || undefined
        }
        onFocus={() => focus(field)}
        onBlur={blur}
      >
        <span>{own ? view.valueText : `${inherited} (inherited)`}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <div
        ref={listRef}
        id={listId}
        popover="auto"
        className="look-list"
        style={phone ? undefined : place}
        onBeforeToggle={(event) => beforeToggle(event.newState === "open")}
        onToggle={(event) => {
          if (event.newState !== "open") return;
          const selected = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
          selected?.focus();
          selected?.scrollIntoView?.({ block: "nearest" });
        }}
        onKeyDown={moveFocus}
      >
        {open && (
          <>
            {phone && <h4>{name}</h4>}
            <div role="listbox" aria-label={name}>
              {option(
                "",
                lookOf(view.inheritedValue),
                inherited,
                own || !source
                  ? "Inherited"
                  : source.kind === "defaults"
                    ? `Inherited from ${source.name}`
                    : "Built-in",
              )}
              {members.length > 0 && (
                <div role="group" aria-label={`${typeName} materials`}>
                  <h5>{typeName} materials</h5>
                  {members.map((material) => option(materialValue(material.id), { material }, material.name))}
                </div>
              )}
              <div role="group" aria-label="Colours">
                <h5>Colours</h5>
                {colours.map((colour) => option(colour.id, { colour }, colourChoiceName(colour)))}
              </div>
            </div>
            {newMaterial &&
              (canTakePhoto() ? (
                <>
                  {addButton("+ Take a photo…", true)}
                  {addButton("+ Choose a photo…", false)}
                </>
              ) : (
                addButton("+ New from photo…", false)
              ))}
          </>
        )}
      </div>
    </span>
  );
};
