// The view the render page shows (renderPage.tsx): the 2D plan or the 3D view, with the request's settings. Its
// props are rebuilt only when their values change, so that the 3D view keeps its geometry and light.
import { useEffect, useMemo } from "react";
import { PlanContext } from "../context/PlanContext";
import { PlanView2D } from "../graphics2d/PlanView2D";
import { PlanView3D } from "../graphics3d/PlanView3D";
import { CAMERA_VERTICAL_FOV_DEGREES, horizontalFov, initialCameraState } from "../graphics3d/camera";
import { initialLightingSettings } from "../graphics3d/lighting/lightingSettings";
import { defaultLayerVisibility, shownLayers, type LayerVisibility } from "../gui/layerVisibility";
import { noSelection } from "../gui/selection";
import { findLevel } from "../gui/targetPaths";
import type { Plan } from "../model/Plan";
import { PlanEditor } from "../model/PlanEditor";
import type { RenderRequest } from "./renderRequest";

// How long to spend working out the light each frame, in milliseconds: much more than the app's few, as nothing is
// moving while it is worked out
const WORK_BUDGET_MILLISECONDS = 200;
const ignore = () => {};

export type RenderViewProps = { request: RenderRequest; plan: Plan; id: number; onCommit: (id: number) => void };

export const RenderView = ({ request, plan, id, onCommit }: RenderViewProps) => {
  useEffect(() => onCommit(id), [id, onCommit]);
  const { kind, width, height, level, camera, plan2D } = request;
  // Rebuilt only when they change, so that the view keeps its geometry and light
  const layersKey = JSON.stringify(request.layers);
  const shown = useMemo(
    () => shownLayers({ ...defaultLayerVisibility, ...(JSON.parse(layersKey) as Partial<LayerVisibility>) }),
    [layersKey],
  );
  const lightingKey = JSON.stringify(request.lighting);
  const lighting = useMemo(() => {
    const { mode, date, lightsOn, stops } = JSON.parse(lightingKey) as RenderRequest["lighting"];
    return {
      ...initialLightingSettings(),
      mode,
      date: new Date(date),
      lightsOn,
      autoExposure: stops === undefined,
      manualStops: stops ?? 0,
    };
  }, [lightingKey]);
  const cameraKey = JSON.stringify([camera, width, height]);
  const cameraState = useMemo(() => {
    const aspect = width / height;
    return camera
      ? { ...camera, horizontalFov: horizontalFov(CAMERA_VERTICAL_FOV_DEGREES, aspect) }
      : initialCameraState(plan, aspect);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- keyed by value
  }, [cameraKey, plan]);
  const editor = useMemo(() => new PlanEditor(plan, ignore), [plan]);
  const levelNumber = findLevel(plan, level)?.number ?? 0;
  return (
    <PlanContext.Provider value={plan}>
      {kind === "3d" ? (
        <PlanView3D
          camera={cameraState}
          onCameraChange={ignore}
          onStatusChange={ignore}
          selection={noSelection}
          onSelectionChange={ignore}
          onToggleRoom={ignore}
          onToggleOpening={ignore}
          onEdit={ignore}
          onContextMenu={() => false}
          lightingSettings={lighting}
          onLightingSettingsChange={ignore}
          version={0}
          showWallLinings={shown.wallLinings}
          showWallCladding={shown.wallCladding}
          showCeilings={shown.ceilings}
          showFloorStructures={shown.floorStructures}
          showDecking={shown.decking}
          showSkirting={shown.skirting}
          showCornices={shown.cornices}
          showFloorCoverings={shown.floorCoverings}
          showRoofs={shown.roofs}
          showRoofFraming={shown.roofFraming}
          lightingWorkBudget={WORK_BUDGET_MILLISECONDS}
        />
      ) : (
        // The 2D plan takes its position only when it is mounted
        <PlanView2D
          key={JSON.stringify([plan2D, levelNumber, width, height])}
          level={levelNumber}
          layerVisibility={shown}
          initialPosition={plan2D}
          onStatusChange={ignore}
          selection={noSelection}
          onSelectionChange={ignore}
          onToggleRoom={ignore}
          onToggleOpening={ignore}
          onEdit={ignore}
          onContextMenu={() => false}
          onDrawLine={() => false}
          onPlaceOpening={() => false}
          editPlan={editor}
          version={0}
          onPlaceCamera={ignore}
        />
      )}
    </PlanContext.Provider>
  );
};
