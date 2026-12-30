import { Check, Minus, Move, Plus, RotateCcw, RotateCw } from "lucide-react";
import {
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
import { findPaper } from "../model/findPaper";
import { findTiles } from "../model/findTiles";
import { findTurn, type FoundTurn } from "../model/findTurn";
import { nameId } from "../model/idText";
import type { JsonMaterial, MaterialType } from "../model/json/Document";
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

const HANDLES = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => [x, y] as const)).filter(([x, y]) => x || y);
// As in PhotoDialog.css
const PANE_COLOUR = "#1c2733";
const PREVIEW_PX = 256;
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

/**
 * A picture with points on it to drag into place, which are given in units of the picture's own `size`. A finger anywhere
 * on it moves the nearest point, so that it needn't cover it, and moves it less far than it goes unless it goes quickly.
 */
const PointPicker = ({
  size,
  url,
  points,
  onMove,
  children,
}: {
  size: Size;
  /** The picture, for a closer look at it. */
  url: string | undefined;
  /** `look` is where to look closer while a point is dragged, if that isn't the point itself. */
  points: readonly { at: XY; look?: XY; label: string; content?: ReactNode }[];
  /** Moves a point to a place if it can go there, and returns where it is then. */
  onMove: (index: number, to: XY) => XY;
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
  const release = (event: PointerEvent) => {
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
            className={`photo-corner${held === index ? " is-held" : ""}`}
            aria-label={label}
            title={content ? label : undefined}
            style={{ left: percent(at[0], size.width), top: percent(at[1], size.height) }}
            value={at}
            across={size.width}
            onMove={([fromX, fromY], dx, dy) => onMove(index, [fromX + dx, fromY + dy])}
            onHold={(holding) => setHeld(holding ? index : undefined)}
          >
            {content}
          </Draggable>
        ))}
      </div>
      {heldPoint && url && (
        <Loupe size={size} url={url} at={heldPoint.look ?? heldPoint.at} side={loupeSide} width={pictureWidth} />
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

/** The straightened floor, with the area to repeat on it, which can be moved and resized but stays in the photo. */
const AreaPicker = ({
  straightened,
  area,
  onChange,
}: {
  straightened: StraightenedPhoto;
  area: FloorArea;
  onChange: (area: FloorArea) => void;
}) => {
  const { view } = straightened;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    drawPixels(canvasRef.current!, floorPicture(straightened, 1000));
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
  const drag = (x: number, y: number) => ({
    value: area,
    across: view.width,
    onMove: (from: FloorArea, dx: number, dy: number) => {
      // Along the edge of the photo, rather than stopping where it is reached
      const next = [resized(from, x, y, dx, dy), resized(from, x, y, dx, 0), resized(from, x, y, 0, dy)].find(
        (candidate) => isInPhoto(straightened, candidate),
      );
      if (next) onChange(next);
    },
  });
  return (
    <div className="photo-picture" style={{ "--aspect": view.width / view.height } as CSSProperties}>
      <canvas ref={canvasRef} />
      <Draggable
        as="div"
        className="photo-area"
        role="group"
        aria-label="Area to repeat"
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

/** How many tiles there are one way, with buttons to add and take away one. */
const TileCount = ({
  label,
  count,
  more,
  fewer,
  onChange,
}: {
  label: string;
  count: number;
  /** What each button would make it, or undefined if it can't. */
  more: TileGrid | undefined;
  fewer: TileGrid | undefined;
  onChange: (tiles: TileGrid) => void;
}) => (
  <div className="photo-field" role="group" aria-label={label}>
    <span>{label}</span>
    <div className="photo-count">
      <button
        type="button"
        className="button"
        aria-label="One fewer"
        disabled={!fewer}
        onClick={() => fewer && onChange(fewer)}
      >
        <Minus size={16} />
      </button>
      <output>{count}</output>
      <button
        type="button"
        className="button"
        aria-label="One more"
        disabled={!more}
        onClick={() => more && onChange(more)}
      >
        <Plus size={16} />
      </button>
    </div>
  </div>
);

/** How the texture looks repeated over a floor. */
const RepeatPreview = ({
  straightened,
  area,
  evenOutMarks,
}: {
  straightened: StraightenedPhoto;
  area: FloorArea;
  evenOutMarks: boolean;
}) => {
  const phone = usePhoneLayout();
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    // Once a drag pauses, or it would hold it up
    const timer = setTimeout(
      () => setUrl(pictureUrl(makeTexture(straightened, area, { evenOutMarks, maximum: PREVIEW_PX }))),
      60,
    );
    return () => clearTimeout(timer);
  }, [straightened, area, evenOutMarks]);
  const width = Math.max(1600, Math.ceil((area.width * 2) / 100) * 100);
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
          backgroundSize: `${percent(area.width, width)} ${percent(area.height, height)}`,
        }}
      />
    </div>
  );
};

/**
 * Makes a material from a photo, in three steps: marking something whose size is known, which gives the photo's scale
 * and straightens it, turning it to line up with any pattern, then choosing the area that is repeated. It can replace a material's texture instead, leaving the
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
  const [chosenTiled, setChosenTiled] = useState<boolean>();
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
  // Vinyl with a pattern but no tiles found may have some that weren't clear enough
  const tiled = chosenTiled ?? (firstTiles?.isFound || (type === "vinyl" && pattern !== "none"));
  // This would take out a pattern
  const evenOutMarks = evenOut && !tiled;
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
  /** What the texture is made of: the area chosen, or the grid of tiles once that has straightened the floor. */
  const chosen = useMemo(() => {
    if (!floor) return undefined;
    if (!tiled) return area && { straightened: floor, area };
    if (!tiles || !tileWidth || !tileHeight) return undefined;
    const size = { width: tileWidth * tiles.across, height: tileHeight * tiles.down };
    if (!(Math.min(size.width, size.height) >= MINIMUM_AREA_MM)) return undefined;
    return { straightened: straightenByTiles(floor, tiles, size), area: { x: 0, y: 0, ...size } };
  }, [floor, tiled, area, tiles, tileWidth, tileHeight]);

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
    if (!straightened || (area && tiles)) {
      choose();
      return;
    }
    look("Finding tiles…", () => {
      const turned = turnFloor(straightened, turn);
      if (!area) setArea(suggestedArea(turned));
      if (!tiles) {
        const found = findTiles(turned, isTileMarked);
        const grid = found ?? startingGrid(turned, isTileMarked);
        setTiles(grid);
        setFirstTiles(grid && { grid, isFound: !!found });
      }
      choose();
    });
  };
  const forgetArea = () => {
    setArea(undefined);
    setTiles(undefined);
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
  const sizeProblem = tiled
    ? !chosen && `What is repeated must be at least ${MINIMUM_AREA_MM} mm each way.`
    : badSize("width") || badSize("height")
      ? `The area must be at least ${MINIMUM_AREA_MM} mm each way, and stay within the photo.`
      : undefined;

  const choosePhoto = () =>
    pickPhoto((picked) => {
      setPhoto(undefined);
      setError(undefined);
      setArea(undefined);
      setTiles(undefined);
      setTileText({ width: "", height: "" });
      setTurn(0);
      setPattern(undefined);
      setSource({ file: picked, hasPaper: marked !== "other" });
    }, camera);

  const close = () => {
    if (!changed || window.confirm(replacing ? "Discard this new photo?" : "Discard this new material?")) onClose();
  };

  const save = async () => {
    if (!chosen || sizeProblem || saving) return;
    setSaving(true);
    try {
      const pixels = makeTexture(chosen.straightened, chosen.area, { evenOutMarks });
      const texture = textureFiles.add(type, await encodeTexture(pixels));
      const ids = plan.materials.map(({ id }) => id);
      const material: JsonMaterial = {
        ...(replacing ?? { id: nameId(shownName, ids) || nameId(type, ids), name: shownName.trim(), type }),
        plainColour: averageColour(pixels),
        texture: { file: texture, width: chosen.area.width, height: chosen.area.height },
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
            {step === 3 && tiled && floor && tiles ? (
              <TilePicker floor={floor} tiles={tiles} onChange={changeTiles} />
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
            )}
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
                    options={[["plain", "Plain"], ["tiled", "Tiled"]]} // prettier-ignore
                    value={tiled ? "tiled" : "plain"}
                    onChange={(value) => {
                      setChosenTiled(value === "tiled");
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
                          <TileCount
                            key={axis}
                            label={axis === "across" ? "Tiles across" : "Tiles down"}
                            count={tiles[axis]}
                            more={withMoreTiles(floor, tiles, axis, isTileMarked)}
                            fewer={withFewerTiles(tiles, axis)}
                            onChange={changeTiles}
                          />
                        ))}
                      </div>
                    </>
                  )}
                  {chosen && <RepeatPreview {...chosen} evenOutMarks={evenOutMarks} />}
                  {!tiled && (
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
                    {(["width", "height"] as const).map((side) =>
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
                  {tiled ? (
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
          <span>{step === 3 && !phone && "The light has been evened out and the edges joined"}</span>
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
            disabled={step < 3 ? !!looking || !photo || !!cornersProblem || !sized : !!sizeProblem || saving}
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
