import { createContext } from "react";
import type { JsonMaterial, MaterialType } from "../model/json/Document";

export type NewMaterialRequest = {
  /** The type it has to be; left out, the user chooses. */
  type?: MaterialType;
  /** Whether to take the photo now, rather than choose one. */
  camera?: boolean;
  /** The material whose texture is to be replaced, instead of making another. */
  replacing?: JsonMaterial;
  /** Called with the material once it is in the plan. */
  onAdd: (material: JsonMaterial) => void;
};

/** Asks for a photo, then makes a material from it, or a new texture for one. */
export const NewMaterialContext = createContext<((request: NewMaterialRequest) => void) | undefined>(undefined);

export const materialTypeNames: Record<MaterialType, string> = { carpet: "Carpet", vinyl: "Vinyl" };

/**
 * Whether to offer to take a photo, as on a phone or tablet. It has to be offered separately from choosing one, as
 * Android's photo picker doesn't have the camera in it.
 */
export const canTakePhoto = () => !!window.matchMedia?.("(pointer: coarse)").matches;

/** Asks for a photo, or opens the camera to take one. This must be called as the user clicks something. */
export const pickPhoto = (onPick: (file: File) => void, camera = false) => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  if (camera) input.setAttribute("capture", "environment");
  input.hidden = true;
  const done = () => input.remove();
  input.addEventListener("cancel", done);
  input.addEventListener("change", () => {
    done();
    const file = input.files?.[0];
    if (file) onPick(file);
  });
  document.body.appendChild(input);
  input.click();
};
