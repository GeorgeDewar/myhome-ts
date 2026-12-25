// Fewer frames a second than this is too slow
const SLOW_FRAMES_A_SECOND = 25;
// For this long, counting only while the view is moving
const SLOW_SECONDS = 5;
// It is judged over this long at a time, so that a hitch or a few quick frames don't count
const JUDGED_SECONDS = 1;
// Longer than this wasn't spent drawing, such as while the page was hidden
const PAUSE_SECONDS = 2;

/** Notices when the view has moved too slowly for some time, over one movement or several in a row. */
export const createSlowness = () => {
  let frames = 0;
  let seconds = 0;
  let slowSeconds = 0;
  return {
    /** Takes in how long a frame took while the view was moving, and says whether it has now been slow for too long. */
    record(frameSeconds: number) {
      if (frameSeconds <= 0 || frameSeconds > PAUSE_SECONDS) return false;
      frames++;
      seconds += frameSeconds;
      if (seconds < JUDGED_SECONDS) return false;
      slowSeconds = frames / seconds < SLOW_FRAMES_A_SECOND ? slowSeconds + seconds : 0;
      frames = 0;
      seconds = 0;
      if (slowSeconds < SLOW_SECONDS) return false;
      slowSeconds = 0;
      return true;
    },
    reset() {
      frames = 0;
      seconds = 0;
      slowSeconds = 0;
    },
  };
};
