import { Check } from "lucide-react";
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
  type FloorArea,
  type Pixels,
  type StraightenedPhoto,
  type XY,
} from "../model/photoTexture";
import type { Plan } from "../model/Plan";
import type { PlanEditor } from "../model/PlanEditor";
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
const PREVIEW_PX = 256;
const LOUPE_PX = 120;
const LOUPE_ZOOM = 3;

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
}) => {
  const [held, setHeld] = useState<number>();
  const outline = orderCorners(corners) ?? corners;
  const heldCorner = held === undefined ? undefined : corners[held];
  return (
    <div className="photo-picture" style={{ "--aspect": photo.width / photo.height } as CSSProperties}>
      <img src={url} alt="Your photo" draggable={false} />
      <svg viewBox={`0 0 ${photo.width} ${photo.height}`} aria-hidden="true">
        <polygon points={outline.map((corner) => corner.join()).join(" ")} />
      </svg>
      {corners.map(([x, y], index) => (
        <Draggable
          key={index}
          as="button"
          className="photo-corner"
          aria-label={`Corner ${index + 1}`}
          style={{ left: percent(x, photo.width), top: percent(y, photo.height) }}
          value={corners[index]}
          across={photo.width}
          onMove={([fromX, fromY], dx, dy) =>
            onChange(
              corners.map((corner, at) =>
                at === index ? [clamp(fromX + dx, 0, photo.width), clamp(fromY + dy, 0, photo.height)] : corner,
              ),
            )
          }
          onHold={(holding) => setHeld(holding ? index : undefined)}
        />
      ))}
      {heldCorner && <Loupe photo={photo} url={url} at={heldCorner} />}
    </div>
  );
};

/** A closer look at the corner being dragged, which a finger covers, in the corner of the photo away from it. */
const Loupe = ({ photo, url, at: [x, y] }: { photo: Pixels; url: string; at: XY }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => setWidth(ref.current!.closest(".photo-picture")!.getBoundingClientRect().width), []);
  const scale = (width / photo.width) * LOUPE_ZOOM;
  return (
    <div
      ref={ref}
      className={`photo-loupe${x < photo.width / 2 && y < photo.height / 2 ? " is-right" : ""}`}
      style={{
        width: LOUPE_PX,
        height: LOUPE_PX,
        backgroundImage: `url(${url})`,
        backgroundSize: `${photo.width * scale}px ${photo.height * scale}px`,
        backgroundPosition: `${LOUPE_PX / 2 - x * scale}px ${LOUPE_PX / 2 - y * scale}px`,
      }}
      aria-hidden="true"
    />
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
  readOnly,
  invalid,
  onChange,
}: {
  label: string;
  value: string;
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
      readOnly={readOnly}
      aria-invalid={invalid}
      onChange={(event) => onChange(event.target.value)}
    />
  </label>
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
 * Makes a material from a photo, in two steps: marking something whose size is known, which gives the photo's scale
 * and straightens it, then choosing the area that is repeated. It can replace a material's texture instead, leaving the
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
  const [file, setFile] = useState(initialFile);
  const [photo, setPhoto] = useState<{ pixels: Pixels; url: string }>();
  const [corners, setCorners] = useState<XY[]>([]);
  const [marked, setMarked] = useState<Marked>("a4");
  const [other, setOther] = useState({ width: "", height: "" });
  const [chosenType, setChosenType] = useState<MaterialType>("carpet");
  const [name, setName] = useState<string>();
  const [step, setStep] = useState<1 | 2>(1);
  const [area, setArea] = useState<FloorArea>();
  const [sizeText, setSizeText] = useState<{ width?: string; height?: string }>({});
  const [chosenEvenOut, setChosenEvenOut] = useState<boolean>();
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
    const url = URL.createObjectURL(file);
    readPhoto(file)
      .then((pixels) => {
        if (!current) return;
        const { width, height } = pixels;
        setPhoto({ pixels, url });
        setCorners([[0.35, 0.3], [0.65, 0.3], [0.65, 0.7], [0.35, 0.7]].map(([x, y]) => [x * width, y * height])); // prettier-ignore
      })
      .catch((reason: unknown) => {
        console.warn("Couldn't read the photo", reason);
        if (current) setError("This picture can't be opened. Choose a JPEG or PNG.");
      });
    return () => {
      current = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const requiredType = replacing?.type ?? requestedType;
  const type = requiredType ?? chosenType;
  const typeName = materialTypeNames[type];
  // Vinyl usually has a pattern, which this would take out
  const evenOutMarks = chosenEvenOut ?? type === "carpet";
  const suggestedName = place ? `${place} ${typeName.toLowerCase()}` : typeName;
  const shownName = name ?? suggestedName;
  const { width: markedWidth, height: markedHeight } = marked === "other" ? other : sheets[marked];
  const [width, height] = [Number(markedWidth), Number(markedHeight)];
  const sized = width > 0 && height > 0;
  const straightened = useMemo(
    () => (step === 2 && photo ? straightenPhoto(photo.pixels, corners, { width, height }) : undefined),
    [step, photo, corners, width, height],
  );

  const cornersProblem =
    corners.length > 0 && !orderCorners(corners) ? "The corners must make a shape with four sides." : undefined;

  const next = () => {
    if (!photo || cornersProblem || !sized) return;
    // The area is kept when coming back to it with nothing changed
    if (!area) setArea(suggestedArea(straightenPhoto(photo.pixels, corners, { width, height })!));
    setSizeText({});
    setStep(2);
  };
  const remark = () => {
    setArea(undefined);
    setChanged(true);
  };

  const changeArea = (nextArea: FloorArea) => {
    setArea(nextArea);
    setSizeText({});
    setChanged(true);
  };
  const withSize = (side: "width" | "height", text: string): FloorArea | undefined => {
    const value = Number(text);
    if (!area || !straightened || !(value >= MINIMUM_AREA_MM)) return undefined;
    const resized = { ...area, [side]: value };
    return isInPhoto(straightened, resized) ? resized : undefined;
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
  const sizeProblem =
    badSize("width") || badSize("height")
      ? `The area must be at least ${MINIMUM_AREA_MM} mm each way, and stay within the photo.`
      : undefined;

  const choosePhoto = () =>
    pickPhoto((picked) => {
      setPhoto(undefined);
      setError(undefined);
      setArea(undefined);
      setFile(picked);
    }, camera);

  const close = () => {
    if (!changed || window.confirm(replacing ? "Discard this new photo?" : "Discard this new material?")) onClose();
  };

  const save = async () => {
    if (!straightened || !area || sizeProblem || saving) return;
    setSaving(true);
    try {
      const pixels = makeTexture(straightened, area, { evenOutMarks });
      const texture = textureFiles.add(type, await encodeTexture(pixels));
      const ids = plan.materials.map(({ id }) => id);
      const material: JsonMaterial = {
        ...(replacing ?? { id: nameId(shownName, ids) || nameId(type, ids), name: shownName.trim(), type }),
        plainColour: averageColour(pixels),
        texture: { file: texture, width: area.width, height: area.height },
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

  const message = (text: string | undefined): ReactNode =>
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
        {(["Mark a known size", "Choose the area"] as const).map((label, index) => (
          <li
            key={label}
            aria-current={step === index + 1 ? "step" : undefined}
            className={step > index + 1 ? "is-done" : undefined}
          >
            <span aria-hidden="true">{step > index + 1 ? <Check size={12} strokeWidth={3} /> : index + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      <form
        className="photo-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (step === 1) next();
          else void save();
        }}
      >
        <div className="photo-body">
          <div className="photo-pane">
            {step === 2 && straightened && area ? (
              <AreaPicker straightened={straightened} area={area} onChange={changeArea} />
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
                  gives its real size.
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
            ) : (
              straightened &&
              area && (
                <>
                  <RepeatPreview straightened={straightened} area={area} evenOutMarks={evenOutMarks} />
                  <div className="photo-field">
                    <label className="photo-check">
                      <input
                        type="checkbox"
                        checked={evenOutMarks}
                        onChange={(event) => {
                          setChosenEvenOut(event.target.checked);
                          setChanged(true);
                        }}
                      />
                      Even out marks
                    </label>
                    <p>Hides stains and patches on a plain floor. Turn it off for a pattern.</p>
                  </div>
                  <div className="photo-pair">
                    {(["width", "height"] as const).map((side) => (
                      <NumberField
                        key={side}
                        label={side === "width" ? "Width" : "Length"}
                        value={sizeText[side] ?? String(area[side])}
                        invalid={badSize(side)}
                        onChange={(value) => typeSize(side, value)}
                      />
                    ))}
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
                  <p>
                    Use as large an area as fits well, so that it repeats less often, but keep{" "}
                    {marked === "other" ? "anything on the floor" : "the paper"} and any shadows out of it. For a
                    pattern, fit it to whole repeats.
                  </p>
                </>
              )
            )}
          </div>
        </div>
        <footer className="window-footer">
          <span>{step === 2 && !phone && "The light has been evened out and the edges joined"}</span>
          {step === 1 ? (
            <button type="button" className="button" onClick={phone ? choosePhoto : close}>
              {!phone ? "Cancel" : camera ? "Retake…" : "Other photo…"}
            </button>
          ) : (
            <button type="button" className="button" onClick={() => setStep(1)}>
              Back
            </button>
          )}
          <button
            type="submit"
            className="button is-primary"
            disabled={step === 1 ? !photo || !!cornersProblem || !sized : !!sizeProblem || saving}
          >
            {step === 1 ? "Next" : saving ? "Saving…" : replacing ? "Replace" : requiredType ? "Save and use" : "Save"}
          </button>
        </footer>
      </form>
    </dialog>
  );
};
