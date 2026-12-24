import { availableColours, colourChoiceName } from "../model/builtInColours";
import { X } from "lucide-react";
import { Fragment, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  doorGlassRectangle,
  doorGlazingBarRectangles,
  doorMidRailRectangle,
  glazingBarRectangles,
  type GlazingBarRectangle,
} from "../model/geom/glazingBars";
import {
  arrangementWarnings,
  emptySpaceMarkers,
  itemRectangle,
  largestEmptyRectangle,
  openingSize,
} from "../model/geom/openingArrangement";
import type { JsonColour } from "../model/json/Document";
import {
  DEFAULT_LINING_THICKNESS_MM,
  liningSides,
  type Opening,
  type OpeningItem,
  type SashSizeField,
} from "../model/Opening";
import type { DefaultsOwner } from "../model/defaults";
import {
  inheritedSettingValue,
  settingById,
  settingSectionNames,
  type InheritedSetting,
  type SettingSection,
  type SettingSource,
} from "../model/openingSettings";
import type { PlanEditor } from "../model/PlanEditor";
import { windowTypes } from "../model/windowTypes";
import {
  applicableSettings,
  applyOpeningDraft,
  discardsSash,
  effectiveLength,
  effectiveDoorShape,
  effectiveWindowShape,
  fieldView,
  previewOpening,
  selectedItems,
  selectionKindOf,
  selectItems,
  type FieldView,
  type OpeningDraft,
  type OpeningDraftErrors,
  type OpeningSelection,
} from "./openingDraft";
import { OpeningSection } from "./OpeningSection";
import { FieldIdPrefix, fieldId, sectionSummary } from "./openingFields";
import { PhoneDiagrams } from "./PhoneDiagrams";
import { usePhoneLayout } from "./usePhoneLayout";
import "./OpeningEditor.css";

const sectionOrder: SettingSection[] = [
  "lining",
  "trim",
  "sash",
  "leaf",
  "doorGlazing",
  "glazingBars",
  "profiles",
  "post",
];
const kindNames = { window: "window", door: "door", slidingDoor: "sliding door", post: "post", opening: "opening" };
const capitalise = (text: string) => text[0].toUpperCase() + text.slice(1);

const itemName = (item: OpeningItem) =>
  item.type === "Window"
    ? `${capitalise(item.windowType)} window`
    : item.type === "StandardDoor"
      ? "Door"
      : item.type === "SlidingDoor"
        ? "Sliding door"
        : "Post";

/** Opens the defaults editor at a scope, with a field focused. */
export type OpenDefaults = (owner: DefaultsOwner, field?: string) => void;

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
        <button type="button" onClick={() => onOpenDefaults(owner, field)}>
          {source.name}
        </button>
      </span>
    ) : (
      <>from {source.name}</>
    );
  }
  if (source.kind === "allSides") return <>from {source.name ?? "all sides"}</>;
  if (source.kind === "eachSide") return <>from the door defaults for each side</>;
  return <>{source.kind === "builtIn" ? (source.name ?? "built-in") : ""}</>;
};

export const OpeningEditor = ({
  opening,
  initialItem,
  editPlan,
  onClose,
  onOpenDefaults,
}: {
  opening: Opening;
  initialItem?: OpeningItem;
  editPlan: PlanEditor;
  onClose: () => void;
  onOpenDefaults?: OpenDefaults;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const phone = usePhoneLayout();
  const [selection, setSelection] = useState<OpeningSelection>(() =>
    initialItem ? selectItems([initialItem]) : { kind: "opening" },
  );
  const [draft, setDraft] = useState<OpeningDraft>({});
  const [errors, setErrors] = useState<OpeningDraftErrors>({});
  const [message, setMessage] = useState("");
  const [gapPoint, setGapPoint] = useState<{ x: number; y: number }>();
  const [hideInherited, setHideInherited] = useState(false);
  const [openSections, setOpenSections] = useState<ReadonlySet<SettingSection>>(
    () => new Set(["sash", "leaf", "doorGlazing", "post"]),
  );
  const [highlight, setHighlight] = useState<string[]>([]);
  const [openCards, setOpenCards] = useState<ReadonlySet<CardName>>(() => new Set(["face", "section"]));
  const toggleCard = (card: CardName, open: boolean) =>
    setOpenCards((current) => {
      const next = new Set(current);
      if (open) next.add(card);
      else next.delete(card);
      return next;
    });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  // Items removed from the plan elsewhere drop out of the selection
  const items = selectedItems(selection).filter((item) => opening.contents.includes(item));
  if (selection.kind !== "opening" && items.length !== selection.items.length) {
    setSelection(items.length > 0 ? selectItems(items) : { kind: "opening" });
  }

  const dirty = Object.keys(draft).length > 0;
  const confirmDiscard = () => !dirty || window.confirm("Discard unapplied changes?");
  const resetEditing = () => {
    setDraft({});
    setErrors({});
    setMessage("");
    setGapPoint(undefined);
  };
  const changeSelection = (next: OpeningSelection) => {
    if (!confirmDiscard()) return;
    resetEditing();
    setSelection(next);
  };
  const close = () => {
    if (confirmDiscard()) onClose();
  };

  const clickItem = (item: OpeningItem, additive: boolean) => {
    if (additive && selection.kind !== "opening") {
      if (selectionKindOf(item) !== selection.kind) {
        setMessage(`Only items of one kind can be selected together.`);
        return;
      }
      const current = selection.items as OpeningItem[];
      const next = current.includes(item)
        ? current.filter((candidate) => candidate !== item)
        : opening.contents.filter((candidate) => candidate === item || current.includes(candidate));
      if (next.length > 0) changeSelection(selectItems(next));
      return;
    }
    // Clicking the only selected item again returns to the opening
    if (selection.kind !== "opening" && selection.items.length === 1 && selection.items[0] === item) {
      changeSelection({ kind: "opening" });
      return;
    }
    changeSelection(selectItems([item]));
  };

  // Sets several fields at once, each as setField would
  const setFields = (changes: [string, string][]) => {
    let next = draft;
    for (const [field, value] of changes) {
      const { [field]: _previous, ...rest } = next;
      const base = fieldView(opening, selection, rest, field);
      next = value === base.value && !base.mixed ? rest : { ...rest, [field]: value };
    }
    setDraft(next);
    if (changes.some(([field]) => errors[field]) || errors.form) {
      const remaining = { ...errors };
      delete remaining.form;
      for (const [field] of changes) delete remaining[field];
      setErrors(remaining);
    }
  };
  const setField = (field: string, value: string) => {
    setFields([[field, value]]);
  };

  const apply = () => {
    if (
      discardsSash(selection, draft) &&
      !window.confirm("Switching to direct glazing will discard sash properties. Continue?")
    )
      return;
    const result = applyOpeningDraft(opening, selection, draft, editPlan);
    setErrors(result);
    if (Object.keys(result).length === 0) setDraft({});
  };

  const pick = (field: string) => {
    const setting = settingById.get(field);
    if (setting) {
      setOpenSections((current) => new Set([...current, setting.section]));
      if (hideInherited && fieldView(opening, selection, draft, field).ownCount === 0) setHideInherited(false);
    }
    // Focus once the section holding the field has opened
    setTimeout(() => {
      const element = document.getElementById(fieldId(field));
      element?.focus();
      element?.scrollIntoView?.({ block: "nearest" });
    });
  };

  const { width, height } = openingSize(opening);
  const rectangles = opening.contents.map((item) => itemRectangle(opening, item));
  const warnings = arrangementWarnings(width, height, rectangles);
  const arched = opening.shape === "halfCircleArch";
  const gap = gapPoint && !arched ? largestEmptyRectangle(width, height, rectangles, gapPoint) : undefined;
  const chooseSpace = (point: { x: number; y: number }) => {
    if (!largestEmptyRectangle(width, height, rectangles, point)) {
      setGapPoint(undefined);
      setMessage("There is no usable empty rectangle at that position.");
      return;
    }
    setMessage("");
    setGapPoint(point);
  };

  const settings = applicableSettings(opening, selection, draft);
  const views = new Map(settings.map((setting) => [setting.id, fieldView(opening, selection, draft, setting.id)]));
  // An opening without a lining has none on any side: its lining is zero thick all round
  const noLining = liningSides.every(
    (side) => effectiveLength(opening, opening, draft, `openingLining.${side}.thickness`) === 0,
  );
  const setNoLining = (none: boolean) => {
    // Without a lining, its projections have no meaning, so they are cleared, while the colour still covers the
    // bare sides; either way, each side's thickness follows the opening's value for all sides
    const cleared = settings
      .filter(
        (setting) =>
          setting.storage.kind === "openingLining" &&
          setting.id !== "openingLining.thickness" &&
          (setting.storage.property === "thickness" || (none && setting.storage.property !== "colour")) &&
          (views.get(setting.id)?.ownCount ?? 0) > 0,
      )
      .map((setting): [string, string] => [setting.id, ""]);
    const allSides = settingById.get("openingLining.thickness")!;
    const inherited = inheritedSettingValue(allSides, opening).value;
    setFields([
      ...cleared,
      ["openingLining.thickness", none ? "0" : inherited === 0 ? String(DEFAULT_LINING_THICKNESS_MM) : ""],
    ]);
  };
  const noLiningSwitch = (
    <label className="opening-editor-switch">
      <input type="checkbox" checked={noLining} onChange={(event) => setNoLining(event.target.checked)} />
      No lining
      <span className="opening-editor-setting-description">
        The opening's sides are the bare wall, finished in the colours below.
      </span>
    </label>
  );
  // A glazed door's lites and middle rail aren't inherited, but belong with its glass
  const glazedDoors =
    (selection.kind === "door" || selection.kind === "slidingDoor") &&
    selection.items.every((door) => effectiveDoorShape(opening, door, draft).glazed);
  const doorLites = (
    [
      ["liteColumns", "Across"],
      ["liteRows", "Up"],
    ] as const
  ).map(([field, label]) => (
    <div key={field} className="opening-editor-setting">
      <label htmlFor={fieldId(field)}>
        Lites {label.toLowerCase()}
        {field === "liteColumns" && (
          <span className="opening-editor-setting-description">
            Panes the glass is divided into by glazing bars; one of each is a single pane.
          </span>
        )}
      </label>
      <NumberInput
        field={field}
        view={fieldView(opening, selection, draft, field)}
        error={errors[field]}
        setField={setField}
        onFocusField={setHighlight}
        step="1"
      />
      <div className="opening-editor-source">
        <FieldError field={field} error={errors[field]} />
      </div>
    </div>
  ));
  const midRailHeight = fieldView(opening, selection, draft, "midRailHeight");
  const midRailWidth = fieldView(opening, selection, draft, "midRailWidth");
  const topRailWidth =
    selection.kind === "door" || selection.kind === "slidingDoor"
      ? effectiveLength(opening, selection.items[0], draft, "door.glazing.widthTop")
      : undefined;
  const midRailFields = (
    [
      [
        "midRailHeight",
        "Middle rail height",
        { ...midRailHeight, placeholder: midRailHeight.mixed ? "mixed" : "None" },
      ],
      [
        "midRailWidth",
        "Middle rail width",
        { ...midRailWidth, placeholder: midRailWidth.mixed ? "mixed" : String(topRailWidth ?? "") },
      ],
    ] as const
  )
    // Its width has no meaning until there is a rail
    .filter(([field]) => field === "midRailHeight" || midRailHeight.value !== "" || midRailHeight.mixed)
    .map(([field, label, view]) => (
      <div key={field} className="opening-editor-setting">
        <label htmlFor={fieldId(field)}>
          {label}
          <span className="opening-editor-setting-description">
            {field === "midRailHeight"
              ? "From the bottom of the door to the underside of a rail across the glass; blank for no rail."
              : "The top rail's width when blank."}
          </span>
        </label>
        <NumberInput field={field} view={view} error={errors[field]} setField={setField} onFocusField={setHighlight} />
        <div className="opening-editor-source">
          <FieldError field={field} error={errors[field]} />
        </div>
      </div>
    ));
  const firstWindow = items.find((item) => item.type === "Window");
  const firstPost = items.find((item) => item.type === "Post");
  const sectionPost =
    firstPost?.type === "Post"
      ? {
          depth: effectiveLength(opening, firstPost, draft, "post.depth") ?? 0,
          setback: effectiveLength(opening, firstPost, draft, "post.setback") ?? 0,
        }
      : undefined;
  const sectionWindow =
    firstWindow?.type === "Window"
      ? {
          shape: effectiveWindowShape(firstWindow, draft),
          value: (id: string) => effectiveLength(opening, firstWindow, draft, id),
        }
      : undefined;
  const selectionIndexes = items.map((item) => opening.contents.indexOf(item) + 1);
  // The diagrams show pending edits to the lining and colours
  const shown = previewOpening(opening, selection, draft);

  const faceView = (
    <FaceView
      opening={shown}
      selected={items}
      highlight={highlight}
      gap={gap}
      onItemClick={clickItem}
      onSpaceClick={(point) =>
        arched ? setMessage("Click-to-add is not available for arched openings.") : chooseSpace(point)
      }
    />
  );
  // What is below the face-on view: warnings, and choosing an item for a space
  const faceNotes = (
    <>
      {warnings.overlap && <p role="status">Warning: opening items overlap.</p>}
      {arched ? (
        <p role="status">
          Adding items and gap checking are unavailable for arched openings; item bounds are checked against the
          rectangular outline only.
        </p>
      ) : (
        warnings.gap && <p role="status">Warning: the opening contains gaps. Click a + to add an item there.</p>
      )}
      {gap && (
        <div className="opening-editor-gap" aria-label="Add item in selected space">
          <p>Choose an item for the highlighted space:</p>
          {(["Window", "StandardDoor", "SlidingDoor", "Post"] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => {
                if (!confirmDiscard()) return;
                const result = editPlan.addOpeningItem(opening, type, gap);
                if (!result.ok) {
                  setMessage(result.error);
                  return;
                }
                resetEditing();
                setSelection(selectItems([result.item]));
              }}
            >
              Add{" "}
              {type === "Window"
                ? "window"
                : type === "StandardDoor"
                  ? "door"
                  : type === "SlidingDoor"
                    ? "sliding door"
                    : "post"}{" "}
              here
            </button>
          ))}
          <button type="button" onClick={() => setGapPoint(undefined)}>
            Cancel
          </button>
        </div>
      )}
    </>
  );
  const selectionBar = (
    <SelectionBar
      opening={opening}
      selection={selection}
      items={items}
      onSelect={(next) => changeSelection(selectItems(next))}
      onRemove={() => {
        if (!confirmDiscard()) return;
        for (const item of items) {
          const result = editPlan.deleteOpeningItem(item);
          if (!result.ok) {
            setMessage(result.error);
            return;
          }
        }
        resetEditing();
        setSelection({ kind: "opening" });
      }}
    />
  );
  const itemsCard = (
    <Card
      title="Items"
      summary={`${opening.contents.length} ${opening.contents.length === 1 ? "item" : "items"} · ${
        selection.kind === "opening"
          ? "opening selected"
          : `${items.length === 1 ? "item" : "items"} ${selectionIndexes.join(", ")} selected`
      }`}
      open={openCards.has("items")}
      onToggle={(open) => toggleCard("items", open)}
    >
      <ItemList
        opening={opening}
        selection={selection}
        items={items}
        onOpeningClick={() => selection.kind !== "opening" && changeSelection({ kind: "opening" })}
        onItemClick={clickItem}
      />
    </Card>
  );
  const section = (
    <OpeningSection opening={shown} window={sectionWindow} post={sectionPost} highlight={highlight} onPick={pick} />
  );
  const inspector = (
    <>
      <Essentials
        opening={opening}
        selection={selection}
        items={items}
        indexes={selectionIndexes}
        draft={draft}
        errors={errors}
        setField={setField}
        onFocusField={setHighlight}
      />
      {settings.length > 0 && (
        <>
          <Overrides opening={opening} settings={settings} views={views} selection={selection} onPick={pick} />
          <div className="opening-editor-toolbar">
            <h3>Inherited settings</h3>
            <label>
              <input
                type="checkbox"
                checked={hideInherited}
                onChange={(event) => setHideInherited(event.target.checked)}
              />
              Hide inherited settings
            </label>
          </div>
          <SettingSections
            opening={opening}
            settings={settings}
            views={views}
            errors={errors}
            hideInherited={hideInherited}
            openSections={openSections}
            multiple={items.length > 1}
            onToggle={(section, open) =>
              setOpenSections((current) => {
                const next = new Set(current);
                if (open) next.add(section);
                else next.delete(section);
                return next;
              })
            }
            setField={setField}
            onFocusField={setHighlight}
            onOpenDefaults={onOpenDefaults}
            extras={selection.kind === "opening" ? { lining: noLiningSwitch } : {}}
            after={glazedDoors ? { "door.glazing.type": [...doorLites, ...midRailFields] } : {}}
            hidden={(setting) =>
              noLining && setting.storage.kind === "openingLining" && setting.storage.property !== "colour"
            }
          />
        </>
      )}
      {errors.form && (
        <p className="opening-editor-error" role="alert">
          {errors.form}
        </p>
      )}
    </>
  );

  return (
    <dialog
      ref={dialogRef}
      className="opening-editor"
      aria-labelledby="opening-editor-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className="opening-editor-header">
        <h2 id="opening-editor-title">Opening editor: {opening.id}</h2>
        <span className="opening-editor-context">
          {[opening.wall?.level?.building?.name, opening.wall?.level?.name, opening.wall?.id]
            .filter(Boolean)
            .join(" › ")}{" "}
          · {width} × {height} · {opening.contents.length} {opening.contents.length === 1 ? "item" : "items"}
        </span>
        <button type="button" aria-label="Close opening editor" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {phone ? (
        <div className="opening-editor-main">
          <PhoneDiagrams face={faceView} section={section} highlight={highlight} />
          <section
            className="opening-editor-column opening-editor-overview opening-editor-inspector"
            aria-label="Settings"
          >
            {faceNotes}
            {selectionBar}
            {message && <p role="alert">{message}</p>}
            {itemsCard}
            {inspector}
          </section>
        </div>
      ) : (
        <div className="opening-editor-main">
          <section className="opening-editor-column opening-editor-overview" aria-label="Opening overview">
            <Card
              title="Face-on view"
              summary="Click to select · Ctrl or Shift-click to select several · click again to deselect"
              open={openCards.has("face")}
              onToggle={(open) => toggleCard("face", open)}
            >
              {faceView}
              {faceNotes}
            </Card>
            {selectionBar}
            {message && <p role="alert">{message}</p>}
            {itemsCard}
            <Card
              title="Section"
              summary={
                sectionWindow
                  ? `bottom rail of item ${opening.contents.indexOf(firstWindow!) + 1}`
                  : firstPost
                    ? `post ${opening.contents.indexOf(firstPost) + 1} on the bottom lining`
                    : "bottom lining"
              }
              open={openCards.has("section")}
              onToggle={(open) => toggleCard("section", open)}
            >
              {section}
              <p className="opening-editor-note">
                {sectionWindow
                  ? `To scale, with pending changes.${items.length > 1 ? " Shows the first selected window." : ""}`
                  : selection.kind === "door" || selection.kind === "slidingDoor"
                    ? "Doors will be drawn here once they have frames."
                    : sectionPost
                      ? "To scale, with pending changes."
                      : "To scale. Lining settings will be editable here later."}
              </p>
            </Card>
          </section>
          <section className="opening-editor-column opening-editor-inspector" aria-label="Settings">
            {inspector}
          </section>
        </div>
      )}
      <footer className="opening-editor-footer">
        <span>{dirty ? "Unapplied changes" : "No unapplied changes"}</span>
        <button type="button" disabled={!dirty} onClick={resetEditing}>
          Revert
        </button>
        <button type="button" className="opening-editor-primary" disabled={!dirty} onClick={apply}>
          Apply
        </button>
      </footer>
    </dialog>
  );
};

export const FaceView = ({
  opening,
  selected,
  highlight,
  gap,
  onItemClick,
  onSpaceClick,
}: {
  opening: Opening;
  selected: OpeningItem[];
  highlight: readonly string[];
  gap?: { x: number; y: number; width: number; height: number };
  onItemClick: (item: OpeningItem, additive: boolean) => void;
  onSpaceClick: (point: { x: number; y: number }) => void;
}) => {
  const { width, height } = openingSize(opening);
  const rectangles = opening.contents.map((item) => itemRectangle(opening, item));
  const lining = {
    head: opening.liningThickness("head"),
    bottom: opening.liningThickness("bottom"),
    left: opening.liningThickness("left"),
    right: opening.liningThickness("right"),
  };
  const pad = Math.max(lining.head, lining.bottom, lining.left, lining.right) + Math.min(width, height) * 0.04;
  const arched = opening.shape === "halfCircleArch";
  const archHeight = Math.min(width / 2, height);
  const outline = arched
    ? `M 0 ${height} V ${archHeight} A ${width / 2} ${archHeight} 0 0 1 ${width} ${archHeight} V ${height} Z`
    : `M 0 0 H ${width} V ${height} H 0 Z`;
  // The lining's outer edge follows the opening's shape, so an arch's lining is curved too
  const outerLeft = -lining.left;
  const outerRight = width + lining.right;
  const liningOutline = arched
    ? `M ${outerLeft} ${height + lining.bottom} V ${archHeight} A ${(outerRight - outerLeft) / 2} ${archHeight + lining.head} 0 0 1 ${outerRight} ${archHeight} V ${height + lining.bottom} Z`
    : `M ${outerLeft} ${-lining.head} H ${outerRight} V ${height + lining.bottom} H ${outerLeft} Z`;
  const markers = arched ? [] : emptySpaceMarkers(width, height, rectangles);
  const badgeSize = Math.min(width, height) * 0.035;
  const colourFill = (id: string | undefined, fallback: string) => {
    const value = opening.colourValue(id);
    return value === undefined ? fallback : `#${value}`;
  };
  const lit = (ids: string[]) => ids.some((id) => highlight.includes(id));
  const point = (event: MouseEvent<SVGElement>) => {
    const svg = event.currentTarget.ownerSVGElement ?? (event.currentTarget as SVGSVGElement);
    const transform = svg.getScreenCTM?.();
    return transform ? new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse()) : undefined;
  };

  return (
    <svg
      className="opening-editor-diagram"
      viewBox={`${-pad} ${-pad} ${width + 2 * pad} ${height + 2 * pad}`}
      role="group"
      aria-label="Opening outline"
      onClick={(event) => {
        const location = point(event);
        if (location) onSpaceClick({ x: location.x, y: location.y });
      }}
    >
      <path
        className={`face-lining${highlight.some((id) => id.startsWith("openingLining.")) ? " is-highlighted" : ""}`}
        fillRule="evenodd"
        d={`${liningOutline} ${outline}`}
      />
      <path className="face-outline" d={outline} />
      {opening.contents.map((item, index) => {
        const rectangle = rectangles[index];
        const isSelected = selected.includes(item);
        const parts: ReactNode[] = [];
        if (item.type === "Window") {
          const sashed = windowTypes[item.windowType].sashRequired;
          const size = (field: SashSizeField) => opening.sashDimension(item, field);
          const left = Math.min(rectangle.width, size("widthLeft"));
          const right = Math.max(left, rectangle.width - size("widthRight"));
          const top = Math.min(rectangle.height, size("widthTop"));
          const bottom = Math.max(top, rectangle.height - size("widthBottom"));
          const { x, y } = rectangle;
          const bars = glazingBarRectangles(opening, item, rectangle).map((bar) => ({
            ...bar,
            x: x + bar.x,
            y: y + bar.y,
          }));
          // The timber is drawn as one piece, with only the glass outlined, so no lines show where members meet
          if (sashed) {
            parts.push(
              <rect
                key="sash"
                className="face-body"
                fill={colourFill(opening.sashColour(item), "#e9e4d8")}
                {...rectangle}
              />,
            );
          }
          const barFill = colourFill(opening.glazingBarColour(item), "#e9e4d8");
          bars.forEach((bar, barIndex) =>
            parts.push(
              <rect
                key={`bar${barIndex}`}
                className="face-body"
                x={bar.x}
                y={bar.y}
                width={bar.width}
                height={bar.height}
                fill={barFill}
              />,
            ),
          );
          const glass = sashed ? { x: x + left, y: y + top, width: right - left, height: bottom - top } : rectangle;
          panes(glass, bars).forEach((pane, paneIndex) =>
            parts.push(<rect key={`pane${paneIndex}`} className="face-glass" {...pane} />),
          );
          // Members and bars are drawn over the top only to show which one a focused setting applies to
          const members: [string, number, number, number, number][] = sashed
            ? [
                ["sash.widthTop", x, y, rectangle.width, top],
                ["sash.widthBottom", x, y + bottom, rectangle.width, rectangle.height - bottom],
                ["sash.widthLeft", x, y + top, left, bottom - top],
                ["sash.widthRight", x + right, y + top, rectangle.width - right, bottom - top],
              ]
            : [];
          for (const bar of bars) members.push(["glazingBar.barWidth", bar.x, bar.y, bar.width, bar.height]);
          members.forEach(([id, mx, my, mw, mh], memberIndex) =>
            parts.push(
              <rect
                key={`member${memberIndex}`}
                className={`face-member${isSelected && lit([id]) ? " is-highlighted" : ""}`}
                x={mx}
                y={my}
                width={Math.max(mw, 0)}
                height={Math.max(mh, 0)}
                data-settings={id}
              />,
            ),
          );
        } else if (item.type === "Post") {
          parts.push(
            <rect
              key="post"
              className="face-timber"
              fill={colourFill(opening.postColour(item), "#e9e4d8")}
              {...rectangle}
            />,
          );
        } else {
          const handleOnLeft = item.type === "StandardDoor" && item.hingeSide === "right";
          const handleRadius = Math.min(rectangle.width * 0.04, 25);
          // A sliding door's leaves overlap in the middle, with the one nearer face A in front
          const leafWidth = item.type === "SlidingDoor" ? rectangle.width * 0.55 : rectangle.width;
          const leaves = item.type === "SlidingDoor" ? [0, rectangle.width - leafWidth] : [0];
          const glazed = opening.doorGlazed(item);
          leaves.forEach((offset, leafIndex) => {
            const leaf = { ...rectangle, x: rectangle.x + offset, width: leafWidth };
            parts.push(
              <rect
                key={`leaf${leafIndex}`}
                className="face-leaf"
                fill={colourFill(opening.doorColour(item, "A"), "#d9cbb4")}
                {...leaf}
              />,
            );
            if (!glazed) return;
            const glass = doorGlassRectangle(opening, item, leaf);
            const bars = doorGlazingBarRectangles(opening, item, leaf).map((bar) => ({
              ...bar,
              x: leaf.x + bar.x,
              y: leaf.y + bar.y,
            }));
            const barFill = colourFill(opening.doorGlazingBarColour(item, "A"), "#e9e4d8");
            bars.forEach((bar, barIndex) =>
              parts.push(
                <rect
                  key={`leaf${leafIndex}bar${barIndex}`}
                  className="face-body"
                  x={bar.x}
                  y={bar.y}
                  width={bar.width}
                  height={bar.height}
                  fill={barFill}
                />,
              ),
            );
            const glassArea = { ...glass, x: leaf.x + glass.x, y: leaf.y + glass.y };
            // The leaf shows through as the middle rail, where there is no glass
            const rail = doorMidRailRectangle(opening, item, leaf);
            const midRail = rail && { ...rail, x: leaf.x + rail.x, y: leaf.y + rail.y };
            panes(glassArea, midRail ? [...bars, { ...midRail, orientation: "horizontal" }] : bars).forEach(
              (pane, paneIndex) =>
                parts.push(<rect key={`leaf${leafIndex}pane${paneIndex}`} className="face-glass" {...pane} />),
            );
            // Stiles, rails and bars are drawn over the top only to show which one a focused setting applies to
            const members: [string, number, number, number, number][] = [
              ["door.glazing.widthTop", leaf.x, leaf.y, leaf.width, glass.y],
              [
                "door.glazing.widthBottom",
                leaf.x,
                glassArea.y + glass.height,
                leaf.width,
                leaf.height - glass.y - glass.height,
              ],
              ["door.glazing.widthLeft", leaf.x, glassArea.y, glass.x, glass.height],
              [
                "door.glazing.widthRight",
                glassArea.x + glass.width,
                glassArea.y,
                leaf.width - glass.x - glass.width,
                glass.height,
              ],
              ...(midRail
                ? [
                    ["midRailHeight", midRail.x, midRail.y, midRail.width, midRail.height] as [
                      string,
                      number,
                      number,
                      number,
                      number,
                    ],
                  ]
                : []),
              ...bars.map((bar): [string, number, number, number, number] => [
                "door.glazingBars.barWidth",
                bar.x,
                bar.y,
                bar.width,
                bar.height,
              ]),
            ];
            members.forEach(([id, mx, my, mw, mh], memberIndex) =>
              parts.push(
                <rect
                  key={`leaf${leafIndex}member${memberIndex}`}
                  className={`face-member${isSelected && lit(id === "midRailHeight" ? [id, "midRailWidth"] : [id]) ? " is-highlighted" : ""}`}
                  x={mx}
                  y={my}
                  width={Math.max(mw, 0)}
                  height={Math.max(mh, 0)}
                  data-settings={id}
                />,
              ),
            );
          });
          parts.push(
            <circle
              key="handle"
              className="face-handle"
              cx={rectangle.x + (handleOnLeft ? rectangle.width * 0.1 : rectangle.width * 0.9)}
              cy={rectangle.y + rectangle.height * 0.52}
              r={handleRadius}
            />,
          );
        }
        const radius = Math.max(Math.min(badgeSize, rectangle.width * 0.4, rectangle.height * 0.4), 1);
        const cx = rectangle.x + rectangle.width / 2;
        const cy = rectangle.y + Math.min(rectangle.height / 2, badgeSize * 2.2);
        return (
          <g
            key={index}
            className={`face-item${isSelected ? " is-selected" : ""}`}
            role="button"
            tabIndex={0}
            aria-label={`${index + 1}. ${itemName(item)}`}
            aria-pressed={isSelected}
            onClick={(event) => {
              event.stopPropagation();
              if (event.ctrlKey || event.metaKey || event.shiftKey) {
                onItemClick(item, true);
                return;
              }
              const location = point(event);
              // Repeated clicks cycle through overlapping items
              const hits = location
                ? opening.contents
                    .filter((_, i) => {
                      const r = rectangles[i];
                      return (
                        location.x >= r.x &&
                        location.x < r.x + r.width &&
                        location.y >= r.y &&
                        location.y < r.y + r.height
                      );
                    })
                    .reverse()
                : [];
              const active = selected.length === 1 ? hits.indexOf(selected[0]) : -1;
              onItemClick(hits[(active + 1) % hits.length] ?? item, false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onItemClick(item, event.ctrlKey || event.metaKey || event.shiftKey);
              }
            }}
          >
            {parts}
            <rect className="face-item-outline" {...rectangle} />
            <g className="face-badge">
              <circle cx={cx} cy={cy} r={radius} />
              <text x={cx} y={cy} fontSize={radius * 1.1} textAnchor="middle" dominantBaseline="central">
                {index + 1}
              </text>
            </g>
          </g>
        );
      })}
      {gap && <rect className="face-gap" {...gap} />}
      {markers.map((marker, index) => (
        <g
          key={index}
          className="face-marker"
          role="button"
          tabIndex={0}
          aria-label={`Add item in empty space ${index + 1}`}
          onClick={(event) => {
            event.stopPropagation();
            onSpaceClick(marker);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onSpaceClick(marker);
            }
          }}
        >
          <text x={marker.x} y={marker.y} textAnchor="middle" dominantBaseline="central" fontSize={marker.size}>
            +
          </text>
        </g>
      ))}
    </svg>
  );
};

/** The panes of glass left between the glazing bars, which divide the glass into a grid. */
const panes = (glass: { x: number; y: number; width: number; height: number }, bars: GlazingBarRectangle[]) => {
  const intervals = (start: number, length: number, cuts: [number, number][]) => {
    const result: [number, number][] = [];
    let from = start;
    for (const [cut, size] of [...cuts].sort((a, b) => a[0] - b[0])) {
      if (cut > from) result.push([from, cut - from]);
      from = Math.max(from, cut + size);
    }
    if (start + length > from) result.push([from, start + length - from]);
    return result;
  };
  const columns = intervals(
    glass.x,
    glass.width,
    bars.filter((bar) => bar.orientation === "vertical").map((bar) => [bar.x, bar.width]),
  );
  const rows = intervals(
    glass.y,
    glass.height,
    bars.filter((bar) => bar.orientation === "horizontal").map((bar) => [bar.y, bar.height]),
  );
  return rows.flatMap(([py, height]) => columns.map(([px, width]) => ({ x: px, y: py, width, height })));
};

type CardName = "face" | "items" | "section";

/** An expandable card, like the settings sections, with a one-line summary shown when it is closed or open. */
export const Card = ({
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}) => (
  <details
    className="opening-editor-settings opening-editor-card"
    open={open}
    onToggle={(event) => onToggle(event.currentTarget.open)}
  >
    <summary>
      <span className="opening-editor-settings-name">{title}</span>
      <span className="opening-editor-card-summary">{summary}</span>
    </summary>
    <div className="opening-editor-card-body">{children}</div>
  </details>
);

/** Shortcuts for selecting related items, and removing the selected ones. */
const SelectionBar = ({
  opening,
  selection,
  items,
  onSelect,
  onRemove,
}: {
  opening: Opening;
  selection: OpeningSelection;
  items: OpeningItem[];
  onSelect: (items: OpeningItem[]) => void;
  onRemove: () => void;
}) => {
  const same = (candidates: OpeningItem[]) =>
    candidates.length === items.length && candidates.every((item) => items.includes(item));
  const links: [string, OpeningItem[]][] = [];
  if (selection.kind !== "opening") {
    const ofKind = opening.contents.filter((item) => selectionKindOf(item) === selection.kind);
    const first = items[0];
    if (first?.type === "Window") {
      const ofType = ofKind.filter((item) => item.type === "Window" && item.windowType === first.windowType);
      if (ofType.length > 1 && ofType.length < ofKind.length && !same(ofType)) {
        links.push([`All ${first.windowType} (${ofType.length})`, ofType]);
      }
    }
    if (ofKind.length > 1 && !same(ofKind)) {
      links.push([`All ${kindNames[selection.kind]}s (${ofKind.length})`, ofKind]);
    }
    if (items.length > 1) links.push([`Just ${opening.contents.indexOf(first) + 1}`, [first]]);
  }
  if (links.length === 0 && items.length === 0) return null;
  return (
    <div className="opening-editor-selection-bar">
      {links.length > 0 && (
        <span className="opening-editor-select-links">
          Select:
          {links.map(([label, next]) => (
            <button key={label} type="button" onClick={() => onSelect(next)}>
              {label}
            </button>
          ))}
        </span>
      )}
      {items.length > 0 && (
        <button type="button" className="opening-editor-remove" onClick={onRemove}>
          {items.length === 1 ? "Remove selected item" : `Remove ${items.length} selected items`}
        </button>
      )}
    </div>
  );
};

const ItemList = ({
  opening,
  selection,
  items,
  onOpeningClick,
  onItemClick,
}: {
  opening: Opening;
  selection: OpeningSelection;
  items: OpeningItem[];
  onOpeningClick: () => void;
  onItemClick: (item: OpeningItem, additive: boolean) => void;
}) => {
  const { width, height } = openingSize(opening);
  return (
    <div className="opening-editor-items" aria-label="Opening items">
      <button
        type="button"
        className="opening-editor-item opening-editor-item-opening"
        aria-pressed={selection.kind === "opening"}
        onClick={onOpeningClick}
      >
        <span className="opening-editor-item-number" aria-hidden="true">
          ▢
        </span>
        <span className="opening-editor-item-name">Opening properties</span>
        <span className="opening-editor-item-size">
          {width} × {height}
        </span>
      </button>
      {opening.contents.map((item, index) => {
        const rectangle = itemRectangle(opening, item);
        return (
          <button
            key={index}
            type="button"
            className="opening-editor-item"
            aria-pressed={items.includes(item)}
            onClick={(event) => onItemClick(item, event.ctrlKey || event.metaKey || event.shiftKey)}
          >
            <span className="opening-editor-item-number">{index + 1}</span>
            <span className="opening-editor-item-name">{itemName(item)}</span>
            <span className="opening-editor-item-size">
              {rectangle.width} × {rectangle.height}
            </span>
          </button>
        );
      })}
      {opening.contents.length === 0 && <p>This opening has no items.</p>}
    </div>
  );
};

export type FieldProps = {
  field: string;
  view: FieldView;
  error?: string;
  setField: (field: string, value: string) => void;
  onFocusField: (fields: string[]) => void;
  step?: string;
};

export const NumberInput = ({ field, view, error, setField, onFocusField, step = "any" }: FieldProps) => {
  const prefix = useContext(FieldIdPrefix);
  return (
    <input
      id={fieldId(field, prefix)}
      type="number"
      step={step}
      className={view.ownCount > 0 ? "is-own" : undefined}
      value={view.value}
      placeholder={view.placeholder}
      aria-invalid={!!error}
      aria-describedby={error ? `${fieldId(field, prefix)}-error` : undefined}
      onChange={(event) => setField(field, event.target.value)}
      onFocus={() => onFocusField([field])}
      onBlur={() => onFocusField([])}
    />
  );
};

// One of the given options, such as a colour from the plan's and built-in colours, or blank to inherit
const OptionSelect = ({
  field,
  view,
  options,
  setField,
  onFocusField,
}: {
  field: string;
  view: FieldView;
  options: readonly (readonly [string, string])[];
  setField: (field: string, value: string) => void;
  onFocusField: (fields: string[]) => void;
}) => {
  const prefix = useContext(FieldIdPrefix);
  const value = view.mixed ? "" : view.value;
  const inherited = view.mixed ? "mixed" : `${view.inherited || view.placeholder} (inherited)`;
  return (
    <select
      id={fieldId(field, prefix)}
      title={value === "" ? inherited : view.valueText}
      className={view.ownCount > 0 ? "is-own" : undefined}
      value={value}
      onChange={(event) => setField(field, event.target.value)}
      onFocus={() => onFocusField([field])}
      onBlur={() => onFocusField([])}
    >
      <option value="">{inherited}</option>
      {options.map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
      {value !== "" && !options.some(([id]) => id === value) && <option value={value}>{value}</option>}
    </select>
  );
};

export const FieldError = ({ field, error }: { field: string; error?: string }) => {
  const prefix = useContext(FieldIdPrefix);
  return error ? (
    <span className="opening-editor-error" id={`${fieldId(field, prefix)}-error`} role="alert">
      {error}
    </span>
  ) : null;
};

const Essentials = ({
  opening,
  selection,
  items,
  indexes,
  draft,
  errors,
  setField,
  onFocusField,
}: {
  opening: Opening;
  selection: OpeningSelection;
  items: OpeningItem[];
  indexes: number[];
  draft: OpeningDraft;
  errors: OpeningDraftErrors;
  setField: (field: string, value: string) => void;
  onFocusField: (fields: string[]) => void;
}) => {
  const view = (field: string) => fieldView(opening, selection, draft, field);
  const choice = (field: string, label: string, options: [string, string][], description?: string) => {
    const current = view(field);
    return (
      <div className="opening-editor-essential">
        <label htmlFor={fieldId(field)}>{label}</label>
        <div>
          <select
            id={fieldId(field)}
            value={current.mixed ? "" : current.value || current.placeholder}
            aria-describedby={description ? `${fieldId(field)}-description` : undefined}
            onChange={(event) => setField(field, event.target.value)}
          >
            {current.mixed && <option value="">Mixed</option>}
            {options.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
          {description && (
            <p className="opening-editor-description" id={`${fieldId(field)}-description`}>
              {description}
            </p>
          )}
          <FieldError field={field} error={errors[field]} />
        </div>
      </div>
    );
  };
  /** Labelled number boxes in a row of `columns` equal columns. */
  const numbers = (label: string, fields: [string, string][], columns = 4) => (
    <div className="opening-editor-essential has-sub-labels">
      <span className="opening-editor-essential-label">{label}</span>
      <div>
        <div
          className="opening-editor-number-grid"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {fields.map(([field, text]) => (
            <label key={field}>
              {text}
              <NumberInput
                field={field}
                view={view(field)}
                error={errors[field]}
                setField={setField}
                onFocusField={onFocusField}
                step={
                  field === "width" || field === "height" || field === "openingWidth" || field === "openingHeight"
                    ? "any"
                    : "1"
                }
              />
            </label>
          ))}
        </div>
        {fields.map(([field]) => (
          <FieldError key={field} field={field} error={errors[field]} />
        ))}
      </div>
    </div>
  );

  const windowType = view("windowType");
  const effectiveType = draft.windowType ?? (windowType.mixed ? undefined : windowType.value);
  const title =
    selection.kind === "opening"
      ? "Opening"
      : items.length > 1
        ? `${items.length} ${kindNames[selection.kind]}s selected`
        : itemName(items[0]);
  return (
    <div className="opening-editor-essentials">
      <div className="opening-editor-essentials-title">
        <strong>{title}</strong>
        <span>
          {selection.kind === "opening"
            ? opening.id
            : items.length > 1
              ? `items ${indexes.join(", ")}`
              : `item ${indexes[0]} of ${opening.contents.length}`}
        </span>
      </div>
      {selection.kind === "opening" && (
        <>
          <div className="opening-editor-essential">
            <label htmlFor={fieldId("openingId")}>ID</label>
            <div>
              <input
                id={fieldId("openingId")}
                value={view("openingId").value}
                spellCheck={false}
                aria-invalid={!!errors.openingId}
                aria-describedby={errors.openingId ? `${fieldId("openingId")}-error` : undefined}
                onChange={(event) => setField("openingId", event.target.value)}
              />
              <FieldError field="openingId" error={errors.openingId} />
            </div>
          </div>
          {choice("shape", "Shape", [
            ["rectangle", "Rectangle"],
            ["halfCircleArch", "Half-circle arch"],
          ])}
          {numbers("Size and position", [
            ["openingWidth", "Width"],
            ["openingHeight", "Height"],
            ["distanceAlongWall", "Along wall"],
            ["distanceFromFloor", "From floor"],
          ])}
        </>
      )}
      {selection.kind === "window" &&
        choice(
          "windowType",
          "Type",
          Object.keys(windowTypes).map((type) => [type, capitalise(type)]),
          effectiveType && effectiveType in windowTypes
            ? windowTypes[effectiveType as keyof typeof windowTypes].description
            : undefined,
        )}
      {selection.kind === "window" &&
        numbers(
          "Lites",
          [
            ["liteColumns", "Across"],
            ["liteRows", "Up"],
          ],
          2,
        )}
      {selection.kind === "door" && (
        <>
          {choice("hingeSide", "Hinge side", [
            ["left", "Left"],
            ["right", "Right"],
          ])}
          {choice("swingDirection", "Swings", [
            ["in", "In"],
            ["out", "Out"],
          ])}
          {numbers("Open angle", [["openAngle", "Degrees"]])}
        </>
      )}
      {selection.kind !== "opening" &&
        numbers("Position and size", [
          ["x", "X"],
          ["y", "Y"],
          ["width", "Width"],
          ["height", "Height"],
        ])}
    </div>
  );
};

const Overrides = ({
  opening,
  settings,
  views,
  selection,
  onPick,
}: {
  opening: Opening;
  settings: InheritedSetting[];
  views: Map<string, FieldView>;
  selection: OpeningSelection;
  onPick: (field: string) => void;
}) => {
  const overridden = settings.filter((setting) => (views.get(setting.id)?.ownCount ?? 0) > 0);
  const multiple = selection.kind !== "opening" && selection.items.length > 1;
  const subject = multiple ? "these" : `this ${selection.kind === "opening" ? "opening" : kindNames[selection.kind]}`;
  return (
    <p className="opening-editor-overrides">
      {overridden.length === 0 ? (
        "Everything else is inherited from the defaults."
      ) : (
        <>
          Set on {subject} instead of the defaults:
          {overridden.map((setting) => {
            const view = views.get(setting.id)!;
            return (
              <button key={setting.id} type="button" onClick={() => onPick(setting.id)}>
                {setting.overrideLabelFor?.(opening) ?? setting.overrideLabel}{" "}
                {view.mixed ? "mixed" : view.valueText || view.placeholder}
              </button>
            );
          })}
        </>
      )}
    </p>
  );
};

const SettingSections = ({
  opening,
  settings,
  views,
  errors,
  hideInherited,
  openSections,
  multiple,
  onToggle,
  setField,
  onFocusField,
  onOpenDefaults,
  extras = {},
  after = {},
  hidden = () => false,
}: {
  opening: Opening;
  settings: InheritedSetting[];
  views: Map<string, FieldView>;
  errors: OpeningDraftErrors;
  hideInherited: boolean;
  openSections: ReadonlySet<SettingSection>;
  multiple: boolean;
  onToggle: (section: SettingSection, open: boolean) => void;
  setField: (field: string, value: string) => void;
  onFocusField: (fields: string[]) => void;
  onOpenDefaults?: OpenDefaults;
  /** Shown at the top of a section, such as a switch for several of its settings at once. */
  extras?: Partial<Record<SettingSection, ReactNode>>;
  /** Shown after a setting, whether or not it is shown, such as fields that belong with it but aren't inherited. */
  after?: Partial<Record<string, ReactNode>>;
  /** Settings that don't apply as things are, such as a lining's colour when there is no lining. */
  hidden?: (setting: InheritedSetting) => boolean;
}) => {
  const colours = availableColours(opening.wall?.level?.building?.plan?.colours ?? []);
  // Focusing a setting also highlights the parts of the diagrams that show it
  const focus = (fields: string[]) =>
    onFocusField(fields.flatMap((id) => [id, ...(settingById.get(id)?.highlights?.(opening) ?? [])]));
  const visible = (setting: InheritedSetting) =>
    !hidden(setting) && (!hideInherited || (views.get(setting.id)?.ownCount ?? 0) > 0 || !!errors[setting.id]);
  const sections = sectionOrder
    .map((section) => ({ section, settings: settings.filter((setting) => setting.section === section) }))
    .filter(
      (entry) =>
        entry.settings.some(visible) ||
        (entry.settings.length > 0 && extras[entry.section]) ||
        entry.settings.some((setting) => after[setting.id]),
    );
  if (sections.length === 0) {
    return (
      <p className="opening-editor-note">
        Nothing here is set on {multiple ? "these items" : "this item"}. Everything is inherited.
      </p>
    );
  }
  return (
    <>
      {sections.map(({ section, settings: sectionSettings }) => {
        const count = sectionSettings.filter((setting) => (views.get(setting.id)?.ownCount ?? 0) > 0).length;
        const rows: ReactNode[] = extras[section] ? [<Fragment key="extra">{extras[section]}</Fragment>] : [];
        let group: string | undefined;
        for (const setting of sectionSettings) {
          if (!visible(setting)) {
            if (after[setting.id]) rows.push(<Fragment key={`after-${setting.id}`}>{after[setting.id]}</Fragment>);
            continue;
          }
          if (setting.group !== group) {
            group = setting.group;
            if (group) rows.push(<h4 key={`group-${group}`}>{group}</h4>);
          }
          rows.push(
            <SettingRow
              key={setting.id}
              setting={{ ...setting, label: setting.labelFor?.(opening) ?? setting.label }}
              view={views.get(setting.id)!}
              error={errors[setting.id]}
              multiple={multiple}
              setField={setField}
              onFocusField={focus}
              onOpenDefaults={onOpenDefaults}
              colours={colours}
            />,
          );
          if (after[setting.id]) rows.push(<Fragment key={`after-${setting.id}`}>{after[setting.id]}</Fragment>);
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
              <span className="opening-editor-settings-name">{settingSectionNames[section]}</span>
              <span className={`opening-editor-count${count === 0 ? " is-none" : ""}`}>
                {count === 0 ? "inherited" : `${count} set here`}
              </span>
              <span className="opening-editor-settings-summary">{sectionSummary(section, views)}</span>
            </summary>
            <div className="opening-editor-settings-rows">{rows}</div>
          </details>
        );
      })}
    </>
  );
};

const settingUnit = (kind: "length" | "angle" | "lumens" | "kelvin" | undefined) =>
  kind === "angle" ? "°" : kind === "lumens" ? "lm" : kind === "kelvin" ? "K" : "mm";

export const SettingRow = ({
  setting,
  view,
  error,
  multiple,
  setField,
  onFocusField,
  onOpenDefaults,
  note,
  colours = [],
}: {
  setting: {
    id: string;
    label: string;
    description?: string;
    kind?: "length" | "angle" | "count" | "colour" | "choice" | "lumens" | "kelvin";
    options?: readonly (readonly [string, string])[];
  };
  view: FieldView;
  error?: string;
  multiple: boolean;
  setField: (field: string, value: string) => void;
  onFocusField: (fields: string[]) => void;
  onOpenDefaults?: OpenDefaults;
  /** Shown below the field's source, such as the items that set their own value. */
  note?: ReactNode;
  /** The colours to choose from, for a colour setting. */
  colours?: JsonColour[];
}) => {
  const prefix = useContext(FieldIdPrefix);
  const reset = (label: string) => (
    <button type="button" onClick={() => setField(setting.id, "")}>
      {label} {view.inherited ?? "inherited"}
    </button>
  );
  let status: ReactNode;
  if (error) status = <FieldError field={setting.id} error={error} />;
  else if (view.mixed) {
    status = (
      <>
        <span className="opening-editor-mixed">
          mixed: {view.mixedValues.map(([value, count]) => `${value || "–"} on ${count}`).join(", ")}
        </span>
        {view.ownCount > 0 && reset("Reset all to")}
      </>
    );
  } else if (view.ownCount > 0) {
    status = (
      <>
        <span className="opening-editor-own">
          ● set here{multiple ? ` on ${view.ownCount} of ${view.itemCount}` : ""}
        </span>
        {reset("Reset to")}
      </>
    );
  } else status = <SourceText source={view.source} field={setting.id} onOpenDefaults={onOpenDefaults} />;
  return (
    <div
      className={`opening-editor-setting${setting.kind === "colour" || setting.kind === "choice" ? " is-colour" : ""}`}
      onPointerEnter={(event) => event.pointerType === "mouse" && onFocusField([setting.id])}
      onPointerLeave={(event) => event.pointerType === "mouse" && onFocusField([])}
    >
      <label htmlFor={fieldId(setting.id, prefix)}>
        {setting.label}{" "}
        {setting.kind !== "colour" && setting.kind !== "choice" && setting.kind !== "count" && (
          <span className="opening-editor-unit">{settingUnit(setting.kind)}</span>
        )}
        {setting.description && <span className="opening-editor-setting-description">{setting.description}</span>}
      </label>
      {setting.kind === "colour" || setting.kind === "choice" ? (
        <OptionSelect
          field={setting.id}
          view={view}
          options={
            setting.kind === "choice"
              ? (setting.options ?? [])
              : colours.map((colour) => [colour.id, colourChoiceName(colour)] as const)
          }
          setField={setField}
          onFocusField={onFocusField}
        />
      ) : (
        <NumberInput field={setting.id} view={view} error={error} setField={setField} onFocusField={onFocusField} />
      )}
      <div className="opening-editor-source">{status}</div>
      {note && <div className="opening-editor-note-row">{note}</div>}
    </div>
  );
};
