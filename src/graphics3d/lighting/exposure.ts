import * as THREE from "three";

/**
 * Exposure that adapts like an eye or a camera's: to how bright what is in view is, not to which room the camera is in.
 * It stays as it is while the view's brightness is within what an eye takes in its stride, so a darker room looks
 * darker, and eases over several seconds to a view that is much brighter or darker.
 *
 * Brightness and exposure are in stops (powers of two).
 */

// How bright a view is drawn on average, in stops, where white paper is 0, when it is as bright as this in the scene:
// about that of a living room by day
const REFERENCE_DRAWN = -3;
const REFERENCE_LEVEL = 6.5;
// How much of a difference in brightness is made up once adapted, so that dark places still look darker and bright ones
// brighter
const ADAPTATION = 0.85;
// Nothing darker than this is adapted to, so that night looks dark
const DARKEST_LEVEL = -2.5;
// How far the exposure can be from what suits the view before it adapts, and how near it then gets, in stops and stops
// a second, before it goes the rest of the way, too little to see
const TOLERANCE = 2;
const SETTLED = 0.02;
// What it adapts to is rounded to this many stops, too little to see, as measuring a view that is drawn a little brighter
// or darker gives a slightly different brightness. A view then settles to the same exposure however it got there.
const STEP = 0.1;
// How many times the spring's time constant it takes to adapt most of the way
const TIME_CONSTANTS = 4;

/** The exposure, in stops, that suits a view of a brightness. */
export const suitableExposure = (level: number) =>
  REFERENCE_DRAWN - REFERENCE_LEVEL - ADAPTATION * (Math.max(DARKEST_LEVEL, level) - REFERENCE_LEVEL);

/** The exposure, in stops, that suits a living room by day, which manual exposure is relative to. */
export const LIVING_ROOM_EXPOSURE = suitableExposure(REFERENCE_LEVEL);

const rounded = (exposure: number) => Math.round(exposure / STEP) * STEP;

/** The exposure over time, starting from `initial`. */
export const createAdaptation = (initial: number) => {
  let exposure = initial;
  let speed = 0;
  let goal: number | undefined;
  return {
    get exposure() {
      return exposure;
    },
    /** Whether it isn't moving towards a new exposure. */
    get settled() {
      return goal === undefined;
    },
    /**
     * Takes in how bright the view is. The exposure suits it straight away with "atOnce", as in a view just opened, or
     * eases to it however near it is with "settle".
     */
    see(level: number, how?: "atOnce" | "settle") {
      const suitable = suitableExposure(level);
      if (how === "atOnce") {
        exposure = rounded(suitable);
        speed = 0;
        goal = undefined;
      } else if (how === "settle" || goal !== undefined || Math.abs(suitable - exposure) > TOLERANCE) {
        const next = rounded(suitable);
        // Measuring the view on the way, at a slightly different exposure, can put it on the other side of a step, and
        // chasing each in turn would never settle; a step either way isn't worth turning for
        if (how === "settle" || goal === undefined || Math.abs(next - goal) > STEP * 1.5) goal = next;
      }
    },
    /** Moves on by some time, at a speed that adapts most of the way in `adaptSeconds`. */
    step(seconds: number, adaptSeconds: number) {
      if (goal === undefined) return;
      // A critically damped spring, which starts and stops gently, worked out exactly so that it is steady however fast
      const time = Math.min(seconds, 0.25);
      const rate = TIME_CONSTANTS / adaptSeconds;
      const offset = exposure - goal;
      const push = speed + rate * offset;
      const decay = Math.exp(-rate * time);
      exposure = goal + (offset + push * time) * decay;
      speed = (speed - rate * push * time) * decay;
      if (Math.abs(goal - exposure) < SETTLED && Math.abs(speed) < SETTLED) {
        // Exactly there, so that where it settles doesn't depend on how long the frames on the way took
        exposure = goal;
        goal = undefined;
        speed = 0;
      }
    },
  };
};

// The drawn view is sampled into this many pixels each way, each of which averages this many samples each way
const METER_SIZE = 32;
const METER_SAMPLES = 4;

const meterShader = {
  vertexShader: `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`,
  fragmentShader: `
uniform sampler2D view;
uniform vec3 background;
// The curve of AgX tone mapping, from stops over its range to how bright it is drawn
float drawn(float x) {
  float x2 = x * x;
  float x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
void main() {
  float sum = 0.0;
  float total = 0.0;
  for (int i = 0; i < ${METER_SAMPLES * METER_SAMPLES}; i++) {
    vec2 offset = (vec2(i % ${METER_SAMPLES}, i / ${METER_SAMPLES}) + 0.5) / ${METER_SAMPLES.toFixed(1)};
    vec2 uv = (floor(gl_FragCoord.xy) + offset) / ${METER_SIZE.toFixed(1)};
    vec3 color = texture2D(view, uv).rgb;
    // The sky is drawn in the same colour whatever the exposure, so it can't be measured, nor where glass dims it
    vec3 ratio = color / max(background, vec3(0.01));
    float least = min(ratio.r, min(ratio.g, ratio.b));
    float most = max(ratio.r, max(ratio.g, ratio.b));
    if (least > 0.85 && most < 1.05 && most - least < 0.05) continue;
    float bright = dot(color, vec3(0.2126, 0.7152, 0.0722));
    float low = 0.0;
    float high = 1.0;
    for (int step = 0; step < 10; step++) {
      float middle = (low + high) / 2.0;
      if (drawn(middle) < bright) low = middle;
      else high = middle;
    }
    // The middle of the view counts most
    float weight = 1.0 - 0.75 * smoothstep(0.2, 0.7, length(uv - 0.5));
    sum += low * weight;
    total += weight;
  }
  gl_FragColor = vec4(sum, total, 0.0, 0.0) / ${(METER_SAMPLES * METER_SAMPLES).toFixed(1)};
}`,
};
// The range of AgX tone mapping, in stops
const DARKEST_DRAWN = -12.47393;
const BRIGHTEST_DRAWN = 4.026069;

/** Measures how bright the view is from what has been drawn, as a camera does, without waiting for the GPU. */
export const createMeter = () => {
  const uniforms = { view: { value: null as THREE.Texture | null }, background: { value: new THREE.Vector3() } };
  const material = new THREE.ShaderMaterial({ ...meterShader, uniforms, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const camera = new THREE.OrthographicCamera();
  const target = new THREE.WebGLRenderTarget(METER_SIZE, METER_SIZE, { depthBuffer: false });
  const pixels = new Uint8Array(METER_SIZE * METER_SIZE * 4);
  const size = new THREE.Vector2();
  let view: THREE.FramebufferTexture | undefined;
  let measuring = false;
  let disposed = false;
  return {
    /**
     * Measures what has just been drawn to the canvas with AgX tone mapping, and then calls `onMeasured` with how
     * bright it is drawn on average, in stops. Does nothing while still measuring; otherwise returns a promise of
     * whether it called `onMeasured`, as a view of hardly anything but sky says nothing.
     */
    measure(
      renderer: THREE.WebGLRenderer,
      background: THREE.Color,
      onMeasured: (drawn: number) => void,
    ): Promise<boolean> | undefined {
      if (measuring) return undefined;
      renderer.getDrawingBufferSize(size);
      if (size.x < 1 || size.y < 1) return undefined;
      if (!view || view.image.width !== size.x || view.image.height !== size.y) {
        view?.dispose();
        view = new THREE.FramebufferTexture(size.x, size.y);
        uniforms.view.value = view;
      }
      renderer.copyFramebufferToTexture(view);
      const { r, g, b } = background.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
      uniforms.background.value.set(r, g, b);
      renderer.setRenderTarget(target);
      renderer.render(quad, camera);
      renderer.setRenderTarget(null);
      measuring = true;
      return (
        renderer
          .readRenderTargetPixelsAsync(target, 0, 0, METER_SIZE, METER_SIZE, pixels)
          .then(() => {
            if (disposed) return false;
            let sum = 0;
            let total = 0;
            for (let index = 0; index < pixels.length; index += 4) {
              sum += pixels[index];
              total += pixels[index + 1];
            }
            // A view of hardly anything but sky says nothing
            if (total < METER_SIZE * METER_SIZE * 255 * 0.03) return false;
            onMeasured(DARKEST_DRAWN + (sum / total) * (BRIGHTEST_DRAWN - DARKEST_DRAWN));
            return true;
          })
          // The view may have closed meanwhile
          .catch(() => false)
          .finally(() => (measuring = false))
      );
    },
    dispose() {
      disposed = true;
      view?.dispose();
      target.dispose();
      material.dispose();
      quad.geometry.dispose();
    },
  };
};
