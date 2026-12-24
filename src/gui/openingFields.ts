import { createContext } from "react";
import type { OpeningItem } from "../model/Opening";
import type { SettingSection } from "../model/openingSettings";
import type { FieldView } from "./openingDraft";

/**
 * The start of the element ids of fields. The defaults editor uses its own, as the opening editor can be open beneath
 * it with fields for the same settings.
 */
export const FieldIdPrefix = createContext("opening-field");

/** The element id of a setting's field. */
export const fieldId = (field: string, prefix = "opening-field") => `${prefix}-${field.replaceAll(".", "-")}`;

export const capitalise = (text: string) => text[0].toUpperCase() + text.slice(1);

/** What an opening's item is called. */
export const itemName = (item: OpeningItem) =>
  item.type === "Window"
    ? `${capitalise(item.windowType)} window`
    : item.type === "StandardDoor"
      ? "Door"
      : item.type === "SlidingDoor"
        ? "Sliding door"
        : "Post";

/** A one-line summary of a section's settings, shown beside its name. */
export const sectionSummary = (section: SettingSection, views: Map<string, FieldView>) => {
  const value = (id: string) => {
    const view = views.get(id);
    if (!view) return undefined;
    return view.mixed ? "mixed" : view.valueText || view.placeholder;
  };
  if (section === "lining") {
    const sides = ["head", "left", "right", "bottom"].map((side) => value(`openingLining.${side}.thickness`));
    if (sides.every((thickness) => thickness === "0")) return "none";
    const thickness = sides.every((side) => side === sides[0]) ? sides[0] : sides.join("/");
    return `${thickness} thick · ${value("openingLining.colour")}`;
  }
  if (section === "trim") return `${value("faceA.trim.colour")} / ${value("faceB.trim.colour")}`;
  if (section === "sash") {
    const widths = ["widthTop", "widthRight", "widthBottom", "widthLeft"].map((field) => value(`sash.${field}`));
    return [
      widths.join("/"),
      `depth ${value("sash.depth")}`,
      `setback ${value("sash.setback")}`,
      `glass ${value("sash.glassInset")}`,
    ].join(" · ");
  }
  if (section === "doorGlazing") {
    if (!views.has("door.glazing.widthTop")) return value("door.glazing.type");
    const widths = ["widthTop", "widthRight", "widthBottom", "widthLeft"].map((field) =>
      value(`door.glazing.${field}`),
    );
    return [widths.join("/"), `glass ${value("door.glazing.glassInset")}`].join(" · ");
  }
  if (section === "glazingBars") {
    const prefix = views.has("door.glazingBars.barWidth") ? "door.glazingBars" : "glazingBar";
    return `${value(`${prefix}.barWidth`)} × ${value(`${prefix}.barDepth`)}`;
  }
  if (section === "profiles") {
    const bevel = (prefix: string, face: string) => {
      const width = value(`${prefix}.${face}BevelWidth`);
      return width === undefined
        ? undefined
        : `${width}×${value(`${prefix}.${face}BevelDepth`)} ${face === "exterior" ? "out" : "in"}`;
    };
    const both = (prefix: string) => [bevel(prefix, "exterior"), bevel(prefix, "interior")].filter(Boolean).join(", ");
    const sash = both("sashBevel");
    const door = both("door.glazing");
    const bars = both(views.has("door.glazingBars.barWidth") ? "door.glazingBars" : "glazingBar");
    return [sash && `sash ${sash}`, door && `door ${door}`, bars && `bars ${bars}`].filter(Boolean).join(" · ");
  }
  if (section === "post") return `${value("post.depth")} deep · setback ${value("post.setback")}`;
  return `${value("door.colour")} · ${value("door.thickness")} thick`;
};
