import { doorSchedule } from "./doorSchedule";
import { roomSchedule } from "./roomSchedule";
import type { Schedule } from "./schedule";
import { wallSchedule } from "./wallSchedule";
import { windowSchedule } from "./windowSchedule";

/** Every schedule, in the order they are offered. */
export const schedules: readonly Schedule[] = [roomSchedule, doorSchedule, windowSchedule, wallSchedule];
