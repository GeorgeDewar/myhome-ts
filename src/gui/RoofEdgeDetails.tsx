import { itemName } from "../model/itemNames";
import type { Roof } from "../model/Roof";
import type { RoofEdgeWall } from "../model/RoofEdgeWall";
import { FieldGroup } from "./SettingRows";
import "./RoofEdgeDetails.css";

/** What an edge of a roof that bounds a room above it is, and what places it, as it can't be edited itself. */
export const RoofEdgeDetails = ({ edge, onEditRoof }: { edge: RoofEdgeWall; onEditRoof?: (roof: Roof) => void }) => {
  const { roof, main, level } = edge;
  const gable = main.type === "gable";
  const [[startX, startY], [endX, endY]] = [edge.from.toJson(), edge.to.toJson()];
  const rooms = level?.rooms.filter((room) => room.walls.includes(edge)) ?? [];
  const details: [string, string][] = [
    ["Type", gable ? "Gable" : "Sloped"],
    ["Pitch", gable ? "" : `${roof.pitch(main)}°`],
    ["Overhang", `${roof.overhang(main).toJson()} mm`],
    ["Wall below", itemName(edge.edge.wall)],
    ["Bounds", rooms.map(({ name }) => name).join(", ")],
    ["Length", `${Math.round(Math.hypot(endX - startX, endY - startY))} mm`],
    ["Start", `${startX}, ${startY}`],
    ["End", `${endX}, ${endY}`],
    ["ID", edge.id],
  ];
  return (
    <FieldGroup
      description={`A virtual wall where ${gable ? "the gable" : "the eaves"} of ${roof.name} ${gable ? "stands" : "are"}. It follows the roof, so to move it, change the roof or the wall below.`}
    >
      <dl className="roof-edge-details">
        {details
          .filter(([, value]) => value !== "")
          .map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      {onEditRoof && (
        <button type="button" className="button" onClick={() => onEditRoof(roof)}>
          Edit roof…
        </button>
      )}
    </FieldGroup>
  );
};
