/** Frame times over the last second or so, for judging the cost of lighting. */
export class FrameStats {
  #intervals: number[] = [];
  #render: number[] = [];
  draws = 0;
  /** What the graphics card calls itself. */
  gpu = "";
  /** How much of the sky is worked out for the plan, from 0 to 1, and once it is, how long it took in ms. */
  skyDone = 0;
  skyMs = 0;
  /** What the view is drawn with, in stops brighter than suits a living room by day. */
  exposure = 0;
  /** How many pixels it is drawn with for each layout pixel, each way. */
  pixelRatio = 1;

  identify(context: WebGLRenderingContext | WebGL2RenderingContext) {
    const info = context.getExtension("WEBGL_debug_renderer_info");
    this.gpu = info ? String(context.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  }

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
      gpu: this.gpu,
      skyDone: this.skyDone,
      skyMs: this.skyMs,
      exposure: this.exposure,
      pixelRatio: this.pixelRatio,
    };
  }
}
