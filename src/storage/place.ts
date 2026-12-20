/** Somewhere plans are synced to, named as messages name it. */
export type RemoteName = "GitHub" | "the file";
/** Somewhere plans are kept, named as messages name it. */
export type PlaceName = RemoteName | "this browser";

/** Such as "on GitHub", for a version of the plan kept there. */
export const atPlace = (place: PlaceName) => `${place === "GitHub" ? "on" : "in"} ${place}`;

/** Thrown when a place needs signing in to again, saying why, or allowing again, for a file. */
export class SignInNeededError extends Error {
  constructor(
    place: RemoteName,
    readonly reason?: string,
  ) {
    super(`Sign in to ${place} again to sync.`);
    this.name = "SignInNeededError";
  }
}

/** Another device has saved changes that this one hasn't got, and this one has changes of its own. */
export class DivergedError extends Error {
  constructor(place: PlaceName) {
    super(
      `The plan has been changed ${atPlace(place)} since this device last synced, and this device has changes of its own. Syncing has stopped.`,
    );
    this.name = "DivergedError";
  }
}
