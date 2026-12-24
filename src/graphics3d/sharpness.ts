/**
 * How many pixels the 3D view is drawn with for each layout pixel. A phone's screen has about 3 each way, and drawing
 * only one looked jagged, but each takes time to light. So the view is drawn with as many as the screen has once it is
 * still, and with fewer while it is changing, as few as it takes to keep it moving smoothly.
 */

// More than this can't be told apart
const MOST_STILL = 3;
// The choices while the view is changing, up to what the screen has
const MOVING = [1, 1.5, 2];
// Frames are judged by the median of this many, so that a hitch or two doesn't count
const FRAMES_JUDGED = 12;
// Slower than 40 frames a second is too slow
const SLOW_SECONDS = 1 / 40;
// Fewer pixels have to bring the time for a frame down to this much of what it was, or they aren't what is slow
const WORTHWHILE = 0.85;
// Longer than this wasn't spent drawing, such as while the page was hidden
const PAUSE_SECONDS = 0.5;
// A change this soon after another is part of the view moving, and it is still once there has been none for as long
const STILL_SECONDS = 0.2;
// How long to move before trying more pixels again once it is smooth, or fewer once they haven't helped, at first,
// doubled each time that it turns out to be no use
const RETRY_SECONDS = 5;

export const createSharpness = (screenRatio: () => number) => {
  const movingRatios = () => {
    const most = Math.max(1, Math.min(screenRatio(), MOVING[MOVING.length - 1]));
    return [...MOVING.filter((ratio) => ratio < most), most];
  };
  // How many steps below the most pixels it draws with while changing
  let stepsDown = 0;
  // Trying the fewest pixels, from this many steps down, where frames took this long
  let trial: { from: number; median: number } | undefined;
  // Fewer pixels didn't help, so they aren't tried again until it has moved for this much longer
  let holdSeconds = 0;
  let nextHold = RETRY_SECONDS;
  let retrySeconds = RETRY_SECONDS;
  let triedMore = false;
  let smoothSeconds = 0;
  let frames: number[] = [];
  let lastChange = -Infinity;
  let still = false;

  const judge = () => {
    const median = [...frames].sort((a, b) => a - b)[Math.floor(frames.length / 2)];
    const elapsed = frames.reduce((sum, seconds) => sum + seconds, 0);
    frames = [];
    holdSeconds -= elapsed;
    const tried = trial;
    trial = undefined;
    if (tried && median > tried.median * WORTHWHILE) {
      // Something else holds frames up, such as the processor, or a phone saving its battery
      stepsDown = tried.from;
      holdSeconds = nextHold;
      nextHold *= 2;
      return;
    }
    const steps = movingRatios().length - 1;
    if (median > SLOW_SECONDS) {
      smoothSeconds = 0;
      if (stepsDown >= steps || holdSeconds > 0) return;
      if (triedMore) {
        // Back to what was smooth
        triedMore = false;
        retrySeconds *= 2;
        stepsDown++;
      } else {
        // Straight to the fewest, which shows most clearly whether they help, and gets it moving soonest
        trial = { from: stepsDown, median };
        stepsDown = steps;
      }
      return;
    }
    smoothSeconds += elapsed;
    if (stepsDown > 0 && smoothSeconds >= retrySeconds) {
      smoothSeconds = 0;
      stepsDown--;
      triedMore = true;
    }
  };

  return {
    /** Says that the view is to be drawn changed, at a time in seconds. One change on its own keeps it sharp. */
    changed(time: number) {
      if (time - lastChange < STILL_SECONDS) still = false;
      lastChange = time;
    },
    /** Says that the light is still being worked out, which takes many frames. */
    working() {
      still = false;
    },
    /** Whether to draw the view again now, sharper, as it has stopped changing. Then it counts as still. */
    sharpen(time: number) {
      if (still || time - lastChange < STILL_SECONDS) return false;
      const before = this.ratio;
      still = true;
      return this.ratio !== before;
    },
    /** Takes in how long a frame took while the view was changing. */
    record(seconds: number) {
      if (still || seconds <= 0 || seconds > PAUSE_SECONDS) return;
      frames.push(seconds);
      if (frames.length >= FRAMES_JUDGED) judge();
    },
    /** Starts again with the most pixels, as what was too slow may not be now. */
    reset() {
      stepsDown = 0;
      trial = undefined;
      holdSeconds = 0;
      nextHold = RETRY_SECONDS;
      retrySeconds = RETRY_SECONDS;
      triedMore = false;
      smoothSeconds = 0;
      frames = [];
    },
    /** Whether the view is drawn as it is when still. */
    get still() {
      return still;
    },
    get ratio() {
      if (still) return Math.max(1, Math.min(screenRatio(), MOST_STILL));
      const ratios = movingRatios();
      return ratios[Math.max(0, ratios.length - 1 - stepsDown)];
    },
  };
};
