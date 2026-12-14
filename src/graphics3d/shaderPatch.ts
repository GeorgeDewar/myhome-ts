/**
 * Replaces part of one of three.js's shaders. Those aren't a public interface, so this fails if the part isn't there,
 * rather than leaving the shader as it is, in case an update to three.js changes them.
 */
export const replaceInShader = (source: string, part: string, replacement: string) => {
  if (!source.includes(part)) throw new Error(`three.js's shader no longer has: ${part}`);
  return source.replace(part, () => replacement);
};
