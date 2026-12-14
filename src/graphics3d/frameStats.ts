import type { LightingSettings } from "./lighting";

/** Frame times over the last second or so, for judging the cost of lighting. */
export class FrameStats {
  #intervals: number[] = [];
  #render: number[] = [];
  draws = 0;
  /** How much of the sky is worked out for the plan, from 0 to 1, and once it is, how long it took in ms. */
  skyDone = 0;
  skyMs = 0;
  /** What the view is drawn with, in stops brighter than suits a living room by day. */
  exposure = 0;

  record(interval: number, renderMs: number, draws: number) {
    if (interval > 0) this.#intervals.push(interval * 1000);
    this.#render.push(renderMs);
    if (this.#intervals.length > 60) this.#intervals.shift();
    if (this.#render.length > 60) this.#render.shift();
    this.draws = draws;
  }

  summary() {
    const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
    return {
      frameMs: median(this.#intervals),
      renderMs: median(this.#render),
      draws: this.draws,
      skyDone: this.skyDone,
      skyMs: this.skyMs,
      exposure: this.exposure,
    };
  }
}

// Midday today, so that the view opens in daylight
export const initialLightingSettings = (): LightingSettings => {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  return {
    mode: "simple",
    date,
    lightsOn: false,
    autoExposure: true,
    exposureStops: 0,
    adaptSeconds: 1,
    manualStops: 0,
    indoorBoost: "always",
    skyMethod: "precomputed",
    skyShadows: true,
    sun: true,
    sky: true,
    bounce: true,
    bounceStrength: 0.3,
  };
};
