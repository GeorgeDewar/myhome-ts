import { availableColours, colourHex } from "../model/builtInColours";
import { X } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Building } from "../model/Building";
import type { DefaultsOwner } from "../model/defaults";
import {
  countDefaults,
  defaultsFieldById,
  defaultsPage,
  defaultsPageSections,
  type DefaultsField,
  type DefaultsPage,
  type DefaultsSection,
} from "../model/defaultsFields";
import { Point2D } from "../model/geom/Point2D";
import type { JsonDefaults } from "../model/json/Document";
import { Level } from "../model/Level";
import { Opening, type Post, type Window } from "../model/Opening";
import { resolveSetting, settingById, windowShape } from "../model/openingSettings";
import { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
import { Wall } from "../model/Wall";
import { Card, FaceView } from "./OpeningEditor";
import { FieldIdPrefix, fieldId } from "./openingFields";
import { OpeningSection } from "./OpeningSection";
import "./OpeningEditor.css";
import { PhoneDiagrams } from "./PhoneDiagrams";
import { SectionList } from "./ScopeSettings";
import { toggled, useScopeSettings } from "./useScopeSettings";
import { usePhoneLayout } from "./usePhoneLayout";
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
  ownerLevels(owner).flatMap((level) =>
    level.walls.flatMap((wall) =>
      wall.openings.flatMap((opening) =>
        opening.contents
          .filter((item): item is Window => item.type === "Window")
          .map((window) => ({
            opening,
            window,
            label: `${opening.id} · ${capitalise(window.windowType)} · ${level.name} › ${wall.id}`,
          })),
      ),
    ),
  );

// The window shown when a scope has none of its own
const sampleWindow = () => {
  const wall = new Wall("sample", Point2D.fromJson([0, 0]), Point2D.fromJson([3000, 0]));
  const opening = Opening.fromJson({
    id: "sample",
    width: 900,
    height: 1200,
    distanceAlongWall: 1500,
    contents: [{ type: "Window", windowType: "awning", lites: { columns: 2, rows: 1 } }],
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
  const [page, setPage] = useState<DefaultsPage>(requestedField ? defaultsPage(requestedField) : "general");
  const [hideInherited, setHideInherited] = useState(false);
  const [openSections, setOpenSections] = useState<ReadonlySet<DefaultsSection>>(
    () => new Set(["walls", "doors", "sash", ...(requestedField ? [requestedField.section] : [])]),
  );
  const [highlight, setHighlight] = useState<string[]>(request.field ? [request.field] : []);
  const [previewChoice, setPreviewChoice] = useState<Window>();
  const [shownNote, setShownNote] = useState<string>();
  const [openCards, setOpenCards] = useState<ReadonlySet<string>>(() => new Set(["face", "preview", "section"]));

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
      setOpenSections((current) => new Set([...current, target.section]));
      setHighlight([id]);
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
  const { name, fields, views, draft, dirty, errors, pending, parentScopes, parentNames, parentOwners } = settings;
  const effectiveNumber = settings.effectiveNumber;
  const setField = settings.setField;
  const apply = () => {
    const result = settings.apply(editor);
    if (!result.ok && result.fields[0]) focusField(result.fields[0]);
  };

  // The preview window for the windows page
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

  // The windows that set their own value for a field, which its default won't change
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
  const noteFor = (target: DefaultsField): ReactNode => {
    if (defaultsPage(target) !== "windows") return undefined;
    const own = ownValues(target.id);
    if (own.length === 0) return undefined;
    const what = target.label.toLowerCase();
    const noun = target.section === "post" ? "post" : "window";
    return (
      <>
        {own.length === 1 ? `1 ${noun} sets its` : `${own.length} ${noun}s set their`} own {what} ·{" "}
        <button type="button" onClick={() => setShownNote(shownNote === target.id ? undefined : target.id)}>
          {shownNote === target.id ? "hide" : "show"}
        </button>
        {shownNote === target.id && (
          <span className="defaults-dialog-window-list">
            {own.map((entry, index) => (
              <button key={index} type="button" onClick={() => onOpenItem(entry.opening, entry.item)}>
                {entry.opening.id}
              </button>
            ))}
          </span>
        )}
      </>
    );
  };

  const setCount = (candidate: DefaultsOwner) => countDefaults(candidate === owner ? pending : candidate.defaults);
  const shownPage = page;
  const pageSections = defaultsPageSections[shownPage];
  const overridden = fields.filter(
    (target) => pageSections.includes(target.section) && views.get(target.id)!.ownCount > 0,
  );
  const windowCount = windows.length;
  const context =
    owner instanceof Plan
      ? `Plan · applies everywhere unless a building, level or room sets its own`
      : `${ownerKind(owner)}${owner instanceof Level ? ` of ${owner.building?.name ?? ""}` : ""} · applies to ${windowCount} ${windowCount === 1 ? "window" : "windows"}`;

  const sections = (
    <SectionList
      sections={pageSections}
      fields={settings.shownFields}
      views={views}
      errors={errors}
      hideInherited={hideInherited}
      openSections={openSections}
      onToggle={(section, open) => setOpenSections((current) => toggled(current, section, open))}
      setField={setField}
      onFocusField={setHighlight}
      onOpenDefaults={(target, field) => switchOwner(target, field)}
      noteFor={noteFor}
      colours={availableColours(plan.colours)}
    />
  );

  const faceView = (
    <FaceView
      opening={preview.opening}
      selected={[]}
      highlight={highlight}
      onItemClick={() => {}}
      onSpaceClick={() => {}}
    />
  );
  const previewCard = (
    <Card
      title="Preview"
      summary={
        chosen
          ? "A window from this scope, drawn with these defaults and none of its own settings"
          : "There are no windows in this scope, so a sample window is shown"
      }
      open={openCards.has("preview")}
      onToggle={(open) => setOpenCards((current) => toggled(current, "preview", open))}
    >
      {chosen ? (
        <div className="opening-editor-essential defaults-dialog-preview">
          <label htmlFor="defaults-preview-window">Preview with</label>
          <div>
            <select
              id="defaults-preview-window"
              value={windows.indexOf(chosen)}
              onChange={(event) => setPreviewChoice(windows[Number(event.target.value)]?.window)}
            >
              {windows.map((entry, index) => (
                <option key={index} value={index}>
                  {entry.label}
                </option>
              ))}
            </select>
            {commonType && (
              <p className="opening-editor-description">
                Most windows in this scope are {commonType === "direct" ? "directly glazed" : `${commonType}s`}.
              </p>
            )}
          </div>
        </div>
      ) : (
        <p className="opening-editor-note">A 900 × 1200 awning window with two lites.</p>
      )}
    </Card>
  );
  const section = (
    <OpeningSection
      opening={preview.opening}
      window={sectionWindow}
      highlight={highlight}
      onPick={focusField}
      post={{ depth: effectiveNumber("post.depth") ?? 0, setback: effectiveNumber("post.setback") ?? 0 }}
      pickLining
    />
  );
  const inspector = (
    <>
      <p className="opening-editor-overrides">
        {overridden.length === 0 ? (
          `${name} don't set anything on this page; everything is inherited.`
        ) : (
          <>
            Set on this page:
            {overridden.map((target) => {
              const view = views.get(target.id)!;
              return (
                <button key={target.id} type="button" onClick={() => focusField(target.id)}>
                  {target.overrideLabel} {view.placeholder}
                </button>
              );
            })}
          </>
        )}
      </p>
      <div className="opening-editor-toolbar">
        <h3>{shownPage === "general" ? "General settings" : "Window and lining settings"}</h3>
        <button type="button" className="defaults-dialog-manage" onClick={onManageColours}>
          Manage colours…
        </button>
        <label>
          <input type="checkbox" checked={hideInherited} onChange={(event) => setHideInherited(event.target.checked)} />
          Hide inherited settings
        </label>
      </div>
      {sections}
      {errors.form && (
        <p className="opening-editor-error" role="alert">
          {errors.form}
        </p>
      )}
    </>
  );

  return (
    <FieldIdPrefix value={ID_PREFIX}>
      <dialog
        ref={dialogRef}
        className="opening-editor defaults-dialog"
        aria-labelledby="defaults-dialog-title"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
      >
        <header className="opening-editor-header">
          <h2 id="defaults-dialog-title">{name}</h2>
          <span className="opening-editor-context">{context}</span>
          <button type="button" aria-label="Close defaults" onClick={close}>
            <X size={18} />
          </button>
        </header>
        {phone && <ScopeSelect plan={plan} owner={owner} setCount={setCount} onSelect={(next) => switchOwner(next)} />}
        <div className="defaults-dialog-pages" role="group" aria-label="Defaults page">
          <div className="defaults-dialog-page-buttons">
            {(["general", "windows"] as const).map((candidate) => (
              <button
                key={candidate}
                type="button"
                aria-pressed={shownPage === candidate}
                onClick={() => setPage(candidate)}
              >
                {candidate === "general" ? "General" : "Windows and linings"}
              </button>
            ))}
          </div>
        </div>
        {phone ? (
          <div className="opening-editor-main defaults-dialog-main">
            {shownPage === "windows" && <PhoneDiagrams face={faceView} section={section} highlight={highlight} />}
            <section
              className="opening-editor-column opening-editor-overview opening-editor-inspector"
              aria-label="Settings"
            >
              {shownPage === "windows" && previewCard}
              {inspector}
            </section>
          </div>
        ) : (
          <div className={`opening-editor-main defaults-dialog-main is-${shownPage}`}>
            <ScopeTree plan={plan} owner={owner} setCount={setCount} onSelect={(next) => switchOwner(next)} />
            {shownPage === "windows" && (
              <section className="opening-editor-column opening-editor-overview" aria-label="Window preview">
                <Card
                  title="Face-on view"
                  summary="Hover a setting to see its part · click a part in the section to find its setting"
                  open={openCards.has("face")}
                  onToggle={(open) => setOpenCards((current) => toggled(current, "face", open))}
                >
                  {faceView}
                </Card>
                {previewCard}
                <Card
                  title="Section"
                  summary={`bottom rail of ${chosen ? chosen.opening.id : "the sample window"}`}
                  open={openCards.has("section")}
                  onToggle={(open) => setOpenCards((current) => toggled(current, "section", open))}
                >
                  {section}
                  <p className="opening-editor-note">To scale, with pending changes.</p>
                </Card>
              </section>
            )}
            <section className="opening-editor-column opening-editor-inspector" aria-label="Settings">
              {inspector}
            </section>
          </div>
        )}
        <footer className="opening-editor-footer">
          <span>
            {dirty
              ? `${Object.keys(draft).length} unapplied ${Object.keys(draft).length === 1 ? "change" : "changes"}`
              : "No unapplied changes"}
          </span>
          <button type="button" disabled={!dirty} onClick={settings.revert}>
            Revert
          </button>
          <button type="button" className="opening-editor-primary" disabled={!dirty} onClick={apply}>
            Apply
          </button>
        </footer>
      </dialog>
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
  const row = (candidate: DefaultsOwner, label: string, depth: number) => {
    const count = setCount(candidate);
    return (
      <div
        key={label + depth}
        className={`defaults-dialog-scope${candidate === owner ? " is-current" : ""}`}
        style={{ paddingLeft: 8 + depth * 14 }}
      >
        <button
          type="button"
          aria-current={candidate === owner ? "true" : undefined}
          onClick={() => onSelect(candidate)}
        >
          {label}
        </button>
        {count > 0 && <span className="opening-editor-count">{count} set</span>}
      </div>
    );
  };
  return (
    <nav className="defaults-dialog-scopes" aria-label="Defaults scopes">
      <div className="defaults-dialog-scopes-label">Defaults for</div>
      {row(plan, "Plan", 0)}
      {plan.buildings.map((building, buildingIndex) => (
        <div key={buildingIndex}>
          {row(building, building.name, 0)}
          {building.levels.map((level, levelIndex) => (
            <div key={levelIndex}>{row(level, level.name, 1)}</div>
          ))}
        </div>
      ))}
      <p className="defaults-dialog-scopes-note">Rooms and roofs hold their own settings, in their properties.</p>
    </nav>
  );
};
