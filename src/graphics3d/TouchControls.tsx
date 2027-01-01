import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { joystickState, type TouchMovement } from "./touchMovement";
import "./TouchControls.css";

/** A control whose knob follows the finger, moving the camera faster the further it is pushed, and springs back. */
const Joystick = ({
  className,
  label,
  vertical = false,
  onPush,
  children,
}: {
  className: string;
  label: string;
  /** Whether the knob only goes up and down */
  vertical?: boolean;
  /** How far the knob is pushed right and up, each from -1 to 1 */
  onPush: (right: number, up: number) => void;
  children?: ReactNode;
}) => {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const pointerRef = useRef<number>(undefined);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== event.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const state = joystickState(
      vertical ? 0 : event.clientX - bounds.left - bounds.width / 2,
      event.clientY - bounds.top - bounds.height / 2,
    );
    setKnob(state.knob);
    onPush(state.right, state.forward);
  };
  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== event.pointerId) return;
    pointerRef.current = undefined;
    setKnob({ x: 0, y: 0 });
    onPush(0, 0);
  };

  return (
    <div
      className={`touch-joystick ${className}`}
      role="img"
      aria-label={label}
      onPointerDown={(event) => {
        if (pointerRef.current !== undefined) return;
        pointerRef.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        move(event);
      }}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      {children}
      <div className="touch-joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
};

/** A joystick for moving the 3D camera level, and one that only goes up and down for its height. */
export const TouchControls = ({ onMove }: { onMove: (change: Partial<TouchMovement>) => void }) => {
  useEffect(() => () => onMove({ right: 0, forward: 0, up: 0 }), [onMove]);

  return (
    <div className="touch-controls" onContextMenu={(event) => event.preventDefault()}>
      <Joystick
        className="touch-level"
        label="Move: drag in any direction"
        onPush={(right, forward) => onMove({ right, forward })}
      />
      <Joystick
        className="touch-vertical"
        label="Move up or down: drag up or down"
        vertical
        onPush={(_, up) => onMove({ up })}
      >
        <ChevronUp className="touch-vertical-up" size={26} aria-hidden="true" />
        <ChevronDown className="touch-vertical-down" size={26} aria-hidden="true" />
      </Joystick>
    </div>
  );
};
