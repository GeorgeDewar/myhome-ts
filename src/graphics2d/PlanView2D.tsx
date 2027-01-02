import { startCorners, type StartCorner } from "../model/geom/measurements";
import type { MeasurementProgress } from "../model/geom/measurementProgress";
import { roofFraming } from "../model/geom/roofFraming";
import { roofGeometry } from "../model/geom/roofGeometry";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { PlanContext } from "../context/PlanContext";
import { wallCladdingPieces, type WallCladdingPiece } from "../model/geom/wallCladding";
import { cutPieceOpenings, wallLiningPieces, type WallLiningPiece } from "../model/geom/wallLinings";
import { carpetEdgings, edgingOutline } from "../model/geom/carpetEdging";
import { floorCoveringPieces } from "../model/geom/floorCoverings";
import { floorCoveringAppearance } from "../model/materials";
import { floorStructurePieces } from "../model/geom/floorStructures";
import { floatingJoists } from "../model/geom/joistSupport";
import { joistEnds } from "../model/geom/joistBearing";
import { areasWithoutRooms, wallAreas, type WallArea } from "../model/geom/enclosedSpaces";
import type { Level } from "../model/Level";
import { isHeightSpan, Measurement, type AnySpan } from "../model/Measurement";
import { drawnEnds } from "../model/geom/openingMeasurements";
import type { Roof } from "../model/Roof";
import type { GhostLevel, ViewVisibility } from "../gui/layerVisibility";
import { pointInPolygon } from "../model/geom/roomPolygon";
import {
  isSelectionTarget,
  selectedTargets,
  tapSelection,
  type SelectionState,
  type SelectionTarget,
} from "../gui/selection";
import type { JsonPosition } from "../model/json/Document";
import type { EditResult, PlanEditor } from "../model/PlanEditor";
import type { Room } from "../model/Room";
import type { Opening } from "../model/Opening";
import { Wall } from "../model/Wall";
import { Fence } from "../model/Fence";
import { lineAngles } from "../model/geom/lineAngles";
import { drawAngles } from "./angleMarks";
import { Point2D } from "../model/geom/Point2D";
import {
  doubleClickSelection,
  drawFences,
  drawCarpetEdgings,
  drawFloorCoverings,
  drawFloatingJoists,
  drawJoistEnds,
  drawJoists,
  drawTrusses,
  drawRoofPick,
  drawRoofs,
  drawGrid,
  type GridSpacing,
  drawOpenings,
  drawSelection,
  drawWallCladding,
  drawWallLinings,
  drawWalls,
  drawOpeningPreview,
  isVisibleTarget,
  mapRotationHandle,
  rotateMapFromDrag,
  selectionAtPoint,
  targetsAtPoint,
  targetPoints,
  visibleRoofEdges,
  visibleWalls,
  wallPositionAtPoint,
  type WallPosition,
} from "./planView2DHelpers";
import { toPoint } from "./renderPolygons";
import {
  drawRoomLabel,
  labelDragUpdate,
  labelNudge,
  labelHit,
  labelLayout,
  oppositeLabelCorner,
  type LabelLayout,
} from "./roomLabel";
import type { JsonRoomLabel } from "../model/json/Document";
import type { JsonGeoreference } from "../model/json/Document";
import { BaseMap, type BaseMapSettings } from "./BaseMap";
import { Compass } from "./Compass";
import { drawCamera, type PlanCamera } from "./cameraIcon";
import { DEFAULT_HORIZONTAL_FOV, yawForPlanDirection } from "../graphics3d/camera";
import { PressTracker, TOUCH_SLOP, TouchTracker, type TouchChange } from "../gui/touchGestures";
import { planToGeographic, referenceAt } from "./georeference";
import { applyLineChanges, type LineItem } from "../model/geom/lineMove";
import { applyOpeningMove } from "../model/geom/openingMove";
import { applyLevelsMove } from "../model/geom/levelsMove";
import type { PlanView2DPosition } from "../gui/viewLocation";
import {
  drawGroupOutline,
  drawLineHandles,
  drawLineStart,
  drawnLineEnd,
  drawnLineReadout,
  drawnLineStart,
  drawReadout,
  drawRejectedLines,
  drawSnapGuides,
  lineDragMove,
  lineHandleAt,
  isOnLines,
  meetsLine,
  lineNudgeMove,
  lineSnapTargets,
  nearestOnLines,
  snapTargets,
  TOUCH_HIT_RADIUS,
  translationDragMove,
  type TranslationDragResult,
  type LineDragResult,
  type LineHandle,
  type SnapTargets,
} from "./lineHandles";
import {
  drawOpeningHandles,
  openingDragMove,
  openingHandleAt,
  openingNudgeMove,
  openingSnapTargets,
  type OpeningDragResult,
  type OpeningHandle,
  type OpeningSnapTargets,
} from "./openingHandles";
import type { FixedLight } from "../model/Light";
import type { LightUpdate } from "../model/PlanEditor";
import {
  applyLightMove,
  drawLightSelection,
  drawLights,
  lightAtPoint,
  lightDragUpdate,
  lightNudge,
  lightPlacementAt,
  lightPoint,
  lightsOn,
  placedLight,
  type LightPlacement,
} from "./lightSymbols";
import {
  applyMeasurementMove,
  drawMeasurementHandle,
  drawMeasurements,
  drawMeasurePreview,
  cornerAtPoint,
  drawMeasuredWalls,
  drawOpeningHover,
  drawMeasureStart,
  drawStartCorner,
  drawSuggestedSpan,
  isOnMeasurementHandle,
  measurementAtPoint,
  measurementDrag,
  measurePickAlong,
  measurePickAt,
  type MeasurePick,
  type MeasurePreview,
  type MeasureStart,
} from "./measurementLines";
import "./PlanView2D.css";

type Point = { x: number; y: number };
type Viewport = { offsetX: number; offsetY: number; scale: number };

/**
 * The areas picked with the room or roof tool, by `WallArea.id`, on a level; with `roof`, to change that roof's outline, and
 * with `room`, with the outline tool, to change that room's.
 */
export type RoofPick = { level: Level; ids: readonly string[]; roof?: Roof; room?: Room };

/** The tools; `outline` picks areas for a room's outline, from its properties window, and isn't in the Add menu. */
export type PlanTool = "wall" | "fence" | "opening" | "room" | "roof" | "light" | "measure" | "outline";
/** `position` is where the view is looking, once it has been fitted to the plan or placed. */
export type PlanView2DStatus = { cursor: Point; offset: Point; scale: number; position?: PlanView2DPosition };
export type MapAlignment = {
  reference: JsonGeoreference;
  pivot: Point;
  choosingPivot: boolean;
  onReferenceChange: (reference: JsonGeoreference) => void;
  onPivotChange: (pivot: Point) => void;
};

// How far, in pixels, a held finger moves before it aims the camera being placed. It is well beyond the drag slop, so
// that a finger drifting as it lifts doesn't place the camera and switch views.
const CAMERA_TOUCH_SLOP = 30;

const arrowKeys: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

// Placing the camera switches views, so a context menu event that follows the button release (as on Windows) would
// reach whatever is now under the pointer. Swallow it, unless another press comes first.
const suppressNextContextMenu = () => {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    stop();
  };
  const stop = () => {
    window.removeEventListener("contextmenu", swallow, true);
    window.removeEventListener("pointerdown", stop, true);
  };
  window.addEventListener("contextmenu", swallow, true);
  window.addEventListener("pointerdown", stop, true);
};

export const PlanView2D = ({
  level,
  layerVisibility,
  gridSpacing = "auto",
  ghostLevel,
  checkJoists = false,
  onStatusChange,
  selection,
  onSelectionChange,
  onToggleRoom,
  onToggleOpening,
  onEdit,
  onContextMenu,
  tool,
  drawingLevel,
  snapLines = true,
  lineStart,
  onLineStartChange,
  onDrawLine,
  onPlaceOpening,
  onPlaceLight = () => false,
  measureStart,
  measurePreview,
  measurePans = false,
  onMeasurePick = () => {},
  measureProgress,
  measureNext,
  onChooseStartCorner,
  roofPick,
  onRoofPickChange = () => {},
  editPlan,
  version,
  baseMap,
  alignment,
  camera,
  onPlaceCamera,
  coveredFrom,
  initialPosition,
  fitRequest = 0,
}: {
  level: number;
  layerVisibility: ViewVisibility<"2d">;
  gridSpacing?: GridSpacing;
  /** The level above or below whose walls are drawn faded under this level's, to line things up with. */
  ghostLevel?: GhostLevel;
  /** Whether joists with a floating end are shown: the Unsupported joists plan integrity check. */
  checkJoists?: boolean;
  onStatusChange: (status: PlanView2DStatus) => void;
  selection: SelectionState;
  onSelectionChange: (selection: SelectionState) => void;
  onToggleRoom: (room: Room) => void;
  onToggleOpening: (opening: Opening) => void;
  onEdit: (target: SelectionTarget) => void;
  onContextMenu: (target: SelectionTarget, x: number, y: number) => boolean;
  tool?: PlanTool;
  /** The level a wall drawn with the wall tool goes on, whose defaults its ghost is drawn with while drawing it. */
  drawingLevel?: Level;
  /** Whether a wall or fence being drawn snaps, as it does unless Ctrl is held; turned off on a phone, where it can't be. */
  snapLines?: boolean;
  /** Where the wall or fence being drawn starts, once that is chosen. */
  lineStart?: JsonPosition;
  onLineStartChange?: (start: JsonPosition | undefined) => void;
  onDrawLine: (tool: "wall" | "fence", start: JsonPosition, end: JsonPosition) => boolean;
  onPlaceOpening: (wall: Wall, distanceAlongWall: number) => boolean;
  /** Called with the space clicked with the room tool. */
  /** Called with where the light tool would put a light, when clicked. */
  onPlaceLight?: (placement: LightPlacement) => boolean;
  /** The first of the two faces picked with the Measure tool. */
  measureStart?: MeasureStart;
  /** The measurement being entered, and the walls that would move to fit it. */
  measurePreview?: MeasurePreview;
  /** Whether dragging with the Measure tool moves around the plan, as it does with no tool, rather than measuring. */
  measurePans?: boolean;
  /** Called with what is clicked with the Measure tool. */
  onMeasurePick?: (pick: MeasurePick) => void;
  /** With the Measure tool, which walls of the current level are confirmed. */
  measureProgress?: MeasurementProgress;
  /** What to measure next, which is pointed out. */
  measureNext?: { key: string; span: AnySpan };
  /** While choosing the corner that measuring starts from, called with the one clicked. */
  onChooseStartCorner?: (corner: StartCorner) => void;
  /** With the roof tool, the areas picked for a roof, or to change an existing roof's outline to. */
  roofPick?: RoofPick;
  onRoofPickChange?: (pick: RoofPick | undefined) => void;
  editPlan: PlanEditor;
  version: number;
  baseMap?: { settings: BaseMapSettings; reference: JsonGeoreference; status: PlanView2DStatus };
  alignment?: MapAlignment;
  /** The 3D camera, drawn when the camera layer is visible. */
  camera?: PlanCamera;
  /** Called when the camera is placed by dragging with the right mouse button, with a unit direction. */
  onPlaceCamera: (position: Point, direction: Point) => void;
  /** Where the view is covered from, as a height in the window, such as by a sheet over the bottom of it. */
  coveredFrom?: number;
  /** Where the view starts looking, instead of fitting the plan into it. */
  initialPosition?: PlanView2DPosition;
  /** Fits the plan into the view again whenever this changes. */
  fitRequest?: number;
}) => {
  const plan = useContext(PlanContext);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<Viewport>({ offsetX: 0, offsetY: 0, scale: 20 });
  const hasFittedRef = useRef(false);
  // Read only when the view first fits, as later positions come from the view itself
  const initialPositionRef = useRef(initialPosition);
  const fitRef = useRef<() => void>(() => undefined);
  const wallStartRef = useRef<JsonPosition>(undefined);
  const selectedLabelRef = useRef<Room>(undefined);
  const doubleClickStartRef = useRef<SelectionState>(undefined);
  // The handle last dragged on the selected wall or fence, which the arrow keys then nudge
  const lastLineHandleRef = useRef<{ item: LineItem; handle: LineHandle }>(undefined);
  // The same for the selected opening
  const lastOpeningHandleRef = useRef<{ opening: Opening; handle: OpeningHandle }>(undefined);
  const alignmentRef = useRef(alignment);
  const cameraRef = useRef(camera);
  // Kept in refs as they change with each key typed in the measurement's panel
  const measureStartRef = useRef(measureStart);
  const measurePreviewRef = useRef(measurePreview);
  // Kept in a ref so that a new callback doesn't interrupt a drag in progress
  const onPlaceCameraRef = useRef(onPlaceCamera);
  const renderRef = useRef<() => void>(() => undefined);
  // Kept in refs because selecting, such as with the first tap of a double tap, sets the event handlers up again
  const touchesRef = useRef<TouchTracker>(null);
  const pressRef = useRef<PressTracker>(null);
  // Whether fingers are panning and zooming, from when a second finger touches until all are lifted
  const pinchingRef = useRef(false);
  useLayoutEffect(() => {
    alignmentRef.current = alignment;
    cameraRef.current = camera;
    onPlaceCameraRef.current = onPlaceCamera;
    measureStartRef.current = measureStart;
    measurePreviewRef.current = measurePreview;
  }, [alignment, camera, onPlaceCamera, measureStart, measurePreview]);

  useEffect(() => {
    renderRef.current();
  }, [alignment, camera, measureStart, measurePreview]);

  useEffect(() => () => pressRef.current?.cancel(), []);

  // The joists of the level shown, when the Joists layer is on, and those with a floating end by room, when that check
  // is on, worked out again only when the plan changes
  const showJoists = layerVisibility.joists;
  const { joists, floating } = useMemo(
    () => {
      const levels =
        (showJoists || checkJoists) && plan
          ? plan.buildings.flatMap((building) => building.levels.filter((candidate) => candidate.number === level))
          : [];
      const laidOut = levels.map((candidate) => ({ level: candidate, pieces: floorStructurePieces(candidate) }));
      return {
        joists: showJoists
          ? laidOut.map(({ level: candidate, pieces }) => ({
              level: candidate,
              joists: pieces.flatMap((piece) =>
                (piece.joists?.polygons ?? []).map((polygon) => ({
                  polygon,
                  depth: piece.joists!.top - piece.joists!.bottom,
                })),
              ),
              ends: joistEnds(pieces),
            }))
          : [],
        floating: new Map(
          checkJoists ? laidOut.flatMap(({ level: candidate, pieces }) => [...floatingJoists(candidate, pieces)]) : [],
        ),
      };
    },
    // The version changes with every edit, as the plan's objects change in place
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [plan, level, version, checkJoists, showJoists],
  );

  // The floor coverings of the level shown and the edging of its carpets, likewise, each covering with its colour's hex value
  const showCoverings = layerVisibility.floorCoverings;
  const coverings = useMemo(
    () =>
      showCoverings && plan
        ? plan.buildings.flatMap((building) =>
            building.levels
              .filter((candidate) => candidate.number === level)
              .map((candidate) => {
                const pieces = floorCoveringPieces(candidate);
                return {
                  level: candidate,
                  pieces: pieces.map(({ polygons, covering }) => ({
                    polygons,
                    colour: `#${floorCoveringAppearance(plan, covering).hex ?? "cccccc"}`,
                  })),
                  edgings: carpetEdgings(pieces).map(edgingOutline),
                };
              }),
          )
        : [],
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [plan, level, version, showCoverings],
  );

  const drawingLine = tool === "wall" || tool === "fence";
  const [lineStartX, lineStartY] = lineStart ?? [];
  useLayoutEffect(() => {
    wallStartRef.current = lineStartX === undefined || lineStartY === undefined ? undefined : [lineStartX, lineStartY];
    renderRef.current();
  }, [lineStartX, lineStartY]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !plan) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const allWalls = plan.getWallsOnLevel(level);
    const walls = visibleWalls(allWalls, layerVisibility);
    // They follow their roofs, so they can be selected and snapped to but not moved
    const roofEdges = visibleRoofEdges(
      plan.buildings.flatMap((building) => building.levels.filter((candidate) => candidate.number === level)),
      layerVisibility,
    );
    // What can be clicked, with the walls over the edges
    const selectable = [...roofEdges, ...walls];
    const fences = layerVisibility.fences ? plan.fences : [];
    // Not hit or selected, but snapped to, and measured to
    const ghostNumber =
      ghostLevel && ghostLevel.level !== "none" ? level + (ghostLevel.level === "above" ? 1 : -1) : undefined;
    const ghostWalls =
      ghostNumber === undefined ? [] : visibleWalls(plan.getWallsOnLevel(ghostNumber), layerVisibility);
    const rooms = plan.getRoomsOnLevel(level);
    const lights =
      layerVisibility.lights || tool === "light"
        ? lightsOn(
            plan.buildings.flatMap((building) =>
              building.levels.filter((candidate) => candidate.number === level).flatMap((item) => item.ceilingLights),
            ),
            walls,
          )
        : [];
    const choosableCorners = onChooseStartCorner && drawingLevel ? startCorners(drawingLevel) : [];
    // Always shown while measuring, so that nothing is measured twice
    const measurements =
      layerVisibility.measurements || tool === "measure"
        ? [
            ...plan.buildings.flatMap((building) =>
              building.levels
                .filter((candidate) => candidate.number === level)
                .flatMap((item) => [
                  ...item.measurements,
                  // Heights can't be seen from above
                  ...item.openingMeasurements.filter((measurement) => !isHeightSpan(measurement)),
                ]),
            ),
            // Those to another level only while it shows too, as otherwise they would end at nothing
            ...plan.buildings
              .flatMap((building) => building.measurementsBetweenLevels)
              .filter(({ from, to }) => {
                const numbers = [from.wall.level!.number, to.wall.level!.number];
                return numbers.includes(level) && ghostNumber !== undefined && numbers.includes(ghostNumber);
              }),
          ]
        : [];
    // Roofs on this level or below it, as they are over it or seen from it
    // Always shown while adding roofs, so that each is seen once added
    const roofs =
      layerVisibility.roofs || tool === "roof"
        ? plan.buildings.flatMap((building) =>
            building.roofs.filter((roof) => roof.level.number <= level).flatMap((roof) => roofGeometry(roof) ?? []),
          )
        : [];
    // The trusses of the same roofs, whether or not the roofs are shown
    const trusses = layerVisibility.trusses
      ? plan.buildings.flatMap((building) =>
          building.roofs
            .filter((roof) => roof.level.number <= level)
            .flatMap((roof) => {
              const geometry = roof.framing() && roofGeometry(roof);
              const outlines = geometry && roofFraming(geometry)?.trusses.map((truss) => truss.outline);
              return outlines ? [{ roof, outlines }] : [];
            }),
        )
      : [];
    // With the roof or outline tool, every area the walls enclose on the levels shown, to pick those a roof or room
    // covers, and with the room tool, those that no room covers yet
    const picking = tool === "room" || tool === "roof" || tool === "outline";
    const roofLevels = picking
      ? plan.buildings.flatMap((building) =>
          building.levels
            .filter((candidate) => candidate.number === level)
            .map((candidate) => {
              const { areas, outline } = wallAreas(
                candidate,
                tool === "roof" ? candidate.walls : candidate.roomBoundaries,
              );
              return {
                level: candidate,
                areas: tool === "room" ? areasWithoutRooms(candidate, areas) : areas,
                outline,
              };
            }),
        )
      : [];
    const roofAreaAt = (point: Point) => {
      let found: { level: Level; area: WallArea } | undefined;
      for (const candidate of roofLevels) {
        for (const area of candidate.areas) {
          // The smallest, as an area can have a group of walls inside it
          if (pointInPolygon(point, area.polygon) && (!found || area.area < found.area.area)) {
            found = { level: candidate.level, area };
          }
        }
      }
      return found;
    };
    const pickedLevel = roofPick && roofLevels.find((candidate) => candidate.level === roofPick.level);
    const pickedIds = new Set(roofPick?.ids ?? []);
    const pickedGroups = new Set(
      pickedLevel?.areas.filter((area) => pickedIds.has(area.id)).map((area) => area.group) ?? [],
    );
    const pickedOutline = pickedLevel?.outline(pickedIds);
    const pickRoofArea = (point: Point) => {
      const hit = roofAreaAt(point);
      if (!hit) return;
      if (tool === "room") {
        // Most rooms are one area, so each is picked on its own
        const picked = roofPick?.level === hit.level ? roofPick.ids : [];
        const ids = picked.includes(hit.area.id) ? picked.filter((id) => id !== hit.area.id) : [...picked, hit.area.id];
        onRoofPickChange(ids.length === 0 ? undefined : { level: hit.level, ids });
        return;
      }
      if (roofPick && hit.level === roofPick.level && pickedGroups.has(hit.area.group)) {
        const ids = pickedIds.has(hit.area.id)
          ? roofPick.ids.filter((id) => id !== hit.area.id)
          : [...roofPick.ids, hit.area.id];
        onRoofPickChange({ ...roofPick, ids });
        return;
      }
      // The whole outline of the group of walls clicked in
      const areas = roofLevels.find((candidate) => candidate.level === hit.level)!.areas;
      onRoofPickChange({
        level: hit.level,
        ids: areas.filter((area) => area.group === hit.area.group).map((area) => area.id),
        roof: roofPick?.level === hit.level ? roofPick.roof : undefined,
        room: roofPick?.level === hit.level ? roofPick.room : undefined,
      });
    };
    // Worked out once here rather than on every frame, as panning redraws often
    const faceLayers = (outlined: { walls: Wall[]; rooms: Room[] }, cutOpenings: boolean) => {
      const isShown = (piece: { wall: Wall }) => walls.includes(piece.wall);
      return {
        linings: layerVisibility.wallLinings ? wallLiningPieces(outlined, { cutOpenings }).filter(isShown) : [],
        cladding: layerVisibility.wallCladding ? wallCladdingPieces(outlined, { cutOpenings }).filter(isShown) : [],
      };
    };
    const { linings: liningPieces, cladding: claddingPieces } = faceLayers({ walls: allWalls, rooms }, true);
    const viewport = viewportRef.current;
    const active = selection.targets[selection.activeIndex];
    selectedLabelRef.current =
      layerVisibility.roomLabels && active?.kind === "roomLabel" && rooms.includes(active.item)
        ? active.item
        : undefined;
    // The selected room label, when it is shown and can be moved
    const activeLabel = tool ? undefined : selectedLabelRef.current;
    let dragOrigin: Point | undefined;
    // Where the pointer last was while moving around with the middle button or Shift
    let panFrom: Point | undefined;
    let dragStart: Point | undefined;
    let hasPanned = false;
    let mapDragReference: JsonGeoreference | undefined;
    let mapRotationDrag: { pivot: Point; start: Point } | undefined;
    // The selected wall or fence, when it is shown and its handles can be dragged
    const activeLine =
      !tool &&
      ((active?.kind === "wall" && walls.includes(active.item)) ||
        (active?.kind === "fence" && fences.includes(active.item)))
        ? active.item
        : undefined;
    // The selected opening, when its wall is shown and its handles can be dragged
    const activeOpening =
      !tool && active?.kind === "opening" && active.item.wall && walls.includes(active.item.wall)
        ? { opening: active.item, wall: active.item.wall }
        : undefined;
    let openingDrag:
      | {
          opening: Opening;
          wall: Wall;
          handle: OpeningHandle;
          start: Point;
          startClient: Point;
          targets: OpeningSnapTargets;
          moved: boolean;
          free: boolean;
          centred: boolean;
          /** The linings and cladding of its wall, before its openings are cut out of them. */
          uncut?: ReturnType<typeof faceLayers>;
          result?: OpeningDragResult;
        }
      | undefined;
    // The selected building, or level when it is shown, whose walls on the level shown can be dragged to move it
    const activeGroup: { levels: readonly Level[]; move: (delta: JsonPosition) => EditResult } | undefined = tool
      ? undefined
      : active?.kind === "building"
        ? { levels: active.item.levels, move: (delta) => editPlan.moveBuilding(active.item, delta) }
        : active?.kind === "level" && active.item.number === level
          ? { levels: [active.item], move: (delta) => editPlan.moveLevel(active.item, delta) }
          : undefined;
    const groupWalls = walls.filter((wall) => wall.level && activeGroup?.levels.includes(wall.level));
    let groupDrag:
      | {
          group: NonNullable<typeof activeGroup>;
          start: Point;
          startClient: Point;
          targets: SnapTargets;
          moved: boolean;
          free: boolean;
          result?: TranslationDragResult;
        }
      | undefined;
    let lineDrag:
      | {
          item: LineItem;
          handle: LineHandle;
          start: Point;
          startClient: Point;
          targets: SnapTargets;
          moved: boolean;
          free: boolean;
          detach: boolean;
          result?: LineDragResult;
          preview?: ReturnType<PlanEditor["previewLineMove"]>;
        }
      | undefined;
    // The selected light, when it is shown, which can be dragged: one on a ceiling anywhere, one on a wall along it
    const activeLight = !tool && active?.kind === "light" && lights.includes(active.item) ? active.item : undefined;
    let lightDrag: { light: FixedLight; startClient: Point; moved: boolean; update?: LightUpdate } | undefined;
    // The selected measurement, when it is shown, which can be dragged along its walls. While measuring, only by its arrow,
    // as a swipe can start anywhere else.
    const activeMeasurement =
      (!tool || (tool === "measure" && !onChooseStartCorner)) &&
      active?.kind === "measurement" &&
      // One of an opening is always beside its wall
      active.item instanceof Measurement &&
      measurements.includes(active.item)
        ? active.item
        : undefined;
    const isOnActiveMeasurement = (point: Point, touch: boolean) =>
      !!activeMeasurement &&
      !measurePreviewRef.current &&
      (isOnMeasurementHandle(activeMeasurement, point, viewport.scale, touch ? TOUCH_HIT_RADIUS : undefined) ||
        (!tool && !!measurementAtPoint([activeMeasurement], point, viewport.scale, touch ? 8 : 0)));
    let measurementMove:
      | {
          measurement: Measurement;
          start: Point;
          startClient: Point;
          moved: boolean;
          free: boolean;
          result?: ReturnType<typeof measurementDrag>;
        }
      | undefined;
    let lightHover: LightPlacement | undefined;
    let labelDrag:
      | {
          room: Room;
          mode: "move" | "resize" | "rotate";
          start: Point;
          layout: LabelLayout;
          oppositeCorner?: Point;
          previousSelected?: Room;
          update?: JsonRoomLabel;
        }
      | undefined;
    // Dragging with the right mouse button places the camera; without moving, it opens the context menu. With touch,
    // holding a finger where there is no menu to open, then dragging, places it.
    let cameraDrag: { startClient: Point; start: Point; moved: boolean; touch?: boolean } | undefined;
    let suppressContextMenu = false;
    let cursor = { x: 0, y: 0 };
    // Where the mouse is with the wall or fence tool, for showing a ghost of the line being drawn, and whether Ctrl is
    // held so that it doesn't snap. A finger doesn't hover, so it has no ghost.
    let lineCursor: Point | undefined;
    let lineFree = false;
    let openingHover: WallPosition | undefined;
    let measureHover: MeasurePick | undefined;
    let roofHover: WallArea | undefined;
    const touches = (touchesRef.current ??= new TouchTracker());
    const press = (pressRef.current ??= new PressTracker());
    const isTouch = (event: MouseEvent) => "pointerType" in event && event.pointerType === "touch";
    let lastPressTouch = false;
    const hoverTolerance = () => (lastPressTouch ? 16 : 6) / viewport.scale;
    // A finger is given less room around the first wall, or in a small room there would be nowhere to tap but the walls
    const measurePick = (point: Point) => {
      if (onChooseStartCorner) return undefined;
      const start = measureStartRef.current;
      return measurePickAt(walls, point, start ? hoverTolerance() : 6 / viewport.scale, start, ghostWalls);
    };
    /** What a swipe or drag up to the given event measures, once it has moved too far to be a tap. */
    const measureSwipe = (event: MouseEvent) => {
      if (onChooseStartCorner) return;
      if (!dragStart || Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) <= dragSlop(event)) return;
      const bounds = canvas.getBoundingClientRect();
      const start = {
        x: (dragStart.x - bounds.left - viewport.offsetX) / viewport.scale,
        y: (dragStart.y - bounds.top - viewport.offsetY) / viewport.scale,
      };
      const tolerance = (isTouch(event) ? 10 : 6) / viewport.scale;
      return measurePickAlong(walls, start, worldPoint(event), { ghostWalls, tolerance });
    };
    const handleRadius = (event: MouseEvent) => (isTouch(event) ? TOUCH_HIT_RADIUS : undefined);
    // Extra pixels around a room label's handles
    const labelExtra = (event: MouseEvent) => (isTouch(event) ? 12 : 0);
    // How far the pointer moves before a press becomes a drag
    const dragSlop = (event: MouseEvent) => (isTouch(event) ? TOUCH_SLOP : 3);

    const worldPoint = (event: MouseEvent | PointerEvent) => {
      const bounds = canvas.getBoundingClientRect();
      return {
        x: (event.clientX - bounds.left - viewport.offsetX) / viewport.scale,
        y: (event.clientY - bounds.top - viewport.offsetY) / viewport.scale,
      };
    };

    const reportStatus = () => {
      onStatusChange({
        cursor,
        offset: { x: -viewport.offsetX / viewport.scale, y: -viewport.offsetY / viewport.scale },
        scale: viewport.scale,
        position: hasFittedRef.current
          ? {
              x: (canvas.clientWidth / 2 - viewport.offsetX) / viewport.scale,
              y: (canvas.clientHeight / 2 - viewport.offsetY) / viewport.scale,
              scale: viewport.scale,
            }
          : undefined,
      });
    };

    const fitToPlan = () => {
      if (hasFittedRef.current || !canvas.clientWidth || !canvas.clientHeight) return;
      const initial = initialPositionRef.current;
      if (initial) {
        viewport.scale = initial.scale;
        viewport.offsetX = canvas.clientWidth / 2 - initial.x * initial.scale;
        viewport.offsetY = canvas.clientHeight / 2 - initial.y * initial.scale;
        hasFittedRef.current = true;
        return;
      }
      const fitItems = [...allWalls.filter((wall) => !wall.virtual && !wall.attic), ...plan.fences];
      if (fitItems.length === 0) fitItems.push(...allWalls);
      const points = fitItems.flatMap((item) => item.basicPolygon2D().map(toPoint));
      if (points.length === 0) return;
      const minX = Math.min(...points.map((point) => point.x));
      const maxX = Math.max(...points.map((point) => point.x));
      const minY = Math.min(...points.map((point) => point.y));
      const maxY = Math.max(...points.map((point) => point.y));
      const padding = Math.min(80, canvas.clientWidth / 5, canvas.clientHeight / 5);
      viewport.scale = Math.max(
        0.1,
        Math.min(
          200,
          Math.max(1, canvas.clientWidth - padding * 2) / (maxX - minX),
          Math.max(1, canvas.clientHeight - padding * 2) / (maxY - minY),
        ),
      );
      viewport.offsetX = (canvas.clientWidth - (minX + maxX) * viewport.scale) / 2;
      viewport.offsetY = (canvas.clientHeight - (minY + maxY) * viewport.scale) / 2;
      hasFittedRef.current = true;
    };

    const changeLineStart = (start: JsonPosition | undefined) => {
      wallStartRef.current = start;
      onLineStartChange?.(start);
    };
    let lineTargets: SnapTargets | undefined;
    /** Where a wall or fence starts when the given point is clicked, snapping unless `free`. */
    const drawnStart = (point: Point, free: boolean) => {
      lineTargets ??= lineSnapTargets([...walls, ...(tool === "wall" ? roofEdges : []), ...fences, ...ghostWalls]);
      return drawnLineStart(point, lineTargets, viewport.scale, free || !snapLines);
    };
    /** Where the wall or fence being drawn ends, for the given point, snapping unless `free`. */
    const drawnEnd = (point: Point, free: boolean) => {
      const start = wallStartRef.current!;
      lineTargets ??= lineSnapTargets([...walls, ...(tool === "wall" ? roofEdges : []), ...fences, ...ghostWalls]);
      return drawnLineEnd(
        { x: start[0] / 1000, y: start[1] / 1000 },
        point,
        lineTargets,
        viewport.scale,
        free || !snapLines,
      );
    };

    const render = () => {
      // A valid move in progress is shown by applying it to the plan while drawing
      const preview = lineDrag?.moved ? lineDrag.preview : undefined;
      const restore = preview?.ok
        ? applyLineChanges(preview.changes)
        : groupDrag?.moved && groupDrag.result
          ? applyLevelsMove(groupDrag.group.levels, groupDrag.result.delta)
          : lightDrag?.update
            ? applyLightMove(lightDrag.light, lightDrag.update)
            : measurementMove?.result
              ? applyMeasurementMove(measurementMove.measurement, measurementMove.result.distanceAlongWall)
              : openingDrag?.moved && openingDrag.result
                ? applyOpeningMove(openingDrag.opening, openingDrag.result.move)
                : undefined;
      try {
        renderScene();
      } finally {
        restore?.();
      }
    };

    const updateLineDrag = () => {
      if (!lineDrag) return;
      lineDrag.result = lineDragMove(
        lineDrag.item,
        lineDrag.handle,
        lineDrag.start,
        cursor,
        lineDrag.targets,
        viewport.scale,
        lineDrag.free,
        lineDrag.detach,
      );
      lineDrag.preview = editPlan.previewLineMove(lineDrag.result.move, { detach: lineDrag.detach });
    };

    /** The handle being dragged, which Alt makes resize about the middle. */
    const openingDragHandle = ({ handle, centred }: NonNullable<typeof openingDrag>): OpeningHandle =>
      handle.kind === "end" ? { ...handle, centred } : handle;

    const uncutFaceLayers = (wall: Wall) => {
      const isOnLevel = (item: Wall | Room) => item.level === wall.level;
      const level = { walls: allWalls.filter(isOnLevel), rooms: rooms.filter(isOnLevel) };
      const { linings, cladding } = faceLayers(level, false);
      const isOwn = (piece: { wall: Wall }) => piece.wall === wall;
      return { linings: linings.filter(isOwn), cladding: cladding.filter(isOwn) };
    };

    const updateOpeningDrag = () => {
      if (!openingDrag) return;
      const { wall, opening, start, targets, free } = openingDrag;
      const handle = openingDragHandle(openingDrag);
      openingDrag.result = openingDragMove(wall, opening, handle, start, cursor, targets, viewport.scale, free);
    };

    const updateMeasurementMove = () => {
      if (!measurementMove) return;
      const { measurement, start, free } = measurementMove;
      measurementMove.result = measurementDrag(measurement, { x: cursor.x - start.x, y: cursor.y - start.y }, free);
    };

    const updateGroupDrag = () => {
      if (!groupDrag) return;
      groupDrag.result = translationDragMove(
        groupWalls,
        groupDrag.start,
        cursor,
        groupDrag.targets,
        viewport.scale,
        groupDrag.free,
      );
    };

    /**
     * Draws what was worked out from the walls before a drag began, such as linings and roofs, moved along with the
     * levels being dragged.
     */
    const drawWithMove = <T,>(
      items: readonly T[],
      levelOf: (item: T) => Level | undefined,
      draw: (items: T[]) => void,
    ) => {
      const moving = groupDrag?.moved && groupDrag.result ? groupDrag : undefined;
      const moves = (item: T) => {
        const itemLevel = levelOf(item);
        return !!moving && !!itemLevel && moving.group.levels.includes(itemLevel);
      };
      const still = items.filter((item) => !moves(item));
      if (still.length > 0) draw(still);
      if (!moving?.result || still.length === items.length) return;
      const [x, y] = moving.result.delta;
      context.save();
      context.translate(x / 1000, y / 1000);
      draw(items.filter(moves));
      context.restore();
    };

    const renderScene = () => {
      const pixelRatio = window.devicePixelRatio;
      canvas.width = Math.round(canvas.clientWidth * pixelRatio);
      canvas.height = Math.round(canvas.clientHeight * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      context.setTransform(
        viewport.scale * pixelRatio,
        0,
        0,
        viewport.scale * pixelRatio,
        viewport.offsetX * pixelRatio,
        viewport.offsetY * pixelRatio,
      );
      drawGrid(context, canvas, viewport, gridSpacing);
      drawWithMove(
        coverings,
        (covering) => covering.level,
        (shown) => {
          drawFloorCoverings(
            context,
            shown.flatMap(({ pieces }) => pieces),
          );
          drawCarpetEdgings(
            context,
            shown.flatMap(({ edgings }) => edgings),
            viewport.scale,
          );
        },
      );
      drawFences(context, fences, viewport.scale);
      if (ghostWalls.length > 0) {
        context.save();
        context.globalAlpha = ghostLevel!.opacity;
        drawWalls(
          context,
          ghostWalls.filter((wall) => !wall.virtual && !wall.attic),
          viewport.scale,
          false,
          true,
        );
        drawWalls(
          context,
          ghostWalls.filter((wall) => wall.virtual || wall.attic),
          viewport.scale,
          true,
          true,
        );
        context.restore();
      }
      if (picking) {
        drawRoofPick(
          context,
          roofLevels.flatMap((candidate) => candidate.areas),
          pickedLevel ? pickedIds : new Set(),
          pickedOutline?.polygon,
          roofHover,
          viewport.scale,
        );
      }
      for (const { level: joistLevel, joists: laid, ends } of joists) {
        if (laid.length === 0) continue;
        drawWithMove(
          [joistLevel],
          (candidate) => candidate,
          () => {
            drawJoists(context, laid, viewport.scale);
            for (const [room, floats] of floating) {
              if (room.level === joistLevel) drawFloatingJoists(context, floats, viewport.scale);
            }
            drawJoistEnds(context, ends, viewport.scale);
          },
        );
      }
      // The linings and cladding beside an opening being moved have it cut out where it is now
      const withMoved = <T extends WallLiningPiece | WallCladdingPiece>(pieces: T[], uncut: T[] | undefined) =>
        uncut && openingDrag?.moved
          ? [
              ...pieces.filter((piece) => piece.wall !== openingDrag?.wall),
              ...uncut.flatMap((piece) => cutPieceOpenings(piece)),
            ]
          : pieces;
      drawWithMove(
        withMoved(liningPieces, openingDrag?.uncut?.linings),
        (piece) => piece.wall.level,
        (pieces) => drawWallLinings(context, pieces, viewport.scale),
      );
      drawWithMove(
        withMoved(claddingPieces, openingDrag?.uncut?.cladding),
        (piece) => piece.wall.level,
        (pieces) => drawWallCladding(context, pieces, viewport.scale),
      );
      drawWalls(
        context,
        walls.filter((wall) => !wall.virtual && !wall.attic),
        viewport.scale,
      );
      drawWalls(context, [...walls.filter((wall) => wall.virtual || wall.attic), ...roofEdges], viewport.scale, true);
      drawOpenings(context, walls, viewport.scale, layerVisibility.doors);
      drawWithMove(
        trusses,
        ({ roof }) => roof.level,
        (shown) => {
          for (const { outlines } of shown) drawTrusses(context, outlines, viewport.scale);
        },
      );
      drawWithMove(
        roofs,
        (geometry) => geometry.roof.level,
        (geometries) => drawRoofs(context, geometries, viewport.scale),
      );
      for (const target of selectedTargets(selection)) {
        if (target.kind === "room") drawFloatingJoists(context, floating.get(target.item) ?? [], viewport.scale);
      }
      drawSelection(
        context,
        selectedTargets(selection).filter((target) =>
          isVisibleTarget(
            target,
            selectable,
            rooms,
            fences,
            layerVisibility.doors,
            roofs.map((geometry) => geometry.roof),
          ),
        ),
        selection.targets[selection.activeIndex],
        viewport.scale,
        roofs,
      );
      if (activeLine && !alignmentRef.current) drawLineHandles(context, activeLine, viewport.scale);
      if (activeOpening && !alignmentRef.current) {
        drawOpeningHandles(context, activeOpening.wall, activeOpening.opening, viewport.scale);
      }
      if (activeGroup) drawGroupOutline(context, groupWalls, viewport.scale);
      if (layerVisibility.roomLabels) {
        for (const room of rooms) {
          const label =
            labelDrag?.room === room && labelDrag.update ? { ...room.label, ...labelDrag.update } : room.label;
          const layout = labelLayout(context, room, label);
          if (layout) {
            drawRoomLabel(context, layout, selectedLabelRef.current === room, viewport.scale, floating.has(room));
          }
        }
      }
      if (lights.length > 0 || (tool === "light" && lightHover)) {
        drawLights(
          context,
          lights,
          viewport.scale,
          tool === "light" && lightHover
            ? { light: placedLight(lightHover), at: lightPoint(placedLight(lightHover))! }
            : undefined,
        );
        for (const target of selectedTargets(selection)) {
          if (target.kind !== "light" || !lights.includes(target.item)) continue;
          const isActive = active !== undefined && isSelectionTarget(active, target);
          context.strokeStyle = isActive ? "#d64545" : "#2680c2";
          context.lineWidth = (isActive ? 3 : 1.5) / viewport.scale;
          drawLightSelection(context, target.item, viewport.scale);
        }
      }
      // Worked out each time, to follow a wall or fence as it is dragged
      if (layerVisibility.angles) drawAngles(context, lineAngles([...walls, ...fences]), viewport.scale);
      const entered = measurePreviewRef.current;
      if (measureProgress) drawMeasuredWalls(context, measureProgress, viewport.scale);
      if (measurements.length > 0) {
        const selected = new Set<unknown>(selectedTargets(selection).map((target) => target.item));
        const shown = measurements.filter((measurement) => measurement !== entered?.replaces);
        drawMeasurements(context, shown, selected, viewport.scale);
        if (activeMeasurement && !entered) drawMeasurementHandle(context, activeMeasurement, viewport.scale);
      }
      if (entered) drawMeasurePreview(context, entered, viewport.scale);
      if (tool === "measure" && !entered) {
        const from = measureStartRef.current;
        if (measureNext && !from && !measureHover && !onChooseStartCorner) {
          drawSuggestedSpan(context, measureNext.span, viewport.scale);
        }
        if (from) drawMeasureStart(context, from, viewport.scale);
        if (measureHover?.kind === "start") drawMeasureStart(context, measureHover.start, viewport.scale);
        if (measureHover?.kind === "opening") {
          drawOpeningHover(context, measureHover.opening, measureHover.face, viewport.scale);
        }
        if (measureHover?.kind === "span") {
          drawMeasurePreview(context, { span: measureHover.span, moving: [] }, viewport.scale);
        }
      }
      if (measureProgress) drawStartCorner(context, measureProgress.corner, choosableCorners, viewport.scale);
      if (tool === "opening" && openingHover) drawOpeningPreview(context, openingHover, viewport.scale);
      let drawnReadout: string[] | undefined;
      if (drawingLine && wallStartRef.current) {
        const start = wallStartRef.current;
        const drawn = lineCursor && drawnEnd(lineCursor, lineFree);
        drawnReadout = drawnLineReadout(start, drawn?.end, drawn?.note);
        if (drawn) {
          context.save();
          context.globalAlpha = 0.5;
          if (tool === "fence") {
            drawFences(
              context,
              [new Fence("ghost", Point2D.fromJson(start), Point2D.fromJson(drawn.end))],
              viewport.scale,
            );
          } else {
            const ghost = new Wall("ghost", Point2D.fromJson(start), Point2D.fromJson(drawn.end));
            ghost.level = drawingLevel;
            drawWalls(context, [ghost], viewport.scale);
          }
          context.restore();
          // The centreline shows where it goes even when the wall is too thin to see, zoomed out
          context.beginPath();
          context.moveTo(start[0] / 1000, start[1] / 1000);
          context.lineTo(drawn.end[0] / 1000, drawn.end[1] / 1000);
          context.strokeStyle = "#d64545";
          context.lineWidth = 1.5 / viewport.scale;
          context.setLineDash([6 / viewport.scale, 4 / viewport.scale]);
          context.stroke();
          context.setLineDash([]);
          drawSnapGuides(context, drawn.guides, viewport.scale);
        }
        drawLineStart(context, { x: start[0] / 1000, y: start[1] / 1000 }, viewport.scale);
      } else if (drawingLine && lineCursor) {
        // Where a click would start the line, when that isn't just where the pointer is
        const { start, guides } = drawnStart(lineCursor, lineFree);
        drawnReadout = drawnLineReadout(start);
        if (guides.length > 0) {
          drawSnapGuides(context, guides, viewport.scale);
          context.save();
          context.globalAlpha = 0.5;
          drawLineStart(context, { x: start[0] / 1000, y: start[1] / 1000 }, viewport.scale);
          context.restore();
        }
      }
      const currentCamera = cameraRef.current;
      if (layerVisibility.camera && currentCamera) drawCamera(context, currentCamera, viewport.scale);
      if (cameraDrag && (cameraDrag.moved || cameraDrag.touch)) {
        const direction = { x: cursor.x - cameraDrag.start.x, y: cursor.y - cameraDrag.start.y };
        drawCamera(
          context,
          {
            position: cameraDrag.start,
            // Until a held finger has moved far enough, the ghost faces the way the camera does
            yaw: cameraDrag.moved ? yawForPlanDirection(direction.x, direction.y) : (currentCamera?.yaw ?? 0),
            horizontalFov: currentCamera?.horizontalFov ?? DEFAULT_HORIZONTAL_FOV,
            onLevel: true,
          },
          viewport.scale,
          true,
        );
      }
      const currentAlignment = alignmentRef.current;
      if (currentAlignment) {
        const { pivot } = currentAlignment;
        context.strokeStyle = "#d64545";
        context.lineWidth = 2 / viewport.scale;
        context.beginPath();
        context.arc(pivot.x, pivot.y, 7 / viewport.scale, 0, Math.PI * 2);
        context.moveTo(pivot.x - 12 / viewport.scale, pivot.y);
        context.lineTo(pivot.x + 12 / viewport.scale, pivot.y);
        context.moveTo(pivot.x, pivot.y - 12 / viewport.scale);
        context.lineTo(pivot.x, pivot.y + 12 / viewport.scale);
        context.stroke();
        if (!currentAlignment.choosingPivot) {
          const handle = mapRotationHandle(pivot, currentAlignment.reference.bearing, viewport.scale);
          context.beginPath();
          context.moveTo(pivot.x, pivot.y);
          context.lineTo(handle.x, handle.y);
          context.stroke();
          context.beginPath();
          context.arc(handle.x, handle.y, 6 / viewport.scale, 0, Math.PI * 2);
          context.fillStyle = "#fff";
          context.fill();
          context.stroke();
        }
      }
      if (drawnReadout && lineCursor) {
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        drawReadout(
          context,
          { x: lineCursor.x * viewport.scale + viewport.offsetX, y: lineCursor.y * viewport.scale + viewport.offsetY },
          drawnReadout,
          undefined,
          canvas,
        );
      }
      if (groupDrag?.moved && groupDrag.result) {
        drawSnapGuides(context, groupDrag.result.guides, viewport.scale);
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        drawReadout(
          context,
          { x: cursor.x * viewport.scale + viewport.offsetX, y: cursor.y * viewport.scale + viewport.offsetY },
          groupDrag.result.readout,
          undefined,
          canvas,
        );
      }
      if (measurementMove?.result) {
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        drawReadout(
          context,
          { x: cursor.x * viewport.scale + viewport.offsetX, y: cursor.y * viewport.scale + viewport.offsetY },
          measurementMove.result.readout,
          undefined,
          canvas,
        );
      }
      if (openingDrag?.moved && openingDrag.result) {
        const { guides, readout } = openingDrag.result;
        drawSnapGuides(context, guides, viewport.scale);
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        const at = { x: cursor.x * viewport.scale + viewport.offsetX, y: cursor.y * viewport.scale + viewport.offsetY };
        drawReadout(context, at, readout, undefined, canvas);
      }
      if (lineDrag?.moved && lineDrag.result && lineDrag.preview) {
        drawSnapGuides(context, lineDrag.result.guides, viewport.scale);
        if (!lineDrag.preview.ok) drawRejectedLines(context, lineDrag.preview.changes, viewport.scale);
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        drawReadout(
          context,
          { x: cursor.x * viewport.scale + viewport.offsetX, y: cursor.y * viewport.scale + viewport.offsetY },
          [lineDrag.result.readout, lineDrag.result.note ?? []].flat(),
          lineDrag.preview.ok ? undefined : lineDrag.preview.error,
          canvas,
        );
      }
    };
    renderRef.current = render;

    const resizeObserver = new ResizeObserver(() => {
      fitToPlan();
      render();
      reportStatus();
    });
    fitRef.current = () => {
      initialPositionRef.current = undefined;
      hasFittedRef.current = false;
      fitToPlan();
      render();
      reportStatus();
    };
    /**
     * Whether a press moves around the plan whatever is under it: the middle button, or Shift with a tool, for touchpads.
     * Shift rather than Space, as many touchpads are ignored while other keys are down.
     */
    const isPan = (event: MouseEvent) =>
      !isTouch(event) && (event.button === 1 || (event.button === 0 && !!tool && event.shiftKey));
    const mouseDown = (event: MouseEvent) => {
      // The middle button would scroll in some browsers, and the focus stays in a panel while moving around behind it
      if (isPan(event)) event.preventDefault();
      if (event.button === 0 && event.detail % 2 === 1) doubleClickStartRef.current = selection;
    };
    const zoomAt = (point: Point, factor: number) => {
      const nextScale = Math.min(200, Math.max(0.1, viewport.scale * factor));
      const worldPoint = {
        x: (point.x - viewport.offsetX) / viewport.scale,
        y: (point.y - viewport.offsetY) / viewport.scale,
      };
      viewport.scale = nextScale;
      viewport.offsetX = point.x - worldPoint.x * viewport.scale;
      viewport.offsetY = point.y - worldPoint.y * viewport.scale;
    };
    const pinch = ({ centre, dx, dy, factor }: TouchChange) => {
      const bounds = canvas.getBoundingClientRect();
      viewport.offsetX += dx;
      viewport.offsetY += dy;
      zoomAt({ x: centre.x - bounds.left, y: centre.y - bounds.top }, factor);
      render();
      reportStatus();
    };
    const touchDown = (event: PointerEvent) => {
      touches.down(event);
      if (touches.count > 1) {
        // A second finger means panning and zooming, so whatever the first was doing is cancelled
        press.cancel();
        pinchingRef.current = true;
        pointerCancel();
        return;
      }
      pinchingRef.current = false;
      const { clientX, clientY } = event;
      const start = worldPoint(event);
      const second = press.down(event, () => {
        if (tool || alignmentRef.current) return false;
        const menu = openContextMenuAt(clientX, clientY, true);
        pointerCancel();
        if (!menu) {
          cameraDrag = { startClient: { x: clientX, y: clientY }, start, moved: false, touch: true };
          navigator.vibrate?.(20);
          render();
        }
        return true;
      });
      if (!second) doubleClickStartRef.current = selection;
    };
    const pointerDown = (event: PointerEvent) => {
      suppressContextMenu = false;
      lastPressTouch = isTouch(event);
      if (lastPressTouch) {
        touchDown(event);
        if (pinchingRef.current) return;
      }
      if (isPan(event)) {
        panFrom = { x: event.clientX, y: event.clientY };
        pointerLeave();
        canvas.style.cursor = "grabbing";
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      if (event.button === 2) {
        if (tool || alignmentRef.current) return;
        cameraDrag = { startClient: { x: event.clientX, y: event.clientY }, start: worldPoint(event), moved: false };
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      if (event.button !== 0) return;
      canvas.focus();
      if (alignmentRef.current) {
        const { pivot, reference, choosingPivot } = alignmentRef.current;
        const point = worldPoint(event);
        const handle = mapRotationHandle(pivot, reference.bearing, viewport.scale);
        if (
          !choosingPivot &&
          Math.hypot(point.x - handle.x, point.y - handle.y) * viewport.scale <= (handleRadius(event) ?? 10)
        ) {
          mapRotationDrag = { pivot, start: point };
          canvas.style.cursor = "grabbing";
        }
        dragOrigin = { x: event.clientX, y: event.clientY };
        dragStart = dragOrigin;
        mapDragReference = reference;
        hasPanned = false;
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      if (activeGroup && !event.metaKey && !event.ctrlKey && isOnLines(groupWalls, worldPoint(event), viewport.scale)) {
        groupDrag = {
          group: activeGroup,
          start: worldPoint(event),
          startClient: { x: event.clientX, y: event.clientY },
          // Other buildings' walls on this level, the fences and the ghost level
          targets: lineSnapTargets([...walls.filter((wall) => !groupWalls.includes(wall)), ...fences, ...ghostWalls]),
          moved: false,
          free: false,
        };
        // A press that doesn't move is a click, handled as usual on release
        dragOrigin = { x: event.clientX, y: event.clientY };
        dragStart = dragOrigin;
        hasPanned = false;
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      if (
        activeMeasurement &&
        !event.metaKey &&
        !event.ctrlKey &&
        isOnActiveMeasurement(worldPoint(event), isTouch(event))
      ) {
        measurementMove = {
          measurement: activeMeasurement,
          start: worldPoint(event),
          startClient: { x: event.clientX, y: event.clientY },
          moved: false,
          free: false,
        };
        // A press that doesn't move is a click, handled as usual on release
        dragOrigin = { x: event.clientX, y: event.clientY };
        dragStart = dragOrigin;
        hasPanned = false;
        canvas.setPointerCapture(event.pointerId);
        return;
      }
      if (activeLight && !event.metaKey && !event.ctrlKey) {
        const hit = lightAtPoint([activeLight], worldPoint(event), viewport.scale, isTouch(event) ? 12 : 0);
        if (hit) {
          lightDrag = { light: activeLight, startClient: { x: event.clientX, y: event.clientY }, moved: false };
          dragOrigin = { x: event.clientX, y: event.clientY };
          dragStart = dragOrigin;
          hasPanned = false;
          canvas.setPointerCapture(event.pointerId);
          return;
        }
      }
      if (activeLine && !event.metaKey) {
        const point = worldPoint(event);
        const handle = lineHandleAt(activeLine, point, viewport.scale, handleRadius(event));
        // Ctrl-clicking the body still toggles the selection
        if (handle && !(handle.kind === "body" && event.ctrlKey)) {
          lineDrag = {
            item: activeLine,
            handle,
            start: point,
            startClient: { x: event.clientX, y: event.clientY },
            targets: snapTargets(
              [...walls, ...(activeLine instanceof Wall ? roofEdges : []), ...fences, ...ghostWalls],
              activeLine,
              handle,
              layerVisibility.measurements,
            ),
            moved: false,
            free: event.ctrlKey,
            detach: event.altKey,
          };
          // A press that doesn't move is a click, handled as usual on release
          dragOrigin = { x: event.clientX, y: event.clientY };
          dragStart = dragOrigin;
          hasPanned = false;
          canvas.setPointerCapture(event.pointerId);
          return;
        }
      }
      if (activeOpening && !event.metaKey) {
        const { opening, wall } = activeOpening;
        const point = worldPoint(event);
        const handle = openingHandleAt(wall, opening, point, viewport.scale, handleRadius(event));
        // Ctrl-clicking the opening still toggles the selection
        if (handle && !(handle.kind === "move" && event.ctrlKey)) {
          openingDrag = {
            opening,
            wall,
            handle,
            start: point,
            startClient: { x: event.clientX, y: event.clientY },
            targets: openingSnapTargets(wall, opening, [...walls, ...ghostWalls]),
            moved: false,
            free: event.ctrlKey,
            centred: event.altKey,
          };
          // A press that doesn't move is a click, handled as usual on release
          dragOrigin = { x: event.clientX, y: event.clientY };
          dragStart = dragOrigin;
          hasPanned = false;
          canvas.setPointerCapture(event.pointerId);
          return;
        }
      }
      if (!tool && layerVisibility.roomLabels && !event.metaKey) {
        const point = worldPoint(event);
        const selected = selectedLabelRef.current;
        const room = active?.kind === "room" || active?.kind === "roomLabel" ? active.item : undefined;
        if (room && rooms.includes(room)) {
          const layout = labelLayout(context, room);
          const mode = layout && labelHit(layout, point, viewport.scale, selected === room, labelExtra(event));
          const hits =
            mode &&
            selectionAtPoint(context, point, selectable, rooms, fences, layerVisibility.roomLabels, viewport.scale);
          const top = hits && hits.targets[hits.activeIndex];
          const otherLabelHasPriority = top?.kind === "roomLabel" && top.item !== room;
          if (layout && mode && !otherLabelHasPriority && (!event.ctrlKey || mode !== "move")) {
            selectedLabelRef.current = room;
            labelDrag = {
              room,
              mode,
              start: point,
              layout,
              previousSelected: selected,
              ...(mode === "resize" ? { oppositeCorner: oppositeLabelCorner(layout, point, viewport.scale) } : {}),
            };
            canvas.setPointerCapture(event.pointerId);
            render();
            return;
          }
        }
      }
      dragOrigin = { x: event.clientX, y: event.clientY };
      dragStart = dragOrigin;
      hasPanned = false;
      canvas.setPointerCapture(event.pointerId);
    };
    const pointerMove = (event: PointerEvent) => {
      if (panFrom) {
        viewport.offsetX += event.clientX - panFrom.x;
        viewport.offsetY += event.clientY - panFrom.y;
        panFrom = { x: event.clientX, y: event.clientY };
        render();
        reportStatus();
        return;
      }
      cursor = worldPoint(event);
      if (isTouch(event)) {
        const change = touches.move(event);
        press.move(event);
        if (cameraDrag) {
          // Within the drag slop, the ghost has no direction, and lifting the finger cancels
          cameraDrag.moved =
            Math.hypot(event.clientX - cameraDrag.startClient.x, event.clientY - cameraDrag.startClient.y) >
            CAMERA_TOUCH_SLOP;
          render();
          reportStatus();
          return;
        }
        if (press.consumed) return;
        if (pinchingRef.current) {
          if (change) pinch(change);
          return;
        }
      }
      if (cameraDrag) {
        if (Math.hypot(event.clientX - cameraDrag.startClient.x, event.clientY - cameraDrag.startClient.y) > 3) {
          cameraDrag.moved = true;
        }
        render();
        reportStatus();
        return;
      }
      const currentAlignment = alignmentRef.current;
      if (currentAlignment && dragStart && mapDragReference) {
        const dx = (event.clientX - dragStart.x) / viewport.scale;
        const dy = (event.clientY - dragStart.y) / viewport.scale;
        if (Math.hypot(dx, dy) * viewport.scale > dragSlop(event)) hasPanned = true;
        if (hasPanned && mapRotationDrag) {
          if (Math.hypot(cursor.x - mapRotationDrag.pivot.x, cursor.y - mapRotationDrag.pivot.y) * viewport.scale > 3) {
            currentAlignment.onReferenceChange(
              rotateMapFromDrag(mapDragReference, mapRotationDrag.pivot, mapRotationDrag.start, cursor),
            );
          }
        } else if (hasPanned && !currentAlignment.choosingPivot) {
          const location = planToGeographic(mapDragReference, {
            x: currentAlignment.pivot.x - dx,
            y: currentAlignment.pivot.y - dy,
          });
          currentAlignment.onReferenceChange(
            referenceAt(currentAlignment.pivot, location.latitude, location.longitude, mapDragReference.bearing),
          );
        }
        reportStatus();
        return;
      }
      if (currentAlignment && !dragStart) {
        const handle = mapRotationHandle(currentAlignment.pivot, currentAlignment.reference.bearing, viewport.scale);
        canvas.style.cursor =
          !currentAlignment.choosingPivot && Math.hypot(cursor.x - handle.x, cursor.y - handle.y) * viewport.scale <= 10
            ? "crosshair"
            : "";
      }
      if (groupDrag) {
        if (
          !groupDrag.moved &&
          Math.hypot(event.clientX - groupDrag.startClient.x, event.clientY - groupDrag.startClient.y) <=
            dragSlop(event)
        ) {
          reportStatus();
          return;
        }
        groupDrag.moved = true;
        groupDrag.free = event.ctrlKey;
        canvas.style.cursor = "grabbing";
        updateGroupDrag();
        render();
        reportStatus();
        return;
      }
      if (measurementMove) {
        const { startClient } = measurementMove;
        if (
          !measurementMove.moved &&
          Math.hypot(event.clientX - startClient.x, event.clientY - startClient.y) <= dragSlop(event)
        ) {
          reportStatus();
          return;
        }
        measurementMove.moved = true;
        measurementMove.free = event.ctrlKey;
        measureHover = undefined;
        canvas.style.cursor = "grabbing";
        updateMeasurementMove();
        render();
        reportStatus();
        return;
      }
      if (lightDrag) {
        if (
          !lightDrag.moved &&
          Math.hypot(event.clientX - lightDrag.startClient.x, event.clientY - lightDrag.startClient.y) <=
            dragSlop(event)
        ) {
          reportStatus();
          return;
        }
        lightDrag.moved = true;
        canvas.style.cursor = "grabbing";
        lightDrag.update = lightDragUpdate(lightDrag.light, cursor);
        render();
        reportStatus();
        return;
      }
      if (lineDrag) {
        if (
          !lineDrag.moved &&
          Math.hypot(event.clientX - lineDrag.startClient.x, event.clientY - lineDrag.startClient.y) <= dragSlop(event)
        ) {
          reportStatus();
          return;
        }
        lineDrag.moved = true;
        lineDrag.free = event.ctrlKey;
        lineDrag.detach = event.altKey;
        canvas.style.cursor = "grabbing";
        updateLineDrag();
        render();
        reportStatus();
        return;
      }
      if (openingDrag) {
        const { startClient } = openingDrag;
        if (
          !openingDrag.moved &&
          Math.hypot(event.clientX - startClient.x, event.clientY - startClient.y) <= dragSlop(event)
        ) {
          reportStatus();
          return;
        }
        openingDrag.moved = true;
        openingDrag.uncut ??= uncutFaceLayers(openingDrag.wall);
        openingDrag.free = event.ctrlKey;
        openingDrag.centred = event.altKey;
        canvas.style.cursor = "grabbing";
        updateOpeningDrag();
        render();
        reportStatus();
        return;
      }
      if (!tool && !currentAlignment && !dragOrigin && !labelDrag) {
        canvas.style.cursor =
          (activeLine && lineHandleAt(activeLine, cursor, viewport.scale)) ||
          (activeOpening && openingHandleAt(activeOpening.wall, activeOpening.opening, cursor, viewport.scale)) ||
          (activeGroup && isOnLines(groupWalls, cursor, viewport.scale)) ||
          isOnActiveMeasurement(cursor, false) ||
          (activeLight && lightAtPoint([activeLight], cursor, viewport.scale))
            ? "move"
            : "";
      }
      if (labelDrag) {
        if (
          labelDrag.update ||
          Math.hypot(cursor.x - labelDrag.start.x, cursor.y - labelDrag.start.y) * viewport.scale > dragSlop(event) - 1
        ) {
          labelDrag.update = labelDragUpdate(labelDrag.layout, labelDrag.mode, labelDrag.start, cursor, {
            free: event.ctrlKey,
            ...(event.shiftKey && labelDrag.mode === "resize" ? { oppositeCorner: labelDrag.oppositeCorner } : {}),
          });
        }
        render();
        reportStatus();
        return;
      }
      if (tool && !(tool === "measure" && measurePans && dragOrigin)) {
        if (drawingLine) {
          lineCursor = cursor;
          lineFree = event.ctrlKey;
        }
        if (tool === "opening") openingHover = wallPositionAtPoint(walls, cursor, hoverTolerance());
        if (tool === "light") lightHover = lightPlacementAt(walls, rooms, cursor, hoverTolerance());
        if (tool === "measure") {
          const onHandle = !dragStart && isOnActiveMeasurement(cursor, false);
          canvas.style.cursor = onHandle ? "move" : "";
          if (onHandle) measureHover = undefined;
          else if (dragStart) measureHover = measureSwipe(event);
          else if (!isTouch(event)) measureHover = measurePick(cursor);
        }
        if (picking) roofHover = roofAreaAt(cursor)?.area;
        render();
        reportStatus();
        return;
      }
      if (!dragOrigin) {
        reportStatus();
        return;
      }
      if (
        !hasPanned &&
        dragStart &&
        Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) <= dragSlop(event)
      ) {
        reportStatus();
        return;
      }
      hasPanned = true;
      measureHover = undefined;
      viewport.offsetX += event.clientX - dragOrigin.x;
      viewport.offsetY += event.clientY - dragOrigin.y;
      dragOrigin = { x: event.clientX, y: event.clientY };
      render();
      reportStatus();
    };
    const pointerUp = (event: PointerEvent) => {
      if (!isTouch(event)) {
        releasePointer(event);
        return;
      }
      touches.up(event);
      if (pinchingRef.current) {
        if (touches.count === 0) pinchingRef.current = false;
        return;
      }
      const gesture = press.up(event);
      if (cameraDrag?.touch) {
        placeCamera(event);
        return;
      }
      if (gesture === "longPress") return;
      releasePointer(event);
      if (gesture === "doubleTap") doubleClick(event);
    };
    // A finger is less precise than a mouse, so a tap just beside a wall or fence is taken as being on it
    const touchPoint = (point: Point) => nearestOnLines([...selectable, ...fences], point, 8 / viewport.scale) ?? point;
    const selectionPoint = (event: MouseEvent, point: Point) => {
      if (!isTouch(event)) return point;
      const hits = selectionAtPoint(
        context,
        point,
        selectable,
        rooms,
        fences,
        layerVisibility.roomLabels,
        viewport.scale,
      );
      return hits.targets[hits.activeIndex]?.kind === "roomLabel" ? point : touchPoint(point);
    };
    const placeCamera = (event: PointerEvent) => {
      if (!cameraDrag) return;
      const { start, moved } = cameraDrag;
      cameraDrag = undefined;
      const end = worldPoint(event);
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      if (moved && length > 0) {
        suppressNextContextMenu();
        onPlaceCameraRef.current(start, { x: (end.x - start.x) / length, y: (end.y - start.y) / length });
      }
      render();
    };
    const releasePointer = (event: PointerEvent) => {
      if (panFrom) {
        panFrom = undefined;
        canvas.style.cursor = "";
        return;
      }
      if (cameraDrag && event.button === 2) {
        // On some platforms the context menu event follows the button release
        suppressContextMenu = true;
        if (cameraDrag.moved) placeCamera(event);
        else {
          cameraDrag = undefined;
          openContextMenuAt(event.clientX, event.clientY);
        }
        return;
      }
      const currentAlignment = alignmentRef.current;
      if (currentAlignment && dragStart) {
        if (currentAlignment.choosingPivot && !hasPanned) {
          const point = worldPoint(event);
          const endpoints = [...allWalls, ...plan.fences].flatMap((item) => [toPoint(item.from), toPoint(item.to)]);
          const nearest = endpoints.reduce<Point | undefined>(
            (best, candidate) =>
              Math.hypot(candidate.x - point.x, candidate.y - point.y) <= 10 / viewport.scale &&
              (!best ||
                Math.hypot(candidate.x - point.x, candidate.y - point.y) <
                  Math.hypot(best.x - point.x, best.y - point.y))
                ? candidate
                : best,
            undefined,
          );
          currentAlignment.onPivotChange(nearest ?? point);
        }
        dragOrigin = undefined;
        dragStart = undefined;
        mapDragReference = undefined;
        mapRotationDrag = undefined;
        canvas.style.cursor = "";
        return;
      }
      if (groupDrag) {
        const { group, moved, result } = groupDrag;
        groupDrag = undefined;
        if (moved) {
          canvas.style.cursor = "move";
          dragOrigin = undefined;
          dragStart = undefined;
          if (result) {
            const outcome = group.move(result.delta);
            if (!outcome.ok) window.alert(outcome.error);
          }
          render();
          return;
        }
      }
      if (measurementMove) {
        const { measurement, moved, result } = measurementMove;
        measurementMove = undefined;
        if (moved) {
          canvas.style.cursor = "move";
          dragOrigin = undefined;
          dragStart = undefined;
          if (result) {
            const outcome = editPlan.moveMeasurement(measurement, result.distanceAlongWall);
            if (!outcome.ok) window.alert(outcome.error);
          }
          render();
          return;
        }
      }
      if (lightDrag) {
        const { light, moved, update } = lightDrag;
        lightDrag = undefined;
        if (moved) {
          canvas.style.cursor = "move";
          dragOrigin = undefined;
          dragStart = undefined;
          if (update) {
            const outcome = editPlan.updateLight(light, update);
            if (!outcome.ok) window.alert(outcome.error);
          }
          render();
          return;
        }
      }
      if (lineDrag) {
        const { item, handle, moved, preview, result, detach } = lineDrag;
        lineDrag = undefined;
        if (moved) {
          canvas.style.cursor = "move";
          dragOrigin = undefined;
          dragStart = undefined;
          lastLineHandleRef.current = { item, handle };
          if (preview?.ok && result) {
            const outcome = editPlan.moveLine(result.move, { detach });
            if (!outcome.ok) window.alert(outcome.error);
          }
          render();
          return;
        }
      }
      if (openingDrag) {
        const { opening, moved, result } = openingDrag;
        const handle = openingDragHandle(openingDrag);
        openingDrag = undefined;
        if (moved) {
          canvas.style.cursor = "move";
          dragOrigin = undefined;
          dragStart = undefined;
          lastOpeningHandleRef.current = { opening, handle };
          if (result) {
            const outcome = editPlan.moveOpening(opening, result.move);
            if (!outcome.ok) window.alert(outcome.error);
          }
          render();
          return;
        }
      }
      if (labelDrag) {
        const { room, update } = labelDrag;
        labelDrag = undefined;
        if (update) {
          const result = editPlan.updateRoom(room, { label: update });
          if (!result.ok) window.alert(result.error);
        }
        const next = selectionAtPoint(
          context,
          worldPoint(event),
          selectable,
          rooms,
          fences,
          layerVisibility.roomLabels,
          viewport.scale,
        );
        const index = next.targets.findIndex((target) => target.kind === "roomLabel" && target.item === room);
        const layout = labelLayout(context, room);
        if (index >= 0) onSelectionChange({ ...next, activeIndex: index });
        else if (layout) onSelectionChange({ targets: [{ kind: "roomLabel", item: room }], activeIndex: 0 });
        render();
        return;
      }
      if (dragOrigin && dragStart) {
        const moved =
          hasPanned || Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y) > dragSlop(event);
        if (moved && tool === "measure" && !measurePans) {
          const pick = measureSwipe(event);
          measureHover = undefined;
          if (pick) onMeasurePick(pick);
          dragOrigin = undefined;
          dragStart = undefined;
          render();
          return;
        }
        if (!moved) {
          const bounds = canvas.getBoundingClientRect();
          const point = {
            x: (event.clientX - bounds.left - viewport.offsetX) / viewport.scale,
            y: (event.clientY - bounds.top - viewport.offsetY) / viewport.scale,
          };
          if (tool === "wall" || tool === "fence") {
            cursor = point;
            const start = wallStartRef.current;
            // Fitting the view to the first line drawn on a blank plan would leave no room to draw the next
            hasFittedRef.current = true;
            if (!start) changeLineStart(drawnStart(point, event.ctrlKey).start);
            else {
              // None beside the start, such as for the second click of a double click
              const drawn = drawnEnd(point, event.ctrlKey);
              // The next line starts where this one ends, unless it ends on another, as the last around a room does
              const joined = drawn && meetsLine(drawn.end, [...walls, ...(tool === "wall" ? roofEdges : fences)]);
              if (drawn && onDrawLine(tool, start, drawn.end)) changeLineStart(joined ? undefined : drawn.end);
            }
            render();
            dragOrigin = undefined;
            return;
          }
          if (tool === "opening") {
            const hit = wallPositionAtPoint(walls, point, hoverTolerance());
            if (hit) onPlaceOpening(hit.wall, hit.distance);
            dragOrigin = undefined;
            return;
          }
          if (tool === "light") {
            const placement = lightPlacementAt(walls, rooms, point, hoverTolerance());
            if (placement) onPlaceLight(placement);
            lightHover = undefined;
            dragOrigin = undefined;
            render();
            return;
          }
          if (tool === "measure") {
            if (onChooseStartCorner) {
              const corner = cornerAtPoint(choosableCorners, point, (isTouch(event) ? 24 : 12) / viewport.scale);
              if (corner) onChooseStartCorner(corner);
            }
            const pick = measurePick(point);
            measureHover = undefined;
            if (pick) onMeasurePick(pick);
            dragOrigin = undefined;
            dragStart = undefined;
            render();
            return;
          }
          if (picking) {
            pickRoofArea(point);
            dragOrigin = undefined;
            return;
          }
          const next = selectionAtPoint(
            context,
            selectionPoint(event, point),
            selectable,
            rooms,
            fences,
            layerVisibility.roomLabels,
            viewport.scale,
            roofs,
            lights,
            measurementAtPoint(measurements, point, viewport.scale, isTouch(event) ? 8 : 0),
          );
          const targets = next.targets;
          selectedLabelRef.current = undefined;
          if (event.ctrlKey || event.metaKey) {
            const opening = targets.findLast((target) => target.kind === "opening");
            const room = targets.findLast((target) => target.kind === "room");
            if (opening?.kind === "opening") onToggleOpening(opening.item);
            else if (room?.kind === "room") onToggleRoom(room.item);
            dragOrigin = undefined;
            return;
          }
          onSelectionChange(tapSelection(selection, next));
        }
      }
      dragOrigin = undefined;
    };
    const cancelLineDrag = () => {
      lightDrag = undefined;
      measurementMove = undefined;
      lineDrag = undefined;
      openingDrag = undefined;
      groupDrag = undefined;
      dragOrigin = undefined;
      dragStart = undefined;
      canvas.style.cursor = "";
      render();
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === "Control" && lineCursor) {
        lineFree = true;
        render();
      }
      if (groupDrag) {
        // Escape cancels the drag rather than clearing the selection
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelLineDrag();
        } else if (event.key === "Control" || event.key === "Alt") {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Control" && groupDrag.moved) {
            groupDrag.free = true;
            updateGroupDrag();
            render();
          }
        }
        return;
      }
      if (lightDrag || measurementMove) {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelLineDrag();
        }
        return;
      }
      if (lineDrag) {
        // Escape cancels the drag rather than clearing the selection, and Alt detaches rather than cycling it
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelLineDrag();
        } else if (event.key === "Alt" || event.key === "Control") {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Alt") lineDrag.detach = true;
          else lineDrag.free = true;
          if (lineDrag.moved) {
            updateLineDrag();
            render();
          }
        }
        return;
      }
      if (openingDrag) {
        // As for a line, with Alt resizing about the middle
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelLineDrag();
        } else if (event.key === "Alt" || event.key === "Control") {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Alt") openingDrag.centred = true;
          else openingDrag.free = true;
          if (openingDrag.moved) {
            updateOpeningDrag();
            render();
          }
        }
        return;
      }
      const key = arrowKeys[event.key];
      if (
        !key ||
        !(
          activeLine ||
          activeOpening ||
          activeGroup ||
          activeLight ||
          activeLabel ||
          (activeMeasurement && !measurePreviewRef.current)
        ) ||
        labelDrag ||
        alignmentRef.current ||
        event.altKey ||
        event.metaKey ||
        !canvas.isConnected
      )
        return;
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLTextAreaElement ||
        (event.target instanceof Element &&
          event.target.closest(
            ".property-window, .opening-editor, .colours-dialog, .object-context-menu, [role='menu'], [contenteditable='true']",
          ))
      )
        return;
      event.preventDefault();
      const step = event.ctrlKey ? 1 : 10;
      if (activeMeasurement) {
        // A key across the walls does nothing
        const nudged = measurementDrag(activeMeasurement, { x: (key.x * step) / 1000, y: (key.y * step) / 1000 }, true);
        if (!nudged) return;
        const outcome = editPlan.moveMeasurement(activeMeasurement, nudged.distanceAlongWall);
        if (!outcome.ok) window.alert(outcome.error);
        return;
      }
      if (activeLight) {
        const outcome = editPlan.updateLight(activeLight, lightNudge(activeLight, key, step));
        if (!outcome.ok) window.alert(outcome.error);
        return;
      }
      if (activeGroup) {
        const outcome = activeGroup.move([key.x * step, key.y * step]);
        if (!outcome.ok) window.alert(outcome.error);
        return;
      }
      if (activeLabel) {
        const layout = labelLayout(context, activeLabel);
        if (!layout) return;
        const outcome = editPlan.updateRoom(activeLabel, { label: labelNudge(layout, key, step) });
        if (!outcome.ok) window.alert(outcome.error);
        return;
      }
      if (activeOpening) {
        const { opening, wall } = activeOpening;
        const last = lastOpeningHandleRef.current;
        const handle: OpeningHandle = last?.opening === opening ? last.handle : { kind: "move" };
        const move = openingNudgeMove(wall, opening, handle, key, step);
        if (!move) return;
        const outcome = editPlan.moveOpening(opening, move);
        if (!outcome.ok) window.alert(outcome.error);
        return;
      }
      if (!activeLine) return;
      const last = lastLineHandleRef.current;
      const handle: LineHandle = last?.item === activeLine ? last.handle : { kind: "body" };
      const move = lineNudgeMove(activeLine, handle, key, step);
      if (!move) return;
      const result = editPlan.moveLine(move);
      if (!result.ok) window.alert(result.error);
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.key === "Control" && lineCursor) {
        lineFree = false;
        render();
      }
      if (groupDrag && event.key === "Control") {
        event.preventDefault();
        groupDrag.free = false;
        if (groupDrag.moved) {
          updateGroupDrag();
          render();
        }
        return;
      }
      if (openingDrag && (event.key === "Alt" || event.key === "Control")) {
        event.preventDefault();
        if (event.key === "Alt") openingDrag.centred = false;
        else openingDrag.free = false;
        if (openingDrag.moved) {
          updateOpeningDrag();
          render();
        }
        return;
      }
      if (!lineDrag || (event.key !== "Alt" && event.key !== "Control")) return;
      event.preventDefault();
      if (event.key === "Alt") lineDrag.detach = false;
      else lineDrag.free = false;
      if (lineDrag.moved) {
        updateLineDrag();
        render();
      }
    };
    const pointerCancelled = (event: PointerEvent) => {
      if (isTouch(event)) {
        touches.up(event);
        press.cancel();
        if (touches.count === 0) pinchingRef.current = false;
      }
      pointerCancel();
    };
    const pointerCancel = () => {
      panFrom = undefined;
      if (lineDrag || openingDrag || groupDrag || lightDrag || measurementMove) {
        cancelLineDrag();
        return;
      }
      cameraDrag = undefined;
      measureHover = undefined;
      if (alignmentRef.current && mapDragReference) alignmentRef.current.onReferenceChange(mapDragReference);
      dragOrigin = undefined;
      dragStart = undefined;
      mapDragReference = undefined;
      mapRotationDrag = undefined;
      canvas.style.cursor = "";
      if (labelDrag) selectedLabelRef.current = labelDrag.previousSelected;
      labelDrag = undefined;
      render();
    };
    const pointerLeave = () => {
      if (!openingHover && !lightHover && !lineCursor && !measureHover) return;
      openingHover = undefined;
      lightHover = undefined;
      measureHover = undefined;
      lineCursor = undefined;
      render();
    };
    // Double taps are recognised from the taps instead, as not all browsers send this event for them
    const nativeDoubleClick = (event: MouseEvent) => {
      if (!lastPressTouch) doubleClick(event);
    };
    const doubleClick = (event: MouseEvent) => {
      if (tool || alignmentRef.current) return;
      const before = doubleClickStartRef.current ?? selection;
      doubleClickStartRef.current = undefined;
      const priorActive = before.targets[before.activeIndex];
      const point = worldPoint(event);
      const hits = selectionAtPoint(
        context,
        selectionPoint(event, point),
        selectable,
        rooms,
        fences,
        layerVisibility.roomLabels,
        viewport.scale,
        roofs,
        lights,
        measurementAtPoint(measurements, point, viewport.scale, isTouch(event) ? 8 : 0),
      );
      const top = hits.targets[hits.activeIndex];
      const otherLabelHasPriority = top?.kind === "roomLabel" && top.item !== priorActive?.item;
      if (priorActive?.kind === "roomLabel" && layerVisibility.roomLabels) {
        const layout = labelLayout(context, priorActive.item);
        if (layout && !otherLabelHasPriority && labelHit(layout, point, viewport.scale, true)) {
          onSelectionChange({ targets: [priorActive], activeIndex: 0 });
          onEdit(priorActive);
          return;
        }
      }
      const next = doubleClickSelection(before, hits);
      const activeTarget = next.targets[next.activeIndex];
      onSelectionChange(next);
      if (activeTarget) onEdit(activeTarget);
    };
    const openContextMenuAt = (clientX: number, clientY: number, touch = false) => {
      const bounds = canvas.getBoundingClientRect();
      const point = {
        x: (clientX - bounds.left - viewport.offsetX) / viewport.scale,
        y: (clientY - bounds.top - viewport.offsetY) / viewport.scale,
      };
      const activeTarget = selection.targets[selection.activeIndex];
      if (activeTarget?.kind === "roomLabel" && layerVisibility.roomLabels) {
        const layout = labelLayout(context, activeTarget.item);
        if (layout && labelHit(layout, point, viewport.scale, true)) {
          return onContextMenu(activeTarget, clientX, clientY);
        }
      }
      const roofHits = { geometries: roofs, tolerance: 6 / viewport.scale };
      const light = lightAtPoint(lights, point, viewport.scale, touch ? 12 : 0);
      const measurement = measurementAtPoint(measurements, point, viewport.scale, touch ? 8 : 0);
      const hits: SelectionTarget[] = [
        ...(light ? [{ kind: "light" as const, item: light }] : []),
        ...(measurement ? [{ kind: "measurement" as const, item: measurement }] : []),
        ...(touch ? targetsAtPoint(touchPoint(point), selectable, rooms, fences, roofHits) : []),
        ...targetsAtPoint(point, selectable, rooms, fences, roofHits),
      ];
      const target =
        hits.find((candidate) => activeTarget && isSelectionTarget(activeTarget, candidate)) ??
        hits.find((candidate) => candidate.kind === "room" && selection.rooms?.includes(candidate.item)) ??
        hits.find((candidate) => candidate.kind === "opening" && selection.openings?.includes(candidate.item));
      return target ? onContextMenu(target, clientX, clientY) : false;
    };
    const contextMenu = (event: MouseEvent) => {
      // Long presses are recognised from the press instead, as not all browsers send this event for them
      if (lastPressTouch) {
        event.preventDefault();
        return;
      }
      if (tool || alignmentRef.current) return;
      // A right button press is handled when it is released, as it might become a drag that places the camera
      if (cameraDrag || suppressContextMenu) {
        suppressContextMenu = false;
        event.preventDefault();
        return;
      }
      if (openContextMenuAt(event.clientX, event.clientY)) event.preventDefault();
    };
    // Lifting the finger after a long press or double tap mustn't click whatever is now under it. This event follows
    // the pointer event, and the handlers may have been set up again in between.
    const touchEnd = (event: TouchEvent) => {
      // With the measure tool, it would take the focus back from the distance about to be typed
      if (press.consumed || press.handled || tool === "measure") event.preventDefault();
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = canvas.getBoundingClientRect();
      const pivot = alignmentRef.current?.pivot;
      const point = pivot
        ? { x: pivot.x * viewport.scale + viewport.offsetX, y: pivot.y * viewport.scale + viewport.offsetY }
        : { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      zoomAt(point, event.deltaY < 0 ? 1.1 : 1 / 1.1);
      render();
      reportStatus();
    };

    resizeObserver.observe(canvas);
    canvas.addEventListener("mousedown", mouseDown);
    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointercancel", pointerCancelled);
    canvas.addEventListener("pointerleave", pointerLeave);
    canvas.addEventListener("dblclick", nativeDoubleClick);
    canvas.addEventListener("contextmenu", contextMenu);
    canvas.addEventListener("wheel", wheel, { passive: false });
    canvas.addEventListener("touchend", touchEnd, { passive: false });
    window.addEventListener("keydown", keyDown, true);
    window.addEventListener("keyup", keyUp, true);
    fitToPlan();
    render();
    reportStatus();
    return () => {
      renderRef.current = () => undefined;
      resizeObserver.disconnect();
      canvas.removeEventListener("mousedown", mouseDown);
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerup", pointerUp);
      canvas.removeEventListener("pointercancel", pointerCancelled);
      canvas.removeEventListener("pointerleave", pointerLeave);
      canvas.removeEventListener("dblclick", nativeDoubleClick);
      canvas.removeEventListener("contextmenu", contextMenu);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("touchend", touchEnd);
      window.removeEventListener("keydown", keyDown, true);
      window.removeEventListener("keyup", keyUp, true);
      canvas.style.cursor = "";
    };
  }, [
    tool,
    drawingLine,
    drawingLevel,
    snapLines,
    editPlan,
    layerVisibility,
    gridSpacing,
    ghostLevel,
    level,
    onContextMenu,
    onDrawLine,
    onLineStartChange,
    onPlaceOpening,
    onPlaceLight,
    onMeasurePick,
    measurePans,
    measureProgress,
    measureNext,
    onChooseStartCorner,
    roofPick,
    onRoofPickChange,
    onEdit,
    onSelectionChange,
    onStatusChange,
    onToggleRoom,
    onToggleOpening,
    plan,
    selection,
    version,
    floating,
    joists,
    coverings,
  ]);

  const fittedRequestRef = useRef(fitRequest);
  useEffect(() => {
    if (fitRequest === fittedRequestRef.current) return;
    fittedRequestRef.current = fitRequest;
    fitRef.current();
  }, [fitRequest]);

  // Pans the selected item, or what is being measured, into the part of the view that isn't covered
  const activeItem = selection.targets[selection.activeIndex];
  const measuredSpan = measurePreview?.span;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !(activeItem || measuredSpan) || coveredFrom === undefined) return;
    const bounds = canvas.getBoundingClientRect();
    const height = coveredFrom - bounds.top;
    const ends = measuredSpan && drawnEnds(measuredSpan);
    const points = ends ? [ends.start, ends.end] : targetPoints(activeItem);
    if (points.length === 0 || height <= 0 || height >= bounds.height) return;
    const viewport = viewportRef.current;
    const ys = points.map((point) => point.y * viewport.scale + viewport.offsetY);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    // What is being measured has its distance written on it, which mustn't be half covered
    if (top >= 0 && bottom <= height - (ends ? 16 : 0)) return;
    viewport.offsetY += height / 2 - (top + bottom) / 2;
    renderRef.current();
  }, [activeItem, measuredSpan, coveredFrom]);

  // Pans to what to measure next when it is out of sight, as after measuring at the other end of the house
  const suggested = measureNext;
  const suggestedKey = suggested?.key;
  const shownSuggestionRef = useRef<string>(undefined);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || shownSuggestionRef.current === suggestedKey) return;
    shownSuggestionRef.current = suggestedKey;
    if (!suggested) return;
    const { start, end } = drawnEnds(suggested.span);
    const viewport = viewportRef.current;
    const x = ((start.x + end.x) / 2) * viewport.scale + viewport.offsetX;
    const y = ((start.y + end.y) / 2) * viewport.scale + viewport.offsetY;
    // The bottom is under the progress card on a phone
    const height = canvas.clientHeight - 170;
    if (x >= 0 && x <= canvas.clientWidth && y >= 0 && y <= height) return;
    viewport.offsetX += canvas.clientWidth / 2 - x;
    viewport.offsetY += height / 2 - y;
    renderRef.current();
  }, [suggested, suggestedKey]);

  return (
    <div className="plan-view-host">
      {baseMap && <BaseMap {...baseMap} rooms={plan?.getRoomsOnLevel(level) ?? []} version={version} level={level} />}
      <canvas className={`plan-view-2d${tool ? " is-drawing" : ""}`} ref={canvasRef} tabIndex={0} />
      {layerVisibility.compass && <Compass bearing={alignment?.reference.bearing ?? plan?.georeference?.bearing} />}
    </div>
  );
};
