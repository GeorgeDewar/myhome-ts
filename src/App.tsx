import { areasWithin, wallAreas, type EnclosedSpace } from "./model/geom/enclosedSpaces";
import { roofWallCorners } from "./model/geom/roofGeometry";
import type { Roof } from "./model/Roof";
import * as Tabs from "@radix-ui/react-tabs";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import "./App.css";
import { PlanContext } from "./context/PlanContext";
import { PlanView2D, type PlanTool, type PlanView2DStatus, type RoofPick } from "./graphics2d/PlanView2D";
import type { BaseMapSettings } from "./graphics2d/BaseMap";
import { automaticApiKey } from "./gui/linzApiKey";
import { planToGeographic, referenceAt, type Point } from "./graphics2d/georeference";
import { initialLightingSettings } from "./graphics3d/lighting/lightingSettings";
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
import { BaseMapControls } from "./gui/BaseMapControls";
import { trackVisualViewport } from "./gui/visualViewport";
import { usePhoneLayout } from "./gui/usePhoneLayout";
import { formatViewLocation, parseViewLocation, type PlanView2DPosition, type ViewLocation } from "./gui/viewLocation";
import { Layers, type LayerVisibility } from "./gui/Layers";
import { shownLayers } from "./gui/layerVisibility";
import { loadSettings, saveSettings } from "./gui/settingsStorage";
import { PropertyWindow } from "./gui/PropertyWindow";
import { OpeningEditor } from "./gui/OpeningEditor";
import { ColoursDialog } from "./gui/ColoursDialog";
import { AddBuildingDialog } from "./gui/AddBuildingDialog";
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
  type SelectionState,
  type SelectionTarget,
} from "./gui/selection";
import { findLevel, levelPath, retarget, retargetOwner, retargetSelection } from "./gui/targetPaths";
import type { JsonGeoreference, JsonPosition } from "./model/json/Document";
import { FolderGit2, FolderOpen } from "lucide-react";
import { downloadPlan } from "./model/json/downloadPlan";
import { Plan } from "./model/Plan";
import { PlanDocument } from "./model/PlanDocument";
import { GitHubDialog } from "./gui/GitHubDialog";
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
} from "./storage/github/auth";
import type { PlanSync, SyncStatus } from "./storage/PlanSync";
import { claimPlan, type PlanLock } from "./storage/planLock";
import type { Level } from "./model/Level";
import type { Room } from "./model/Room";
import { roomPolygon } from "./model/geom/roomPolygon";
import type { Opening } from "./model/Opening";
import type { Wall } from "./model/Wall";

// Room labels go with their rooms, and buildings and levels can't be deleted yet
const canDelete = (target: SelectionTarget) =>
  target.kind !== "roomLabel" && target.kind !== "building" && target.kind !== "level";

/** The targets with properties to edit; a level has only its defaults. */
type EditableTarget = Exclude<SelectionTarget, { kind: "level" }>;
const canEdit = (target: SelectionTarget): target is EditableTarget => target.kind !== "level";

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
      return target.item.level;
    case "roof":
      return target.item.level;
    case "opening":
      return target.item.wall?.level;
    default:
      return target.opening.wall?.level;
  }
};

/** Shown while another tab or window is syncing the plan that's open. */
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
  onOpen: () => void;
  onOpenFromGitHub: () => void;
  onDownloaded: () => void;
  sync?: SyncStatus;
  onUndo?: () => void;
  onRedo?: () => void;
  /** Replaces this device's version with GitHub's, after syncing has stopped. */
  onUseRemoteVersion?: () => void;
  /** Takes the plan over from the tab or window syncing it. */
  onTakeOver?: () => void;
  /** Signs in to GitHub again, then reopens the plan. */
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
  onOpen,
  onOpenFromGitHub,
  onDownloaded,
  sync,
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
  const [layerVisibility, setLayerVisibility] = useState<LayerVisibility>(storedSettings.layerVisibility);
  // What the views show, as layers are hidden with the layers they attach to
  const shown = useMemo(() => shownLayers(layerVisibility), [layerVisibility]);
  const [gridSpacing, setGridSpacing] = useState(storedSettings.gridSpacing);
  const [ghostLevel, setGhostLevel] = useState(storedSettings.ghostLevel);
  const [integrityChecks, setIntegrityChecks] = useState(storedSettings.integrityChecks);
  const [editingTarget, setEditingTarget] = useState<EditableTarget>();
  const [managingColours, setManagingColours] = useState(false);
  const [addingBuilding, setAddingBuilding] = useState(false);
  const [tool, setTool] = useState<PlanTool>();
  const [roofPick, setRoofPick] = useState<RoofPick>();
  const [toolMessage, setToolMessage] = useState<string>();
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
      layerVisibility,
      gridSpacing,
      ghostLevel,
      integrityChecks,
    });
  }, [baseMapSettings.key, baseMapSettings.enabled, layerVisibility, gridSpacing, ghostLevel, integrityChecks]);
  const [mapDraft, setMapDraft] = useState<JsonGeoreference>();
  const [mapPivot, setMapPivot] = useState<Point>({ x: 0, y: 0 });
  const [choosingMapPivot, setChoosingMapPivot] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ target: SelectionTarget; x: number; y: number }>();
  const [defaultsRequest, setDefaultsRequest] = useState<DefaultsRequest>();
  const defaultsDialogRef = useRef<DefaultsDialogHandle>(null);
  const openDefaults = useCallback((owner: DefaultsOwner, field?: string) => {
    setContextMenu(undefined);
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
  const [lightingSettings, setLightingSettings] = useState(initialLightingSettings);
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
    setCurrentLevel((current) => findLevel(plan, levelPath(current)) ?? plan.buildings[0]?.levels[0]);
    setContextMenu(undefined);
    setTool(undefined);
    setRoofPick(undefined);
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

  const editTarget = useCallback(
    (target: SelectionTarget) => {
      if (canEdit(target)) setEditingTarget(target);
    },
    [setEditingTarget],
  );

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
        setSelection({ targets: [{ kind: "wall", item: result.item }], activeIndex: 0 });
      } else {
        const result = editPlan.addFence(start, end);
        if (!result.ok) return failTool(result.error);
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

  const placeRoom = useCallback(
    (space: EnclosedSpace) => {
      const result = editPlan.addRoom(space.level, space.walls);
      if (!result.ok) return failTool(result.error);
      setSelection({ targets: [{ kind: "room", item: result.item }], activeIndex: 0 });
      setToolMessage(undefined);
      return true;
    },
    [editPlan, failTool, setSelection, setToolMessage],
  );

  const chooseTool = useCallback(
    (next?: PlanTool) => {
      setTool(next);
      setRoofPick(undefined);
      setToolMessage(undefined);
    },
    [setTool, setToolMessage],
  );

  const changeRoofPick = useCallback(
    (pick: RoofPick | undefined) => {
      setRoofPick(pick);
      setToolMessage(undefined);
    },
    [setToolMessage],
  );

  // The outline the areas picked with the roof tool make, if they join up
  const roofPickOutline = roofPick && wallAreas(roofPick.level).outline(new Set(roofPick.ids));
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
    const result = editPlan.addRoof(roofPick.level, roofPickOutline.walls);
    if (!result.ok) return failTool(result.error);
    setSelection({ targets: [{ kind: "roof", item: result.item }], activeIndex: 0 });
    setRoofPick(undefined);
    setToolMessage(undefined);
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
    setRoofPick({ level: room.level, ids: areasWithin(wallAreas(room.level).areas, roomPolygon(room)), room });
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

  const deleteTarget = useCallback(
    (target: SelectionTarget) => {
      if (!canDelete(target)) return;
      const result =
        target.kind === "wall"
          ? editPlan.deleteWall(target.item)
          : target.kind === "fence"
            ? editPlan.deleteFence(target.item)
            : target.kind === "room"
              ? editPlan.deleteRoom(target.item)
              : target.kind === "roof"
                ? editPlan.deleteRoof(target.item)
                : target.kind === "opening"
                  ? editPlan.deleteOpening(target.item)
                  : editPlan.deleteOpeningItem(target.item);
      setContextMenu(undefined);
      if (!result.ok) {
        window.alert(result.error);
        return;
      }
      setSelection({ targets: [], activeIndex: -1 });
      setEditingTarget((current) => (current && editPlan.contains(current.item) ? current : undefined));
    },
    [editPlan, setContextMenu, setSelection, setEditingTarget],
  );

  const handleDownload = async () => {
    try {
      await downloadPlan(plan);
      onDownloaded();
    } catch (error) {
      console.error("Failed to download the plan", error);
      window.alert("Could not download the plan. Please try again.");
    }
  };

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
      if (tool && event.key === "Escape") {
        event.preventDefault();
        chooseTool();
        return;
      }
      if (
        (tool === "roof" || tool === "outline") &&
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
          ".property-window, .opening-editor, .colours-dialog, .add-building-dialog, .object-context-menu, [contenteditable='true']",
        )
      )
        return;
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
        setEditingTarget(activeTarget);
      }
      if (
        event.key === "Delete" &&
        !event.repeat &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        activeTarget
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
    deleteTarget,
    onUndo,
    onRedo,
    tool,
    mapDraft,
    selection.activeIndex,
    selection.targets.length,
    selection.rooms?.length,
    selection.openings?.length,
  ]);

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
  const levelInLocation = levelPath(currentLevel);
  useEffect(() => {
    onLocationChange?.({
      view: viewKind,
      level: levelInLocation,
      camera: { x: camera.x, y: camera.y, z: camera.z, yaw: camera.yaw, pitch: camera.pitch },
      plan2D: plan2DPosition,
    });
    // The level path is a new object each time; its parts say whether it changed
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [
    onLocationChange,
    viewKind,
    levelInLocation?.building,
    levelInLocation?.level,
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
  const finish = phone ? "" : " · Esc to finish";
  const toolHint =
    tool === "opening"
      ? `Add opening — ${click} the wall where its centre should go${finish}`
      : tool === "room"
        ? `Add room — ${click} a shaded space enclosed by walls${finish}`
        : tool === "roof" || tool === "outline"
          ? !roofPick
            ? `Add roof — ${click} inside walls to pick their outline${finish}`
            : roofPickOutline
              ? `${roofPick.room ? `Change ${roofPick.room.name}` : roofPick.roof ? `Change ${roofPick.roof.name}` : "Add roof"} — ${click} areas to leave out or put back${finish}`
              : roofPick.ids.length === 0
                ? `${click[0].toUpperCase()}${click.slice(1)} an area to pick it`
                : "The areas picked must join up, without holes"
          : tool
            ? `Add ${tool} — ${click} the start point, then the end point${finish}`
            : phone && mapDraft && activeView.kind === "2d"
              ? choosingMapPivot
                ? "Tap the point to rotate the map about"
                : "Drag the map to align it — open the panels to apply"
              : undefined;

  const menuTarget = contextMenu?.target;
  const editableMenuTarget = menuTarget && canEdit(menuTarget) ? menuTarget : undefined;
  const menuOwner: DefaultsOwner | undefined =
    menuTarget?.kind === "level" || menuTarget?.kind === "building" || menuTarget?.kind === "room"
      ? menuTarget.item
      : menuTarget?.kind === "roomLabel"
        ? menuTarget.item
        : undefined;

  return (
    <PlanContext value={plan}>
      <main className={`app-shell${phone ? " is-phone" : ""}`}>
        <MenuBar
          onOpen={onOpen}
          onOpenFromGitHub={onOpenFromGitHub}
          onDownload={handleDownload}
          undoLabel={sync?.undo}
          onUndo={sync?.undo ? onUndo : undefined}
          redoLabel={sync?.redo}
          onRedo={sync?.redo ? onRedo : undefined}
          onEditSelected={activeTarget && canEdit(activeTarget) ? () => setEditingTarget(activeTarget) : undefined}
          onDeleteSelected={activeTarget && canDelete(activeTarget) ? () => deleteTarget(activeTarget) : undefined}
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
          onPlanDefaults={() => openDefaults(plan)}
          tool={tool}
          disabledTools={{
            wall: toolsUnavailable || !currentLevel,
            fence: toolsUnavailable,
            opening: toolsUnavailable || !currentLevel,
            room: toolsUnavailable,
            roof: toolsUnavailable,
          }}
          onToolChange={chooseTool}
          layout={panelLayout}
          onLayoutChange={setPanelLayout}
          lockedPanels={lockedPanels}
          buildings={plan.buildings}
          activeLevel={currentLevel}
          onLevelSelect={selectLevel}
          onAddBuilding={() => setAddingBuilding(true)}
          gridSpacing={gridSpacing}
          onGridSpacingChange={setGridSpacing}
          integrityChecks={integrityChecks}
          onIntegrityChecksChange={setIntegrityChecks}
          onResetView={resetView}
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
                onDownload={() => void handleDownload()}
                onUseRemoteVersion={onUseRemoteVersion}
                onTakeOver={onTakeOver}
                onSignIn={onSignIn}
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
              panels={{
                layers: (
                  <Layers
                    visibility={layerVisibility}
                    onChange={setLayerVisibility}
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
                coveredFrom={sheetTop}
                level={activeLevel}
                layerVisibility={shown}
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
                onDrawLine={drawLine}
                onPlaceOpening={placeOpening}
                onPlaceRoom={placeRoom}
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
              {toolHint && (
                <div className={`tool-hint${roofPick ? " has-actions" : ""}`} role="status">
                  {toolMessage ?? toolHint}
                  {roofPick && (
                    <button type="button" disabled={!roofPickOutline} onClick={confirmRoofPick}>
                      {roofPick.roof || roofPick.room ? "Change outline" : "Add roof"}
                    </button>
                  )}
                  {phone && tool && (
                    <button type="button" onClick={() => chooseTool()}>
                      Done
                    </button>
                  )}
                </div>
              )}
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
                lightingSettings={lightingSettings}
                onLightingSettingsChange={setLightingSettings}
                version={planVersion}
                showWallLinings={shown.wallLinings}
                showWallCladding={shown.wallCladding}
                showCeilings={shown.ceilings}
                showFloorStructures={shown.floorStructures}
                showDecking={shown.decking}
                showSkirting={shown.skirting}
                showCornices={shown.cornices}
                showRoofs={shown.roofs}
                checkJoists={integrityChecks.unsupportedJoists}
              />
            </Tabs.Content>
          </Tabs.Root>
        </section>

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
                  setEditingTarget(editableMenuTarget);
                  setContextMenu(undefined);
                }}
              >
                Edit
              </button>
            )}
            {menuTarget && canDelete(menuTarget) && (
              <button type="button" role="menuitem" onClick={() => deleteTarget(menuTarget)}>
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
          editingTarget && (
            <PropertyWindow
              key={`properties-${replacements}`}
              target={editingTarget}
              plan={plan}
              editPlan={editPlan}
              onClose={() => setEditingTarget(undefined)}
              onSheetTop={setSheetTop}
              onOpenDefaults={openDefaults}
              onChangeRoofOutline={changeRoofOutline}
              onChangeRoomOutline={changeRoomOutline}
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
    </PlanContext>
  );
}

const LAST_REPOSITORY_KEY = "myhome.github.repository";
function lastRepository(): GitHubRepository | undefined {
  try {
    return JSON.parse(localStorage.getItem(LAST_REPOSITORY_KEY) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

function rememberRepository(repository: GitHubRepository | undefined) {
  try {
    if (repository) localStorage.setItem(LAST_REPOSITORY_KEY, JSON.stringify(repository));
    else localStorage.removeItem(LAST_REPOSITORY_KEY);
  } catch {
    // The repository just isn't reopened next time
  }
}

function App() {
  // Nothing is shown until a plan is opened; the document starts with an empty plan meanwhile
  const [planDocument] = useState(() => new PlanDocument(new Plan()));
  const [planOpen, setPlanOpen] = useState(false);
  // Reopening the last repository on starting, for which nothing is shown until it opens
  const [reopening, setReopening] = useState(
    () => !!githubConfig() && (!!lastRepository() || !!parseViewLocation(window.location.hash).plan) && isSignedIn(),
  );
  const version = useSyncExternalStore(planDocument.subscribe, planDocument.getVersion);
  // The version last downloaded or opened, to warn before discarding changes
  const [savedVersion, setSavedVersion] = useState(version);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [githubConfigValue] = useState(() => githubConfig());
  const [choosingRepository, setChoosingRepository] = useState(false);
  const [sync, setSync] = useState<PlanSync>();
  const [syncStatus, setSyncStatus] = useState<SyncStatus>();
  const [busy, setBusy] = useState<string>();
  useEffect(() => sync?.subscribe(setSyncStatus), [sync]);
  // This tab's claim on the GitHub plan open, so that only one tab or window syncs it
  const lockRef = useRef<PlanLock>(undefined);
  // For when another tab takes the plan over
  const syncRef = useRef(sync);
  useEffect(() => {
    syncRef.current = sync;
  }, [sync]);
  /** The GitHub plan open here while another tab or window syncs it. */
  const [elsewhere, setElsewhere] = useState<GitHubRepository>();
  /** The repository the plan is open from, named in the address; undefined for a plan opened from a file. */
  const [repositoryName, setRepositoryName] = useState<string>();
  /** Where the views of the plan opened on starting go, as the address kept them. */
  const [restore, setRestore] = useState<ViewLocation>();

  // The address keeps the plan and where its views are, rewritten in place a few times a second at most
  const workspaceLocationRef = useRef<ViewLocation>({});
  const repositoryNameRef = useRef(repositoryName);
  const writeTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const writeAddress = useCallback(() => {
    clearTimeout(writeTimerRef.current);
    writeTimerRef.current = undefined;
    const plan = repositoryNameRef.current;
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
    repositoryNameRef.current = repositoryName;
    if (planOpen) scheduleAddress();
  }, [planOpen, repositoryName, scheduleAddress]);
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

  // Changes are only at risk when the plan isn't being saved to GitHub
  const confirmDiscard = () =>
    !planOpen ||
    !!sync ||
    version === savedVersion ||
    window.confirm("Open another plan? Changes to this plan since it was opened or last downloaded will be lost.");

  /** Stops syncing, and gives up the claim on the plan unless it is `keep`. */
  const stopSync = (keep?: PlanLock) => {
    sync?.stop();
    setSync(undefined);
    setSyncStatus(undefined);
    setElsewhere(undefined);
    if (lockRef.current !== keep) lockRef.current?.release();
    lockRef.current = keep;
  };

  /** Leaves to sign in to GitHub, having saved any changes on this device, and reopens the plan on returning. */
  const signInAgain = async (config: GitHubConfig) => {
    await sync?.stop();
    await startSignIn(config, { resume: true, keepAddress: true });
  };

  const chooseFile = () => {
    if (confirmDiscard()) fileInputRef.current?.click();
  };

  const undo = useCallback(() => void sync?.undo(), [sync]);
  const redo = useCallback(() => void sync?.redo(), [sync]);

  const switchToRemoteVersion = async () => {
    if (!sync) return;
    const repository = sync.repository;
    const place = repository.place;
    if (
      !window.confirm(
        `Replace this device's version of the plan with ${place}'s? Changes made on this device that aren't on ${place} will be lost. Download this device's version first to keep a copy.`,
      )
    )
      return;
    setBusy(`Getting ${repository.fullName} from ${place}…`);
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

  const openFile = async (file: File) => {
    let plan: Plan;
    try {
      plan = Plan.fromJson(JSON.parse(await file.text()));
    } catch (error) {
      console.error("Failed to open the plan", error);
      window.alert(`Could not open ${file.name}: it isn't a JSON file.`);
      return;
    }
    stopSync();
    rememberRepository(undefined);
    setRestore(undefined);
    setRepositoryName(undefined);
    planDocument.replace(plan, "open");
    setPlanOpen(true);
    setSavedVersion(planDocument.version);
  };

  /** Opens a plan from GitHub; `takeOver` takes it from another tab or window syncing it. */
  const openRepository = async (repository: GitHubRepository, startup = false, takeOver = false) => {
    const config = githubConfigValue;
    if (!config) return;
    setChoosingRepository(false);
    // The views kept in the address are only for the plan they were kept for, opened on starting
    if (!startup) setRestore(undefined);
    if (!isSignedIn()) {
      if (!startup) setChoosingRepository(true);
      return;
    }
    // Opening from this device's copy is quick, so the notice shows only if it isn't
    const notice = setTimeout(() => setBusy(`Opening ${repository.fullName} from GitHub…`), 400);
    let claimed: PlanLock | undefined;
    let kept = false;
    const onLost = () => {
      if (lockRef.current !== claimed) return;
      lockRef.current = undefined;
      syncRef.current?.abandon();
      setSync(undefined);
      setSyncStatus(undefined);
      setElsewhere(repository);
    };
    try {
      // Loaded only when used, as git is large
      const [{ currentUser, commitAuthor, fileText }, { GitHubRemote }, { PlanRepository, PLAN_FILE }, { PlanSync }] =
        await Promise.all([
          import("./storage/github/api"),
          import("./storage/github/GitHubRemote"),
          import("./storage/PlanRepository"),
          import("./storage/PlanSync"),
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
        current?.name === repository.fullName
          ? current
          : await claimPlan(repository.fullName, { steal: takeOver, onLost });
      if (!claimed) {
        const token = await accessToken(config);
        if (!token) throw new Error("Sign in to GitHub again.");
        const text = await fileText(token, repository.fullName, PLAN_FILE, repository.defaultBranch);
        if (text === undefined) throw new Error("it's open in another tab or window, and has no plan.json yet.");
        const plan = Plan.fromJson(JSON.parse(text));
        stopSync();
        planDocument.replace(plan, "open");
        setElsewhere(repository);
        rememberRepository(repository);
        setRepositoryName(repository.fullName);
        setPlanOpen(true);
        setSavedVersion(planDocument.version);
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
      // GitHub is checked once the plan shows, and its changes brought in then
      const text = (await planRepository.hasCopy()) ? await planRepository.openCopy() : await planRepository.open();
      if (text === undefined) {
        if (
          !window.confirm(
            planOpen
              ? `${repository.fullName} has no plan.json yet. Save the plan that's open now there, and keep saving it there?`
              : `${repository.fullName} has no plan.json yet. Start a new plan there?`,
          )
        )
          return;
        stopSync(claimed);
        kept = true;
        const started = new PlanSync(planDocument, planRepository);
        setSync(started);
        setSyncStatus(started.status);
        await started.start("Add plan");
      } else {
        const plan = Plan.fromJson(JSON.parse(text));
        stopSync(claimed);
        kept = true;
        // Taken over, the same plan keeps its views
        planDocument.replace(plan, takeOver ? "history" : "open");
        const started = new PlanSync(planDocument, planRepository);
        setSync(started);
        setSyncStatus(started.status);
        // Read the undo history, commit anything saved here earlier but not committed, check GitHub and push
        void started.start();
      }
      rememberRepository(repository);
      setRepositoryName(repository.fullName);
      setPlanOpen(true);
      setSavedVersion(planDocument.version);
    } catch (error) {
      console.error("Failed to open the plan from GitHub", error);
      window.alert(`Could not open ${repository.fullName}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      clearTimeout(notice);
      setBusy(undefined);
      if (claimed && !kept && lockRef.current !== claimed) claimed.release();
    }
  };

  // Back from GitHub's sign-in page, list the repositories, unless the address names a plan; otherwise open the
  // plan the address names, or reopen the last one
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current || !githubConfigValue) return;
    startedRef.current = true;
    void (async () => {
      // Signing in brings back the address, so it is read afterwards
      let kept: ViewLocation;
      try {
        const signedIn = await completeSignIn(githubConfigValue);
        kept = parseViewLocation(window.location.hash);
        if (signedIn && !signedIn.resume && !kept.plan) {
          setChoosingRepository(true);
          return;
        }
      } catch (error) {
        window.alert(error instanceof Error ? error.message : String(error));
        return;
      }
      if (!isSignedIn()) return;
      let repository = lastRepository();
      if (kept.plan && kept.plan !== repository?.fullName) {
        try {
          const token = await accessToken(githubConfigValue);
          if (!token) return;
          const { repositoryNamed } = await import("./storage/github/api");
          repository = await repositoryNamed(token, kept.plan);
        } catch (error) {
          console.error("Failed to find the plan named in the address", error);
          window.alert(`Could not open ${kept.plan}: ${error instanceof Error ? error.message : String(error)}`);
          return;
        }
      }
      if (!repository) return;
      if (kept.plan === repository.fullName) setRestore(kept);
      await openRepository(repository, true);
    })().finally(() => setReopening(false));
    // Once, on starting: openRepository only reads state that is current then
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [githubConfigValue]);

  return (
    <>
      {planOpen ? (
        <Workspace
          key={planDocument.opened}
          planDocument={planDocument}
          version={version}
          onOpen={chooseFile}
          onOpenFromGitHub={() => {
            if (sync || confirmDiscard()) setChoosingRepository(true);
          }}
          onDownloaded={() => setSavedVersion(planDocument.version)}
          sync={
            syncStatus ??
            (elsewhere && { place: "GitHub", plan: elsewhere.fullName, state: "elsewhere", message: ELSEWHERE_MESSAGE })
          }
          onTakeOver={elsewhere ? () => void openRepository(elsewhere, false, true) : undefined}
          onSignIn={githubConfigValue ? () => void signInAgain(githubConfigValue) : undefined}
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
              <p>Open a plan to start.</p>
              <div className="start-actions">
                <button type="button" onClick={chooseFile}>
                  <FolderOpen size={16} aria-hidden="true" />
                  Open file…
                </button>
                {githubConfigValue && (
                  <button type="button" onClick={() => setChoosingRepository(true)}>
                    <FolderGit2 size={16} aria-hidden="true" />
                    Open from GitHub…
                  </button>
                )}
              </div>
            </section>
          </main>
        )
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label="Plan file to open"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void openFile(file);
        }}
      />
      {choosingRepository && (
        <GitHubDialog
          config={githubConfigValue}
          current={sync?.repository.fullName}
          keepAddress={!planOpen}
          onChoose={(repository) => void openRepository(repository)}
          onClose={() => setChoosingRepository(false)}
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
