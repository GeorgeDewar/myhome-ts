import { areasWithin, wallAreas } from "./model/geom/enclosedSpaces";
import { roofWallCorners } from "./model/geom/roofGeometry";
import { Roof, type RoofEdge } from "./model/Roof";
import type { RoofHandleChange } from "./graphics3d/roofHandleControls";
import * as Tabs from "@radix-ui/react-tabs";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import "./App.css";
import { PlanContext } from "./context/PlanContext";
import { PlanView2D, type PlanTool, type PlanView2DStatus, type RoofPick } from "./graphics2d/PlanView2D";
import type { BaseMapSettings } from "./graphics2d/BaseMap";
import { automaticApiKey } from "./gui/linzApiKey";
import { planToGeographic, referenceAt, type Point } from "./graphics2d/georeference";
import { BasicLightingOffer } from "./graphics3d/lighting/BasicLightingOffer";
import {
  loadLightingSettings,
  loadOfferAnswered,
  saveLightingSettings,
  saveOfferAnswered,
} from "./graphics3d/lighting/lightingStorage";
import { PlanView3D, type PlanView3DStatus } from "./graphics3d/PlanView3D";
import {
  CAMERA_EYE_HEIGHT_METRES,
  CAMERA_VERTICAL_FOV_DEGREES,
  horizontalFov,
  initialCameraState,
  yawForPlanDirection,
  type CameraState,
} from "./graphics3d/camera";
import { levelElevations, levelHeight } from "./graphics3d/planGeometry";
import type { PlanCamera } from "./graphics2d/cameraIcon";
import { PlanTree } from "./gui/PlanTree";
import { MenuBar } from "./gui/MenuBar";
import { Sidebar } from "./gui/Sidebar";
import { loadPanelLayout, savePanelLayout } from "./gui/panelLayout";
import { BaseMapControls, latitudeFieldId } from "./gui/BaseMapControls";
import { trackVisualViewport } from "./gui/visualViewport";
import { usePhoneLayout } from "./gui/usePhoneLayout";
import { formatViewLocation, parseViewLocation, type PlanView2DPosition, type ViewLocation } from "./gui/viewLocation";
import { Layers } from "./gui/Layers";
import { shownLayers, type LayerSettings } from "./gui/layerVisibility";
import { loadSettings, saveSettings } from "./gui/settingsStorage";
import { PropertyWindow } from "./gui/PropertyWindow";
import { OpeningEditor } from "./gui/OpeningEditor";
import { ColoursDialog } from "./gui/ColoursDialog";
import { MaterialsDialog } from "./gui/MaterialsDialog";
import { NewMaterialContext, pickPhoto, type NewMaterialRequest } from "./gui/newMaterial";
import { PhotoDialog } from "./gui/PhotoDialog";
import { AddBuildingDialog } from "./gui/AddBuildingDialog";
import { NameDialog } from "./gui/NameDialog";
import { AddLevelDialog } from "./gui/AddLevelDialog";
import { DefaultsDialog, type DefaultsDialogHandle, type DefaultsRequest } from "./gui/DefaultsDialog";
// After the styles it adjusts
import "./gui/PhoneDialogs.css";
import type { DefaultsOwner } from "./model/defaults";
import {
  isSelectionTarget,
  selectedTargets,
  selectionTargetForOpeningItem,
  selectionTargetNames,
  toggleRoomSelection,
  toggleOpeningSelection,
  targetPoints,
  type SelectionState,
  type SelectionTarget,
} from "./gui/selection";
import type { NewIdentity } from "./model/PlanEditor";
import { itemPhrase } from "./model/itemNames";
import { findLevel, retarget, retargetOwner, retargetSelection } from "./gui/targetPaths";
import type { JsonGeoreference, JsonPlan, JsonPosition, JsonSuggestion } from "./model/json/Document";
import { Plan, PLAN_FORMAT_VERSION } from "./model/Plan";
import { PlanDocument } from "./model/PlanDocument";
import { GitHubDialog } from "./gui/GitHubDialog";
import { OpenPlanDialog, PlanChooser, type PlanChooserProps } from "./gui/PlanChooser";
import { textureFiles, texturesUsed } from "./model/textureFiles";
import { sampleAt, type SamplePlan } from "./storage/samplePlans";
import { PlanPlaceDialog } from "./gui/PlanPlaceDialog";
import { SyncIndicator } from "./gui/SyncIndicator";
import type { GitHubRepository } from "./storage/github/api";
import {
  accessToken,
  completeSignIn,
  githubConfig,
  isSignedIn,
  loadAuthor,
  saveAuthor,
  startSignIn,
  type GitHubConfig,
  type RepositoryPurpose,
} from "./storage/github/auth";
import {
  deleteDevicePlan,
  deviceRepository,
  keepStorage,
  newBrowserPlan,
  planInFile,
  type DevicePlan,
} from "./storage/devicePlans";
import {
  allowSaving,
  canSaveToFiles,
  chooseFile,
  chooseNewFile,
  loadHandle,
  nameOfFile,
  saveHandle,
  type PlanFileHandle,
} from "./storage/file/fileHandles";
import { chooseFileToRead } from "./storage/file/openFile";
import { atPlace, type PlaceName } from "./storage/place";
import { DownloadCopyDialog } from "./gui/DownloadCopyDialog";
import { formatPlanJson } from "./model/json/formatPlanJson";
import type { PlanRepository } from "./storage/PlanRepository";
import {
  forgetPlan,
  loadPlans,
  noteCopied,
  planAddress,
  planName,
  rememberPlan,
  renamePlan,
  type PlanRef,
  type RecentPlan,
} from "./storage/recentPlans";
import type { PlanSync, SyncStatus } from "./storage/PlanSync";
import { claimPlan, type PlanLock } from "./storage/planLock";
import type { Fence } from "./model/Fence";
import type { Level } from "./model/Level";
import { Room } from "./model/Room";
import { roomPolygon } from "./model/geom/roomPolygon";
import type { Opening } from "./model/Opening";
import type { Wall, WallFace } from "./model/Wall";
import { isFloor, isWallSpan, wallOfEnd, type AnySpan, type PlanMeasurement } from "./model/Measurement";
import { openingProgress } from "./model/geom/openingFigures";
import { isSuggestedOpening, measuringProgress, type SuggestionType } from "./model/geom/measurementSuggestions";
import { OpeningMeasurementPanel } from "./gui/OpeningMeasurementPanel";
import type { MeasurementMethod } from "./model/json/Document";
import type { MeasurePick, MeasurePreview, MeasureStart } from "./graphics2d/measurementLines";
import { AccuracyPanel } from "./gui/AccuracyPanel";
import { ScheduleWindow } from "./gui/ScheduleWindow";
import { defaultScheduleView } from "./gui/scheduleView";
import { hasWallLining, planCompleteness } from "./model/suggestions";
import { SuggestionCard } from "./gui/SuggestionCard";
import { MeasurementProgressCard } from "./gui/MeasurementProgressCard";
import { measurementProgress } from "./model/geom/measurementProgress";
import type { StartCorner } from "./model/geom/measurements";
import { MeasurementPanel } from "./gui/MeasurementPanel";
import { CeilingLight } from "./model/Light";
import type { LightPlacement } from "./graphics2d/lightSymbols";

// Room labels go with their rooms and roofs' edges with their roofs, buildings can't be deleted yet, and levels only when empty (`levelDeleteError`)
const canDelete = (target: SelectionTarget) =>
  target.kind !== "roomLabel" && target.kind !== "building" && target.kind !== "roofEdge";

/** Every target has properties to edit: a level has its name. */
type EditableTarget = SelectionTarget;
const canEdit = (target: SelectionTarget): target is EditableTarget => !!target;

/** The level a selected item is on, or for a building, its level nearest the given number. */
const targetLevel = (target: SelectionTarget | undefined, number: number): Level | undefined => {
  if (!target) return undefined;
  switch (target.kind) {
    case "fence":
      return undefined;
    case "building":
      return target.item.levelNumbered(number);
    case "level":
      return target.item;
    case "room":
    case "roomLabel":
    case "wall":
    case "roofEdge":
      return target.item.level;
    case "roof":
      return target.item.level;
    case "opening":
      return target.item.wall?.level;
    case "light":
      return target.item instanceof CeilingLight ? target.item.level : target.item.wall?.level;
    case "measurement": {
      if (!isWallSpan(target.item)) return target.item.level;
      // One between levels shows on either
      const levels = [target.item.from, target.item.to].map(({ wall }) => wall.level);
      return levels.find((level) => level?.number === number) ?? levels[0];
    }
    default:
      return target.opening.wall?.level;
  }
};

/** Shown while another tab or window is syncing the plan that's open. */
// How long why a measurement was refused is shown for
const REFUSAL_MS = 6000;
const ELSEWHERE_MESSAGE = "This plan is open in another tab or window. Changes here aren't saved.";

type ViewDescriptor = { id: string; kind: "2d" | "3d"; level: number };

const initialViews: ViewDescriptor[] = [
  { id: "plan-2d", kind: "2d", level: 0 },
  { id: "plan-3d", kind: "3d", level: 0 },
];

type WorkspaceProps = {
  planDocument: PlanDocument;
  /** The document's version, which changes with every edit and replacement. */
  version: number;
  onNew: () => void;
  onOpen: () => void;
  /** Keeps the plan somewhere else; left out when there is nowhere else, or it can't be saved. */
  onKeepElsewhere?: () => void;
  /** Asks how to download a copy of the plan. */
  onDownload: () => void;
  /** What the plan is called, for naming files exported from it. */
  name: string;
  sync?: SyncStatus;
  /** When a copy of the plan was last downloaded. */
  copied?: number;
  onUndo?: () => void;
  onRedo?: () => void;
  /** Replaces this device's version with that where the plan is kept, after syncing has stopped. */
  onUseRemoteVersion?: () => void;
  /** Takes the plan over from the tab or window syncing it. */
  onTakeOver?: () => void;
  /** Signs in to GitHub again, then reopens the plan; or asks to use its file again. */
  onSignIn?: () => void;
  /** Where the views start, as kept in the address; read only when the workspace opens. */
  initialLocation?: ViewLocation;
  /** Called as the view, floor or either view's position changes. */
  onLocationChange?: (location: ViewLocation) => void;
};

/** Everything shown for one opened plan. Opening another plan replaces the whole workspace. */
function Workspace({
  planDocument,
  version: planVersion,
  onNew,
  onOpen,
  onKeepElsewhere,
  onDownload,
  name,
  sync,
  copied,
  onUndo,
  onRedo,
  onUseRemoteVersion,
  onTakeOver,
  onSignIn,
  initialLocation,
  onLocationChange,
}: WorkspaceProps) {
  const plan = planDocument.plan;
  const editPlan = planDocument.editor;
  // Windows with drafts start afresh when the plan is replaced, having found their objects again
  // Windows and dialogs start afresh when the plan is replaced; each needs its own key, as they are siblings
  const replacements = planDocument.replacements;
  // The level new walls go on, which also picks the building; the 2D view shows every building's level with its number
  const [currentLevel, setCurrentLevel] = useState<Level | undefined>(
    () => findLevel(plan, initialLocation?.level) ?? plan.buildings[0]?.levels[0],
  );
  const activeLevel = currentLevel?.number ?? 0;
  const [activeViewId, setActiveViewId] = useState(initialLocation?.view === "3d" ? "plan-3d" : initialViews[0].id);
  const [selection, setSelection] = useState<SelectionState>({ targets: [], activeIndex: -1 });
  const [storedSettings] = useState(loadSettings);
  const [layers, setLayers] = useState<LayerSettings>(storedSettings.layers);
  // What the views show, as layers are hidden with the layers they attach to
  const shown2D = useMemo(() => shownLayers(layers["2d"].visibility), [layers]);
  const shown3D = useMemo(() => shownLayers(layers["3d"].visibility), [layers]);
  const [gridSpacing, setGridSpacing] = useState(storedSettings.gridSpacing);
  const [ghostLevel, setGhostLevel] = useState(storedSettings.ghostLevel);
  const [integrityChecks, setIntegrityChecks] = useState(storedSettings.integrityChecks);
  const [snapLines, setSnapLines] = useState(storedSettings.snapLines);
  const [suggestionsShown, setSuggestionsShown] = useState(storedSettings.suggestions);
  const [editingTarget, setEditingTarget] = useState<EditableTarget>();
  // Whether the properties window can be left without losing work it asks about
  const leavePropertiesRef = useRef<() => boolean>(undefined);
  /** Edits another item, once the properties window agrees to lose its unapplied changes. */
  const editAnother = (target: EditableTarget) => {
    if (target.item !== editingTarget?.item && leavePropertiesRef.current && !leavePropertiesRef.current())
      return false;
    // A measurement is changed beside the 2D plan, which shows what would move
    if (target.kind === "measurement") setActiveViewId("plan-2d");
    setEditingTarget(target);
    return true;
  };
  const editAnotherRef = useRef(editAnother);
  useEffect(() => {
    editAnotherRef.current = editAnother;
  });
  const [managingColours, setManagingColours] = useState(false);
  const [managingMaterials, setManagingMaterials] = useState(false);
  // A photo being made into a material, and the room it is for, if any
  const [photo, setPhoto] = useState<{ file: File; request: NewMaterialRequest; place?: string }>();
  const newMaterial = (request: NewMaterialRequest) => {
    const place =
      request.type && !defaultsRequest && editingTarget?.kind === "room" ? editingTarget.item.name : undefined;
    pickPhoto((file) => setPhoto({ file, request, place }), request.camera);
  };
  const [addingBuilding, setAddingBuilding] = useState(false);
  const [addingLevel, setAddingLevel] = useState(false);
  const [tool, setTool] = useState<PlanTool>();
  // Where the wall or fence being drawn starts, which another tool or level doesn't share. One carrying on from the last
  // line drawn starts from its end, wherever that has been moved to since, unless the line has been deleted.
  const [drawing, setDrawing] = useState<{
    tool?: PlanTool;
    level?: Level;
    start: JsonPosition;
    after?: Wall | Fence;
  }>();
  const drawnLineRef = useRef<Wall | Fence>(undefined);
  const lineStart =
    !drawing || drawing.tool !== tool || drawing.level !== currentLevel
      ? undefined
      : !drawing.after
        ? drawing.start
        : [...(currentLevel?.walls ?? []), ...plan.fences].includes(drawing.after)
          ? drawing.after.to.toJson()
          : undefined;
  const changeLineStart = useCallback(
    (start: JsonPosition | undefined) => {
      setDrawing(start && { tool, level: currentLevel, start, after: drawnLineRef.current });
      drawnLineRef.current = undefined;
    },
    [tool, currentLevel],
  );
  const [roofPick, setRoofPick] = useState<RoofPick>();
  // Whether the new room or roof over the areas picked is being named
  const [naming, setNaming] = useState(false);
  // With the Measure tool, the first of two faces picked, and then the span whose distance is being entered, or the
  // opening being measured, from one side of its wall
  const [measuring, setMeasuring] = useState<{
    start?: MeasureStart;
    span?: AnySpan;
    opening?: { opening: Opening; face: WallFace };
  }>();
  // On a phone, whether a finger moves around the plan with the Measure tool, rather than measuring
  const [measurePans, setMeasurePans] = useState(false);
  // Whether the corner to measure from is being chosen, and the suggestions of what to measure next that were put off
  const [choosingCorner, setChoosingCorner] = useState(false);
  const [skippedSpans, setSkippedSpans] = useState<readonly string[]>([]);
  const [accuracyOpen, setAccuracyOpen] = useState(false);
  const [schedulesOpen, setSchedulesOpen] = useState(false);
  const [scheduleView, setScheduleView] = useState(defaultScheduleView);
  // Kept apart from the properties sheet's, which opens over it and closes first
  const [scheduleTop, setScheduleTop] = useState<number>();
  const [suggestionType, setSuggestionType] = useState<SuggestionType>(storedSettings.suggestionType);
  const measureProgress = useMemo(
    () =>
      (tool === "measure" || accuracyOpen) && currentLevel
        ? measurementProgress(currentLevel, skippedSpans)
        : undefined,
    // The version changes with every edit, as the plan's objects change in place
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [tool, accuracyOpen, currentLevel, skippedSpans, planVersion],
  );
  const measuringNow = useMemo(
    () =>
      tool === "measure" && currentLevel && measureProgress
        ? measuringProgress(currentLevel, measureProgress, suggestionType, skippedSpans)
        : undefined,
    [tool, currentLevel, measureProgress, suggestionType, skippedSpans],
  );
  // Attic walls are measured to as well, so they show while measuring even when their layer is off
  const measuredLayers = useMemo(
    () =>
      tool === "measure" || accuracyOpen
        ? { ...shown2D, atticWalls: shown2D.atticWalls || shown2D.normalWalls }
        : shown2D,
    [tool, accuracyOpen, shown2D],
  );
  const [measurePreview, setMeasurePreview] = useState<MeasurePreview>();
  const [measurementMethod, setMeasurementMethod] = useState<MeasurementMethod>(storedSettings.measurementMethod);
  const [toolMessage, setToolMessage] = useState<string>();
  const refusalTimer = useRef<number>(undefined);
  const [panelLayout, setPanelLayout] = useState(loadPanelLayout);
  useEffect(() => {
    savePanelLayout(panelLayout);
  }, [panelLayout]);
  const [baseMapSettings, setBaseMapSettings] = useState<BaseMapSettings>({
    enabled: storedSettings.basemapEnabled,
    key: storedSettings.apiKey,
    type: "street",
    outsideOpacity: 1,
    insideOpacity: 0.3,
  });
  // Used when no key is entered
  const [automaticKey] = useState(automaticApiKey);
  useEffect(() => {
    saveSettings({
      apiKey: baseMapSettings.key,
      basemapEnabled: baseMapSettings.enabled,
      layers,
      gridSpacing,
      ghostLevel,
      integrityChecks,
      snapLines,
      measurementMethod,
      suggestions: suggestionsShown,
      suggestionType,
    });
  }, [
    baseMapSettings.key,
    baseMapSettings.enabled,
    layers,
    gridSpacing,
    ghostLevel,
    integrityChecks,
    snapLines,
    measurementMethod,
    suggestionsShown,
    suggestionType,
  ]);
  const [mapDraft, setMapDraft] = useState<JsonGeoreference>();
  const [mapPivot, setMapPivot] = useState<Point>({ x: 0, y: 0 });
  const [choosingMapPivot, setChoosingMapPivot] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ target: SelectionTarget; x: number; y: number }>();
  const [defaultsRequest, setDefaultsRequest] = useState<DefaultsRequest>();
  const defaultsDialogRef = useRef<DefaultsDialogHandle>(null);
  // A room's or a roof's own settings are in its properties window, which opens at the field asked for
  const [editingField, setEditingField] = useState<{ item: Room | Roof; field?: string }>();
  const openDefaults = useCallback((owner: DefaultsOwner, field?: string) => {
    setContextMenu(undefined);
    if (owner instanceof Room || owner instanceof Roof) {
      const target =
        owner instanceof Room ? { kind: "room" as const, item: owner } : { kind: "roof" as const, item: owner };
      if (editAnotherRef.current(target)) setEditingField({ item: owner, field });
      return;
    }
    const request = { owner, field };
    if (defaultsDialogRef.current) defaultsDialogRef.current.show(request);
    else setDefaultsRequest(request);
  }, []);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const contextReturnFocusRef = useRef<HTMLElement | null>(null);
  const [twoDStatus, setTwoDStatus] = useState<PlanView2DStatus>({
    cursor: { x: 0, y: 0 },
    offset: { x: 0, y: 0 },
    scale: 20,
  });
  // Kept here, like the camera, as the 3D view is unmounted while hidden
  const [lightingSettings, setLightingSettings] = useState(loadLightingSettings);
  useEffect(() => saveLightingSettings(lightingSettings), [lightingSettings]);
  // Basic lighting is offered once on a device, if the 3D view is slow with realistic lighting
  const [basicLightingOffer, setBasicLightingOffer] = useState<"unmade" | "shown" | "answered">(() =>
    loadOfferAnswered() ? "answered" : "unmade",
  );
  const offerBasicLighting = useCallback(
    () => setBasicLightingOffer((offer) => (offer === "unmade" ? "shown" : offer)),
    [],
  );
  const answerBasicLightingOffer = () => {
    setBasicLightingOffer("answered");
    saveOfferAnswered();
  };
  const [threeDStatus, setThreeDStatus] = useState<PlanView3DStatus>({
    position: { x: 0, y: 15, z: 45 },
    rotation: { x: 0, y: 0, z: 0 },
  });
  const [camera, setCamera] = useState<CameraState>(() => {
    const aspect = window.innerWidth / window.innerHeight;
    const kept = initialLocation?.camera;
    return kept
      ? { ...kept, horizontalFov: horizontalFov(CAMERA_VERTICAL_FOV_DEGREES, aspect) }
      : initialCameraState(plan, aspect);
  });
  // Where the 2D plan is looking, kept here as the 2D view is unmounted while hidden; until it has fitted
  // the plan into the view, undefined
  const [plan2DPosition, setPlan2DPosition] = useState<PlanView2DPosition | undefined>(initialLocation?.plan2D);
  const [fitRequest, setFitRequest] = useState(0);
  const changeTwoDStatus = useCallback((status: PlanView2DStatus) => {
    setTwoDStatus(status);
    if (status.position) setPlan2DPosition(status.position);
  }, []);
  const phone = usePhoneLayout();
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Where the property sheet covers the plan from, on a phone
  const [sheetTop, setSheetTop] = useState<number>();
  useEffect(() => trackVisualViewport(), []);
  // After an undo or a sync, the plan's objects are new: find the selection and open windows again
  const [shownPlan, setShownPlan] = useState(plan);
  if (shownPlan !== plan) {
    setShownPlan(plan);
    setSelection((current) => retargetSelection(plan, current));
    setEditingTarget((current) => {
      const target = retarget(plan, current);
      return target && canEdit(target) ? target : undefined;
    });
    setCurrentLevel((current) => findLevel(plan, current?.id) ?? plan.buildings[0]?.levels[0]);
    setContextMenu(undefined);
    setTool(undefined);
    setRoofPick(undefined);
    setNaming(false);
    setMeasuring(undefined);
    setToolMessage(undefined);
    setDefaultsRequest((current) => {
      const owner = current && retargetOwner(plan, current.owner);
      return owner && { ...current, owner };
    });
  }
  const changeView = (id: string) => {
    setActiveViewId(id);
    if (id !== "plan-2d") chooseTool();
  };
  const activeView = initialViews.find((view) => view.id === activeViewId) ?? initialViews[0];
  const activeTarget = selection.targets[selection.activeIndex];
  // Selecting something in another building or on another level makes that level current
  const [levelTarget, setLevelTarget] = useState(activeTarget);
  if (levelTarget !== activeTarget) {
    setLevelTarget(activeTarget);
    const level = targetLevel(activeTarget, activeLevel);
    if (level && level !== currentLevel) setCurrentLevel(level);
  }
  const planCentre = () => {
    const points = [...plan.getWallsOnLevel(activeLevel), ...plan.fences].flatMap((item) => [item.from, item.to]);
    if (!points.length) return { x: 0, y: 0 };
    const xs = points.map((point) => point.x.metres);
    const ys = points.map((point) => point.y.metres);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  };

  const editTarget = useCallback((target: SelectionTarget) => {
    if (canEdit(target)) editAnotherRef.current(target);
  }, []);

  const selectTarget = (target: SelectionTarget, toggle = false) => {
    // As when choosing a level in the toolbar
    if (target.kind === "level") chooseTool();
    setSelection((current) =>
      toggle && target.kind === "room"
        ? toggleRoomSelection(current, target.item)
        : toggle && target.kind === "opening"
          ? toggleOpeningSelection(current, target.item)
          : { targets: [target], activeIndex: 0 },
    );
  };
  // Dragging a roof's handles in 3D: its pitch, an edge's own pitch, or its eaves height
  const changeRoof = useCallback(
    (roof: Roof, change: RoofHandleChange, edge?: RoofEdge) => {
      editPlan.updateRoof(roof, change, edge);
    },
    [editPlan],
  );
  const toggleRoom = useCallback(
    (room: Room) => {
      setSelection((current) => toggleRoomSelection(current, room));
    },
    [setSelection],
  );
  const toggleOpening = useCallback(
    (opening: Opening) => {
      setSelection((current) => toggleOpeningSelection(current, opening));
    },
    [setSelection],
  );

  const failTool = useCallback(
    (message: string) => {
      setToolMessage(message);
      return false;
    },
    [setToolMessage],
  );

  const drawLine = useCallback(
    (kind: "wall" | "fence", start: JsonPosition, end: JsonPosition) => {
      if (kind === "wall") {
        if (!currentLevel) return failTool("Select a level first.");
        const result = editPlan.addWall(currentLevel, start, end);
        if (!result.ok) return failTool(result.error);
        drawnLineRef.current = result.item;
        setSelection({ targets: [{ kind: "wall", item: result.item }], activeIndex: 0 });
      } else {
        const result = editPlan.addFence(start, end);
        if (!result.ok) return failTool(result.error);
        drawnLineRef.current = result.item;
        setSelection({ targets: [{ kind: "fence", item: result.item }], activeIndex: 0 });
      }
      setToolMessage(undefined);
      return true;
    },
    [currentLevel, editPlan, failTool, setSelection, setToolMessage],
  );

  const placeOpening = useCallback(
    (wall: Wall, distanceAlongWall: number) => {
      const result = editPlan.addOpeningAt(wall, distanceAlongWall);
      if (!result.ok) return failTool(result.error);
      setSelection({ targets: [{ kind: "opening", item: result.item }], activeIndex: 0 });
      setToolMessage(undefined);
      return true;
    },
    [editPlan, failTool, setSelection, setToolMessage],
  );

  const placeLight = useCallback(
    (placement: LightPlacement) => {
      const result =
        placement.kind === "wall"
          ? editPlan.addWallLight(placement.wall, placement.face, placement.distanceAlongWall)
          : editPlan.addCeilingLight(placement.level, placement.position);
      if (!result.ok) return failTool(result.error);
      setSelection({ targets: [{ kind: "light", item: result.item }], activeIndex: 0 });
      setToolMessage(undefined);
      return true;
    },
    [editPlan, failTool, setSelection, setToolMessage],
  );

  const chooseTool = useCallback(
    (next?: PlanTool) => {
      setTool(next);
      setDrawing(undefined);
      setRoofPick(undefined);
      setNaming(false);
      setMeasuring(undefined);
      setMeasurePans(false);
      setChoosingCorner(false);
      if (next && next !== "measure") setAccuracyOpen(false);
      setToolMessage(undefined);
    },
    [setTool, setToolMessage],
  );

  const pickMeasured = useCallback(
    (pick: MeasurePick) => {
      if (pick.kind === "refused") {
        const { reason } = pick;
        failTool(reason);
        // Only about that attempt, so it goes by itself rather than staying beside what to measure next
        window.clearTimeout(refusalTimer.current);
        refusalTimer.current = window.setTimeout(
          () => setToolMessage((current) => (current === reason ? undefined : current)),
          REFUSAL_MS,
        );
        return;
      }
      setToolMessage(undefined);
      setEditingTarget((current) => (current?.kind === "measurement" ? undefined : current));
      setMeasuring(
        pick.kind === "span"
          ? { span: pick.span }
          : pick.kind === "opening"
            ? { opening: { opening: pick.opening, face: pick.face } }
            : { start: pick.start },
      );
    },
    [failTool],
  );
  const chooseStartCorner = useCallback(
    (corner: StartCorner) => {
      if (!currentLevel) return;
      const result = editPlan.setMeasurementStart(currentLevel, corner);
      if (!result.ok) {
        failTool(result.error);
        return;
      }
      setChoosingCorner(false);
      setToolMessage(undefined);
    },
    [currentLevel, editPlan, failTool],
  );
  const showAccuracy = () => {
    if (activeView.kind !== "2d") changeView("plan-2d");
    setMeasuring(undefined);
    setChoosingCorner(false);
    setEditingTarget(undefined);
    setDrawerOpen(false);
    if (tool !== "measure") chooseTool();
    setAccuracyOpen(true);
  };
  const saveMeasurement = (saved: PlanMeasurement, method: MeasurementMethod | undefined) => {
    if (method) setMeasurementMethod(method);
    // The tool stays, ready for the next
    setMeasuring(undefined);
    setEditingTarget((current) => (current?.kind === "measurement" ? undefined : current));
    setSelection({ targets: [{ kind: "measurement", item: saved }], activeIndex: 0 });
  };

  const saveOpening = (
    { opening, face }: { opening: Opening; face: WallFace },
    method: MeasurementMethod | undefined,
    goOn: boolean,
  ) => {
    if (method) setMeasurementMethod(method);
    const level = opening.wall?.level;
    const next = goOn && level ? openingProgress(level, skippedSpans, { opening, face }).next : undefined;
    setMeasuring(
      next && next.opening !== opening ? { opening: { opening: next.opening, face: next.face } } : undefined,
    );
    setSelection(
      goOn ? { targets: [], activeIndex: -1 } : { targets: [{ kind: "opening", item: opening }], activeIndex: 0 },
    );
  };

  const changeRoofPick = useCallback(
    (pick: RoofPick | undefined) => {
      setRoofPick(pick);
      setToolMessage(undefined);
    },
    [setToolMessage],
  );

  // The outline the areas picked with the room or roof tool make, if they join up
  const roofPickOutline =
    roofPick &&
    wallAreas(roofPick.level, tool === "roof" ? undefined : roofPick.level.roomBoundaries).outline(
      new Set(roofPick.ids),
    );
  const confirmRoofPick = () => {
    if (!roofPick || !roofPickOutline) return;
    const { roof, room } = roofPick;
    if (room) {
      const result = editPlan.setRoomOutline(room, roofPickOutline.walls);
      if (!result.ok) return failTool(result.error);
      setSelection({ targets: [{ kind: "room", item: room }], activeIndex: 0 });
      chooseTool();
      return;
    }
    if (roof) {
      const result = editPlan.setRoofOutline(roof, roofPickOutline.walls);
      if (!result.ok) return failTool(result.error);
      setSelection({ targets: [{ kind: "roof", item: roof }], activeIndex: 0 });
      chooseTool();
      return;
    }
    setNaming(true);
  };
  /** Adds the room or roof over the areas picked, once it is named. */
  const addPicked = (identity: NewIdentity) => {
    if (!roofPick || !roofPickOutline) return undefined;
    const { level } = roofPick;
    const { walls } = roofPickOutline;
    if (tool === "room") {
      const result = editPlan.addRoom(level, walls, identity);
      if (!result.ok) return result;
      setSelection({ targets: [{ kind: "room", item: result.item }], activeIndex: 0 });
    } else {
      const result = editPlan.addRoof(level, walls, identity);
      if (!result.ok) return result;
      setSelection({ targets: [{ kind: "roof", item: result.item }], activeIndex: 0 });
    }
    // The tool stays, ready for the next
    setNaming(false);
    setRoofPick(undefined);
    setToolMessage(undefined);
    return undefined;
  };
  const confirmRoofPickRef = useRef(confirmRoofPick);
  useLayoutEffect(() => {
    confirmRoofPickRef.current = confirmRoofPick;
  });

  /** Picks a room's areas with the outline tool in the 2D plan, to change its outline. */
  const changeRoomOutline = (room: Room) => {
    if (!room.level) return;
    setEditingTarget(undefined);
    setCurrentLevel(room.level);
    setActiveViewId("plan-2d");
    chooseTool("outline");
    const { areas } = wallAreas(room.level, room.level.roomBoundaries);
    setRoofPick({ level: room.level, ids: areasWithin(areas, roomPolygon(room)), room });
  };

  /** Picks a roof's areas with the roof tool in the 2D plan, to change its outline. */
  const changeRoofOutline = (roof: Roof) => {
    setEditingTarget(undefined);
    setCurrentLevel(roof.level);
    setActiveViewId("plan-2d");
    chooseTool("roof");
    setRoofPick({ level: roof.level, ids: areasWithin(wallAreas(roof.level).areas, roofWallCorners(roof)), roof });
  };

  // From the hierarchy, `select` selects an unselected item first; elsewhere only selected items have a menu
  const openContextMenu = useCallback(
    (target: SelectionTarget, x: number, y: number, select = false) => {
      const index = selection.targets.findIndex((selected) => isSelectionTarget(selected, target));
      const selectedRoom = target.kind === "room" && selection.rooms?.includes(target.item);
      const selectedOpening = target.kind === "opening" && selection.openings?.includes(target.item);
      if (index < 0 && !selectedRoom && !selectedOpening && !select) return false;
      contextReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setSelection((current) =>
        index < 0 ? { ...current, targets: [target], activeIndex: 0 } : { ...current, activeIndex: index },
      );
      setContextMenu({ target, x, y });
      return true;
    },
    [selection.targets, selection.rooms, selection.openings, setSelection, setContextMenu],
  );

  const deletable = useCallback(
    (target: SelectionTarget) =>
      canDelete(target) && (target.kind !== "level" || !editPlan.levelDeleteError(target.item)),
    [editPlan],
  );

  const deleteTarget = useCallback(
    (target: SelectionTarget) => {
      if (!canDelete(target)) return;
      const lost =
        target.kind === "wall" || target.kind === "opening" ? editPlan.measurementsTo(target.item).length : 0;
      if (
        lost > 0 &&
        !window.confirm(
          `Delete ${itemPhrase(target.item as Wall | Opening)}? ${lost === 1 ? "A measurement" : `${lost} measurements`} taken to it will be deleted too.`,
        )
      ) {
        setContextMenu(undefined);
        return;
      }
      const result =
        target.kind === "wall"
          ? editPlan.deleteWall(target.item)
          : target.kind === "fence"
            ? editPlan.deleteFence(target.item)
            : target.kind === "room"
              ? editPlan.deleteRoom(target.item)
              : target.kind === "roof"
                ? editPlan.deleteRoof(target.item)
                : target.kind === "level"
                  ? editPlan.deleteLevel(target.item)
                  : target.kind === "opening"
                    ? editPlan.deleteOpening(target.item)
                    : target.kind === "light"
                      ? editPlan.deleteLight(target.item)
                      : target.kind === "measurement"
                        ? editPlan.deleteMeasurement(target.item)
                        : editPlan.deleteOpeningItem(target.item);
      setContextMenu(undefined);
      if (!result.ok) {
        window.alert(result.error);
        return;
      }
      setSelection({ targets: [], activeIndex: -1 });
      setEditingTarget((current) => (current && editPlan.contains(current.item) ? current : undefined));
      // The level below becomes active, as the deleted one was the building's top level
      if (target.kind === "level") {
        setCurrentLevel((current) =>
          current === target.item
            ? target.item.building?.levels.reduce((top, level) => (level.number > top.number ? level : top))
            : current,
        );
      }
    },
    [editPlan, setContextMenu, setSelection, setEditingTarget],
  );

  const selectLevel = (level: Level) => {
    setCurrentLevel(level);
    chooseTool();
  };

  const mergeRooms = (retained: Room) => {
    if (!selection.rooms) return;
    const result = editPlan.mergeRooms(selection.rooms, retained);
    setContextMenu(undefined);
    if (!result.ok) {
      window.alert(result.error);
      return;
    }
    setSelection({ targets: [{ kind: "room", item: retained }], activeIndex: 0 });
    setEditingTarget((current) => (current && editPlan.contains(current.item) ? current : undefined));
  };

  const mergeOpenings = (retained: Opening) => {
    if (!selection.openings) return;
    if (
      !window.confirm(
        "Merge these openings into one rectangle? Their separate dimensions will be lost, and their items will overlap until arranged in the opening editor.",
      )
    )
      return;
    const result = editPlan.mergeOpenings(selection.openings, retained);
    setContextMenu(undefined);
    if (!result.ok) {
      window.alert(result.error);
      return;
    }
    setSelection({ targets: [{ kind: "opening", item: retained }], activeIndex: 0 });
    setEditingTarget(undefined);
  };

  useLayoutEffect(() => {
    const menu = contextMenuRef.current;
    if (!contextMenu || !menu) return;
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(contextMenu.x, window.innerWidth - width))}px`;
    menu.style.top = `${Math.max(0, Math.min(contextMenu.y, window.innerHeight - height))}px`;
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !contextMenuRef.current?.contains(event.target)) setContextMenu(undefined);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [contextMenu]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (accuracyOpen && event.key === "Escape" && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        setAccuracyOpen(false);
        return;
      }
      if (tool && event.key === "Escape") {
        // Not for the tool, when pressed in the window that the last line drawn is being put right in
        if (event.target instanceof Element && event.target.closest(".property-window")) return;
        event.preventDefault();
        // The first press only stops the line being drawn, so that another can start elsewhere
        if (lineStart) setDrawing(undefined);
        else if (measuring) setMeasuring(undefined);
        else if (choosingCorner) setChoosingCorner(false);
        else chooseTool();
        return;
      }
      if (
        (tool === "room" || tool === "roof" || tool === "outline") &&
        event.key === "Enter" &&
        !(event.target instanceof HTMLButtonElement)
      ) {
        event.preventDefault();
        confirmRoofPickRef.current();
        return;
      }
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLTextAreaElement
      )
        return;
      if (
        event.target instanceof Element &&
        event.target.closest(
          ".property-window, .settings-dialog, .colours-dialog, .add-building-dialog, .object-context-menu, [contenteditable='true']",
        )
      )
        return;
      // The line just drawn can be put right without leaving the tool, and the next then starts from its new end
      if (
        (tool === "wall" || tool === "fence") &&
        event.key === "Enter" &&
        activeTarget?.kind === tool &&
        !(event.target instanceof HTMLButtonElement)
      ) {
        event.preventDefault();
        editAnotherRef.current(activeTarget);
        return;
      }
      // A dialog over the plan takes its own keys
      if (document.querySelector("dialog[open]")) return;
      // Closes the properties window from the plan too, before letting go of what is selected
      if (event.key === "Escape" && leavePropertiesRef.current) {
        event.preventDefault();
        if (leavePropertiesRef.current()) setEditingTarget(undefined);
        return;
      }
      if (tool || mapDraft) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
        event.preventDefault();
        if (key === "y" || event.shiftKey) onRedo?.();
        else onUndo?.();
        return;
      }
      if (event.key === "Alt" && !event.repeat && selection.targets.length > 1) {
        event.preventDefault();
        setSelection((currentSelection) => ({
          targets: currentSelection.targets,
          activeIndex: (currentSelection.activeIndex + 1) % currentSelection.targets.length,
        }));
      }
      if (
        event.key === "Escape" &&
        (selection.targets.length > 0 || selection.rooms?.length || selection.openings?.length)
      ) {
        event.preventDefault();
        setSelection({ targets: [], activeIndex: -1 });
      }
      if (event.key === "Enter" && activeTarget && canEdit(activeTarget)) {
        event.preventDefault();
        editAnotherRef.current(activeTarget);
      }
      if (
        event.key === "Delete" &&
        !event.repeat &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        activeTarget &&
        deletable(activeTarget)
      ) {
        event.preventDefault();
        deleteTarget(activeTarget);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activeTarget,
    chooseTool,
    deletable,
    deleteTarget,
    onUndo,
    onRedo,
    tool,
    lineStart,
    measuring,
    choosingCorner,
    accuracyOpen,
    mapDraft,
    selection.activeIndex,
    selection.targets.length,
    selection.rooms?.length,
    selection.openings?.length,
  ]);

  /** Where the plan is on the screen, and in the 2D view, the item whose properties window is opening. */
  const findWindowPlace = () => {
    const view = document.querySelector(".view-panel[data-state=active]")?.getBoundingClientRect();
    if (!view) return undefined;
    const points = editingTarget && activeView.kind === "2d" ? targetPoints(editingTarget) : [];
    if (points.length === 0) return { view };
    const { offset, scale } = twoDStatus;
    const x = points.map((point) => view.left + (point.x - offset.x) * scale);
    const y = points.map((point) => view.top + (point.y - offset.y) * scale);
    return {
      view,
      item: {
        left: Math.min(...x) - 10,
        top: Math.min(...y) - 10,
        right: Math.max(...x) + 10,
        bottom: Math.max(...y) + 10,
      },
    };
  };

  const levelElevation = (level: typeof currentLevel) =>
    (level?.building && levelElevations(level.building.levels).get(level)) ?? 0;
  const currentElevation = levelElevation(currentLevel);
  const planCamera: PlanCamera = {
    position: { x: camera.x, y: camera.z },
    yaw: camera.yaw,
    horizontalFov: camera.horizontalFov,
    onLevel: !!currentLevel && camera.y >= currentElevation && camera.y < currentElevation + levelHeight(currentLevel),
  };
  // Places the camera at eye height on the level being shown, looking horizontally along the direction
  // and shows the 3D view from there
  const placeCamera = (position: Point, direction: Point) => {
    setCamera((current) => ({
      x: position.x,
      y: currentElevation + CAMERA_EYE_HEIGHT_METRES,
      z: position.y,
      yaw: yawForPlanDirection(direction.x, direction.y),
      pitch: 0,
      horizontalFov: current.horizontalFov,
    }));
    setActiveViewId("plan-3d");
  };
  // Puts the view shown back to how it starts
  const resetView = () => {
    if (activeView.kind === "2d") {
      setPlan2DPosition(undefined);
      setFitRequest((count) => count + 1);
    } else {
      setCamera((current) => {
        // The aspect of the 3D view, from the camera's fields of view
        const aspect = Math.tan(current.horizontalFov / 2) / Math.tan((CAMERA_VERTICAL_FOV_DEGREES * Math.PI) / 360);
        return initialCameraState(plan, aspect);
      });
    }
  };
  const viewKind = activeView.kind;
  const levelInLocation = currentLevel?.id;
  useEffect(() => {
    onLocationChange?.({
      view: viewKind,
      level: levelInLocation,
      camera: { x: camera.x, y: camera.y, z: camera.z, yaw: camera.yaw, pitch: camera.pitch },
      plan2D: plan2DPosition,
    });
  }, [
    onLocationChange,
    viewKind,
    levelInLocation,
    camera.x,
    camera.y,
    camera.z,
    camera.yaw,
    camera.pitch,
    plan2DPosition,
  ]);
  const toolsUnavailable = activeView.kind !== "2d" || !!mapDraft;
  const lockedPanels = { basemap: !!mapDraft };
  const sidebarVisible = Object.values(panelLayout).some((panel) => panel.open) || !!mapDraft;
  // Panels hide the plan on a phone, so they give way to whatever was opened from them
  const drawerShown = phone && drawerOpen && !editingTarget && !defaultsRequest;
  const click = phone ? "tap" : "click";
  const finish = phone ? "" : " · Shift-drag to pan · Esc to finish";
  const toolHint =
    tool === "opening"
      ? `Add opening — ${click} the wall where its centre should go${finish}`
      : tool === "light"
        ? `Add light — ${click} inside a room for a ceiling light, or beside a wall for a wall light${finish}`
        : tool === "measure"
          ? choosingCorner
            ? "Click the corner to measure from · Esc to leave it"
            : measuring?.span || measuring?.opening
              ? undefined
              : measuring?.start
                ? `Measure — ${click} the face to measure to${phone ? "" : " · Esc to start elsewhere"}`
                : phone
                  ? measurePans
                    ? "Drag to move around the plan"
                    : "Swipe from any wall to another, or tap two walls or an opening"
                  : `Measure — drag from one wall to another, even rooms away, or along one from an opening, or click in a room, on two walls or on an opening${finish}`
          : tool === "room" || tool === "roof" || tool === "outline"
            ? !roofPick
              ? tool === "room"
                ? `Add room — ${click} the area it covers, or each of them${finish}`
                : `Add roof — ${click} inside walls to pick their outline${finish}`
              : roofPickOutline
                ? `${roofPick.room ? `Change ${roofPick.room.name}` : roofPick.roof ? `Change ${roofPick.roof.name}` : tool === "room" ? "Add room" : "Add roof"} — ${click} areas to ${tool === "room" ? "add or remove them" : "leave out or put back"}${finish}`
                : roofPick.ids.length === 0
                  ? `${click[0].toUpperCase()}${click.slice(1)} an area to pick it`
                  : "The areas picked must join up, without holes"
            : tool
              ? lineStart
                ? `Add ${tool} — ${click} the end point${phone ? "" : `${drawing?.after ? " · Enter to edit the last" : ""} · Esc to start elsewhere`}`
                : `Add ${tool} — ${click} the start point${finish}`
              : phone && mapDraft && activeView.kind === "2d"
                ? choosingMapPivot
                  ? "Tap the point to rotate the map about"
                  : "Drag the map to align it — open the panels to apply"
                : undefined;

  const measureDragChoice = (
    <span className="tool-hint-choice" role="group" aria-label="What dragging does">
      <button type="button" aria-pressed={measurePans} onClick={() => setMeasurePans(true)}>
        Pan
      </button>
      <button type="button" aria-pressed={!measurePans} onClick={() => setMeasurePans(false)}>
        Swipe
      </button>
    </span>
  );

  // The measurement being entered or changed, in the 2D plan
  const editedMeasurement = editingTarget?.kind === "measurement" ? editingTarget.item : undefined;
  const measuredWalls = measuring?.span ?? editedMeasurement;
  const measuredEnd = measuredWalls && (isFloor(measuredWalls.from) ? measuredWalls.to : measuredWalls.from);
  const measuredLevel = measuredEnd && wallOfEnd(measuredEnd)?.level;
  const measured = measuredWalls &&
    measuredLevel && {
      level: measuredLevel,
      span: measuredWalls,
      measurement: measuring?.span ? undefined : editedMeasurement,
      key: measuring?.span
        ? [measuring.span.from, measuring.span.to]
            .map((end) =>
              "opening" in end
                ? `${end.opening.id} ${end.side}`
                : isFloor(end)
                  ? `floor ${end.floor}`
                  : `${end.wall.id}${end.face}`,
            )
            .join("-")
        : editedMeasurement?.id,
    };

  // The opening being measured, unless it has been deleted since, and how far through the level's openings it is
  const measuredOpening = measuring?.opening && measuring.opening.opening.wall?.level ? measuring.opening : undefined;
  const openingsMeasured =
    measuredOpening && openingProgress(measuredOpening.opening.wall!.level!, skippedSpans, measuredOpening);
  const isMeasuring = !!measured || !!measuredOpening;

  const completeness = useMemo(
    () => planCompleteness(plan),
    // The version changes with every edit, as the plan's objects change in place
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [plan, planVersion],
  );
  const startSuggestion = (suggestion: JsonSuggestion) => {
    const startTool = (next: PlanTool) => {
      // A plan can be without the building or level that these need
      if (!currentLevel) return setAddingBuilding(true);
      setActiveViewId("plan-2d");
      chooseTool(next);
    };
    switch (suggestion) {
      case "walls":
        return startTool("wall");
      case "rooms":
        return startTool("room");
      case "openings":
        return startTool("opening");
      case "roof":
        return startTool("roof");
      case "lights":
        return startTool("light");
      case "cladding":
        return openDefaults(plan, "exteriorWall.cladding.type");
      case "linings":
        return openDefaults(plan, hasWallLining(plan) ? "ceiling.lining.type" : "interiorWall.lining.type");
      case "floorStructure":
        return openDefaults(plan, "floor.structure.type");
      case "floorCoverings":
        return openDefaults(plan, "floor.covering.type");
      case "location":
        setPanelLayout((current) => ({ ...current, basemap: { open: true, collapsed: false } }));
        setDrawerOpen(phone);
        // Once the panel is there
        requestAnimationFrame(() => {
          const field = document.getElementById(latitudeFieldId);
          field?.scrollIntoView({ block: "center" });
          // A phone's drawer is still sliding in, and its keyboard would cover the button for the current location
          if (!phone) field?.focus();
        });
    }
  };
  // It gives way to whatever else is being done, and on a phone to what covers the plan
  const suggestion =
    suggestionsShown &&
    !tool &&
    !mapDraft &&
    !isMeasuring &&
    !accuracyOpen &&
    !(activeView.kind === "3d" && basicLightingOffer === "shown") &&
    !(phone && (editingTarget || schedulesOpen))
      ? completeness.next
      : undefined;
  const suggestionCard = suggestion && (
    <SuggestionCard
      completeness={completeness}
      suggestion={suggestion}
      view={activeView.kind}
      onStart={() => startSuggestion(suggestion)}
      onSkip={() => editPlan.skipSuggestion(suggestion)}
      onHide={() => setSuggestionsShown(false)}
    />
  );

  const menuTarget = contextMenu?.target;
  const editableMenuTarget = menuTarget && canEdit(menuTarget) ? menuTarget : undefined;
  // Rooms and roofs hold their own settings, in their properties
  const menuOwner: DefaultsOwner | undefined =
    menuTarget?.kind === "level" || menuTarget?.kind === "building" ? menuTarget.item : undefined;

  return (
    <PlanContext value={plan}>
      <NewMaterialContext value={newMaterial}>
        <main className={`app-shell${phone ? " is-phone" : ""}`}>
          <MenuBar
            onNew={onNew}
            onOpen={onOpen}
            onKeepElsewhere={onKeepElsewhere}
            onDownload={onDownload}
            undoLabel={sync?.undo}
            onUndo={sync?.undo ? onUndo : undefined}
            redoLabel={sync?.redo}
            onRedo={sync?.redo ? onRedo : undefined}
            onEditSelected={activeTarget && canEdit(activeTarget) ? () => editAnother(activeTarget) : undefined}
            onDeleteSelected={activeTarget && deletable(activeTarget) ? () => deleteTarget(activeTarget) : undefined}
            onMergeRooms={
              activeTarget?.kind === "room" && selection.rooms && editPlan.canMergeRooms(selection.rooms)
                ? () => mergeRooms(activeTarget.item)
                : undefined
            }
            onMergeOpenings={
              activeTarget?.kind === "opening" && selection.openings && editPlan.canMergeOpenings(selection.openings)
                ? () => mergeOpenings(activeTarget.item)
                : undefined
            }
            onManageColours={() => setManagingColours(true)}
            onManageMaterials={() => setManagingMaterials(true)}
            onPlanDefaults={() => openDefaults(plan)}
            tool={tool}
            disabledTools={{
              wall: toolsUnavailable || !currentLevel,
              fence: toolsUnavailable,
              opening: toolsUnavailable || !currentLevel,
              room: toolsUnavailable,
              roof: toolsUnavailable,
              light: toolsUnavailable,
              measure: toolsUnavailable,
            }}
            onToolChange={chooseTool}
            layout={panelLayout}
            onLayoutChange={setPanelLayout}
            lockedPanels={lockedPanels}
            buildings={plan.buildings}
            activeLevel={currentLevel}
            onLevelSelect={selectLevel}
            onAddBuilding={() => setAddingBuilding(true)}
            onAddLevel={currentLevel?.building ? () => setAddingLevel(true) : undefined}
            gridSpacing={gridSpacing}
            onGridSpacingChange={setGridSpacing}
            integrityChecks={integrityChecks}
            onIntegrityChecksChange={setIntegrityChecks}
            onResetView={resetView}
            onShowAccuracy={currentLevel && !mapDraft ? showAccuracy : undefined}
            schedulesOpen={schedulesOpen}
            onSchedulesOpenChange={setSchedulesOpen}
            suggestionsShown={suggestionsShown}
            onSuggestionsShownChange={completeness.next && setSuggestionsShown}
            phone={
              phone
                ? {
                    panelsOpen: drawerShown,
                    onTogglePanels: () => setDrawerOpen(!drawerShown),
                    views: initialViews.map((view) => ({ id: view.id, label: view.kind.toUpperCase() })),
                    activeView: activeView.id,
                    onViewChange: (id) => {
                      changeView(id);
                      setDrawerOpen(false);
                    },
                  }
                : undefined
            }
            sync={
              sync && (
                <SyncIndicator
                  sync={sync}
                  onDownload={onDownload}
                  copied={copied}
                  onUseRemoteVersion={onUseRemoteVersion}
                  onTakeOver={onTakeOver}
                  onSignIn={onSignIn}
                  onKeepElsewhere={onKeepElsewhere}
                  iconSize={phone ? 22 : 20}
                />
              )
            }
          />

          {plan.loadWarnings.length > 0 && (
            <section className="load-warnings" role="alert" aria-label="Plan loading warnings">
              <details open>
                <summary>
                  {plan.loadWarnings.length} plan loading warning{plan.loadWarnings.length === 1 ? "" : "s"}
                </summary>
                <p>Ignored items and unexpected properties will not be included in downloaded JSON.</p>
                <ol>
                  {plan.loadWarnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ol>
              </details>
            </section>
          )}

          <section className={`workspace${sidebarVisible && !phone ? "" : " workspace-full"}`}>
            {drawerShown && <div className="side-drawer-backdrop" onClick={() => setDrawerOpen(false)} />}
            <div className={`side-drawer${drawerShown ? " is-open" : ""}`} inert={phone && !drawerShown}>
              <Sidebar
                drawer={phone}
                layout={panelLayout}
                onLayoutChange={setPanelLayout}
                locked={lockedPanels}
                titles={{ layers: `Layers · ${activeView.kind.toUpperCase()}` }}
                panels={{
                  layers: (
                    <Layers
                      view={activeView.kind}
                      layers={layers[activeView.kind]}
                      onChange={(changed) => setLayers((current) => ({ ...current, [activeView.kind]: changed }))}
                      ghost={ghostLevel}
                      onGhostChange={setGhostLevel}
                    />
                  ),
                  basemap: (
                    <BaseMapControls
                      settings={baseMapSettings}
                      onSettingsChange={setBaseMapSettings}
                      reference={mapDraft ?? plan.georeference}
                      aligning={!!mapDraft}
                      choosingPivot={choosingMapPivot}
                      onStart={(latitude, longitude) => {
                        const pivot = planCentre();
                        setMapPivot(pivot);
                        setMapDraft(referenceAt(pivot, latitude, longitude, 0));
                        setChoosingMapPivot(false);
                        setBaseMapSettings((current) => ({ ...current, enabled: true }));
                        chooseTool();
                        setActiveViewId("plan-2d");
                        setDrawerOpen(false);
                      }}
                      onAdjust={() => {
                        if (!plan.georeference) return;
                        setMapPivot(planCentre());
                        setMapDraft({ ...plan.georeference });
                        setChoosingMapPivot(false);
                        setBaseMapSettings((current) => ({ ...current, enabled: true }));
                        chooseTool();
                        setActiveViewId("plan-2d");
                        setDrawerOpen(false);
                      }}
                      onChoosePivot={() => {
                        setChoosingMapPivot(true);
                        setDrawerOpen(false);
                      }}
                      onBearing={(bearing) => {
                        if (!mapDraft) return;
                        const location = planToGeographic(mapDraft, mapPivot);
                        setMapDraft(referenceAt(mapPivot, location.latitude, location.longitude, bearing));
                      }}
                      onApply={() => {
                        if (!mapDraft) return;
                        const result = editPlan.updateGeoreference(mapDraft);
                        if (!result.ok) {
                          window.alert(result.error);
                          return;
                        }
                        setMapDraft(undefined);
                        setChoosingMapPivot(false);
                      }}
                      onCancel={() => {
                        setMapDraft(undefined);
                        setChoosingMapPivot(false);
                      }}
                    />
                  ),
                  plan: (
                    <PlanTree
                      plan={plan}
                      activeLevel={currentLevel}
                      selectedTargets={selectedTargets(selection)}
                      activeTarget={activeTarget}
                      onSelect={selectTarget}
                      onEdit={editTarget}
                      onContextMenu={openContextMenu}
                      onDeselect={() => setSelection({ targets: [], activeIndex: -1 })}
                    />
                  ),
                }}
              />
            </div>

            <Tabs.Root className="view-host" value={activeView.id} onValueChange={changeView}>
              <Tabs.List className="view-tabs" aria-label="Plan views">
                {initialViews.map((view) => (
                  <Tabs.Trigger className="view-tab" key={view.id} value={view.id}>
                    {view.kind === "2d" ? "2D Plan" : "3D View"}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
              <Tabs.Content className="view-panel" value="plan-2d">
                <PlanView2D
                  coveredFrom={sheetTop ?? scheduleTop}
                  level={activeLevel}
                  layerVisibility={measuredLayers}
                  gridSpacing={gridSpacing}
                  ghostLevel={ghostLevel}
                  checkJoists={integrityChecks.unsupportedJoists}
                  onStatusChange={changeTwoDStatus}
                  initialPosition={plan2DPosition}
                  fitRequest={fitRequest}
                  selection={selection}
                  onSelectionChange={setSelection}
                  onToggleRoom={toggleRoom}
                  onToggleOpening={toggleOpening}
                  onEdit={editTarget}
                  onContextMenu={openContextMenu}
                  tool={tool}
                  drawingLevel={currentLevel}
                  // The setting is only shown on a phone, so elsewhere drawing always snaps unless Ctrl is held
                  snapLines={!phone || snapLines}
                  lineStart={lineStart}
                  onLineStartChange={changeLineStart}
                  onDrawLine={drawLine}
                  onPlaceOpening={placeOpening}
                  onPlaceLight={placeLight}
                  measureStart={measuring?.start}
                  measurePans={phone && measurePans}
                  measurePreview={measurePreview}
                  onMeasurePick={pickMeasured}
                  measureProgress={measureProgress}
                  measureNext={measuringNow ? measuringNow.next : measureProgress?.next}
                  onChooseStartCorner={choosingCorner ? chooseStartCorner : undefined}
                  roofPick={roofPick}
                  onRoofPickChange={changeRoofPick}
                  editPlan={editPlan}
                  version={planVersion}
                  camera={planCamera}
                  onPlaceCamera={placeCamera}
                  baseMap={
                    baseMapSettings.enabled && (mapDraft ?? plan.georeference)
                      ? {
                          settings: { ...baseMapSettings, key: baseMapSettings.key || automaticKey },
                          reference: (mapDraft ?? plan.georeference)!,
                          status: twoDStatus,
                        }
                      : undefined
                  }
                  alignment={
                    mapDraft
                      ? {
                          reference: mapDraft,
                          pivot: mapPivot,
                          choosingPivot: choosingMapPivot,
                          onReferenceChange: setMapDraft,
                          onPivotChange: (pivot) => {
                            setMapPivot(pivot);
                            setChoosingMapPivot(false);
                          },
                        }
                      : undefined
                  }
                />
                {measured && (
                  <MeasurementPanel
                    // Each span and measurement starts afresh
                    key={`${measured.key}-${replacements}`}
                    level={measured.level}
                    span={measured.span}
                    measurement={measured.measurement}
                    editPlan={editPlan}
                    lastMethod={measurementMethod}
                    phone={phone}
                    onSave={saveMeasurement}
                    onDelete={
                      measured.measurement
                        ? () => deleteTarget({ kind: "measurement", item: measured.measurement! })
                        : undefined
                    }
                    onClose={() => {
                      if (measured.measurement) setEditingTarget(undefined);
                      else setMeasuring(undefined);
                    }}
                    onPreview={setMeasurePreview}
                    onSheetTop={setSheetTop}
                  />
                )}
                {measuredOpening && openingsMeasured && (
                  <OpeningMeasurementPanel
                    key={`${measuredOpening.opening.id}-${replacements}`}
                    opening={measuredOpening.opening}
                    face={measuredOpening.face}
                    progress={
                      openingsMeasured.done < openingsMeasured.total
                        ? `${openingsMeasured.done + 1} of ${openingsMeasured.total}`
                        : undefined
                    }
                    editPlan={editPlan}
                    lastMethod={measurementMethod}
                    phone={phone}
                    hasNext={!!openingsMeasured.next && openingsMeasured.next.opening !== measuredOpening.opening}
                    onSave={(method, next) => saveOpening(measuredOpening, method, next)}
                    onClose={() => setMeasuring(undefined)}
                    onPreview={setMeasurePreview}
                    onSheetTop={setSheetTop}
                  />
                )}
                {accuracyOpen && !isMeasuring && (
                  <AccuracyPanel
                    level={currentLevel}
                    progress={measureProgress}
                    version={planVersion}
                    onClose={() => setAccuracyOpen(false)}
                    onFitWalls={() => {
                      const result = currentLevel && editPlan.fitWalls(currentLevel);
                      return result && !result.ok ? result.error : undefined;
                    }}
                    onMeasure={({ span }) => {
                      chooseTool("measure");
                      setAccuracyOpen(false);
                      pickMeasured({ kind: "span", span });
                    }}
                    onStartMeasuring={() => {
                      chooseTool("measure");
                      setAccuracyOpen(false);
                    }}
                    onOpenMeasurement={(item) => {
                      setAccuracyOpen(false);
                      editTarget({ kind: "measurement", item });
                    }}
                    onChangeCorner={() => {
                      chooseTool("measure");
                      setAccuracyOpen(false);
                      setChoosingCorner(true);
                    }}
                  />
                )}
                {measuringNow && currentLevel && !isMeasuring && !accuracyOpen && (
                  <MeasurementProgressCard
                    levelName={currentLevel.name}
                    progress={measuringNow}
                    onChangeType={setSuggestionType}
                    // On a phone the card takes the place of the hint, but not of what went wrong
                    message={phone && measuring?.start ? "Tap the face to measure to" : undefined}
                    choosing={choosingCorner}
                    onMeasure={() => {
                      const { next } = measuringNow;
                      if (next && isSuggestedOpening(next)) {
                        pickMeasured({ kind: "opening", opening: next.opening, face: next.face });
                      } else if (next) pickMeasured({ kind: "span", span: next.span });
                    }}
                    onSkip={() => {
                      const key = measuringNow.next?.key;
                      if (key) setSkippedSpans((keys) => [...keys.filter((other) => other !== key), key]);
                    }}
                    onCancelChoosing={() => setChoosingCorner(false)}
                  >
                    {phone && measureDragChoice}
                    {currentLevel.measurements.length === 0 ? (
                      <button
                        type="button"
                        className="is-quiet"
                        title="Choose the corner taken as correct, which walls are measured from"
                        onClick={() => {
                          setMeasuring(undefined);
                          setToolMessage(undefined);
                          setChoosingCorner(true);
                        }}
                      >
                        Start corner
                      </button>
                    ) : (
                      phone && (
                        <span>
                          {measurePans
                            ? "Drag to move around"
                            : "Swipe between walls, or along one from an opening. Tap an opening to measure it"}
                        </span>
                      )
                    )}
                    {phone && (
                      <button type="button" onClick={() => chooseTool()}>
                        Done
                      </button>
                    )}
                  </MeasurementProgressCard>
                )}
                {phone && measureProgress && tool === "measure" && toolMessage && (
                  <div className="tool-hint is-above-card" role="status">
                    {toolMessage}
                  </div>
                )}
                {toolHint && !(phone && measureProgress) && (
                  <div className={`tool-hint${roofPick ? " has-actions" : ""}`} role="status">
                    {toolMessage ?? toolHint}
                    {roofPick && (
                      <button type="button" disabled={!roofPickOutline} onClick={confirmRoofPick}>
                        {roofPick.roof || roofPick.room ? "Change outline" : tool === "room" ? "Add room" : "Add roof"}
                      </button>
                    )}
                    {phone && (tool === "wall" || tool === "fence") && (
                      <button
                        type="button"
                        aria-pressed={snapLines}
                        title="Snap to 15° angles and to other walls and fences"
                        onClick={() => setSnapLines(!snapLines)}
                      >
                        Snap
                      </button>
                    )}
                    {phone && tool === "measure" && measureDragChoice}
                    {phone && lineStart && (
                      <button type="button" title="Start elsewhere" onClick={() => setDrawing(undefined)}>
                        Stop
                      </button>
                    )}
                    {phone && tool && (
                      <button type="button" onClick={() => chooseTool()}>
                        Done
                      </button>
                    )}
                  </div>
                )}
                {suggestionCard}
              </Tabs.Content>
              <Tabs.Content className="view-panel" value="plan-3d">
                <PlanView3D
                  camera={camera}
                  onCameraChange={setCamera}
                  onStatusChange={setThreeDStatus}
                  selection={selection}
                  onSelectionChange={setSelection}
                  onToggleRoom={toggleRoom}
                  onToggleOpening={toggleOpening}
                  onEdit={editTarget}
                  onContextMenu={openContextMenu}
                  onRoofChange={changeRoof}
                  lightingSettings={lightingSettings}
                  onLightingSettingsChange={(settings) => {
                    setLightingSettings(settings);
                    // Turning it off in the panel answers the offer too
                    if (basicLightingOffer === "shown" && settings.mode === "simple") answerBasicLightingOffer();
                  }}
                  onSlowLighting={offerBasicLighting}
                  version={planVersion}
                  showWallLinings={shown3D.wallLinings}
                  showWallCladding={shown3D.wallCladding}
                  showCeilings={shown3D.ceilings}
                  showFloorStructures={shown3D.floorStructures}
                  showDecking={shown3D.decking}
                  showSkirting={shown3D.skirting}
                  showCornices={shown3D.cornices}
                  showFloorCoverings={shown3D.floorCoverings}
                  showLights={shown3D.lights}
                  showRoofs={shown3D.roofs}
                  showRoofFraming={shown3D.roofFraming}
                  checkJoists={integrityChecks.unsupportedJoists}
                />
                {basicLightingOffer === "shown" && (
                  <BasicLightingOffer
                    onAnswer={(basic) => {
                      if (basic) setLightingSettings((settings) => ({ ...settings, mode: "simple" }));
                      answerBasicLightingOffer();
                    }}
                  />
                )}
                {suggestionCard}
              </Tabs.Content>
            </Tabs.Root>
          </section>

          {schedulesOpen && (
            <ScheduleWindow
              plan={plan}
              planName={name}
              version={planVersion}
              view={scheduleView}
              onViewChange={setScheduleView}
              selectedTargets={selectedTargets(selection)}
              activeTarget={activeTarget}
              onSelect={selectTarget}
              onDeselect={() => setSelection({ targets: [], activeIndex: -1 })}
              onEdit={editTarget}
              onContextMenu={openContextMenu}
              onClose={() => setSchedulesOpen(false)}
              onSheetTop={setScheduleTop}
            />
          )}

          <footer className="status-bar">
            <span>{currentLevel ? `${currentLevel.building?.name} › ${currentLevel.name}` : "No level selected"}</span>
            {activeView.kind === "2d" ? (
              <>
                <span>
                  Cursor: ({Math.round(twoDStatus.cursor.x * 1000)}mm, {Math.round(twoDStatus.cursor.y * 1000)}mm)
                </span>
                <span>Scale: {twoDStatus.scale.toFixed(2)}</span>
                <span>
                  Offset: ({Math.round(twoDStatus.offset.x * 1000)}mm, {Math.round(twoDStatus.offset.y * 1000)}mm)
                </span>
              </>
            ) : (
              <span>
                Camera Pos: ({threeDStatus.position.x.toFixed(2)}, {threeDStatus.position.y.toFixed(2)},{" "}
                {threeDStatus.position.z.toFixed(2)}), Angle: ({Math.round(threeDStatus.rotation.x)},{" "}
                {Math.round(threeDStatus.rotation.y)}, {Math.round(threeDStatus.rotation.z)})
              </span>
            )}
            <span className="status-spacer" />
            <span>{activeView.kind.toUpperCase()} view</span>
          </footer>
          {contextMenu && (
            <div
              ref={contextMenuRef}
              className="object-context-menu"
              role="menu"
              aria-labelledby="object-context-menu-label"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setContextMenu(undefined);
                  contextReturnFocusRef.current?.focus();
                } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const buttons = contextMenuRef.current?.querySelectorAll<HTMLButtonElement>("button");
                  if (buttons?.length) {
                    const index = Array.from(buttons).findIndex((button) => button === document.activeElement);
                    buttons[(index + (event.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length].focus();
                  }
                } else if (event.key === "Tab") {
                  setContextMenu(undefined);
                }
              }}
            >
              <div id="object-context-menu-label" className="object-context-menu-label">
                {selectionTargetNames[contextMenu.target.kind]}
              </div>
              {editableMenuTarget && (
                <button
                  type="button"
                  role="menuitem"
                  autoFocus
                  onClick={() => {
                    editAnother(editableMenuTarget);
                    setContextMenu(undefined);
                  }}
                >
                  {contextMenu.target.kind === "roofEdge" ? "Information" : "Edit"}
                </button>
              )}
              {menuTarget && canDelete(menuTarget) && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={!deletable(menuTarget)}
                  title={menuTarget.kind === "level" ? editPlan.levelDeleteError(menuTarget.item) : undefined}
                  onClick={() => deleteTarget(menuTarget)}
                >
                  Delete
                </button>
              )}
              {menuOwner && (
                <button
                  type="button"
                  role="menuitem"
                  autoFocus={!editableMenuTarget}
                  onClick={() => openDefaults(menuOwner)}
                >
                  Defaults…
                </button>
              )}
              {contextMenu.target.kind === "room" && selection.rooms && editPlan.canMergeRooms(selection.rooms) && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (contextMenu.target.kind === "room") mergeRooms(contextMenu.target.item);
                  }}
                >
                  Merge rooms
                </button>
              )}
              {contextMenu.target.kind === "opening" &&
                selection.openings &&
                editPlan.canMergeOpenings(selection.openings) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (contextMenu.target.kind === "opening") mergeOpenings(contextMenu.target.item);
                    }}
                  >
                    Merge openings
                  </button>
                )}
            </div>
          )}
          {editingTarget &&
          (editingTarget.kind === "opening" ||
            editingTarget.kind === "door" ||
            editingTarget.kind === "slidingDoor" ||
            editingTarget.kind === "window" ||
            editingTarget.kind === "post") ? (
            <OpeningEditor
              key={`opening-${replacements}`}
              opening={editingTarget.kind === "opening" ? editingTarget.item : editingTarget.opening}
              initialItem={editingTarget.kind === "opening" ? undefined : editingTarget.item}
              editPlan={editPlan}
              onClose={() => setEditingTarget(undefined)}
              onOpenDefaults={openDefaults}
            />
          ) : (
            editingTarget &&
            editingTarget.kind !== "measurement" && (
              <PropertyWindow
                key={`properties-${replacements}`}
                target={editingTarget}
                plan={plan}
                editPlan={editPlan}
                onClose={() => setEditingTarget(undefined)}
                initialField={editingField?.item === editingTarget.item ? editingField.field : undefined}
                onSheetTop={setSheetTop}
                onOpenDefaults={openDefaults}
                onChangeRoofOutline={changeRoofOutline}
                onChangeRoomOutline={changeRoomOutline}
                onEditRoof={(roof) => {
                  selectTarget({ kind: "roof", item: roof });
                  editAnother({ kind: "roof", item: roof });
                }}
                leaveRef={leavePropertiesRef}
                findPlace={findWindowPlace}
                checkJoists={integrityChecks.unsupportedJoists}
              />
            )
          )}
          {defaultsRequest && (
            <DefaultsDialog
              key={`defaults-${replacements}`}
              ref={defaultsDialogRef}
              plan={plan}
              editor={editPlan}
              request={defaultsRequest}
              onClose={() => setDefaultsRequest(undefined)}
              onManageColours={() => setManagingColours(true)}
              onOpenItem={(opening, item) => editTarget(selectionTargetForOpeningItem(item, opening))}
            />
          )}
          {managingColours && (
            <ColoursDialog
              key={`colours-${replacements}`}
              plan={plan}
              editor={editPlan}
              onClose={() => setManagingColours(false)}
            />
          )}
          {managingMaterials && (
            <MaterialsDialog
              key={`materials-${replacements}`}
              plan={plan}
              editor={editPlan}
              onClose={() => setManagingMaterials(false)}
            />
          )}
          {photo && (
            <PhotoDialog
              file={photo.file}
              type={photo.request.type}
              camera={photo.request.camera}
              replacing={photo.request.replacing}
              place={photo.place}
              plan={plan}
              editor={editPlan}
              onAdd={photo.request.onAdd}
              onClose={() => setPhoto(undefined)}
            />
          )}
          {naming && roofPick && (
            <NameDialog
              type={tool === "room" ? "room" : "roof"}
              editor={editPlan}
              onAdd={addPicked}
              onClose={() => setNaming(false)}
            />
          )}
          {addingLevel && currentLevel?.building && (
            <AddLevelDialog
              key={`addLevel-${replacements}`}
              editor={editPlan}
              building={currentLevel.building}
              onAdd={(level) => {
                setAddingLevel(false);
                selectLevel(level);
              }}
              onClose={() => setAddingLevel(false)}
            />
          )}
          {addingBuilding && (
            <AddBuildingDialog
              key={`addBuilding-${replacements}`}
              editor={editPlan}
              onAdd={(building) => {
                setAddingBuilding(false);
                selectLevel(building.levels[0]);
              }}
              onClose={() => setAddingBuilding(false)}
            />
          )}
        </main>
      </NewMaterialContext>
    </PlanContext>
  );
}

/** What a new plan starts with, so that walls can be drawn at once. */
const NEW_PLAN: JsonPlan = {
  formatVersion: PLAN_FORMAT_VERSION,
  buildings: [{ id: "house", name: "House", levels: [{ id: "ground", number: 0, name: "Ground" }] }],
};

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

const placeNameOf = (plan: PlanRef): PlaceName =>
  plan.place === "browser" ? "this browser" : plan.place === "file" ? "the file" : plan.place;

/** The plan to open on starting: the one named in the address, or else the one opened last. */
const startingPlan = () => {
  const address = parseViewLocation(window.location.hash).plan;
  return address ? loadPlans().find((plan) => planAddress(plan) === address) : loadPlans()[0];
};

function App() {
  // Nothing is shown until a plan is opened; the document starts with an empty plan meanwhile
  const [planDocument] = useState(() => new PlanDocument(new Plan()));
  const [planOpen, setPlanOpen] = useState(false);
  // Reopening a plan on starting, for which nothing is shown until it opens
  const [reopening, setReopening] = useState(
    () =>
      ["browser", "file"].includes(startingPlan()?.place ?? "") ||
      !!sampleAt(parseViewLocation(window.location.hash).plan) ||
      (!!githubConfig() && (!!startingPlan() || !!parseViewLocation(window.location.hash).plan) && isSignedIn()),
  );
  const version = useSyncExternalStore(planDocument.subscribe, planDocument.getVersion);
  // The version last downloaded or opened, to warn before discarding changes
  const [savedVersion, setSavedVersion] = useState(version);
  const [githubConfigValue] = useState(() => githubConfig());
  const [dialog, setDialog] = useState<
    | { kind: "open" }
    | { kind: "place"; keeping: boolean }
    | { kind: "repository"; purpose: RepositoryPurpose }
    | { kind: "download" }
  >();
  const [plans, setPlans] = useState(loadPlans);
  const [sync, setSync] = useState<PlanSync>();
  const [latestStatus, setSyncStatus] = useState<SyncStatus>();
  // One that has been stopped may still report its status as it finishes
  const syncStatus = sync && latestStatus;
  const [busy, setBusy] = useState<string>();
  useEffect(() => sync?.subscribe(setSyncStatus), [sync]);
  // This tab's claim on the plan open, so that only one tab or window syncs it
  const lockRef = useRef<PlanLock>(undefined);
  // For when another tab takes the plan over
  const syncRef = useRef(sync);
  useEffect(() => {
    syncRef.current = sync;
  }, [sync]);
  /** The plan that's open, and where it is kept. */
  const [planRef, setPlanRef] = useState<PlanRef>();
  const planRefId = planRef && planRef.place !== "GitHub" ? planRef.id : undefined;
  /** Whether another tab or window is syncing the plan that's open, so that this one isn't. */
  const [elsewhere, setElsewhere] = useState(false);
  /** Where the views of the plan opened on starting go, as the address kept them. */
  const [restore, setRestore] = useState<ViewLocation>();

  // The address keeps the plan and where its views are, rewritten in place a few times a second at most
  const workspaceLocationRef = useRef<ViewLocation>({});
  const address = planRef && planAddress(planRef);
  const addressRef = useRef(address);
  const writeTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const writeAddress = useCallback(() => {
    clearTimeout(writeTimerRef.current);
    writeTimerRef.current = undefined;
    const plan = addressRef.current;
    const hash = plan ? formatViewLocation({ ...workspaceLocationRef.current, plan }) : "";
    if (hash !== window.location.hash)
      history.replaceState(history.state, "", window.location.pathname + window.location.search + hash);
  }, []);
  const scheduleAddress = useCallback(() => {
    writeTimerRef.current ??= setTimeout(writeAddress, 300);
  }, [writeAddress]);
  const changeLocation = useCallback(
    (location: ViewLocation) => {
      workspaceLocationRef.current = location;
      scheduleAddress();
    },
    [scheduleAddress],
  );
  useEffect(() => {
    addressRef.current = address;
    if (planOpen) scheduleAddress();
  }, [planOpen, address, scheduleAddress]);
  // A phone may discard the tab once it's hidden
  useEffect(() => {
    const flush = () => {
      if (writeTimerRef.current !== undefined) writeAddress();
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
      clearTimeout(writeTimerRef.current);
    };
  }, [writeAddress]);

  // Changes are only at risk while another tab is syncing the plan
  const confirmDiscard = () =>
    !planOpen ||
    !!sync ||
    version === savedVersion ||
    window.confirm("Leave this plan? It's open in another tab or window, so changes made here will be lost.");

  /** Stops syncing, and gives up the claim on the plan unless it is `keep`. */
  const stopSync = (keep?: PlanLock) => {
    sync?.stop();
    setSync(undefined);
    setSyncStatus(undefined);
    setElsewhere(false);
    if (lockRef.current !== keep) lockRef.current?.release();
    lockRef.current = keep;
  };

  /** Leaves to sign in to GitHub, having saved any changes on this device, and reopens the plan on returning. */
  const signInAgain = async (config: GitHubConfig) => {
    await sync?.stop();
    await startSignIn(config, { resume: true, keepAddress: true });
  };

  /** Starts saving the plan that's open in a repository, which `claimed` is for. */
  const startSync = async (repository: PlanRepository) => {
    const { PlanSync } = await import("./storage/PlanSync");
    const started = new PlanSync(planDocument, repository);
    textureFiles.setSource((name) => repository.readTexture(name));
    setSync(started);
    setSyncStatus(started.status);
    return started;
  };

  /** The textures that the plan that's open uses, by name, without any that can't be found. */
  const loadTextures = async () => {
    const textures = new Map<string, Uint8Array>();
    for (const name of texturesUsed(planDocument.plan)) {
      const bytes = await textureFiles.load(name);
      if (bytes) textures.set(name, bytes);
    }
    return textures;
  };

  /** Shows the document's plan as the one open, at the top of the recent plans. */
  const showPlan = (plan: PlanRef) => {
    try {
      rememberPlan(plan);
    } catch {
      // It just isn't reopened next time. A plan kept in the browser is put on the list before it is made.
    }
    setPlans(loadPlans());
    setPlanRef(plan);
    setPlanOpen(true);
    setSavedVersion(planDocument.version);
  };

  /** For when another tab takes over the plan this one claimed. */
  const lostTo = (claim: () => PlanLock | undefined) => () => {
    if (lockRef.current !== claim()) return;
    lockRef.current = undefined;
    syncRef.current?.abandon();
    setSync(undefined);
    setSyncStatus(undefined);
    setElsewhere(true);
  };

  const undo = useCallback(() => void sync?.undo(), [sync]);
  const redo = useCallback(() => void sync?.redo(), [sync]);

  const switchToRemoteVersion = async () => {
    if (!sync) return;
    const repository = sync.repository;
    const place = repository.place;
    if (
      !window.confirm(
        `Replace this device's version of the plan with ${place}'s? Changes made on this device that aren't ${atPlace(place)} will be lost. Download this device's version first to keep a copy.`,
      )
    )
      return;
    setBusy(`Getting the plan from ${place}…`);
    try {
      await sync.stop();
      setSync(undefined);
      setSyncStatus(undefined);
      const text = await repository.useRemoteVersion();
      if (text === undefined) throw new Error(`${place}'s version has no plan.json.`);
      planDocument.replace(Plan.fromJson(JSON.parse(text)), "history");
      const { PlanSync } = await import("./storage/PlanSync");
      const started = new PlanSync(planDocument, repository);
      setSync(started);
      setSyncStatus(started.status);
      void started.start();
      setSavedVersion(planDocument.version);
    } catch (error) {
      console.error(`Failed to get ${place}'s version`, error);
      window.alert(`Could not get ${place}'s version: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(undefined);
    }
  };

  /** Opens a plan kept in this browser or a file; `takeOver` takes it from another tab or window that has it open. */
  const openDevicePlan = async (plan: DevicePlan, startup = false, takeOver = false): Promise<void> => {
    if (!startup) setRestore(undefined);
    let claimed: PlanLock | undefined;
    let kept = false;
    const address = planAddress(plan);
    try {
      const current = lockRef.current;
      claimed =
        current?.name === address
          ? current
          : await claimPlan(address, { steal: takeOver, onLost: lostTo(() => claimed) });
      if (!claimed) {
        if (window.confirm(`${plan.name} is open in another tab or window. Use it here instead?`))
          await openDevicePlan(plan, startup, true);
        return;
      }
      const repository = await deviceRepository(plan);
      // A file is read once the copy here shows, and its changes brought in then
      let text = (await repository.hasCopy()) ? await repository.openCopy() : undefined;
      if (text === undefined && plan.place === "file") text = await repository.open();
      if (text === undefined)
        throw new Error("it isn't in this browser any more, perhaps because the browser's data was cleared.");
      const opened = Plan.fromJson(JSON.parse(text));
      stopSync(claimed);
      kept = true;
      // Taken over, the same plan keeps its views
      planDocument.replace(opened, takeOver && planOpen ? "history" : "open");
      void (await startSync(repository)).start();
      showPlan(plan);
      keepStorage();
    } catch (error) {
      console.error("Failed to open the plan", error);
      window.alert(`Could not open ${plan.name}: ${errorText(error)}`);
    } finally {
      if (claimed && !kept && lockRef.current !== claimed) await claimed.release();
    }
  };

  /**
   * Starts a plan on this device: a new one, the one that's open (`keep`), or the one in a plan file's bytes,
   * with its history for the last two. A new plan's views start afresh, or where `views` puts them.
   */
  const startDevicePlan = async (plan: DevicePlan, source: "new" | "keep" | Uint8Array, views?: ViewLocation) => {
    setDialog(undefined);
    let claimed: PlanLock | undefined;
    let kept = false;
    try {
      claimed = await claimPlan(planAddress(plan), { onLost: lostTo(() => claimed) });
      if (!claimed) throw new Error("the browser wouldn't reserve it.");
      const repository = await deviceRepository(plan);
      await repository.create();
      let opened = source === "new" ? Plan.fromJson(structuredClone(NEW_PLAN)) : undefined;
      if (source === "keep" && sync) {
        setBusy("Copying the plan…");
        await sync.flush();
        await repository.copyHistoryFrom(sync.repository);
      } else if (source instanceof Uint8Array) {
        await repository.copyPlanFile(source);
        opened = Plan.fromJson(JSON.parse((await repository.readPlan()) ?? "null"));
      }
      // The list is the only way to find the plan again, so without it there the plan isn't made
      rememberPlan(plan);
      stopSync(claimed);
      kept = true;
      if (opened) {
        setRestore(views);
        planDocument.replace(opened, "open");
      }
      const started = await startSync(repository);
      showPlan(plan);
      keepStorage();
      await started.start(source === "new" ? "New plan" : undefined);
    } catch (error) {
      console.error("Failed to start the plan", error);
      window.alert(`Could not ${source instanceof Uint8Array ? "open" : "keep"} ${plan.name}: ${errorText(error)}`);
    } finally {
      setBusy(undefined);
      if (claimed && !kept) {
        await claimed.release();
        void deleteDevicePlan(plan).catch((error: unknown) => console.warn("Couldn't tidy up", error));
      }
    }
  };

  /** Keeps a new plan, or the one that's open, in a file the user chooses. */
  const startFilePlan = async (name: string, keeping: boolean) => {
    try {
      const handle = await chooseNewFile(name);
      if (!handle) return;
      const replaced = await planInFile(handle);
      if (replaced.id === planRefId && keeping) {
        // The file it's in already, which choosing has emptied
        setDialog(undefined);
        await sync?.check();
        return;
      }
      if (replaced.id === planRefId) {
        const lock = lockRef.current;
        await sync?.stop();
        stopSync();
        await lock?.release();
      }
      // Another plan takes the file over, so that what was kept for the last one can't be mistaken for it
      if (!(await deleteDevicePlan(replaced))) throw new Error("that file is open in another tab or window.");
      forgetPlan(replaced);
      const plan = await planInFile(handle);
      await saveHandle(plan.id, handle);
      await startDevicePlan(plan, keeping ? "keep" : "new");
    } catch (error) {
      console.error("Failed to use the file", error);
      window.alert(`Could not use the file: ${errorText(error)}`);
    }
  };

  /** Opens a new copy of a sample plan in this browser, with its views where `views` puts them, if given. */
  const openSample = async (sample: SamplePlan, views?: ViewLocation) => {
    try {
      const [text, textures, { planFileWithoutHistory }] = await Promise.all([
        sample.load(),
        sample.loadTextures(),
        import("./storage/file/planFile"),
      ]);
      const file = planFileWithoutHistory(text, { message: `Start from the sample plan ${sample.name}`, textures });
      await startDevicePlan(newBrowserPlan(sample.name), file, views);
    } catch (error) {
      console.error("Failed to open the sample plan", error);
      window.alert(`Could not open ${sample.name}: ${errorText(error)}`);
    }
  };

  /** Opens a plan file the user chooses: to save to it, where the browser can, or else as a copy in this browser. */
  const openFile = async () => {
    try {
      if (!canSaveToFiles()) {
        const file = await chooseFileToRead();
        if (!file) return;
        await startDevicePlan(newBrowserPlan(nameOfFile(file.name)), new Uint8Array(await file.arrayBuffer()));
        return;
      }
      const handle = await chooseFile();
      if (!handle) return;
      // If it isn't allowed now, the sync panel asks again
      await allowSaving(handle).catch(() => false);
      const plan = await planInFile(handle);
      setDialog(undefined);
      if (plan.id === planRefId) {
        await sync?.check();
        return;
      }
      await saveHandle(plan.id, handle);
      await openDevicePlan(plan);
      // Not one that could be opened
      if (!loadPlans().some((known) => planAddress(known) === planAddress(plan))) await deleteDevicePlan(plan);
    } catch (error) {
      console.error("Failed to open the file", error);
      window.alert(`Could not open the file: ${errorText(error)}`);
    }
  };

  /** Asks to use the open plan's file again, then saves to it. */
  const allowFile = async (id: string) => {
    const handle: PlanFileHandle | undefined = await loadHandle(id);
    if (!handle || !(await allowSaving(handle))) return;
    await sync?.check();
    await sync?.pushNow();
  };

  const downloadCopy = async (withHistory: boolean) => {
    setDialog(undefined);
    if (!planRef) return;
    const notice = setTimeout(() => setBusy("Preparing the copy…"), 400);
    try {
      const [{ planFileWithoutHistory, PLAN_FILE_EXTENSION }, { downloadFile }] = await Promise.all([
        import("./storage/file/planFile"),
        import("./storage/file/downloadFile"),
      ]);
      await sync?.flush();
      // What's saved is copied, as a plan this version can't read in full may have more in it than is shown;
      // but if the latest changes can't be saved here, the plan is copied as shown
      const repository = sync && sync.status.state !== "error" ? sync.repository : undefined;
      const bytes =
        withHistory && repository
          ? await repository.toPlanFile()
          : planFileWithoutHistory((await repository?.readPlan()) ?? (await formatPlanJson(planDocument.plan)), {
              textures: await loadTextures(),
            });
      downloadFile(bytes, planName(planRef) + PLAN_FILE_EXTENSION);
      setSavedVersion(planDocument.version);
      try {
        noteCopied(planRef);
        setPlans(loadPlans());
      } catch {
        // Only the date of the last copy
      }
    } catch (error) {
      console.error("Failed to download the plan", error);
      window.alert(`Could not download the plan: ${errorText(error)}`);
    } finally {
      clearTimeout(notice);
      setBusy(undefined);
    }
  };

  /**
   * Opens a plan from GitHub, or keeps a new plan or the one that's open there; `takeOver` takes it from
   * another tab or window syncing it.
   */
  const openRepository = async (
    repository: GitHubRepository,
    { startup = false, takeOver = false, purpose = "open" as RepositoryPurpose } = {},
  ) => {
    const config = githubConfigValue;
    if (!config) return;
    setDialog(undefined);
    // The views kept in the address are only for the plan they were kept for, opened on starting
    if (!startup && purpose !== "keep") setRestore(undefined);
    if (!isSignedIn()) {
      if (!startup) setDialog({ kind: "repository", purpose });
      return;
    }
    // Opening from this device's copy is quick, so the notice shows only if it isn't
    const notice = setTimeout(() => setBusy(`Opening ${repository.fullName} from GitHub…`), 400);
    let claimed: PlanLock | undefined;
    let kept = false;
    const plan: PlanRef = { place: "GitHub", repository };
    const address = planAddress(plan);
    try {
      // Loaded only when used, as git is large
      const [{ currentUser, commitAuthor, fileText }, { GitHubRemote }, { PlanRepository, PLAN_FILE }] =
        await Promise.all([
          import("./storage/github/api"),
          import("./storage/github/GitHubRemote"),
          import("./storage/PlanRepository"),
        ]);
      const author = async () => {
        const cached = loadAuthor();
        if (cached) return cached;
        const token = await accessToken(config);
        if (!token) throw new Error("Sign in to GitHub again to save changes.");
        const found = commitAuthor(await currentUser(token));
        saveAuthor(found);
        return found;
      };
      // Only one tab or window syncs a plan. Any other shows GitHub's version, without touching this
      // device's copy, which the syncing tab may be using.
      const current = lockRef.current;
      claimed =
        current?.name === address
          ? current
          : await claimPlan(address, { steal: takeOver, onLost: lostTo(() => claimed) });
      if (!claimed) {
        if (purpose !== "open") throw new Error("it's open in another tab or window.");
        const token = await accessToken(config);
        if (!token) throw new Error("Sign in to GitHub again.");
        const text = await fileText(token, repository.fullName, PLAN_FILE, repository.defaultBranch);
        if (text === undefined) throw new Error("it's open in another tab or window, and has no plan.json yet.");
        const opened = Plan.fromJson(JSON.parse(text));
        stopSync();
        planDocument.replace(opened, "open");
        setElsewhere(true);
        showPlan(plan);
        return;
      }
      const planRepository = new PlanRepository({
        fullName: repository.fullName,
        branch: repository.defaultBranch,
        remote: new GitHubRemote({
          fullName: repository.fullName,
          corsProxy: config.workerUrl,
          token: () => accessToken(config),
        }),
        author,
      });
      // To open a plan, GitHub is checked once it shows, and its changes brought in then
      const text =
        purpose === "open" && (await planRepository.hasCopy())
          ? await planRepository.openCopy()
          : await planRepository.open();
      if (text !== undefined && purpose === "keep")
        throw new Error("it already has a plan. Choose a repository without one.");
      if (
        text !== undefined &&
        purpose === "new" &&
        !window.confirm(`${repository.fullName} already has a plan. Open it instead?`)
      )
        return;
      if (
        text === undefined &&
        purpose === "open" &&
        !window.confirm(`${repository.fullName} has no plan yet. Start a new plan there?`)
      )
        return;
      let message: string | undefined;
      const opened =
        purpose === "keep" ? undefined : Plan.fromJson(text ? JSON.parse(text) : structuredClone(NEW_PLAN));
      if (text === undefined) message = purpose === "keep" ? "Add plan" : "New plan";
      if (purpose === "keep" && sync && (await planRepository.isEmpty())) {
        // Its history goes too, unless the repository has some of its own
        await sync.flush();
        await planRepository.copyHistoryFrom(sync.repository);
        message = undefined;
      }
      // For saving in the repository, when the plan's history hasn't brought them
      if (purpose === "keep") await loadTextures();
      stopSync(claimed);
      kept = true;
      // Taken over, the same plan keeps its views
      if (opened) planDocument.replace(opened, takeOver && planOpen ? "history" : "open");
      const started = await startSync(planRepository);
      showPlan(plan);
      // Read the undo history, commit anything saved here earlier but not committed, check GitHub and push
      const starting = started.start(message);
      if (text === undefined) await starting;
    } catch (error) {
      console.error("Failed to open the plan from GitHub", error);
      window.alert(`Could not ${purpose === "open" ? "open" : "use"} ${repository.fullName}: ${errorText(error)}`);
    } finally {
      clearTimeout(notice);
      setBusy(undefined);
      if (claimed && !kept && lockRef.current !== claimed) await claimed.release();
    }
  };

  const openPlan = (plan: PlanRef, { startup = false, takeOver = false } = {}) =>
    plan.place === "GitHub"
      ? openRepository(plan.repository, { startup, takeOver })
      : openDevicePlan(plan, startup, takeOver);

  // Back from GitHub's sign-in page, carry on choosing a repository, unless the address names a plan; otherwise
  // open the plan the address names, or reopen the last one
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void (async () => {
      let signedIn: Awaited<ReturnType<typeof completeSignIn>> = false;
      try {
        if (githubConfigValue) signedIn = await completeSignIn(githubConfigValue);
      } catch (error) {
        window.alert(errorText(error));
      }
      // Signing in brings back the address, so it is read afterwards
      const kept = parseViewLocation(window.location.hash);
      if (signedIn && !signedIn.resume && !kept.plan) {
        setDialog({ kind: "repository", purpose: signedIn.purpose ?? "open" });
        return;
      }
      const sample = sampleAt(kept.plan);
      if (sample) {
        await openSample(sample, kept);
        return;
      }
      let plan: PlanRef | undefined = startingPlan();
      if (kept.plan && !plan) {
        try {
          if (!kept.plan.startsWith("github:"))
            throw new Error("it was kept on a device, and the address opens it only in the browser it was opened in.");
          const token = githubConfigValue && isSignedIn() && (await accessToken(githubConfigValue));
          if (!token) return;
          const { repositoryNamed } = await import("./storage/github/api");
          plan = { place: "GitHub", repository: await repositoryNamed(token, kept.plan.replace("github:", "")) };
        } catch (error) {
          console.error("Failed to find the plan named in the address", error);
          window.alert(`Could not open the plan in the address: ${errorText(error)}`);
          return;
        }
      }
      if (!plan || (plan.place === "GitHub" && !isSignedIn())) return;
      if (kept.plan) setRestore(kept);
      await openPlan(plan, { startup: true });
      if (signedIn && signedIn.purpose === "keep") setDialog({ kind: "repository", purpose: "keep" });
    })().finally(() => setReopening(false));
    // Once, on starting: opening a plan only reads state that is current then
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [githubConfigValue]);

  const removePlan = async (plan: RecentPlan) => {
    if (plan.place !== "GitHub") {
      const question =
        plan.place === "browser"
          ? `Delete ${plan.name}? It's kept only in this browser, so it and its history can't be got back.`
          : `Take ${plan.name} off this list? Its file stays where it is, but any changes not yet saved to it will be lost.`;
      if (!window.confirm(question)) return;
      setBusy(`Removing ${plan.name}…`);
      try {
        if (!(await deleteDevicePlan(plan))) {
          window.alert(`${plan.name} is open in another tab or window. Close it there first.`);
          return;
        }
      } catch (error) {
        console.error("Failed to delete the plan", error);
        window.alert(`Could not remove ${plan.name}: ${errorText(error)}`);
        return;
      } finally {
        setBusy(undefined);
      }
    }
    forgetPlan(plan);
    setPlans(loadPlans());
  };

  const chooser: PlanChooserProps = {
    plans,
    current: address,
    onNew: () => setDialog({ kind: "place", keeping: false }),
    onFile: () => void openFile(),
    onGitHub: githubConfigValue ? () => setDialog({ kind: "repository", purpose: "open" }) : undefined,
    onOpen: (plan) => {
      setDialog(undefined);
      if (planAddress(plan) !== address) void openPlan(plan);
    },
    onSample: (sample) => void openSample(sample),
    onRename: (plan) => {
      const name = window.prompt("Rename the plan", plan.name)?.trim();
      if (!name) return;
      renamePlan(plan, name);
      setPlans(loadPlans());
      if (planAddress(plan) === address) setPlanRef({ place: "browser", id: plan.id, name });
    },
    onRemove: (plan) => void removePlan(plan),
  };
  const shownName = planRef && (planRef.place === "GitHub" ? planRef.repository.fullName : planRef.name);
  // A plan this version can't read in full would lose data by being written somewhere else
  const canKeepElsewhere =
    (planRef?.place !== "browser" || !!githubConfigValue || canSaveToFiles()) &&
    syncStatus?.state !== "outdated" &&
    !!planRef;

  return (
    <>
      {planOpen ? (
        <Workspace
          key={planDocument.opened}
          planDocument={planDocument}
          version={version}
          onNew={() => {
            if (confirmDiscard()) setDialog({ kind: "place", keeping: false });
          }}
          onOpen={() => {
            if (!confirmDiscard()) return;
            setPlans(loadPlans());
            setDialog({ kind: "open" });
          }}
          onKeepElsewhere={canKeepElsewhere ? () => setDialog({ kind: "place", keeping: true }) : undefined}
          onDownload={() => setDialog({ kind: "download" })}
          name={planRef ? planName(planRef) : "Plan"}
          copied={plans.find((plan) => planAddress(plan) === address)?.copied}
          sync={
            syncStatus && shownName
              ? { ...syncStatus, plan: shownName }
              : elsewhere && planRef && shownName
                ? { place: placeNameOf(planRef), plan: shownName, state: "elsewhere", message: ELSEWHERE_MESSAGE }
                : undefined
          }
          onTakeOver={elsewhere && planRef ? () => void openPlan(planRef, { takeOver: true }) : undefined}
          onSignIn={
            planRef?.place === "file"
              ? () => void allowFile(planRef.id)
              : githubConfigValue
                ? () => void signInAgain(githubConfigValue)
                : undefined
          }
          initialLocation={restore}
          onLocationChange={changeLocation}
          onUndo={undo}
          onRedo={redo}
          onUseRemoteVersion={() => void switchToRemoteVersion()}
        />
      ) : (
        !busy &&
        !reopening && (
          <main className="start-screen">
            <section className="start-panel" aria-labelledby="start-title">
              <h1 id="start-title">MyHome</h1>
              <PlanChooser {...chooser} />
            </section>
          </main>
        )
      )}
      {dialog?.kind === "open" && <OpenPlanDialog {...chooser} onClose={() => setDialog(undefined)} />}
      {dialog?.kind === "place" && (
        <PlanPlaceDialog
          keeping={dialog.keeping && planRef ? { name: planName(planRef), place: planRef.place } : undefined}
          gitHub={!!githubConfigValue}
          onBrowser={(name) => void startDevicePlan(newBrowserPlan(name), dialog.keeping ? "keep" : "new")}
          onFile={(name) => void startFilePlan(name, dialog.keeping)}
          onGitHub={() => setDialog({ kind: "repository", purpose: dialog.keeping ? "keep" : "new" })}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog?.kind === "download" && (
        <DownloadCopyDialog
          hasHistory={!!sync && syncStatus?.state !== "error"}
          namesUser={planRef?.place === "GitHub"}
          onDownload={(withHistory) => void downloadCopy(withHistory)}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog?.kind === "repository" && (
        <GitHubDialog
          config={githubConfigValue}
          purpose={dialog.purpose}
          current={planRef?.place === "GitHub" ? planRef.repository.fullName : undefined}
          keepAddress={dialog.purpose === "keep" || (dialog.purpose === "open" && !planOpen)}
          onChoose={(repository) => void openRepository(repository, { purpose: dialog.purpose })}
          onClose={() => setDialog(undefined)}
        />
      )}
      {busy && (
        <div className="busy-notice" role="status">
          {busy}
        </div>
      )}
    </>
  );
}

export default App;
