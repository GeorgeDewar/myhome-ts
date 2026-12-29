import { availableColours, colourHex } from "../model/builtInColours";
import { Fragment, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Building } from "../model/Building";
import type { DefaultsOwner } from "../model/defaults";
import {
  countDefaults,
  defaultsFieldById,
  defaultsPage,
  defaultsPageSections,
  type DefaultsPage,
  type DefaultsSection,
} from "../model/defaultsFields";
import { Point2D } from "../model/geom/Point2D";
import type { JsonDefaults } from "../model/json/Document";
import { Level } from "../model/Level";
import { itemName, levelItemNames } from "../model/itemNames";
import { Opening, type Post, type Window } from "../model/Opening";
import { resolveSetting, settingById, windowShape } from "../model/openingSettings";
import { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
import { Wall } from "../model/Wall";
import { ActiveSettingContext, useActiveSetting } from "./activeSetting";
import { FaceView } from "./FaceView";
import { FieldIdPrefix, fieldId } from "./openingFields";
import { OpeningSection } from "./OpeningSection";
import { PhoneDiagrams } from "./PhoneDiagrams";
import { scopeSections } from "./ScopeSettings";
import { SectionAccordion, SectionNav, SectionPane, SetCount, type SettingsSection } from "./SettingsSections";
import { useScopeSettings } from "./useScopeSettings";
import { usePhoneLayout } from "./usePhoneLayout";
import { useSections } from "./useSections";
import { WindowFooter, WindowHeader } from "./WindowFrame";
import "./SettingsDialog.css";
import "./DefaultsDialog.css";

/** Where to open the defaults editor: a scope, and optionally a field to focus. */
export type DefaultsRequest = { owner: DefaultsOwner; field?: string };

// Distinct from the opening editor's, which can be open beneath with fields for the same settings
const ID_PREFIX = "defaults-field";

type WindowEntry = { opening: Opening; window: Window; label: string };

const capitalise = (text: string) => text[0].toUpperCase() + text.slice(1);
const ownerKind = (owner: DefaultsOwner) =>
  owner instanceof Plan ? "Plan" : owner instanceof Building ? "Building" : "Level";

/** The levels whose windows a scope's defaults reach. */
const ownerLevels = (owner: DefaultsOwner): Level[] =>
  owner instanceof Plan
    ? owner.buildings.flatMap((building) => building.levels)
    : owner instanceof Building
      ? owner.levels
      : owner instanceof Level
        ? [owner]
        : [];

const postsIn = (owner: DefaultsOwner) =>
  ownerLevels(owner).flatMap((level) =>
    level.walls.flatMap((wall) =>
      wall.openings.flatMap((opening) =>
        opening.contents.filter((item): item is Post => item.type === "Post").map((item) => ({ opening, item })),
      ),
    ),
  );

const windowsIn = (owner: DefaultsOwner): WindowEntry[] =>
  ownerLevels(owner).flatMap((level) => {
    const names = levelItemNames(level);
    return level.walls.flatMap((wall) =>
      wall.openings.flatMap((opening) =>
        opening.contents
          .filter((item): item is Window => item.type === "Window")
          .map((window) => ({
            opening,
            window,
            label: `${names.get(opening)} · ${capitalise(window.windowType)} · ${level.name}`,
          })),
      ),
    );
  });

// The window shown when a scope has none of its own
const sampleWindow = () => {
  const wall = new Wall("sample", Point2D.fromJson([0, 0]), Point2D.fromJson([3000, 0]));
  const opening = Opening.fromJson({
    id: "sample",
    width: 900,
    height: 1200,
    distanceAlongWall: 1500,
    contents: [{ id: "sample", type: "Window", windowType: "awning", lites: { columns: 2, rows: 1 } }],
  });
  opening.wall = wall;
  return { opening, window: opening.contents[0] as Window };
};

/**
 * A copy of a window and its opening that takes its settings only from the given scopes: its own settings and
 * lining are left out, so that it shows what the defaults produce.
 */
const previewWindow = (
  source: { opening: Opening; window: Window },
  plan: Plan,
  scopes: (JsonDefaults | undefined)[],
  names: string[],
  owners: DefaultsOwner[],
) => {
  const opening = Opening.fromJson(source.opening.toJson());
  opening.wall = source.opening.wall;
  opening.lining = undefined;
  opening.levelScopes = () => scopes;
  opening.levelScopeNames = () => names;
  opening.levelScopeOwners = () => owners;
  opening.colourValue = (id) => colourHex(plan.colours, id);
  const index = source.opening.contents.indexOf(source.window);
  for (const item of opening.contents) {
    if (item.type === "Post") {
      item.colour = undefined;
      item.depth = undefined;
      item.setback = undefined;
    }
    if (item.type !== "Window") continue;
    item.sash = undefined;
    item.sashColour = undefined;
    item.sashBevels = undefined;
    item.glazingBars = undefined;
    item.glazingBarColour = undefined;
  }
  return { opening, window: opening.contents[Math.max(index, 0)] as Window };
};

/** Lets the app show another scope in a dialog that is already open. */
export type DefaultsDialogHandle = { show: (request: DefaultsRequest) => void };

export const DefaultsDialog = ({
  ref,
  plan,
  editor,
  request,
  onClose,
  onManageColours,
  onOpenItem,
}: {
  ref?: Ref<DefaultsDialogHandle>;
  plan: Plan;
  editor: PlanEditor;
  /** The scope and field to open at. */
  request: DefaultsRequest;
  onClose: () => void;
  onManageColours: () => void;
  /** Opens a window or post in the opening editor. */
  onOpenItem: (opening: Opening, item: Window | Post) => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const phone = usePhoneLayout();
  const [owner, setOwner] = useState<DefaultsOwner>(request.owner);
  const requestedField = request.field === undefined ? undefined : defaultsFieldById.get(request.field);
  // A phone shows the general sections and those of windows on pages of their own, as only the latter have diagrams
  const [page, setPage] = useState<DefaultsPage>(requestedField ? defaultsPage(requestedField) : "general");
  const { active, open, show, toggle } = useSections(requestedField?.section ?? "walls", ["walls", "doors", "sash"]);
  const [onlySet, setOnlySet] = useState(false);
  const { active: activeSetting, highlighted, setHost } = useActiveSetting(request.field);
  const highlight = highlighted ? [highlighted] : [];
  const [previewChoice, setPreviewChoice] = useState<Window>();
  const [shownNote, setShownNote] = useState<string>();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    if (request.field) focusElement(request.field);
    return () => dialog.close();
    // Only the field asked for when the dialog opened is focused here
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confirmDiscard = () => !dirty || window.confirm("Discard unapplied changes to these defaults?");
  const close = () => {
    if (confirmDiscard()) onClose();
  };

  const focusField = (id: string) => {
    const target = defaultsFieldById.get(id);
    if (target) {
      setPage(defaultsPage(target));
      show(target.section);
      if (onlySet && !views.get(id)?.ownCount) setOnlySet(false);
    }
    focusElement(id);
  };

  const switchOwner = (next: DefaultsOwner, field?: string) => {
    if (next !== owner) {
      if (!confirmDiscard()) return false;
      setOwner(next);
      setShownNote(undefined);
    }
    if (field) focusField(field);
    return true;
  };

  // A later request, such as a link from the opening editor, switches scope and brings the dialog to the front
  useImperativeHandle(ref, () => ({
    show: (next: DefaultsRequest) => {
      if (!switchOwner(next.owner, next.field)) return;
      const dialog = dialogRef.current;
      if (dialog?.open) {
        dialog.close();
        dialog.showModal();
      }
    },
  }));

  // Scopes removed from the plan fall back to the plan's
  const ownerExists =
    owner === plan ||
    plan.buildings.some((building) => building === owner || building.levels.some((level) => level === owner));
  if (!ownerExists) setOwner(plan);

  const settings = useScopeSettings(owner, plan);
  const { name, views, draft, dirty, errors, pending, parentScopes, parentNames, parentOwners } = settings;
  const effectiveNumber = settings.effectiveNumber;
  const apply = () => {
    const result = settings.apply(editor);
    if (!result.ok && result.fields[0]) focusField(result.fields[0]);
    return result.ok;
  };

  // The preview window for the diagrams
  const windows = windowsIn(owner);
  const typeCounts = new Map<string, number>();
  for (const { window } of windows) typeCounts.set(window.windowType, (typeCounts.get(window.windowType) ?? 0) + 1);
  const commonType = [...typeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const chosen =
    windows.find((entry) => entry.window === previewChoice) ??
    windows.find((entry) => entry.window.windowType === commonType);
  const preview = previewWindow(
    chosen ?? sampleWindow(),
    plan,
    [pending, ...parentScopes],
    [name, ...parentNames],
    [owner, ...parentOwners],
  );
  const sectionWindow = {
    shape: windowShape(preview.window),
    value: (id: string) => {
      const setting = settingById.get(id);
      const value = setting ? resolveSetting(setting, preview.opening, preview.window).value : undefined;
      return typeof value === "number" ? value : undefined;
    },
  };

  // The windows or posts that set their own value for a field, which its default won't change
  const posts = postsIn(owner);
  const ownValues = (id: string): { opening: Opening; item: Window | Post }[] => {
    const windowItems = windows.map(({ opening, window }) => ({ opening, item: window }));
    if (id === "window.sash.colour") return windowItems.filter(({ item }) => item.sashColour !== undefined);
    if (id === "window.glazingBars.colour")
      return windowItems.filter(({ item }) => item.glazingBarColour !== undefined);
    if (id === "post.colour") return posts.filter(({ item }) => item.colour !== undefined);
    const setting = settingById.get(id);
    if (!setting) return [];
    return (setting.itemKind === "post" ? posts : windowItems).filter(({ item }) => setting.own(item) !== undefined);
  };
  const noteFor = (id: string): ReactNode => {
    const target = defaultsFieldById.get(id);
    if (!target || defaultsPage(target) !== "windows") return undefined;
    const own = ownValues(target.id);
    if (own.length === 0) return undefined;
    const what = target.label.toLowerCase();
    const noun = target.section === "post" ? "post" : "window";
    return (
      <>
        {own.length === 1 ? `1 ${noun} sets its` : `${own.length} ${noun}s set their`} own {what} ·{" "}
        <button
          type="button"
          className="link-button"
          onClick={() => setShownNote(shownNote === target.id ? undefined : target.id)}
        >
          {shownNote === target.id ? "hide" : "show"}
        </button>
        {shownNote === target.id && (
          <span className="defaults-dialog-window-list">
            {own.map((entry, index) => (
              <button
                key={index}
                type="button"
                className="link-button"
                onClick={() => onOpenItem(entry.opening, entry.item)}
              >
                {itemName(entry.opening)}
              </button>
            ))}
          </span>
        )}
      </>
    );
  };

  const setCount = (candidate: DefaultsOwner) => countDefaults(candidate === owner ? pending : candidate.defaults);
  const windowCount = windows.length;
  const context =
    owner instanceof Plan
      ? "Plan · apply everywhere unless a building, level or room sets its own"
      : `${ownerKind(owner)}${owner instanceof Level ? ` of ${owner.building?.name ?? ""}` : ""} · apply to ${windowCount} ${windowCount === 1 ? "window" : "windows"}`;

  const sectionsOf = (candidates: readonly DefaultsSection[]) =>
    scopeSections({
      sections: candidates,
      fields: settings.shownFields,
      views,
      errors,
      onlySet,
      setField: settings.setField,
      onOpenDefaults: switchOwner,
      noteFor,
      colours: availableColours(plan.colours),
      materials: plan.materials,
      tables: !phone,
    });
  const pages = {
    general: sectionsOf(defaultsPageSections.general),
    windows: sectionsOf(defaultsPageSections.windows),
  };
  const headed = (sections: SettingsSection[], heading: string) =>
    sections.map((section, index) => (index === 0 ? { ...section, heading } : section));
  const sections = [...headed(pages.general, "General"), ...headed(pages.windows, "Windows and linings")];
  const section = sections.find(({ id }) => id === active) ?? sections[0];
  const diagrams = pages.windows.some(({ id }) => id === section?.id);

  const faceView = (
    <FaceView
      opening={preview.opening}
      selected={[preview.window]}
      highlight={highlight}
      showSelection={false}
      onItemClick={() => {}}
      onSpaceClick={() => {}}
    />
  );
  const previewSelect = chosen ? (
    <select
      aria-label="Preview with"
      value={windows.indexOf(chosen)}
      onChange={(event) => setPreviewChoice(windows[Number(event.target.value)]?.window)}
    >
      {windows.map((entry, index) => (
        <option key={index} value={index}>
          {entry.label}
        </option>
      ))}
    </select>
  ) : (
    <span className="settings-note">No windows here, so a sample is shown</span>
  );
  const sectionView = (
    <OpeningSection
      opening={preview.opening}
      window={sectionWindow}
      highlight={highlight}
      onPick={focusField}
      post={{ depth: effectiveNumber("post.depth") ?? 0, setback: effectiveNumber("post.setback") ?? 0 }}
      pickLining
    />
  );
  const formError = errors.form && (
    <p className="setting-error" role="alert">
      {errors.form}
    </p>
  );
  const nothingSet = <p className="settings-note">{name} don't set anything here. Everything is inherited.</p>;
  const options = (
    <>
      <label>
        <input type="checkbox" checked={onlySet} onChange={(event) => setOnlySet(event.target.checked)} />
        Show only what's set here
      </label>
      <button type="button" className="link-button" onClick={onManageColours}>
        Manage colours…
      </button>
    </>
  );

  return (
    <FieldIdPrefix value={ID_PREFIX}>
      <ActiveSettingContext value={activeSetting}>
        <dialog
          ref={dialogRef}
          className="settings-dialog settings-fields defaults-dialog"
          aria-labelledby="defaults-dialog-title"
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
        >
          <WindowHeader
            id="defaults-dialog-title"
            title={name}
            context={context}
            closeLabel="Close defaults"
            onClose={close}
          />
          {phone ? (
            <>
              <ScopeSelect plan={plan} owner={owner} setCount={setCount} onSelect={(next) => switchOwner(next)} />
              <div className="defaults-dialog-pages" role="group" aria-label="Defaults page">
                {(["general", "windows"] as const).map((candidate) => (
                  <button
                    key={candidate}
                    type="button"
                    aria-pressed={page === candidate}
                    onClick={() => setPage(candidate)}
                  >
                    {candidate === "general" ? "General" : "Windows and linings"}
                  </button>
                ))}
              </div>
              <div className="settings-dialog-main">
                {page === "windows" && <PhoneDiagrams face={faceView} section={sectionView} highlight={highlight} />}
                <section className="settings-dialog-scroll" aria-label="Settings">
                  {page === "windows" && previewSelect}
                  <div className="settings-dialog-options">{options}</div>
                  {formError}
                  {pages[page].length === 0 && nothingSet}
                  <SectionAccordion sections={pages[page]} open={open} onToggle={toggle} forceOpen={onlySet} />
                </section>
              </div>
            </>
          ) : (
            <div className={`settings-dialog-main${diagrams ? " has-diagrams" : ""}`}>
              <ScopeTree plan={plan} owner={owner} setCount={setCount} onSelect={(next) => switchOwner(next)} />
              <SectionNav label="Sections" sections={sections} active={section?.id} onSelect={show}>
                {options}
              </SectionNav>
              <SectionPane name={section?.name ?? "Settings"} columns={section?.columns ?? false} setHost={setHost}>
                {formError}
                {section?.content ?? nothingSet}
              </SectionPane>
              {diagrams && (
                <section className="settings-diagrams" aria-label="Diagrams">
                  <div className="settings-diagrams-heading">
                    <h4>Preview</h4>
                    {previewSelect}
                  </div>
                  {faceView}
                  <h4>Section · {section?.id === "lining" ? "bottom lining" : "bottom rail"}</h4>
                  {sectionView}
                </section>
              )}
            </div>
          )}
          <WindowFooter
            changes={Object.keys(draft).length}
            onRevert={settings.revert}
            onApply={apply}
            onOk={() => {
              if (apply()) onClose();
            }}
          />
        </dialog>
      </ActiveSettingContext>
    </FieldIdPrefix>
  );
};

// Focuses a field once the page and section holding it are showing
const focusElement = (id: string) =>
  setTimeout(() => {
    const element = document.getElementById(fieldId(id, ID_PREFIX));
    element?.focus();
    element?.scrollIntoView?.({ block: "nearest" });
  });

// The scopes as a drop-down, for a phone
const ScopeSelect = ({
  plan,
  owner,
  setCount,
  onSelect,
}: {
  plan: Plan;
  owner: DefaultsOwner;
  setCount: (owner: DefaultsOwner) => number;
  onSelect: (owner: DefaultsOwner) => void;
}) => {
  const scopes: { scope: DefaultsOwner; label: string }[] = [
    { scope: plan, label: "Plan" },
    ...plan.buildings.flatMap((building) => [
      { scope: building, label: building.name },
      ...building.levels.map((level) => ({ scope: level, label: `\u2003${level.name}` })),
    ]),
  ];
  return (
    <label className="defaults-dialog-scope-select">
      Defaults for
      <select
        value={scopes.findIndex(({ scope }) => scope === owner)}
        onChange={(event) => onSelect(scopes[Number(event.target.value)].scope)}
      >
        {scopes.map(({ scope, label }, index) => {
          const count = setCount(scope);
          return (
            <option key={index} value={index}>
              {label}
              {count > 0 ? ` (${count} set)` : ""}
            </option>
          );
        })}
      </select>
    </label>
  );
};

/** The scopes that defaults can be set for, down the side. */
const ScopeTree = ({
  plan,
  owner,
  setCount,
  onSelect,
}: {
  plan: Plan;
  owner: DefaultsOwner;
  setCount: (owner: DefaultsOwner) => number;
  onSelect: (owner: DefaultsOwner) => void;
}) => {
  const row = (candidate: DefaultsOwner, label: string, isLevel = false) => (
    <button
      type="button"
      className={`settings-nav-item${isLevel ? " is-level" : ""}`}
      aria-current={candidate === owner ? "true" : undefined}
      onClick={() => onSelect(candidate)}
    >
      <span className="settings-nav-name">{label}</span>
      <SetCount count={setCount(candidate)} />
    </button>
  );
  return (
    <nav className="settings-nav is-first" aria-label="Defaults scopes">
      <div className="settings-nav-heading">Defaults for</div>
      {row(plan, "Plan")}
      {plan.buildings.map((building, buildingIndex) => (
        <Fragment key={buildingIndex}>
          {row(building, building.name)}
          {building.levels.map((level, levelIndex) => (
            <Fragment key={levelIndex}>{row(level, level.name, true)}</Fragment>
          ))}
        </Fragment>
      ))}
      <div className="settings-nav-end">
        <p>Rooms and roofs hold their own settings, in their properties.</p>
      </div>
    </nav>
  );
};
