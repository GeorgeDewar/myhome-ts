import { SOFFIT_THICKNESS_METRES } from "../model/geom/roofFinishes";
import type { Roof } from "../model/Roof";

/** A length in metres as millimetres, to a tenth. */
export const millimetres = (metres: number) => Math.round(metres * 10000) / 10;

/** How a roof's eaves or soffit height is worked out, and the limit on it, as sums. */
export const roofHeightSums = (roof: Roof): string[] => {
  const eaves = millimetres(roof.effectiveEavesHeight.metres);
  const fascia = roof.fascia().depth.toJson();
  const soffit = roof.soffitHeight && millimetres(roof.soffitHeight.metres);
  if (soffit === undefined)
    return [`${eaves} eaves − ${fascia} fascia = ${millimetres((eaves - fascia) / 1000)} fascia's bottom`];
  const lip = millimetres(roof.eavesLip!.metres);
  const lowered = !roof.eavesHeight && roof.placedEavesHeight.metres < roof.level.height.metres;
  const signed = (value: number, positive: string, negative: string) =>
    `${value < 0 ? negative : positive} ${Math.abs(value)}`;
  const highest = roof.highestSoffit?.toJson();
  return [
    ...(highest === undefined
      ? []
      : [
          `${millimetres(roof.level.framingHeight.metres)} top of wall − ${millimetres(SOFFIT_THICKNESS_METRES)} lining = ${highest} highest soffit`,
        ]),
    roof.eavesFollowSoffit || lowered
      ? `${soffit} soffit ${signed(lip, "−", "+")} lip + ${fascia} fascia = ${eaves} eaves`
      : `${eaves} eaves − ${fascia} fascia ${signed(lip, "+", "−")} lip = ${soffit} soffit`,
  ];
};
