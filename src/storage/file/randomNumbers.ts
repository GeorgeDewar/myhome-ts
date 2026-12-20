/** Numbers from 0 up to 1 that look random but are the same each time, for tests. */
export const randomNumbers = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
