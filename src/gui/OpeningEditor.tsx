import { itemName as nameOf } from "../model/itemNames";
import { Advanced } from "./Advanced";
import { availableColours } from "../model/builtInColours";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  arrangementWarnings,
  itemRectangle,
  largestEmptyRectangle,
  openingSize,
} from "../model/geom/openingArrangement";
import { DEFAULT_LINING_THICKNESS_MM, liningSides, type Opening, type OpeningItem } from "../model/Opening";
import {
  inheritedSettingValue,
  settingById,
  settingSectionNames,
  sideName,
  type InheritedSetting,
  type SettingSection,
} from "../model/openingSettings";
import type { PlanEditor } from "../model/PlanEditor";
import { windowTypes } from "../model/windowTypes";
import { ActiveSettingContext, useActiveSetting } from "./activeSetting";
import { FaceView } from "./FaceView";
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
  type OpeningDraft,
  type OpeningDraftErrors,
  type OpeningSelection,
} from "./openingDraft";
import { OpeningSection } from "./OpeningSection";
import { capitalise, fieldId, itemName, sectionSummary } from "./openingFields";
import { PhoneDiagrams } from "./PhoneDiagrams";
import {
  FieldError,
  FieldGroup,
  NumberInput,
  SettingDescription,
  SettingGroups,
  SettingTable,
  type OpenDefaults,
  type SettingSpec,
} from "./SettingRows";
import { SectionAccordion, SectionNav, SectionPane, type SettingsSection } from "./SettingsSections";
import { usePhoneLayout } from "./usePhoneLayout";
import { useSections } from "./useSections";
import { WindowFooter, WindowHeader } from "./WindowFrame";
import "./SettingsDialog.css";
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
  const [onlySet, setOnlySet] = useState(false);
  // The section shown stays as other items are selected, where they have it too
  const { active, open, show, toggle } = useSections("details", ["sash", "leaf", "doorGlazing", "post"]);
  const { active: activeSetting, highlighted } = useActiveSetting();
  // A setting can also be shown by parts of the diagrams that belong to others
  const highlight = highlighted ? [highlighted, ...(settingById.get(highlighted)?.highlights?.(opening) ?? [])] : [];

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
      return false;
    const result = applyOpeningDraft(opening, selection, draft, editPlan);
    setErrors(result);
    const failed = Object.keys(result);
    if (failed.length === 0) {
      setDraft({});
      return true;
    }
    // Shows the first field with an error, unless the section shown has one
    const sections = failed
      .filter((field) => field !== "form")
      .map((field) => {
        // A door's lites and middle rail are with its glass
        const withGlass = /^(lite|midRail)/.test(field) && selection.kind !== "window";
        return withGlass ? "doorGlazing" : (settingById.get(field)?.section ?? "details");
      });
    if (sections.length > 0 && !sections.includes(active as SettingSection)) show(sections[0]);
    return false;
  };

  const pick = (field: string) => {
    const setting = settingById.get(field);
    if (setting) {
      show(setting.section);
      if (onlySet && fieldView(opening, selection, draft, field).ownCount === 0) setOnlySet(false);
    }
    // Focus once the section holding the field is showing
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
      <span className="setting-description">The opening's sides are the bare wall, finished in the colours below.</span>
    </label>
  );
  // A glazed door's lites and middle rail aren't inherited, but belong with its glass
  const glazedDoors =
    (selection.kind === "door" || selection.kind === "slidingDoor") &&
    selection.items.every((door) => effectiveDoorShape(opening, door, draft).glazed);
  const doorLites = (
    [
      ["liteColumns", "Lites across"],
      ["liteRows", "Lites up"],
    ] as const
  ).map(([field, label]) => (
    <div key={field} className="setting-row">
      <label htmlFor={fieldId(field)}>{label}</label>
      <NumberInput
        field={field}
        view={{ ...fieldView(opening, selection, draft, field), ownCount: 0 }}
        error={errors[field]}
        setField={setField}
        step="1"
        described={field === "liteColumns"}
      />
      {field === "liteColumns" && <SettingDescription field={field}>{LITES_DESCRIPTION}</SettingDescription>}
      {errors[field] && (
        <div className="setting-status">
          <FieldError field={field} error={errors[field]} />
        </div>
      )}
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
      ["midRailHeight", "Middle rail height", midRailHeight, "None"],
      ["midRailWidth", "Middle rail width", midRailWidth, String(topRailWidth ?? "")],
    ] as const
  )
    // Its width has no meaning until there is a rail
    .filter(([field]) => field === "midRailHeight" || midRailHeight.value !== "" || midRailHeight.mixed)
    .map(([field, label, view, blank]) => (
      <div key={field} className="setting-row">
        <label htmlFor={fieldId(field)}>
          {label}
          <span className="setting-unit"> mm</span>
        </label>
        <NumberInput
          field={field}
          view={{ ...view, ownCount: 0, placeholder: view.mixed ? "mixed" : blank }}
          error={errors[field]}
          setField={setField}
          described
        />
        <SettingDescription field={field}>
          {field === "midRailHeight"
            ? "From the bottom of the door to its underside; blank for no rail."
            : "Blank matches the top rail."}
        </SettingDescription>
        {errors[field] && (
          <div className="setting-status">
            <FieldError field={field} error={errors[field]} />
          </div>
        )}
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
      {message && <p role="alert">{message}</p>}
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
              className="button"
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
          <button type="button" className="button" onClick={() => setGapPoint(undefined)}>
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
  const itemList = (
    <ItemList
      opening={opening}
      selection={selection}
      items={items}
      onOpeningClick={() => selection.kind !== "opening" && changeSelection({ kind: "opening" })}
      onItemClick={clickItem}
    >
      {selectionBar}
    </ItemList>
  );
  const sectionView = (
    <OpeningSection opening={shown} window={sectionWindow} post={sectionPost} highlight={highlight} onPick={pick} />
  );
  const sectionName = sectionWindow
    ? `bottom rail of item ${opening.contents.indexOf(firstWindow!) + 1}`
    : firstPost
      ? `post ${opening.contents.indexOf(firstPost) + 1} on the bottom lining`
      : "bottom lining";

  const isSet = (id: string) => (views.get(id)?.ownCount ?? 0) > 0;
  const visible = ({ id }: { id: string }) => {
    const setting = settingById.get(id)!;
    // A lining's sizes mean nothing when there is no lining
    if (noLining && setting.storage.kind === "openingLining" && setting.storage.property !== "colour") return false;
    return !onlySet || isSet(id) || !!errors[id];
  };
  const specOf = (setting: InheritedSetting): SettingSpec => ({
    id: setting.id,
    label: setting.labelFor?.(opening) ?? setting.label,
    fullLabel: setting.overrideLabelFor?.(opening) ?? setting.overrideLabel,
    kind: setting.kind,
    options: setting.options,
    group: setting.group,
    groupDescription: setting.groupDescription,
  });
  const list = {
    views,
    errors,
    setField,
    onOpenDefaults,
    colours: availableColours(opening.wall?.level?.building?.plan?.colours ?? []),
    multiple: items.length > 1,
  };
  const details = (
    <Essentials
      opening={opening}
      selection={selection}
      items={items}
      draft={draft}
      errors={errors}
      setField={setField}
    />
  );
  const sections: SettingsSection[] = [
    { id: "details", name: "Details", summary: detailsSummary(opening, items), content: details },
    ...sectionOrder.flatMap((id): SettingsSection[] => {
      const members = settings.filter((setting) => setting.section === id);
      const extra = id === "lining" && members.length > 0 ? noLiningSwitch : undefined;
      const after =
        id === "doorGlazing" && glazedDoors ? { "door.glazing.type": [...doorLites, ...midRailFields] } : {};
      if (!members.some(visible) && !extra && !members.some((setting) => setting.id in after)) return [];
      const name = settingSectionNames[id];
      const specs = members.map(specOf);
      return [
        {
          id,
          name,
          summary: sectionSummary(id, views),
          count: members.filter((setting) => isSet(setting.id)).length,
          content: (
            <>
              {extra}
              {id === "lining" && !phone ? (
                <SettingTable
                  title={name}
                  description={`${liningColumns(specs)
                    .slice(2)
                    .map((column) => column.name)
                    .join(" and ")} are how far the lining stands out past the wall's finished faces.`}
                  settings={specs}
                  columns={liningColumns(specs)}
                  visible={visible}
                  {...list}
                />
              ) : (
                <SettingGroups title={name} settings={specs} visible={visible} after={after} {...list} />
              )}
            </>
          ),
        },
      ];
    }),
  ];
  const section = sections.find(({ id }) => id === active) ?? sections[0];
  const formError = errors.form && (
    <p className="setting-error" role="alert">
      {errors.form}
    </p>
  );
  const onlySetSwitch = settings.length > 0 && (
    <label>
      <input type="checkbox" checked={onlySet} onChange={(event) => setOnlySet(event.target.checked)} />
      Show only what's set here
    </label>
  );
  const selected =
    selection.kind === "opening"
      ? "Opening"
      : items.length > 1
        ? `${items.length} ${kindNames[selection.kind]}s selected`
        : `${selectionIndexes[0]} · ${itemName(items[0])}`;

  return (
    <ActiveSettingContext value={activeSetting}>
      <dialog
        ref={dialogRef}
        className="settings-dialog settings-fields opening-editor"
        aria-labelledby="opening-editor-title"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
      >
        <WindowHeader
          id="opening-editor-title"
          title={nameOf(opening)}
          context={`Opening · ${[
            opening.wall?.level?.building?.name,
            opening.wall?.level?.name,
            opening.wall && nameOf(opening.wall),
          ]
            .filter(Boolean)
            .join(" › ")}`}
          closeLabel="Close opening editor"
          onClose={close}
        />
        {phone ? (
          <div className="settings-dialog-main">
            <PhoneDiagrams face={faceView} section={sectionView} highlight={highlight} />
            <section className="settings-dialog-scroll" aria-label="Settings">
              {faceNotes}
              <details className="settings-section">
                <summary>
                  <span className="settings-nav-name">{selected}</span>
                  <span className="settings-nav-summary">Choose the opening or one of its items</span>
                </summary>
                {itemList}
              </details>
              {formError}
              {details}
              <div className="settings-dialog-options">{onlySetSwitch}</div>
              <SectionAccordion sections={sections.slice(1)} open={open} onToggle={toggle} forceOpen={onlySet} />
            </section>
          </div>
        ) : (
          <div className="settings-dialog-main has-diagrams">
            {itemList}
            <SectionNav
              label="Sections"
              sections={sections.map((entry, index) => (index === 0 ? { ...entry, heading: selected } : entry))}
              active={section.id}
              onSelect={show}
            >
              {onlySetSwitch}
            </SectionNav>
            <SectionPane name={section.name}>
              {formError}
              {section.content}
            </SectionPane>
            <section className="settings-diagrams" aria-label="Diagrams">
              <h4>
                Face-on <span className="settings-diagrams-hint">Click to select, with Ctrl for several</span>
              </h4>
              {faceView}
              {faceNotes}
              <h4>Section · {sectionName}</h4>
              {sectionView}
              {(selection.kind === "door" || selection.kind === "slidingDoor") && (
                <p className="settings-note">Doors will be drawn here once they have frames.</p>
              )}
            </section>
          </div>
        )}
        <WindowFooter
          changes={Object.keys(draft).length}
          onRevert={resetEditing}
          onApply={apply}
          onOk={() => {
            if (!dirty || apply()) onClose();
          }}
        />
      </dialog>
    </ActiveSettingContext>
  );
};

/** The columns of the lining's table, whose projections are named by what is on each side of the wall. */
const liningColumns = (settings: readonly SettingSpec[]) => {
  const column = (property: string, name?: string) => {
    const label = settings.find(({ id }) => id.endsWith(`.${property}`))?.label.replace(/^Projection, /, "") ?? "";
    return { name: name ?? capitalise(label || property), holds: ({ id }: SettingSpec) => id.endsWith(`.${property}`) };
  };
  return [column("colour", "Colour"), column("thickness", "Thick"), column("projectionA"), column("projectionB")];
};

const detailsSummary = (opening: Opening, items: readonly OpeningItem[]) => {
  if (items.length === 0) {
    const { width, height } = openingSize(opening);
    return `${width} × ${height}${opening.shape === "halfCircleArch" ? " · arched" : ""}`;
  }
  if (items.length > 1) return `${items.length} items`;
  const { width, height } = itemRectangle(opening, items[0]);
  return `${width} × ${height}`;
};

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
            <button key={label} type="button" className="link-button" onClick={() => onSelect(next)}>
              {label}
            </button>
          ))}
        </span>
      )}
      {items.length > 0 && (
        <button type="button" className="button" onClick={onRemove}>
          {items.length === 1 ? "Remove selected item" : `Remove ${items.length} selected items`}
        </button>
      )}
    </div>
  );
};

/** The opening and its items, to choose what to edit. */
const ItemList = ({
  opening,
  selection,
  items,
  onOpeningClick,
  onItemClick,
  children,
}: {
  opening: Opening;
  selection: OpeningSelection;
  items: OpeningItem[];
  onOpeningClick: () => void;
  onItemClick: (item: OpeningItem, additive: boolean) => void;
  children?: ReactNode;
}) => {
  const { width, height } = openingSize(opening);
  return (
    <nav className="settings-nav is-first" aria-label="Opening items">
      <div className="settings-nav-heading">Opening</div>
      <button
        type="button"
        className="settings-nav-item opening-editor-item-opening"
        aria-pressed={selection.kind === "opening"}
        onClick={onOpeningClick}
      >
        <span className="settings-nav-name">{nameOf(opening)}</span>
        <span className="settings-nav-summary">
          {width} × {height}
        </span>
      </button>
      <div className="settings-nav-heading">Items</div>
      {opening.contents.map((item, index) => {
        const rectangle = itemRectangle(opening, item);
        return (
          <button
            key={index}
            type="button"
            className="settings-nav-item"
            aria-pressed={items.includes(item)}
            onClick={(event) => onItemClick(item, event.ctrlKey || event.metaKey || event.shiftKey)}
          >
            <span className="settings-nav-name">
              {index + 1} · {itemName(item)}
            </span>
            <span className="settings-nav-summary">
              {rectangle.width} × {rectangle.height}
            </span>
          </button>
        );
      })}
      {opening.contents.length === 0 && <p className="settings-note">This opening has no items.</p>}
      {children}
    </nav>
  );
};

const LITES_DESCRIPTION = "Panes, divided by glazing bars; one of each is a single pane.";

/** What the opening or the selected items are, and their size and position, none of which is inherited. */
const Essentials = ({
  opening,
  selection,
  items,
  draft,
  errors,
  setField,
}: {
  opening: Opening;
  selection: OpeningSelection;
  items: OpeningItem[];
  draft: OpeningDraft;
  errors: OpeningDraftErrors;
  setField: (field: string, value: string) => void;
}) => {
  // None is inherited, so none is marked as set here
  const view = (field: string) => ({ ...fieldView(opening, selection, draft, field), ownCount: 0 });
  const failure = (field: string) =>
    errors[field] && (
      <div className="setting-status">
        <FieldError field={field} error={errors[field]} />
      </div>
    );
  const choice = (field: string, label: string, options: [string, string][], description?: string) => {
    const current = view(field);
    return (
      <div className="setting-row has-select">
        <label htmlFor={fieldId(field)}>{label}</label>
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
        {description && <SettingDescription field={field}>{description}</SettingDescription>}
        {failure(field)}
      </div>
    );
  };
  const textRow = (field: string, label: string) => (
    <div className="setting-row has-select">
      <label htmlFor={fieldId(field)}>{label}</label>
      <input
        id={fieldId(field)}
        value={view(field).value}
        placeholder={view(field).placeholder}
        spellCheck={false}
        aria-invalid={!!errors[field]}
        aria-describedby={errors[field] ? `${fieldId(field)}-error` : undefined}
        onChange={(event) => setField(field, event.target.value)}
      />
      {failure(field)}
    </div>
  );
  const numbers = (
    fields: [field: string, label: string, unit?: string, description?: string][],
    step: "1" | "any" = "1",
  ) =>
    fields.map(([field, label, unit, description]) => (
      <div key={field} className="setting-row">
        <label htmlFor={fieldId(field)}>
          {label}
          {unit && <span className="setting-unit"> {unit}</span>}
        </label>
        <NumberInput
          field={field}
          view={view(field)}
          error={errors[field]}
          setField={setField}
          step={step}
          described={!!description}
        />
        {description && <SettingDescription field={field}>{description}</SettingDescription>}
        {failure(field)}
      </div>
    ));

  // The drawing is of face A, which is also the side a door's hinges and swing are given from
  const side = sideName(opening, "A");
  const boundaryNames = { faceA: side, middle: "middle of the wall", faceB: sideName(opening, "B") };
  const windowType = view("windowType");
  const effectiveType = draft.windowType ?? (windowType.mixed ? undefined : windowType.value);
  const title =
    selection.kind === "opening"
      ? "Opening"
      : items.length > 1
        ? `${items.length} ${kindNames[selection.kind]}s`
        : itemName(items[0]);
  return (
    <>
      {selection.kind === "opening" && (
        <>
          <FieldGroup title={title}>
            {textRow("openingName", "Name")}
            {choice("shape", "Shape", [
              ["rectangle", "Rectangle"],
              ["halfCircleArch", "Half-circle arch"],
            ])}
            <Advanced failed={!!errors.openingId}>{textRow("openingId", "ID")}</Advanced>
          </FieldGroup>
          <FieldGroup title="Size and position">
            {numbers(
              [
                ["openingWidth", "Width", "mm"],
                ["openingHeight", "Height", "mm"],
                ["distanceAlongWall", "Along the wall", "mm", "From the wall's start to the opening's centre."],
                ["distanceFromFloor", "From the floor", "mm"],
              ],
              "any",
            )}
          </FieldGroup>
          {opening.joinsFloors && (
            <FieldGroup title="Floor covering">
              {choice("floorBoundaryPosition", "Changes at", [
                ["", `Automatic (${boundaryNames[opening.automaticFloorBoundary()]})`],
                ["middle", capitalise(boundaryNames.middle)],
                ["faceA", capitalise(boundaryNames.faceA)],
                ["faceB", capitalise(boundaryNames.faceB)],
              ])}
              {(view("floorBoundaryPosition").value || opening.automaticFloorBoundary()) !== "middle" &&
                numbers([["floorBoundarySetback", "Set back", "mm", "From that side's wall surface."]], "any")}
            </FieldGroup>
          )}
        </>
      )}
      {selection.kind === "window" && (
        <FieldGroup title={title}>
          {choice(
            "windowType",
            "Type",
            Object.keys(windowTypes).map((type) => [type, capitalise(type)]),
            effectiveType && effectiveType in windowTypes
              ? windowTypes[effectiveType as keyof typeof windowTypes].description
              : undefined,
          )}
          {numbers([
            ["liteColumns", "Lites across", undefined, LITES_DESCRIPTION],
            ["liteRows", "Lites up"],
          ])}
        </FieldGroup>
      )}
      {selection.kind === "door" && (
        <FieldGroup title={title}>
          {choice(
            "hingeSide",
            "Hinge side",
            [
              ["left", "Left"],
              ["right", "Right"],
            ],
            `Seen from the ${side}, as in the drawing.`,
          )}
          {choice(
            "swingDirection",
            "Swings",
            [
              ["in", "In"],
              ["out", "Out"],
            ],
            `In is towards the ${side}.`,
          )}
          {numbers([["openAngle", "Open angle", "°"]])}
        </FieldGroup>
      )}
      {selection.kind !== "opening" && (
        <FieldGroup title="Position and size">
          {numbers(
            [
              ["x", "X", "mm", "From the left of the opening, as in the drawing."],
              ["y", "Y", "mm", "Down from the top of the opening."],
              ["width", "Width", "mm"],
              ["height", "Height", "mm"],
            ],
            "any",
          )}
          {items.length === 1 && <Advanced failed={!!errors.itemId}>{textRow("itemId", "ID")}</Advanced>}
        </FieldGroup>
      )}
    </>
  );
};
