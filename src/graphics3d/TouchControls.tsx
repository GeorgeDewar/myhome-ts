import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { joystickState, type TouchMovement } from "./touchMovement";
import "./TouchControls.css";

/** A joystick and up and down buttons, which move the 3D camera while they are held. */
export const TouchControls = ({ onMove }: { onMove: (change: Partial<TouchMovement>) => void }) => {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const pointerRef = useRef<number>(undefined);

  useEffect(() => () => onMove({ right: 0, forward: 0, up: 0 }), [onMove]);

  const moveJoystick = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== event.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const state = joystickState(
      event.clientX - bounds.left - bounds.width / 2,
      event.clientY - bounds.top - bounds.height / 2,
    );
    setKnob(state.knob);
    onMove({ right: state.right, forward: state.forward });
  };
  const releaseJoystick = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== event.pointerId) return;
    pointerRef.current = undefined;
    setKnob({ x: 0, y: 0 });
    onMove({ right: 0, forward: 0 });
  };
  const verticalButton = (label: string, direction: 1 | -1) => {
    const release = () => onMove({ up: 0 });
    const Icon = direction > 0 ? ChevronUp : ChevronDown;
    return (
      <button
        type="button"
        aria-label={label}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          onMove({ up: direction });
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      >
        <Icon size={26} aria-hidden="true" />
      </button>
    );
  };

  return (
    <div className="touch-controls" onContextMenu={(event) => event.preventDefault()}>
      <div
        className="touch-joystick"
        role="img"
        aria-label="Move: drag in any direction"
        onPointerDown={(event) => {
          if (pointerRef.current !== undefined) return;
          pointerRef.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          moveJoystick(event);
        }}
        onPointerMove={moveJoystick}
        onPointerUp={releaseJoystick}
        onPointerCancel={releaseJoystick}
        onLostPointerCapture={releaseJoystick}
      >
        <div className="touch-joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
      </div>
      <div className="touch-vertical">
        {verticalButton("Move up", 1)}
        {verticalButton("Move down", -1)}
      </div>
    </div>
  );
};
