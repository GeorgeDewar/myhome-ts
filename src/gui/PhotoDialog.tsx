import { Check, Hand, Minus, Move, Plus, RotateCcw, RotateCw, Shuffle } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import {
  arrangements,
  findBoards,
  findBoardsAround,
  LEAST_BOARD_WIDTH_MM,
  MOST_BOARD_WIDTH_MM,
  toggleEnd,
  type Arrangement,
  moveEnd,
  moveJoint,
  type BoardEnds,
  type BoardLine,
  type MovedJoint,
  type FoundBoards,
} from "../model/findBoards";
import { findPaper } from "../model/findPaper";
import { findTiles } from "../model/findTiles";
import { findTurn, type FoundTurn } from "../model/findTurn";
import { nameId } from "../model/idText";
import type { JsonMaterial, MaterialType } from "../model/json/Document";
import { laidSize, layBoards, type BoardLayout } from "../model/layBoards";
import {
  averageColour,
  floorPicture,
  isInPhoto,
  makeTexture,
  MINIMUM_AREA_MM,
  orderCorners,
  straightenPhoto,
  suggestedArea,
  turnFloor,
  type FloorArea,
  type Pixels,
  type Size,
  withWideView,
  type StraightenedPhoto,
  type XY,
} from "../model/photoTexture";
import type { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
import {
  canPlaceTiles,
  measuredTile,
  startingGrid,
  straightenByTiles,
  tileLines,
  withFewerTiles,
  withMoreTiles,
  type TileAxis,
  type TileGrid,
} from "../model/tileFit";
import { textureFiles } from "../model/textureFiles";
import { materialTypeNames, pickPhoto } from "./newMaterial";
import { drawPixels, encodeTexture, pictureUrl, readPhoto } from "./photoImages";
import { usePhoneLayout } from "./usePhoneLayout";
import { WindowHeader } from "./WindowFrame";
import "./PhotoDialog.css";

const sheets = {
  a4: { name: "A4 sheet", width: "210", height: "297" },
  a3: { name: "A3 sheet", width: "297", height: "420" },
} as const;
type Marked = keyof typeof sheets | "other";

type FloorKind = "plain" | "tiled" | "boards";
const arrangementNames: Record<Arrangement, string> = {
  random: "Random",
  half: "Half",
  third: "Third",
  aligned: "Lined up",
};
const EDGE_ROOM_MM = 12;
type BoardCorrections = { isDown?: boolean; rows?: number; joints: readonly MovedJoint[]; ends: BoardEnds };
const NO_CORRECTIONS: BoardCorrections = { joints: [], ends: { added: [], removed: [] } };
// About how wide boards are, to start setting rows by hand from where none were found
const USUAL_BOARD_WIDTH_MM = 150;

const HANDLES = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => [x, y] as const)).filter(([x, y]) => x || y);
// As in PhotoDialog.css
const PANE_COLOUR = "#1c2733";
const PREVIEW_PX = 256;
// More, as it is of much more floor
const BOARDS_PREVIEW_PX = 1024;
// How long boards are taken to be until the user says, if there isn't a whole one to measure
const USUAL_BOARD_LENGTH_MM = 1200;
// How far a finger can stray in a tap, and how near to the end of a board one has to be to mean that end
const TAP_PX = 6;
const TAP_REACH_PX = 16;
const LOUPE_PX = 140;
const LOUPE_ZOOM = 5;
// How near a finger comes to the loupe before it moves out of the way
const LOUPE_CLEARANCE_PX = 45;
// How far a corner goes for each pixel a finger does: slowly, to place it exactly, as far as shows in the loupe as one
// pixel, and quickly, to get it across the photo, the whole way. Speeds are in pixels a millisecond.
const FINE_RATE = 1 / LOUPE_ZOOM;
const FINE_SPEED = 0.15;
const FULL_SPEED = 0.9;
const MAXIMUM_TURN = 45;
const DIAL_PX_PER_DEGREE = 12;

const clamp = (value: number, minimum: number, maximum: number) => Math.min(Math.max(value, minimum), maximum);
const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

const ARROWS: Record<string, XY> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/**
 * Something in a picture that is dragged, or moved with the arrow keys. `onMove` is given the value it had when it was
 * grabbed, and how far it is from there in the picture's own units, of which there are `across` over its width.
 */
const Draggable = <T,>({
  as: Element,
  value,
  across,
  onMove,
  onHold,
  ...rest
}: {
  as: "button" | "div";
  value: T;
  across: number;
  onMove: (from: T, dx: number, dy: number) => void;
  onHold?: (held: boolean) => void;
} & Omit<HTMLAttributes<HTMLElement>, "onPointerDown" | "onPointerMove" | "onLostPointerCapture" | "onKeyDown">) => {
  const grabbed = useRef<{ x: number; y: number; value: T }>(undefined);
  const handlers = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      grabbed.current = { x: event.clientX, y: event.clientY, value };
      onHold?.(true);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const from = grabbed.current;
      if (!from) return;
      event.stopPropagation();
      const picture = event.currentTarget.closest(".photo-picture")!.getBoundingClientRect();
      const unit = across / picture.width;
      onMove(from.value, (event.clientX - from.x) * unit, (event.clientY - from.y) * unit);
    },
    onLostPointerCapture: () => {
      grabbed.current = undefined;
      onHold?.(false);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const direction = ARROWS[event.key];
      if (!direction) return;
      event.preventDefault();
      event.stopPropagation();
      const step = Math.max(1, across / 1000) * (event.shiftKey ? 10 : 1);
      onMove(value, direction[0] * step, direction[1] * step);
    },
  };
  return Element === "button" ? (
    <button type="button" {...rest} {...handlers} />
  ) : (
    <div tabIndex={0} {...rest} {...handlers} />
  );
};

const MAXIMUM_ZOOM = 6;
/** How much the picture is zoomed in, and a set to put what to call when two fingers start to move it into. */
const ZoomContext = createContext<{ zoom: number; pinchStarts: Set<() => void> }>({ zoom: 1, pinchStarts: new Set() });

/** Calls something when two fingers start to move the picture, to take back what the first had begun. */
const usePinchStart = (onStart: () => void) => {
  const { pinchStarts } = useContext(ZoomContext);
  const latest = useRef(onStart);
  useEffect(() => {
    latest.current = onStart;
  });
  useEffect(() => {
    const start = () => latest.current();
    pinchStarts.add(start);
    return () => void pinchStarts.delete(start);
  }, [pinchStarts]);
};

/**
 * Zooms and moves the picture in it with two fingers, or with the mouse by scrolling and by dragging the background. Once
 * zoomed in, a button lets one finger or the mouse move it from anywhere, without taking hold of anything on it.
 */
const ZoomPane = ({ children }: { children: ReactNode }) => {
  const paneRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  // Kept here too, as several moves can come before it is drawn again
  const now = useRef(view);
  const [pinchStarts] = useState(() => new Set<() => void>());
  const fingers = useRef(new Map<number, XY>());
  /** Set from when a second finger is put down until all are lifted. */
  const isPinching = useRef(false);
  const dragged = useRef<{ id: number; at: XY }>(undefined);
  const [isHandOn, setHandOn] = useState(false);
  const isPanning = isHandOn && view.zoom > 1;

  /** Zooms by some times about a place on the screen, which then moves by a distance. */
  const change = (times: number, [px, py]: XY, [dx, dy]: XY) => {
    const pane = paneRef.current!.getBoundingClientRect();
    const picture = paneRef.current!.querySelector(".photo-picture")!.getBoundingClientRect();
    const { zoom, x, y } = now.current;
    const next = clamp(zoom * times, 1, MAXIMUM_ZOOM);
    const [fromX, fromY] = [px - pane.left - pane.width / 2, py - pane.top - pane.height / 2];
    // No further than its edges
    const within = (value: number, length: number, room: number) => {
      const most = Math.max(0, (length * (next / zoom) - room) / 2);
      return clamp(value, -most, most);
    };
    now.current = {
      zoom: next,
      x: within(fromX - (fromX - x) * (next / zoom) + dx, picture.width, pane.width),
      y: within(fromY - (fromY - y) * (next / zoom) + dy, picture.height, pane.height),
    };
    // At once, as the next change measures it
    flushSync(() => setView(now.current));
  };
  const latestChange = useRef(change);
  useEffect(() => {
    latestChange.current = change;
  });
  useEffect(() => {
    const pane = paneRef.current!;
    // Not through React, which couldn't keep the page from scrolling
    const scroll = (event: WheelEvent) => {
      event.preventDefault();
      const pixels = event.deltaY * (event.deltaMode === 0 ? 1 : 30);
      latestChange.current(Math.exp(-clamp(pixels, -120, 120) / 400), [event.clientX, event.clientY], [0, 0]);
    };
    pane.addEventListener("wheel", scroll, { passive: false });
    return () => pane.removeEventListener("wheel", scroll);
  }, []);

  const startDrag = (event: PointerEvent) => {
    if (event.button !== 0 || dragged.current) return;
    dragged.current = { id: event.pointerId, at: [event.clientX, event.clientY] };
  };
  const release = (event: PointerEvent) => {
    fingers.current.delete(event.pointerId);
    if (fingers.current.size === 0) isPinching.current = false;
    if (dragged.current?.id === event.pointerId) dragged.current = undefined;
  };
  const context = useMemo(() => ({ zoom: view.zoom, pinchStarts }), [view.zoom, pinchStarts]);
  return (
    <div
      ref={paneRef}
      className={`photo-zoom${isPanning ? " is-panning" : ""}`}
      style={{ "--zoom": view.zoom, "--pan-x": `${view.x}px`, "--pan-y": `${view.y}px` } as CSSProperties}
      onPointerDownCapture={(event) => {
        const isOnHand = event.target instanceof Element && !!event.target.closest(".photo-hand");
        const pan = () => {
          if (!isPanning || isOnHand) return;
          event.stopPropagation();
          startDrag(event);
          event.currentTarget.setPointerCapture(event.pointerId);
        };
        if (event.pointerType !== "touch") return pan();
        // One that was lifted without it being told
        if (event.isPrimary) {
          fingers.current.clear();
          isPinching.current = false;
        }
        fingers.current.set(event.pointerId, [event.clientX, event.clientY]);
        if (fingers.current.size < 2) return pan();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragged.current = undefined;
        if (isPinching.current) return;
        isPinching.current = true;
        for (const start of pinchStarts) start();
      }}
      onPointerMoveCapture={(event) => {
        const from = fingers.current.get(event.pointerId);
        if (!from) return;
        const to: XY = [event.clientX, event.clientY];
        const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
        fingers.current.set(event.pointerId, to);
        if (!isPinching.current) return;
        event.stopPropagation();
        if (!other) return;
        const apart = ([x, y]: XY) => Math.max(20, Math.hypot(x - other[0], y - other[1]));
        change(
          apart(to) / apart(from),
          [(from[0] + other[0]) / 2, (from[1] + other[1]) / 2],
          [(to[0] - from[0]) / 2, (to[1] - from[1]) / 2],
        );
      }}
      onPointerDown={(event) => {
        // Only what nothing in the picture took
        if (event.target instanceof Element && event.target.closest("button")) return;
        startDrag(event);
      }}
      onPointerMove={(event) => {
        const from = dragged.current;
        if (from?.id !== event.pointerId) return;
        const to: XY = [event.clientX, event.clientY];
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
          // Only once it is a drag, as the picture wouldn't be told of a click
          if (Math.hypot(to[0] - from.at[0], to[1] - from.at[1]) <= TAP_PX) return;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        change(1, to, [to[0] - from.at[0], to[1] - from.at[1]]);
        dragged.current = { id: from.id, at: to };
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <ZoomContext value={context}>{children}</ZoomContext>
      {view.zoom > 1 && (
        <button
          type="button"
          className="photo-hand"
          aria-label="Move the picture"
          title="Move the picture"
          aria-pressed={isHandOn}
          onClick={() => setHandOn(!isHandOn)}
        >
          <Hand size={20} />
        </button>
      )}
    </div>
  );
};

/**
 * A picture with points on it to drag into place, which are given in units of the picture's own `size`. A finger anywhere
 * on it moves the nearest point, so that it needn't cover it, and moves it less far than it goes unless it goes quickly.
 */
const PointPicker = ({
  size,
  url,
  points,
  onMove,
  isFine,
  onLetGo,
  onTap,
  children,
}: {
  size: Size;
  /** The picture, for a closer look at it. */
  url: string | undefined;
  /** `look` is where to look closer while a point is dragged, if that isn't the point itself. */
  points: readonly { at: XY; look?: XY; label: string; content?: ReactNode }[];
  /** Moves a point to a place if it can go there, and returns where it is then. */
  onMove: (index: number, to: XY) => XY;
  /** Whether there are many points, so they are drawn smaller. */
  isFine?: boolean;
  /** Called when a point is let go after moving it. */
  onLetGo?: () => void;
  /** Called with a place in the picture that was touched or clicked, rather than dragged, and the size of a pixel there. */
  onTap?: (at: XY, scale: number) => void;
  children: ReactNode;
}) => {
  const paneRef = useRef<HTMLDivElement>(null);
  const pictureRef = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<number>();
  const [loupeSide, setLoupeSide] = useState<"left" | "right">("left");
  const [pictureWidth, setPictureWidth] = useState(0);
  const finger = useRef<{ id: number; x: number; y: number; time: number; speed: number; point: number; at: XY }>(
    undefined,
  );
  const pressed = useRef<{ id: number; x: number; y: number; isDrag: boolean }>(undefined);
  const { zoom } = useContext(ZoomContext);
  const start = useRef<XY>(undefined);
  usePinchStart(() => {
    if (finger.current && start.current) onMove(finger.current.point, start.current);
    finger.current = undefined;
    pressed.current = undefined;
    setHeld(undefined);
  });
  const heldPoint = held === undefined ? undefined : points[held];

  // Keeps the loupe where it can be seen, away from the finger or pointer
  const clearLoupe = (event: PointerEvent, starting: boolean) => {
    const pane = paneRef.current!.getBoundingClientRect();
    const [x, y] = [event.clientX - pane.left, event.clientY - pane.top];
    const reach = LOUPE_PX + 8 + LOUPE_CLEARANCE_PX;
    if (starting) setLoupeSide(x < pane.width / 2 ? "right" : "left");
    else if (y < reach && x < reach && x < pane.width / 2) setLoupeSide("right");
    else if (y < reach && x > pane.width - reach && x > pane.width / 2) setLoupeSide("left");
  };
  const letGo = (event: PointerEvent) => {
    const from = pressed.current;
    if (from?.id !== event.pointerId) return;
    pressed.current = undefined;
    if (from.isDrag) return onLetGo?.();
    const picture = pictureRef.current!.getBoundingClientRect();
    const scale = size.width / picture.width;
    onTap?.([(event.clientX - picture.left) * scale, (event.clientY - picture.top) * scale], scale);
  };
  const release = (event: PointerEvent) => {
    letGo(event);
    if (finger.current?.id !== event.pointerId) return;
    finger.current = undefined;
    setHeld(undefined);
  };

  return (
    <div
      ref={paneRef}
      className="photo-marking"
      onPointerDownCapture={(event) => {
        clearLoupe(event, true);
        // One before it that was dragged may not have been seen to end
        if (event.button === 0 && (event.isPrimary || !pressed.current)) {
          pressed.current = { id: event.pointerId, x: event.clientX, y: event.clientY, isDrag: !onTap };
        }
        setPictureWidth(pictureRef.current!.getBoundingClientRect().width);
        if (event.pointerType === "mouse") return;
        event.stopPropagation();
        if (finger.current) return;
        const picture = pictureRef.current!.getBoundingClientRect();
        const scale = size.width / picture.width;
        const [x, y] = [(event.clientX - picture.left) * scale, (event.clientY - picture.top) * scale];
        const distances = points.map(({ at }) => Math.hypot(at[0] - x, at[1] - y));
        const point = distances.indexOf(Math.min(...distances));
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = points[point].at;
        finger.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          time: event.timeStamp,
          speed: 0,
          point,
          at: points[point].at,
        };
        setHeld(point);
      }}
      onPointerMoveCapture={(event) => {
        const press = pressed.current;
        if (press?.id === event.pointerId && !press.isDrag) {
          press.isDrag = Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_PX;
          if (!press.isDrag) return event.stopPropagation();
        }
        const from = finger.current;
        if (event.pointerType === "mouse") {
          if (held !== undefined) clearLoupe(event, false);
          return;
        }
        if (from?.id !== event.pointerId) return;
        clearLoupe(event, false);
        const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
        const elapsed = Math.max(1, event.timeStamp - from.time);
        // Smoothed over about 50 ms, as single events vary
        const recent = 1 - Math.exp(-elapsed / 50);
        const speed = from.speed + (Math.hypot(dx, dy) / elapsed - from.speed) * recent;
        const quickness = clamp((speed - FINE_SPEED) / (FULL_SPEED - FINE_SPEED), 0, 1);
        const rate = FINE_RATE + (1 - FINE_RATE) * quickness;
        const scale = (size.width / pictureRef.current!.getBoundingClientRect().width) * rate;
        finger.current = {
          ...from,
          x: event.clientX,
          y: event.clientY,
          time: event.timeStamp,
          speed,
          at: onMove(from.point, [from.at[0] + dx * scale, from.at[1] + dy * scale]),
        };
      }}
      onPointerUp={release}
      onLostPointerCapture={release}
    >
      <div ref={pictureRef} className="photo-picture" style={{ "--aspect": size.width / size.height } as CSSProperties}>
        {children}
        {points.map(({ at, label, content }, index) => (
          <Draggable
            key={label}
            as="button"
            className={`photo-corner${isFine ? " is-fine" : ""}${held === index ? " is-held" : ""}`}
            aria-label={label}
            title={content ? label : undefined}
            style={{ left: percent(at[0], size.width), top: percent(at[1], size.height) }}
            value={at}
            across={size.width}
            onMove={([fromX, fromY], dx, dy) => onMove(index, [fromX + dx, fromY + dy])}
            onHold={(holding) => setHeld(holding ? index : undefined)}
            onKeyUp={onLetGo}
          >
            {content}
          </Draggable>
        ))}
      </div>
      {heldPoint && url && (
        <Loupe
          size={size}
          url={url}
          at={heldPoint.look ?? heldPoint.at}
          side={loupeSide}
          width={pictureWidth * Math.min(1, 2 / zoom)}
        />
      )}
    </div>
  );
};

/** The photo, with four corners to put on something whose size is known. */
const CornerPicker = ({
  photo,
  url,
  corners,
  onChange,
}: {
  photo: Pixels;
  url: string;
  corners: readonly XY[];
  onChange: (corners: XY[]) => void;
}) => (
  <PointPicker
    size={photo}
    url={url}
    points={corners.map((at, index) => ({ at, label: `Corner ${index + 1}` }))}
    onMove={(index, [x, y]) => {
      const moved: XY = [clamp(x, 0, photo.width), clamp(y, 0, photo.height)];
      onChange(corners.map((corner, at) => (at === index ? moved : corner)));
      return moved;
    }}
  >
    <img src={url} alt="Your photo" draggable={false} />
    <svg viewBox={`0 0 ${photo.width} ${photo.height}`} aria-hidden="true">
      <polygon points={(orderCorners(corners) ?? corners).map((corner) => corner.join()).join(" ")} />
    </svg>
  </PointPicker>
);

const TILE_CORNERS = ["Top left corner", "Top right corner", "Bottom right corner", "Bottom left corner"];

/** The straightened floor, with the corners of a grid to put on its tiles, and a handle that moves all of the grid. */
const TilePicker = ({
  floor,
  tiles,
  onChange,
}: {
  floor: StraightenedPhoto;
  tiles: TileGrid;
  onChange: (tiles: TileGrid) => void;
}) => {
  const { view } = floor;
  const { corners } = tiles;
  const url = useMemo(() => pictureUrl(floorPicture(floor, 1400), PANE_COLOUR), [floor]);
  const inView = ([x, y]: XY): XY => [x - view.x, y - view.y];
  const middle = [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis], 0) / 4) as [number, number];

  const move = (index: number, to: XY): XY => {
    const from = index < 4 ? corners[index] : middle;
    const [dx, dy] = [to[0] + view.x - from[0], to[1] + view.y - from[1]];
    // Along the edge of the photo, rather than stopping where it is reached
    for (const [x, y] of [
      [dx, dy],
      [dx, 0],
      [0, dy],
    ]) {
      // prettier-ignore
      const moved = corners.map((corner, at): XY =>
        index === 4 || at === index ? [corner[0] + x, corner[1] + y] : corner,
      );
      if (!canPlaceTiles(floor, moved)) continue;
      onChange({ ...tiles, corners: moved });
      return inView([from[0] + x, from[1] + y]);
    }
    return inView(from);
  };

  return (
    <PointPicker
      size={view}
      url={url}
      points={[
        ...corners.map((corner, index) => ({ at: inView(corner), label: TILE_CORNERS[index] })),
        { at: inView(middle), look: inView(corners[0]), label: "Move the grid", content: <Move size={14} /> },
      ]}
      onMove={move}
    >
      <img src={url} alt="The straightened floor" draggable={false} />
      <svg viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} aria-hidden="true">
        <path
          d={tileLines(tiles)
            .map(([from, to]) => `M${from.join()}L${to.join()}`)
            .join("")}
        />
      </svg>
    </PointPicker>
  );
};

/** A closer look at a place in a picture, which is shown at the given width. */
const Loupe = ({
  size,
  url,
  at: [x, y],
  side,
  width,
}: {
  size: Size;
  url: string;
  at: XY;
  side: "left" | "right";
  width: number;
}) => {
  const scale = (width / size.width) * LOUPE_ZOOM;
  // Within its border
  const middle = LOUPE_PX / 2;
  return (
    <div
      className="photo-loupe"
      style={{
        [side]: 8,
        width: LOUPE_PX,
        height: LOUPE_PX,
        backgroundImage: `url(${url})`,
        backgroundSize: `${size.width * scale}px ${size.height * scale}px`,
        backgroundPosition: `${middle - x * scale}px ${middle - y * scale}px`,
      }}
      aria-hidden="true"
    />
  );
};

const roundTurn = (degrees: number) => clamp(Math.round(degrees * 10) / 10, -MAXIMUM_TURN, MAXIMUM_TURN);

/**
 * The straightened floor under a large crosshair, to line it up with. It is dragged to put a line of it under the
 * crosshair, and two fingers turn it, about the middle of the crosshair.
 */
const LineUpPicker = ({
  straightened,
  start = [0.5, 0.5],
  turn,
  onTurn,
}: {
  straightened: StraightenedPhoto;
  /** The place to start with in the middle of the crosshair, as parts of the view. */
  start?: XY;
  turn: number;
  onTurn: (degrees: number) => void;
}) => {
  const { view } = straightened;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** The place on the floor in the middle of the crosshair, as parts of the view. */
  const [middle, setMiddle] = useState<XY>(start);
  // Kept here too, as several moves can come before it is drawn again; the turn isn't rounded, so that none is lost
  const now = useRef<{ middle: XY; turn: number }>({ middle, turn });
  const pointers = useRef(new Map<number, XY>());
  useEffect(() => {
    drawPixels(canvasRef.current!, floorPicture(straightened, 1400));
  }, [straightened]);

  const move = (event: PointerEvent) => {
    const from = pointers.current.get(event.pointerId);
    if (!from) return;
    const to: XY = [event.clientX, event.clientY];
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, to);
    if (other) {
      const angle = ([x, y]: XY) => Math.atan2(y - other[1], x - other[0]);
      const change = ((angle(to) - angle(from)) * 180) / Math.PI;
      // The short way round
      now.current.turn = clamp(now.current.turn + (((change + 540) % 360) - 180), -MAXIMUM_TURN, MAXIMUM_TURN);
      onTurn(roundTurn(now.current.turn));
    }
    const share = other ? 0.5 : 1;
    const [dx, dy] = [(to[0] - from[0]) * share, (to[1] - from[1]) * share];
    const radians = (now.current.turn * Math.PI) / 180;
    const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
    const { offsetWidth, offsetHeight } = canvasRef.current!;
    const [x, y] = now.current.middle;
    now.current.middle = [
      clamp(x - (cos * dx + sin * dy) / offsetWidth, 0, 1),
      clamp(y - (cos * dy - sin * dx) / offsetHeight, 0, 1),
    ];
    setMiddle(now.current.middle);
  };
  const release = (event: PointerEvent) => pointers.current.delete(event.pointerId);

  return (
    <div
      className="photo-line-up"
      onPointerDown={(event) => {
        if (event.button !== 0 || pointers.current.size === 2) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        if (pointers.current.size === 0) now.current.turn = turn;
        pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
      }}
      onPointerMove={move}
      onPointerUp={release}
      onLostPointerCapture={release}
    >
      <canvas
        ref={canvasRef}
        style={
          {
            "--aspect": view.width / view.height,
            "--x": middle[0],
            "--y": middle[1],
            transform: `rotate(${turn}deg)`,
          } as CSSProperties
        }
      />
    </div>
  );
};

/** Turns the floor by dragging a strip of degrees, or with the buttons or arrow keys by a tenth of one. */
const TurnDial = ({ turn, onTurn }: { turn: number; onTurn: (degrees: number) => void }) => {
  const grabbed = useRef<{ x: number; turn: number }>(undefined);
  const button = (by: number, label: string, icon: ReactNode) => (
    <button
      type="button"
      className="button"
      aria-label={label}
      title={label}
      onClick={() => onTurn(roundTurn(turn + by))}
    >
      {icon}
    </button>
  );
  return (
    <div className="photo-field">
      <span>
        Turned{" "}
        <output>
          {turn === 0 ? "0" : `${Math.abs(turn).toFixed(1)}`}°
          {turn < 0 ? " anticlockwise" : turn > 0 ? " clockwise" : ""}
        </output>
      </span>
      <div className="photo-turn">
        {button(-0.1, "Turn a little anticlockwise", <RotateCcw size={16} />)}
        <div
          className="photo-dial"
          role="slider"
          tabIndex={0}
          aria-label="Turn"
          aria-valuemin={-MAXIMUM_TURN}
          aria-valuemax={MAXIMUM_TURN}
          aria-valuenow={turn}
          aria-valuetext={`${turn} degrees`}
          style={{ "--turn": `${turn * DIAL_PX_PER_DEGREE}px`, "--degree": `${DIAL_PX_PER_DEGREE}px` } as CSSProperties}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            grabbed.current = { x: event.clientX, turn };
          }}
          onPointerMove={(event) => {
            const from = grabbed.current;
            if (from) onTurn(roundTurn(from.turn + (event.clientX - from.x) / DIAL_PX_PER_DEGREE));
          }}
          onLostPointerCapture={() => (grabbed.current = undefined)}
          onKeyDown={(event) => {
            const direction = ARROWS[event.key];
            if (!direction) return;
            event.preventDefault();
            onTurn(roundTurn(turn + (direction[0] - direction[1]) * (event.shiftKey ? 1 : 0.1)));
          }}
        />
        {button(0.1, "Turn a little clockwise", <RotateCw size={16} />)}
      </div>
    </div>
  );
};

const polygon = (corners: readonly XY[]) => `M${corners.map((corner) => corner.join()).join("L")}Z`;

/** The lines around the boards that were found, with what isn't used of the area shaded. */
const BoardLines = ({
  view,
  boards: { area, pieces },
  joints,
  ends,
}: {
  view: FloorArea;
  boards: FoundBoards;
  joints: readonly BoardLine[];
  ends: readonly BoardLine[];
}) => (
  <svg
    className="photo-boards"
    viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <path
      fillRule="evenodd"
      d={`M${area.x},${area.y}h${area.width}v${area.height}h${-area.width}Z${pieces.map(({ corners }) => polygon(corners)).join("")}`}
    />
    {joints.map((line, index) => (
      <line key={index} {...line} />
    ))}
    {ends.map((line, index) => (
      <line key={index} className="is-end" {...line} />
    ))}
  </svg>
);

/** The straightened floor, with the joints and ends of the boards found on it to drag into place. */
const LinePicker = ({
  floor,
  boards,
  onMoveJoint,
  onMoveEnd,
  onTap,
}: {
  floor: StraightenedPhoto;
  boards: FoundBoards;
  onMoveJoint: (index: number, to: BoardLine) => void;
  onMoveEnd: (index: number, to: XY) => void;
  /** Called with a place on the floor, and how many millimetres there are to a pixel of the screen. */
  onTap: (place: XY, scale: number) => void;
}) => {
  const { view } = floor;
  const { isDown, area, boardWidth } = boards;
  const url = useMemo(() => pictureUrl(floorPicture(floor, 1800), PANE_COLOUR), [floor]);
  /** Where a line is while it is moved, until the boards have been found again with it there. */
  const [moved, setMoved] = useState<{ of: FoundBoards; kind: "joint" | "end"; index: number; line: BoardLine }>();
  const latest = useRef(moved);
  const moving = moved?.of === boards ? moved : undefined;
  const linesOf = (kind: "joint" | "end") =>
    (kind === "joint" ? boards.joints : boards.ends).map((line, index) =>
      moving?.kind === kind && moving.index === index ? moving.line : line,
    );
  const [joints, ends] = [linesOf("joint"), linesOf("end")];
  const inView = (x: number, y: number): XY => [x - view.x, y - view.y];

  // A joint has a point near each end of it, clear of the edge of the area
  const JOINT_PLACES = [0.06, 0.94];
  const along = ({ x1, y1, x2, y2 }: BoardLine, part: number): XY => [x1 + (x2 - x1) * part, y1 + (y2 - y1) * part];
  const points = [
    ...joints.flatMap((line, index) =>
      JOINT_PLACES.map((part, side) => ({
        kind: "joint" as const,
        index,
        side,
        at: inView(...along(line, part)),
        label: `Joint ${index + 1}, ${isDown ? ["top", "bottom"][side] : ["left", "right"][side]}`,
      })),
    ),
    ...ends.map((line, index) => ({
      kind: "end" as const,
      index,
      side: 0,
      at: inView(...along(line, 0.5)),
      label: `End of board ${index + 1}`,
    })),
  ];
  const move = (point: number, to: XY): XY => {
    const { kind, index, side, at } = points[point];
    const place: XY = [to[0] + view.x, to[1] + view.y];
    const line = (kind === "joint" ? joints : ends)[index];
    const set = (next: BoardLine) => {
      latest.current = { of: boards, kind, index, line: next };
      setMoved(latest.current);
    };
    if (kind === "end") {
      const by = isDown
        ? clamp(place[1], area.y + 1, area.y + area.height - 1) - at[1] - view.y
        : clamp(place[0], area.x + 1, area.x + area.width - 1) - at[0] - view.x;
      const [dx, dy] = isDown ? [0, by] : [by, 0];
      set({ x1: line.x1 + dx, y1: line.y1 + dy, x2: line.x2 + dx, y2: line.y2 + dy });
      return [at[0] + dx, at[1] + dy];
    }
    // Between the joints either side of it, from where it was found
    const axis = isDown ? 0 : 1;
    const found = along(boards.joints[index], JOINT_PLACES[side])[axis];
    const across = clamp(place[axis], found - boardWidth * 0.35, found + boardWidth * 0.35);
    const next: XY[] = JOINT_PLACES.map((part) => along(line, part));
    next[side] = isDown ? [across, next[side][1]] : [next[side][0], across];
    // Out to the edges of the area again
    const [first, last] = JOINT_PLACES;
    const at0 = (part: number) => [0, 1].map((of) => next[0][of] + ((next[1][of] - next[0][of]) * (part - first)) / (last - first)); // prettier-ignore
    const [[x1, y1], [x2, y2]] = [at0(0), at0(1)];
    set({ x1, y1, x2, y2 });
    return inView(...next[side]);
  };
  const letGo = () => {
    const done = latest.current;
    latest.current = undefined;
    if (done?.of !== boards) return;
    if (done.kind === "joint") onMoveJoint(done.index, done.line);
    else onMoveEnd(done.index, along(done.line, 0.5));
  };
  return (
    <PointPicker
      size={view}
      url={url}
      isFine
      points={points}
      onMove={move}
      onLetGo={letGo}
      onTap={([x, y], scale) => onTap([x + view.x, y + view.y], scale)}
    >
      <img src={url} alt="The straightened floor" draggable={false} />
      <BoardLines view={view} boards={boards} joints={joints} ends={ends} />
    </PointPicker>
  );
};

/** The straightened floor, with the area to repeat on it, which can be moved and resized but stays in the photo. */
const AreaPicker = ({
  straightened,
  area,
  label = "Area to repeat",
  boards,
  isLoose = false,
  onChange,
  onHold,
}: {
  straightened: StraightenedPhoto;
  area: FloorArea;
  label?: string;
  /** To show the lines of. */
  boards?: FoundBoards;
  /** Whether it can go past the edges of the photo. */
  isLoose?: boolean;
  onChange: (area: FloorArea) => void;
  onHold?: (held: boolean) => void;
}) => {
  const { view } = straightened;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    drawPixels(canvasRef.current!, floorPicture(straightened, 1600));
  }, [straightened]);

  const resized = (from: FloorArea, x: number, y: number, dx: number, dy: number): FloorArea => {
    if (x === 0 && y === 0) return { ...from, x: Math.round(from.x + dx), y: Math.round(from.y + dy) };
    const width = x === 0 ? from.width : Math.max(MINIMUM_AREA_MM, Math.round(from.width + x * dx));
    const height = y === 0 ? from.height : Math.max(MINIMUM_AREA_MM, Math.round(from.height + y * dy));
    return {
      x: x < 0 ? from.x + from.width - width : from.x,
      y: y < 0 ? from.y + from.height - height : from.y,
      width,
      height,
    };
  };
  const canBe = (candidate: FloorArea) =>
    isLoose
      ? candidate.x >= view.x &&
        candidate.y >= view.y &&
        candidate.x + candidate.width <= view.x + view.width &&
        candidate.y + candidate.height <= view.y + view.height
      : isInPhoto(straightened, candidate);
  /** The most of a distance it can go, so that it stops at an edge rather than before it. */
  const mostOf = (canGo: (part: number) => boolean) => {
    if (canGo(1)) return 1;
    let [least, most] = [0, 1];
    for (let step = 0; step < 12; step++) {
      const part = (least + most) / 2;
      if (canGo(part)) least = part;
      else most = part;
    }
    return least;
  };
  const grabbed = useRef<FloorArea>(undefined);
  usePinchStart(() => {
    if (grabbed.current) onChange(grabbed.current);
  });
  const drag = (x: number, y: number) => ({
    value: area,
    across: view.width,
    onHold: (held: boolean) => {
      grabbed.current = held ? area : undefined;
      onHold?.(held);
    },
    onMove: (from: FloorArea, dx: number, dy: number) => {
      // One way and then the other, to go along an edge that it has reached
      const partX = mostOf((part) => canBe(resized(from, x, y, dx * part, 0)));
      const partY = mostOf((part) => canBe(resized(from, x, y, dx * partX, dy * part)));
      onChange(resized(from, x, y, dx * partX, dy * partY));
    },
  });
  return (
    <div className="photo-picture" style={{ "--aspect": view.width / view.height } as CSSProperties}>
      <canvas ref={canvasRef} />
      {boards && <BoardLines view={view} boards={boards} joints={boards.joints} ends={boards.ends} />}
      <Draggable
        as="div"
        className="photo-area"
        role="group"
        aria-label={label}
        style={{
          left: percent(area.x - view.x, view.width),
          top: percent(area.y - view.y, view.height),
          width: percent(area.width, view.width),
          height: percent(area.height, view.height),
        }}
        {...drag(0, 0)}
      >
        <span>
          {area.width} × {area.height} mm
        </span>
        {HANDLES.map(([x, y]) => (
          <Draggable
            key={`${x} ${y}`}
            as="button"
            aria-label={`Move the ${[y < 0 ? "top" : y > 0 ? "bottom" : "", x < 0 ? "left" : x > 0 ? "right" : ""].filter(Boolean).join(" ")} edge`}
            style={{
              left: `${(x + 1) * 50}%`,
              top: `${(y + 1) * 50}%`,
              cursor: x === 0 ? "ns-resize" : y === 0 ? "ew-resize" : x === y ? "nwse-resize" : "nesw-resize",
            }}
            {...drag(x, y)}
          />
        ))}
      </Draggable>
    </div>
  );
};

const Segments = <T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) => (
  <div className="photo-field" role="group" aria-label={label}>
    <span>{label}</span>
    <div className="photo-segments">
      {options.map(([option, name]) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>
          {name}
        </button>
      ))}
    </div>
  </div>
);

const NumberField = ({
  label,
  value,
  placeholder,
  readOnly,
  invalid,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  readOnly?: boolean;
  invalid?: boolean;
  onChange: (value: string) => void;
}) => (
  <label className="photo-field">
    <span>
      {label} <span className="setting-unit">mm</span>
    </span>
    <input
      type="number"
      step="any"
      value={value}
      placeholder={placeholder}
      readOnly={readOnly}
      aria-invalid={invalid}
      onChange={(event) => onChange(event.target.value)}
    />
  </label>
);

/** How many of something there are, with buttons to add and take away one. */
const Count = ({
  label,
  count,
  onMore,
  onFewer,
}: {
  label: string;
  count: number;
  /** Left out when there can't be. */
  onMore: (() => void) | undefined;
  onFewer: (() => void) | undefined;
}) => (
  <div className="photo-field" role="group" aria-label={label}>
    <span>{label}</span>
    <div className="photo-count">
      <button type="button" className="button" aria-label="One fewer" disabled={!onFewer} onClick={onFewer}>
        <Minus size={16} />
      </button>
      <output>{count}</output>
      <button type="button" className="button" aria-label="One more" disabled={!onMore} onClick={onMore}>
        <Plus size={16} />
      </button>
    </div>
  </div>
);

/** How the texture looks repeated over a floor. */
const RepeatPreview = ({
  size,
  makePreview,
}: {
  /** In millimetres. */
  size: Size;
  makePreview: () => Pixels;
}) => {
  const phone = usePhoneLayout();
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    // Once a drag pauses, or it would hold it up
    const timer = setTimeout(() => setUrl(pictureUrl(makePreview())), 60);
    return () => clearTimeout(timer);
  }, [makePreview]);
  // Two of it across, unless that would make it too small to see
  const width = Math.max(1600, Math.ceil(Math.min(size.width * 2, 4000) / 100) * 100);
  const height = width * (phone ? 0.4375 : 0.75);
  return (
    <div className="photo-field">
      <span>
        Repeated over {width / 1000} × {Math.round(height / 100) / 10} m of floor
      </span>
      <div
        className="photo-repeat"
        style={{
          aspectRatio: `${width} / ${height}`,
          backgroundImage: url && `url(${url})`,
          backgroundSize: `${percent(size.width, width)} ${percent(size.height, height)}`,
        }}
      />
    </div>
  );
};

/**
 * Makes a material from a photo, in three steps: marking something whose size is known, which gives the photo's scale
 * and straightens it, turning it to line up with any pattern, then choosing the area, tiles or boards that the texture is made from. It can replace a material's texture instead, leaving the
 * rest of the material as it is.
 */
export const PhotoDialog = ({
  file: initialFile,
  type: requestedType,
  camera = false,
  replacing,
  place,
  plan,
  editor,
  onAdd,
  onClose,
}: {
  file: File;
  /** The type of material it has to be; left out, the user chooses. */
  type?: MaterialType;
  /** Whether the photo was taken for this, so that another would be too. */
  camera?: boolean;
  /** The material to give a new texture. */
  replacing?: JsonMaterial;
  /** The room it is for, if any. */
  place?: string;
  plan: Plan;
  editor: PlanEditor;
  onAdd: (material: JsonMaterial) => void;
  onClose: () => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const phone = usePhoneLayout();
  const [source, setSource] = useState({ file: initialFile, hasPaper: true });
  /** `paperFound` is undefined when paper wasn't looked for. */
  const [photo, setPhoto] = useState<{ pixels: Pixels; url: string; paperFound?: boolean }>();
  const [corners, setCorners] = useState<XY[]>([]);
  const [marked, setMarked] = useState<Marked>("a4");
  const [other, setOther] = useState({ width: "", height: "" });
  const [chosenType, setChosenType] = useState<MaterialType>("carpet");
  const [name, setName] = useState<string>();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [turn, setTurn] = useState(0);
  /** What was found to line up with, or "none"; undefined when it hasn't been looked for since the corners moved. */
  const [pattern, setPattern] = useState<FoundTurn | "none">();
  /** What is being looked for in the photo, for the button to say. */
  const [looking, setLooking] = useState<string>();
  const [area, setArea] = useState<FloorArea>();
  const [sizeText, setSizeText] = useState<{ width?: string; height?: string }>({});
  const [evenOut, setEvenOut] = useState(true);
  const [chosenKind, setChosenKind] = useState<FloorKind>();
  /** Where to take boards from, which is larger than for the others. */
  const [boardArea, setBoardArea] = useState<FloorArea>();
  /** What the user has said about the boards, where they weren't found as they are. */
  const [boardHints, setBoardHints] = useState<BoardCorrections>(NO_CORRECTIONS);
  /** Whether the area is being dragged, which looking for boards would hold up. */
  const [isAreaHeld, setAreaHeld] = useState(false);
  const [boardTool, setBoardTool] = useState<"area" | "lines">("area");
  const [boardText, setBoardText] = useState({ width: "", length: "" });
  const [chosenArrangement, setChosenArrangement] = useState<Arrangement>();
  const [shuffle, setShuffle] = useState(1);
  const [includeParts, setIncludeParts] = useState(false);
  /** The boards last found, and what they were looked for with. */
  const [boards, setBoards] = useState<{ request?: object; found?: FoundBoards }>({});
  const [areBoardsFirst, setBoardsFirst] = useState(false);
  const [tiles, setTiles] = useState<TileGrid>();
  /** The grid as it was first put, and whether that was on tiles found in the photo. */
  const [firstTiles, setFirstTiles] = useState<{ grid: TileGrid; isFound: boolean }>();
  const [tileText, setTileText] = useState({ width: "", height: "" });
  const [changed, setChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    let current = true;
    const { file, hasPaper } = source;
    const url = URL.createObjectURL(file);
    readPhoto(file)
      .then((pixels) => {
        if (!current) return;
        const { width, height } = pixels;
        const paper = hasPaper ? findPaper(pixels) : undefined;
        setPhoto({ pixels, url, paperFound: hasPaper ? !!paper : undefined });
        setCorners(paper ?? [[0.35, 0.3], [0.65, 0.3], [0.65, 0.7], [0.35, 0.7]].map(([x, y]) => [x * width, y * height])); // prettier-ignore
      })
      .catch((reason: unknown) => {
        console.warn("Couldn't read the photo", reason);
        if (current) setError("This picture can't be opened. Choose a JPEG or PNG.");
      });
    return () => {
      current = false;
      URL.revokeObjectURL(url);
    };
  }, [source]);

  const requiredType = replacing?.type ?? requestedType;
  const type = requiredType ?? chosenType;
  const typeName = materialTypeNames[type];
  // Vinyl with a pattern but no tiles or boards found may have some that weren't clear enough
  const foundKind: FloorKind = firstTiles?.isFound
    ? "tiled"
    : areBoardsFirst
      ? "boards"
      : type === "vinyl" && pattern !== "none"
        ? "tiled"
        : "plain";
  const kind = chosenKind ?? foundKind;
  const [tiled, boarded] = [kind === "tiled", kind === "boards"];
  const suggestedName = place ? `${place} ${typeName.toLowerCase()}` : typeName;
  const shownName = name ?? suggestedName;
  const { width: markedWidth, height: markedHeight } = marked === "other" ? other : sheets[marked];
  const [width, height] = [Number(markedWidth), Number(markedHeight)];
  const sized = width > 0 && height > 0;
  const straightened = useMemo(
    () => (step > 1 && photo ? straightenPhoto(photo.pixels, corners, { width, height }) : undefined),
    [step, photo, corners, width, height],
  );
  const floor = useMemo(
    () => (step === 3 && straightened ? turnFloor(straightened, turn) : undefined),
    [step, straightened, turn],
  );

  const isTileMarked = marked === "other";
  const measured = tiles && measuredTile(tiles);
  // What is typed is more exact than what is measured, and may have come from the packet
  const tileWidth = tileText.width === "" ? measured?.width : Number(tileText.width);
  const tileHeight = tileText.height === "" ? measured?.height : Number(tileText.height);

  const boardFloor = useMemo(() => floor && withWideView(floor), [floor]);
  const typedBoardWidth = boardText.width === "" ? undefined : Number(boardText.width);
  const isBoardWidthBad =
    typedBoardWidth !== undefined &&
    !(typedBoardWidth >= LEAST_BOARD_WIDTH_MM && typedBoardWidth <= MOST_BOARD_WIDTH_MM);
  const boardRequest = useMemo(
    () =>
      boarded && boardFloor && boardArea && !isBoardWidthBad
        ? { floor: boardFloor, area: boardArea, hints: { ...boardHints, boardWidth: typedBoardWidth } }
        : undefined,
    [boarded, boardFloor, boardArea, boardHints, typedBoardWidth, isBoardWidthBad],
  );
  /** The boards found first, to go by as the area is changed. */
  const firstBoards = useRef<FoundBoards>(undefined);
  useEffect(() => {
    if (!boardRequest || isAreaHeld) return undefined;
    // Once a drag pauses, or it would hold it up
    const timer = setTimeout(() => {
      const { floor: from, area: within, hints } = boardRequest;
      const found = findBoards(from, within, { ...hints, before: firstBoards.current });
      // What is set by hand may be wrong, so it isn't gone by afterwards
      if (hints.rows === undefined && hints.isDown === undefined) firstBoards.current ??= found;
      setBoards({ request: boardRequest, found });
    }, 150);
    return () => clearTimeout(timer);
  }, [boardRequest, isAreaHeld]);
  const areBoardsDown = boardHints.isDown ?? boards.found?.isDown ?? false;
  const boardRows = boardHints.rows ?? boards.found?.rows.count ?? 0;
  const areBoardsReady = !!boardRequest && boards.request === boardRequest;
  const foundBoards = useMemo(
    () =>
      boards.found && { ...boards.found, pieces: boards.found.pieces.filter(({ isWhole }) => isWhole || includeParts) },
    [boards.found, includeParts],
  );
  const hasPieces = !!foundBoards && foundBoards.pieces.length > 0;
  // What is typed for the width puts the photo's scale right, so what was measured along the boards goes with it
  const measuredLength =
    foundBoards?.boardLength &&
    Math.round(foundBoards.boardLength * ((typedBoardWidth ?? foundBoards.boardWidth) / foundBoards.boardWidth));
  const boardLength = boardText.length === "" ? (measuredLength ?? USUAL_BOARD_LENGTH_MM) : Number(boardText.length);
  const isBoardLengthBad = !(boardLength >= 100 && boardLength <= 6000);
  const arrangement = chosenArrangement ?? foundBoards?.arrangement ?? "random";

  /** What the texture is made of: the area chosen, the grid of tiles once that has straightened the floor, or boards. */
  const chosen = useMemo((): { size: Size; make: () => Pixels; makePreview: () => Pixels } | undefined => {
    if (!floor) return undefined;
    if (boarded) {
      if (!foundBoards || !hasPieces || isBoardWidthBad || isBoardLengthBad) return undefined;
      const boardWidth = typedBoardWidth ?? foundBoards.boardWidth;
      const layout: BoardLayout = { boardWidth, boardLength, arrangement, shuffle };
      return {
        size: laidSize(foundBoards, layout),
        make: () => layBoards(foundBoards, layout),
        makePreview: () => layBoards(foundBoards, layout, BOARDS_PREVIEW_PX),
      };
    }
    const from = (source: StraightenedPhoto, within: FloorArea, evenOutMarks: boolean) => ({
      size: { width: within.width, height: within.height },
      make: () => makeTexture(source, within, { evenOutMarks }),
      makePreview: () => makeTexture(source, within, { evenOutMarks, maximum: PREVIEW_PX }),
    });
    if (!tiled) return area && from(floor, area, evenOut);
    if (!tiles || !tileWidth || !tileHeight) return undefined;
    const size = { width: tileWidth * tiles.across, height: tileHeight * tiles.down };
    if (!(Math.min(size.width, size.height) >= MINIMUM_AREA_MM)) return undefined;
    // Evening out marks would take out the pattern
    return from(straightenByTiles(floor, tiles, size), { x: 0, y: 0, ...size }, false);
  }, [
    floor,
    boarded,
    foundBoards,
    hasPieces,
    isBoardWidthBad,
    isBoardLengthBad,
    typedBoardWidth,
    boardLength,
    arrangement,
    shuffle,
    tiled,
    area,
    evenOut,
    tiles,
    tileWidth,
    tileHeight,
  ]);

  const cornersProblem =
    corners.length > 0 && !orderCorners(corners) ? "The corners must make a shape with four sides." : undefined;

  /** Looks for something in the photo once the button has been drawn saying so, as it can take a second or two on a phone. */
  const look = (what: string, find: () => void) => {
    setLooking(what);
    requestAnimationFrame(() =>
      setTimeout(() => {
        find();
        setLooking(undefined);
      }),
    );
  };
  const next = () => {
    if (!photo || cornersProblem || !sized || looking) return;
    if (step === 1) {
      if (pattern) {
        setStep(2);
        return;
      }
      look("Lining up…", () => {
        const found = findTurn(straightenPhoto(photo.pixels, corners, { width, height })!, isTileMarked);
        if (found) setTurn(found.degrees);
        setPattern(found ?? "none");
        setStep(2);
      });
      return;
    }
    const choose = () => {
      setSizeText({});
      setStep(3);
    };
    // The area is kept when coming back to it with nothing changed
    if (!straightened || (area && tiles && boardArea)) {
      choose();
      return;
    }
    look("Finding the pattern…", () => {
      const turned = turnFloor(straightened, turn);
      const suggested = suggestedArea(turned);
      if (!area) setArea(suggested);
      const found = tiles ? undefined : findTiles(turned, isTileMarked);
      if (!boardArea) {
        const around = found ? undefined : findBoardsAround(withWideView(turned), isTileMarked);
        firstBoards.current = around;
        setBoards({ found: around });
        setBoardsFirst(!!around);
        setBoardArea(around?.area ?? suggested);
      }
      if (!tiles) {
        const grid = found ?? startingGrid(turned, isTileMarked);
        setTiles(grid);
        setFirstTiles(grid && { grid, isFound: !!found });
      }
      choose();
    });
  };
  const forgetFloor = () => {
    setArea(undefined);
    setTiles(undefined);
    setBoardArea(undefined);
    setBoards({});
    setBoardHints(NO_CORRECTIONS);
  };
  const forgetArea = () => {
    forgetFloor();
    setChanged(true);
  };
  const remark = () => {
    setPattern(undefined);
    forgetArea();
  };

  const changeTurn = (degrees: number) => {
    if (degrees === turn) return;
    setTurn(degrees);
    forgetArea();
  };
  const changeArea = (nextArea: FloorArea) => {
    setArea(nextArea);
    setSizeText({});
    setChanged(true);
  };
  const changeTiles = (nextTiles: TileGrid) => {
    setTiles(nextTiles);
    setChanged(true);
  };
  const changeBoardArea = (nextArea: FloorArea) => {
    setBoardArea(nextArea);
    setChanged(true);
  };
  /** Sets how many rows there are by hand, starting from those found, from the first joint to the last. */
  const setRows = (rows: number) => {
    if (boardHints.rows === undefined && foundBoards) setBoardArea(foundBoards.rows.area);
    // Those moved were between other rows
    setBoardHints({ ...boardHints, joints: [], isDown: areBoardsDown, rows });
    setChanged(true);
  };
  const usualRows = () => {
    const across = areBoardsDown ? boardArea!.width : boardArea!.height;
    return Math.max(1, Math.round(across / (typedBoardWidth ?? USUAL_BOARD_WIDTH_MM)));
  };
  /** Goes back to finding the boards, without what was set by hand. */
  const findAgain = () => {
    if (boardHints.rows !== undefined && boardArea && boardFloor) {
      // With room for the joints that its edges were put on to be found
      const { view } = boardFloor;
      const [left, top] = [Math.max(view.x, boardArea.x - EDGE_ROOM_MM), Math.max(view.y, boardArea.y - EDGE_ROOM_MM)];
      const right = Math.min(view.x + view.width, boardArea.x + boardArea.width + EDGE_ROOM_MM);
      const bottom = Math.min(view.y + view.height, boardArea.y + boardArea.height + EDGE_ROOM_MM);
      setBoardArea({ x: left, y: top, width: right - left, height: bottom - top });
    }
    setBoardHints(NO_CORRECTIONS);
    setChanged(true);
  };
  const correct = (corrections: Partial<BoardCorrections>) => {
    setBoardHints({ ...boardHints, ...corrections });
    setChanged(true);
  };
  const tapBoards = (place: XY, scale: number) => {
    if (!foundBoards || !areBoardsReady) return;
    correct({ ends: toggleEnd(foundBoards, boardHints.ends, place, TAP_REACH_PX * scale) });
  };
  const changeTo = (nextTiles: TileGrid | undefined) => nextTiles && (() => changeTiles(nextTiles));
  const withSize = (side: "width" | "height", text: string): FloorArea | undefined => {
    const value = Number(text);
    if (!area || !floor || !(value >= MINIMUM_AREA_MM)) return undefined;
    const resized = { ...area, [side]: value };
    return isInPhoto(floor, resized) ? resized : undefined;
  };
  const typeSize = (side: "width" | "height", text: string) => {
    const resized = withSize(side, text);
    if (resized) changeArea(resized);
    setSizeText({ ...sizeText, [side]: text });
  };
  const badSize = (side: "width" | "height") => {
    const text = sizeText[side];
    return text !== undefined && !withSize(side, text);
  };
  const sizeProblem = boarded
    ? isBoardWidthBad
      ? `Boards must be from ${LEAST_BOARD_WIDTH_MM} to ${MOST_BOARD_WIDTH_MM} mm wide.`
      : isBoardLengthBad
        ? "Boards must be from 100 to 6000 mm long."
        : undefined
    : tiled
      ? !chosen && `What is repeated must be at least ${MINIMUM_AREA_MM} mm each way.`
      : badSize("width") || badSize("height")
        ? `The area must be at least ${MINIMUM_AREA_MM} mm each way, and stay within the photo.`
        : undefined;

  const choosePhoto = () =>
    pickPhoto((picked) => {
      setPhoto(undefined);
      setError(undefined);
      forgetFloor();
      setTileText({ width: "", height: "" });
      setBoardText({ width: "", length: "" });
      setChosenArrangement(undefined);
      setIncludeParts(false);
      setTurn(0);
      setPattern(undefined);
      setSource({ file: picked, hasPaper: marked !== "other" });
    }, camera);

  const close = () => {
    if (!changed || window.confirm(replacing ? "Discard this new photo?" : "Discard this new material?")) onClose();
  };

  const save = async () => {
    if (!chosen || sizeProblem || saving || (boarded && !areBoardsReady)) return;
    setSaving(true);
    try {
      const pixels = chosen.make();
      const texture = textureFiles.add(type, await encodeTexture(pixels));
      const ids = plan.materials.map(({ id }) => id);
      const material: JsonMaterial = {
        ...(replacing ?? { id: nameId(shownName, ids) || nameId(type, ids), name: shownName.trim(), type }),
        plainColour: averageColour(pixels),
        texture: { file: texture, ...chosen.size },
      };
      const result = editor.saveMaterial(material, replacing);
      if (!result.ok) {
        setError(result.error);
        setSaving(false);
        return;
      }
      onAdd(material);
      onClose();
    } catch (reason) {
      console.error("Couldn't make the texture", reason);
      setError("The texture couldn't be made. Try another photo.");
      setSaving(false);
    }
  };

  const message = (text: string | false | undefined): ReactNode =>
    text && (
      <p className="setting-error" role="alert">
        {text}
      </p>
    );

  const picture =
    step === 3 && tiled && floor && tiles ? (
      <TilePicker floor={floor} tiles={tiles} onChange={changeTiles} />
    ) : step === 3 && boarded && boardFloor && boardArea ? (
      boardTool === "lines" && foundBoards ? (
        <LinePicker
          floor={boardFloor}
          boards={foundBoards}
          onMoveJoint={(index, to) => correct({ joints: moveJoint(foundBoards, boardHints.joints, index, to) })}
          onMoveEnd={(index, to) => correct({ ends: moveEnd(foundBoards, boardHints.ends, index, to) })}
          onTap={tapBoards}
        />
      ) : (
        <AreaPicker
          straightened={boardFloor}
          area={boardArea}
          label="Area to take boards from"
          boards={areBoardsReady || !boards.request ? foundBoards : undefined}
          isLoose
          onChange={changeBoardArea}
          onHold={setAreaHeld}
        />
      )
    ) : step === 3 && floor && area ? (
      <AreaPicker straightened={floor} area={area} onChange={changeArea} />
    ) : step === 2 && straightened ? (
      <LineUpPicker
        straightened={straightened}
        start={pattern && pattern !== "none" ? pattern.crossing : undefined}
        turn={turn}
        onTurn={changeTurn}
      />
    ) : photo ? (
      <CornerPicker
        photo={photo.pixels}
        url={photo.url}
        corners={corners}
        onChange={(moved) => {
          setCorners(moved);
          remark();
        }}
      />
    ) : (
      <p>{error ? "" : "Opening the photo…"}</p>
    );

  return (
    <dialog
      ref={dialogRef}
      className="settings-dialog settings-fields photo-dialog"
      aria-labelledby="photo-dialog-title"
      onCancel={(event) => {
        // A file chooser that is cancelled says so in the same way
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
    >
      <WindowHeader
        id="photo-dialog-title"
        title={replacing ? "Replace photo" : phone ? "New material" : "New material from photo"}
        context={replacing ? replacing.name : requiredType ? `${typeName}${place ? ` for ${place}` : ""}` : undefined}
        closeLabel="Close"
        onClose={close}
      />
      <ol className="photo-steps">
        {(phone ? ["Mark size", "Line up", "Choose area"] : ["Mark a known size", "Line it up", "Choose the area"]).map(
          (label, index) => (
            <li
              key={label}
              aria-current={step === index + 1 ? "step" : undefined}
              className={step > index + 1 ? "is-done" : undefined}
            >
              <span aria-hidden="true">{step > index + 1 ? <Check size={12} strokeWidth={3} /> : index + 1}</span>
              {label}
            </li>
          ),
        )}
      </ol>
      <form
        className="photo-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (step < 3) next();
          else void save();
        }}
      >
        <div className="photo-body">
          <div className="photo-pane">
            {step === 2 ? picture : <ZoomPane key={`${step} ${kind} ${photo?.url}`}>{picture}</ZoomPane>}
          </div>
          <div className="photo-side">
            {step === 1 ? (
              <>
                {marked !== "other" && photo?.paperFound !== undefined && (
                  <p className="photo-found" role="status">
                    {photo.paperFound
                      ? "Paper found. Check the corners."
                      : "The paper couldn’t be found. Drag the corners onto it."}
                  </p>
                )}
                {!requiredType && (
                  <Segments
                    label="Type"
                    options={Object.entries(materialTypeNames) as [MaterialType, string][]}
                    value={chosenType}
                    onChange={setChosenType}
                  />
                )}
                <Segments
                  label="What have you marked?"
                  options={[["a4", sheets.a4.name], ["a3", sheets.a3.name], ["other", "Other"]]} // prettier-ignore
                  value={marked}
                  onChange={(value) => {
                    setMarked(value);
                    remark();
                  }}
                />
                <div className="photo-pair">
                  {(["width", "height"] as const).map((side) => (
                    <NumberField
                      key={side}
                      label={side === "width" ? "Width" : "Length"}
                      value={side === "width" ? markedWidth : markedHeight}
                      readOnly={marked !== "other"}
                      onChange={(value) => {
                        setOther({ ...other, [side]: value });
                        remark();
                      }}
                    />
                  ))}
                </div>
                {message(cornersProblem)}
                {message(error)}
                <p>
                  Drag the corners onto something flat on the floor whose size you know. It straightens the picture and
                  gives its real size.{phone && " Drag slowly to place them exactly; your finger needn’t be on them."}
                </p>
                <p>For tiles or planks, choose Other and mark one of them.</p>
                {!phone && (
                  <div>
                    <button type="button" className="button" onClick={choosePhoto}>
                      {camera ? "Retake photo…" : "Choose another photo…"}
                    </button>
                  </div>
                )}
              </>
            ) : step === 2 ? (
              <>
                {(pattern === "none" || pattern?.degrees === turn) && (
                  <p className="photo-found" role="status">
                    {pattern === "none"
                      ? "No pattern found to line up with. A plain floor needs no turning."
                      : "Lined up with the pattern. Check it against the crosshair."}
                  </p>
                )}
                <TurnDial turn={turn} onTurn={changeTurn} />
                <p>
                  Drag the picture to put a line of the floor under the crosshair, such as a joint between tiles, and
                  turn it if they don’t line up{phone ? ", with the strip or two fingers" : ""}.
                </p>
                <p>If one line of the crosshair fits but the other doesn’t, go back and check the corners.</p>
              </>
            ) : (
              floor &&
              area && (
                <>
                  <Segments
                    label="Floor"
                    options={[["plain", "Plain"], ["tiled", "Tiled"], ["boards", "Boards"]]} // prettier-ignore
                    value={kind}
                    onChange={(value) => {
                      setChosenKind(value);
                      setChanged(true);
                    }}
                  />
                  {tiled && tiles && (
                    <>
                      {firstTiles && firstTiles.grid === tiles && (
                        <p className="photo-found" role="status">
                          {firstTiles.isFound
                            ? "Tiles found. Check the corners."
                            : "No tiles found. Put the corners in place by hand."}
                        </p>
                      )}
                      <p>
                        Put the corners where the joints meet, around {tiles.across} × {tiles.down} tiles. Use + and −
                        to take in more or fewer.
                      </p>
                      <div className="photo-pair">
                        {(["across", "down"] as TileAxis[]).map((axis) => (
                          <Count
                            key={axis}
                            label={axis === "across" ? "Tiles across" : "Tiles down"}
                            count={tiles[axis]}
                            onMore={changeTo(withMoreTiles(floor, tiles, axis, isTileMarked))}
                            onFewer={changeTo(withFewerTiles(tiles, axis))}
                          />
                        ))}
                      </div>
                    </>
                  )}
                  {boarded && (
                    <>
                      <p className="photo-found" role="status">
                        {!areBoardsReady && boards.request
                          ? "Finding boards…"
                          : !foundBoards
                            ? "No boards found here. Move the area, or set the rows by hand below."
                            : boardHints.rows === undefined
                              ? "Boards found. Check the lines against the joints."
                              : "Rows set by hand. Put the lines on the joints."}
                      </p>
                      <Segments
                        label="Adjust"
                        options={[["area", "Area"], ["lines", "Lines"]]} // prettier-ignore
                        value={foundBoards ? boardTool : "area"}
                        onChange={setBoardTool}
                      />
                      {boardTool === "lines" && foundBoards ? (
                        <p>
                          Drag the lines onto the joints between boards. {phone ? "Tap" : "Click"} the end of a board to
                          take it away, or {phone ? "tap" : "click"} where one is missing. {phone ? "Pinch" : "Scroll"}{" "}
                          to zoom in, then use the hand to move around.
                        </p>
                      ) : (
                        <p>
                          Drag the area over as many whole boards as you can, away from any glare. The darker parts of
                          it aren’t used.
                        </p>
                      )}
                      {foundBoards && (
                        <div className="photo-field">
                          <label className="photo-check">
                            <input
                              type="checkbox"
                              checked={includeParts}
                              onChange={(event) => {
                                setIncludeParts(event.target.checked);
                                setChanged(true);
                              }}
                            />
                            Include part boards
                          </label>
                        </div>
                      )}
                      {areBoardsReady && foundBoards && !hasPieces && (
                        <p className="setting-error" role="alert">
                          {includeParts
                            ? "There aren’t any clear boards in the area."
                            : "There aren’t any whole boards in the area. Make it larger, mark their ends under Lines, or include part boards."}
                        </p>
                      )}
                    </>
                  )}
                  {chosen && <RepeatPreview size={chosen.size} makePreview={chosen.makePreview} />}
                  {boarded && chosen && (
                    <div>
                      <button
                        type="button"
                        className="button photo-shuffle"
                        onClick={() => {
                          setShuffle(shuffle + 1);
                          setChanged(true);
                        }}
                      >
                        <Shuffle size={16} /> Shuffle
                      </button>
                    </div>
                  )}
                  {kind === "plain" && (
                    <div className="photo-field">
                      <label className="photo-check">
                        <input
                          type="checkbox"
                          checked={evenOut}
                          onChange={(event) => {
                            setEvenOut(event.target.checked);
                            setChanged(true);
                          }}
                        />
                        Even out marks
                      </label>
                      <p>Hides stains and patches. Turn it off for a floor with any pattern.</p>
                    </div>
                  )}
                  <div className="photo-pair">
                    {boarded &&
                      (["width", "length"] as const).map((side) => (
                        <NumberField
                          key={`board ${side}`}
                          label={side === "width" ? "Board width" : "Board length"}
                          value={boardText[side]}
                          placeholder={String(
                            side === "width"
                              ? (foundBoards?.boardWidth ?? "")
                              : (measuredLength ?? (foundBoards ? USUAL_BOARD_LENGTH_MM : "")),
                          )}
                          invalid={side === "width" ? isBoardWidthBad : isBoardLengthBad}
                          onChange={(value) => {
                            setBoardText({ ...boardText, [side]: value });
                            setChanged(true);
                          }}
                        />
                      ))}
                    {(boarded ? [] : (["width", "height"] as const)).map((side) =>
                      tiled ? (
                        <NumberField
                          key={`tile ${side}`}
                          label={side === "width" ? "Tile width" : "Tile length"}
                          value={tileText[side]}
                          placeholder={String(measured?.[side] ?? "")}
                          invalid={!!sizeProblem}
                          onChange={(value) => {
                            setTileText({ ...tileText, [side]: value });
                            setChanged(true);
                          }}
                        />
                      ) : (
                        <NumberField
                          key={side}
                          label={side === "width" ? "Width" : "Length"}
                          value={sizeText[side] ?? String(area[side])}
                          invalid={badSize(side)}
                          onChange={(value) => typeSize(side, value)}
                        />
                      ),
                    )}
                  </div>
                  {message(sizeProblem)}
                  {boarded && (
                    <>
                      {hasPieces && !measuredLength && boardText.length === "" && (
                        <p>There isn’t a whole board in the area to measure, so type how long they are.</p>
                      )}
                      <Segments
                        label="Arrangement"
                        options={arrangements.map((option) => [option, arrangementNames[option]] as const)}
                        value={arrangement}
                        onChange={(value) => {
                          setChosenArrangement(value);
                          setChanged(true);
                        }}
                      />
                      <div className="photo-pair">
                        <Segments
                          label="Boards run"
                          options={[["across", "Across"], ["down", "Down"]]} // prettier-ignore
                          value={areBoardsDown ? "down" : "across"}
                          onChange={(value) => {
                            setBoardHints({ ...NO_CORRECTIONS, isDown: value === "down" });
                            setChanged(true);
                          }}
                        />
                        <Count
                          label="Rows"
                          count={boardRows}
                          onMore={() => setRows(boardRows > 0 ? boardRows + 1 : usualRows())}
                          onFewer={boardRows > 1 ? () => setRows(boardRows - 1) : undefined}
                        />
                      </div>
                      {boardHints !== NO_CORRECTIONS && (
                        <div>
                          <button type="button" className="button" onClick={findAgain}>
                            Find boards again
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  {!replacing && (
                    <label className="photo-field">
                      <span>Name</span>
                      <input
                        value={shownName}
                        onChange={(event) => {
                          setName(event.target.value);
                          setError(undefined);
                        }}
                      />
                    </label>
                  )}
                  {message(error)}
                  {boarded ? (
                    <p>A new floor is laid from the boards in the photo, so it won’t match yours board for board.</p>
                  ) : tiled ? (
                    <p>
                      Use as many tiles as fit well, so that they repeat less often. If you know a tile’s real size,
                      type it in. Where the pattern takes several tiles to repeat, put the corners around all of them.
                    </p>
                  ) : (
                    <p>
                      Use as large an area as fits well, so that it repeats less often, but keep{" "}
                      {marked === "other" ? "anything on the floor" : "the paper"} and any shadows out of it.
                    </p>
                  )}
                </>
              )
            )}
          </div>
        </div>
        <footer className="window-footer">
          <span>{step === 3 && !phone && !boarded && "The light has been evened out and the edges joined"}</span>
          {step === 1 ? (
            <button type="button" className="button" onClick={phone ? choosePhoto : close}>
              {!phone ? "Cancel" : camera ? "Retake…" : "Other photo…"}
            </button>
          ) : (
            <button type="button" className="button" onClick={() => setStep(step === 3 ? 2 : 1)}>
              Back
            </button>
          )}
          <button
            type="submit"
            className="button is-primary"
            disabled={
              step < 3
                ? !!looking || !photo || !!cornersProblem || !sized
                : !!sizeProblem || saving || (boarded && (!areBoardsReady || !chosen))
            }
          >
            {looking
              ? looking
              : step < 3
                ? "Next"
                : saving
                  ? "Saving…"
                  : replacing
                    ? "Replace"
                    : requiredType
                      ? "Save and use"
                      : "Save"}
          </button>
        </footer>
      </form>
    </dialog>
  );
};
