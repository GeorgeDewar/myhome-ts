import type { ScheduleId, ScheduleSort } from "../model/schedules/schedule";

/** What the schedules window shows and where it is, kept while it is closed. */
export type ScheduleView = {
  schedule: ScheduleId;
  /** The ID of the building or level to show, or neither for the whole plan. */
  building?: string;
  level?: string;
  sorts: Partial<Record<ScheduleId, ScheduleSort>>;
  /** Where the window was put, in pixels. */
  box?: { x: number; y: number; width: number; height: number };
};

export const defaultScheduleView: ScheduleView = { schedule: "rooms", sorts: {} };
