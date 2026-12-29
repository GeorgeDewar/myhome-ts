// What the render page is asked to show (renderPage.tsx). See docs/rendering.md.
import type { CameraPose } from "../graphics3d/camera";
import type { LightingMode } from "../graphics3d/lighting/lightingSettings";
import type { LayerVisibility } from "../gui/layerVisibility";
import type { PlanView2DPosition } from "../gui/viewLocation";
import type { JsonPlan } from "../model/json/Document";

export type RenderRequest = {
  /** Identifies the plan's content, so that it is read again only when it changes. */
  planKey: string;
  plan: JsonPlan;
  /** The textures found beside the plan, by name, in base64. */
  textures: Record<string, string>;
  kind: "2d" | "3d";
  width: number;
  height: number;
  /** The ID of the level the 2D plan shows, or its building's name and number, as in "House:0"; the first if not given. */
  level?: string;
  /** Where the 3D camera is; where the app first puts it if not given. */
  camera?: CameraPose;
  /** Where the 2D plan is looking; fitted to the plan if not given. */
  plan2D?: PlanView2DPosition;
  /** Changes to the app's default layers. */
  layers: Partial<LayerVisibility>;
  lighting: {
    mode: LightingMode;
    /** An ISO date and time, with its offset. */
    date: string;
    lightsOn: boolean;
    /** A fixed exposure, in stops brighter than suits a living room by day; if not given, it adapts to the view. */
    stops?: number;
  };
};

/** How long the view took, and for the 3D view, its image, as a PNG data URL. */
export type RenderResult = { milliseconds: number; png?: string };
