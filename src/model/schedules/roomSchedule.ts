import type { Room } from "../Room";
import { polygonsArea, polygonsPerimeter } from "../geom/polygonArea";
import { finishedFloors, floorToCeiling } from "../geom/roomMeasures";
import { planGlazing, type Glazing } from "./glazing";
import { placeColumns, type Schedule, type ScheduleRow } from "./schedule";

export type RoomRow = ScheduleRow & {
  item: Room;
  area: number;
  perimeter: number;
  ceiling?: number;
  doors: Glazing[];
  windows: Glazing[];
  /** Glass between the room and outside, in square metres; undefined for a space that is itself outside. */
  glass?: number;
};

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

// An item between two rooms is counted once
const distinct = (lists: readonly Glazing[][]) => String(new Set(lists.flat().map(({ item }) => item)).size);

export const roomSchedule: Schedule<RoomRow> = {
  id: "rooms",
  name: "Rooms",
  one: "room",
  many: "rooms",
  note: "Floor areas are inside the finished faces of the walls, and their total is of indoor rooms only.",
  columns: [
    { id: "name", label: "Name", value: ({ item }) => item.name },
    ...placeColumns,
    { id: "kind", label: "Kind", value: ({ item }) => (item.outdoor ? "Outdoor" : item.attic ? "Attic" : "Indoor") },
    {
      id: "area",
      label: "Floor area",
      unit: "m²",
      decimals: 2,
      description: "Inside the finished faces of the walls. The total is of indoor rooms only.",
      value: ({ area }) => area,
      total: (rows) =>
        `${sum(rows.filter(({ item }) => !item.makesFacesExterior).map(({ area }) => area)).toFixed(2)} indoor`,
    },
    {
      id: "perimeter",
      label: "Perimeter",
      unit: "m",
      decimals: 2,
      description: "Around the finished faces of the walls",
      value: ({ perimeter }) => perimeter,
    },
    {
      id: "ceiling",
      label: "Ceiling height",
      unit: "mm",
      decimals: 0,
      description: "From the room's own floor. Blank for a room open to the roof.",
      value: ({ ceiling }) => ceiling,
      inherited: ({ item }) => item.defaults?.ceiling?.height === undefined,
    },
    {
      id: "doors",
      label: "Doors",
      decimals: 0,
      description: "Doors into the room. The total counts a door between two rooms once.",
      value: ({ doors }) => doors.length,
      total: (rows) => distinct(rows.map(({ doors }) => doors)),
    },
    {
      id: "windows",
      label: "Windows",
      decimals: 0,
      value: ({ windows }) => windows.length,
      total: (rows) => distinct(rows.map(({ windows }) => windows)),
    },
    {
      id: "glass",
      label: "Glass",
      unit: "m²",
      decimals: 2,
      description: "Glass to the outside, in windows, doors and glazed walls",
      value: ({ glass }) => glass,
      total: (rows) => sum(rows.map(({ glass }) => glass ?? 0)).toFixed(2),
    },
    {
      id: "glassShare",
      label: "Glass to floor",
      unit: "%",
      decimals: 0,
      description: "The area of glass as a share of the floor area",
      value: ({ glass, area }) => (glass === undefined || area === 0 ? undefined : (100 * glass) / area),
    },
  ],
  rows: (plan) => {
    const against = new Map<Room, { glazing: Glazing; exterior: boolean }[]>();
    for (const glazing of planGlazing(plan)) {
      const { opening, wall } = glazing;
      const along = opening.distanceAlongWall.metres;
      const a = wall.roomAgainst("A", along);
      const b = wall.roomAgainst("B", along);
      // A wall that stands within a room has it on both sides
      const sides =
        a === b
          ? [[a, b]]
          : [
              [a, b],
              [b, a],
            ];
      for (const [room, other] of sides) {
        if (!room) continue;
        const exterior = other === undefined || other.makesFacesExterior;
        against.set(room, [...(against.get(room) ?? []), { glazing, exterior }]);
      }
    }
    return plan.buildings.flatMap((building) =>
      [...building.levels]
        .sort((a, b) => a.number - b.number)
        .flatMap((level) => {
          const floors = finishedFloors(level);
          return level.rooms.map((room): RoomRow => {
            const floor = floors.get(room) ?? [];
            const beside = against.get(room) ?? [];
            const items = beside.map(({ glazing }) => glazing).filter(({ plain }) => !plain);
            return {
              item: room,
              building,
              level,
              area: polygonsArea(floor),
              perimeter: polygonsPerimeter(floor),
              ceiling: floorToCeiling(room),
              doors: items.filter(({ item }) => item.type !== "Window"),
              windows: items.filter(({ item }) => item.type === "Window"),
              glass: room.makesFacesExterior
                ? undefined
                : sum(beside.filter(({ exterior }) => exterior).map(({ glazing }) => glazing.glass)),
            };
          });
        }),
    );
  },
};
