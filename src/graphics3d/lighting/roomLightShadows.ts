import * as THREE from "three";
import { shadowPictures, type ShownRoomLight } from "./surfaceLight";
import { createDepthScene } from "./depthDrawing";

/**
 * Shadows from the lights, worked out once for a plan rather than each frame.
 *
 * The plan is drawn from each light in the six directions along the axes, as depth pictures like shadow maps, side by
 * side in one texture. A surface looks up whether each light in reach sees it. A light on a ceiling shines only
 * downwards, so it has no picture looking up.
 */

// Which way each picture looks, and which way is up in it
const FACES = [
  { forward: [1, 0, 0], up: [0, 1, 0] },
  { forward: [-1, 0, 0], up: [0, 1, 0] },
  { forward: [0, 0, 1], up: [0, 1, 0] },
  { forward: [0, 0, -1], up: [0, 1, 0] },
  { forward: [0, -1, 0], up: [0, 0, -1] },
  { forward: [0, 1, 0], up: [0, 0, 1] },
].map(({ forward, up }) => ({ forward: new THREE.Vector3(...forward), up: new THREE.Vector3(...up) }));
const TEXTURE_SIZE = 4096;
const MAX_PICTURE_SIZE = 512;
const NEAR_METRES = 0.05;
// How far around a point shadows are averaged, in pixels of the pictures, which makes their edges soft
const SOFT_PIXELS = 1.5;
// Pixels around each picture past the direction's share of the view, so that averaging stays within the picture
const BORDER_PIXELS = 3;
// Surfaces are looked up this much nearer the light, so that they don't shade themselves
const BIAS_METRES = 0.01;

/** Shadows that shaders look up with `lampSeen`. */
export type RoomLightShadowLookup = { uniforms: Record<string, THREE.IUniform>; declarations: string };

const declarations = `
uniform highp sampler2DShadow lampDepth;
// How many lamps' shadows are worked out
uniform int lampShadowCount;
// The pictures' size in pixels, how many are in each row, and one over the texture's size
uniform vec3 lampPictures;
// How much of a lamp a surface sees, from 0 to 1, given the lamp's first picture, whether it has one looking up, where
// the surface is from the lamp, its normal, and how far the lamp reaches
float lampSeen(int firstPicture, bool upward, vec3 from, vec3 normal, float reach) {
  float inner = lampPictures.x - ${(BORDER_PIXELS * 2).toFixed(1)};
  vec3 size = abs(from);
  // Clear of the surface by as much as is averaged
  float pixel = 2.0 * max(size.x, max(size.y, size.z)) / inner;
  from += normal * pixel * ${(SOFT_PIXELS + 1).toFixed(1)};
  size = abs(from);
  float ahead = max(size.x, max(size.y, size.z));
  int face;
  vec3 forward;
  vec3 up = vec3(0.0, 1.0, 0.0);
  if (size.y >= ahead && from.y > 0.0) {
    // A lamp that lights nothing above it has no picture looking up
    if (!upward) return 0.0;
    face = 5;
    forward = vec3(0.0, 1.0, 0.0);
    up = vec3(0.0, 0.0, 1.0);
  } else if (size.y >= ahead) {
    face = 4;
    forward = vec3(0.0, -1.0, 0.0);
    up = vec3(0.0, 0.0, -1.0);
  } else if (size.x >= ahead) {
    face = from.x > 0.0 ? 0 : 1;
    forward = vec3(sign(from.x), 0.0, 0.0);
  } else {
    face = from.z > 0.0 ? 2 : 3;
    forward = vec3(0.0, 0.0, sign(from.z));
  }
  vec2 at = vec2(dot(from, cross(forward, up)), dot(from, up)) / ahead * 0.5 * inner + 0.5 * lampPictures.x;
  int picture = firstPicture + face;
  int columns = int(lampPictures.y + 0.5);
  at += vec2(picture % columns, picture / columns) * lampPictures.x;
  float near = ${NEAR_METRES.toFixed(2)};
  float distance = max(ahead - ${BIAS_METRES.toFixed(2)}, near);
  float depth = reach * (distance - near) / ((reach - near) * distance);
  at *= lampPictures.z;
  float apart = ${SOFT_PIXELS.toFixed(1)} * lampPictures.z;
  float middle = texture(lampDepth, vec3(at, depth));
  float corners = 0.0;
  for (int i = 0; i < 4; i++)
    corners += texture(lampDepth, vec3(at + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * apart, depth));
  // Most lights are wholly hidden, or in plain sight
  if (middle + corners <= 0.0) return 0.0;
  if (middle + corners >= 5.0) return 1.0;
  float sides = 0.0;
  for (int i = 0; i < 4; i++) {
    float to = float(i & 1) * 2.0 - 1.0;
    sides += texture(lampDepth, vec3(at + (i < 2 ? vec2(to, 0.0) : vec2(0.0, to)) * apart, depth));
  }
  return (middle * 4.0 + sides * 2.0 + corners) / 16.0;
}`;

const createDepthTexture = (size: number) => {
  const texture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  texture.compareFunction = THREE.LessEqualCompare;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
};

export const createRoomLightShadows = () => {
  // Used until there are shadows. Without a depth texture, nothing that uses the shader is drawn, even if it doesn't
  // look anything up, and three.js's own stand-in is never sent to the graphics card.
  const noShadows = createDepthTexture(1);
  noShadows.needsUpdate = true;
  const uniforms = {
    lampDepth: { value: noShadows },
    lampShadowCount: { value: 0 },
    lampPictures: { value: new THREE.Vector3(1, 1, 1) },
  };
  const lookup: RoomLightShadowLookup = { uniforms, declarations };
  const depthScene = createDepthScene();
  const camera = new THREE.PerspectiveCamera();
  let target: THREE.WebGLRenderTarget | undefined;
  // The pictures to draw, each from a lamp in a direction, and how many of the lamps have all theirs drawn after each
  let job:
    | { geometry: THREE.Object3D; pictures: { lamp: ShownRoomLight; face: number; lampsDone: number }[]; done: number }
    | undefined;

  const clear = () => {
    job = undefined;
    uniforms.lampShadowCount.value = 0;
  };
  return {
    lookup,
    /** Starts working out the shadows of lights in the plan's geometry, which is in the scene. */
    start(renderer: THREE.WebGLRenderer, geometry: THREE.Object3D, lamps: ShownRoomLight[]) {
      clear();
      depthScene.forget();
      if (lamps.length === 0) return;
      if (!target) {
        const size = Math.min(TEXTURE_SIZE, renderer.capabilities.maxTextureSize);
        const depthTexture = createDepthTexture(size);
        // Only the depth is used, so the colour is as small as it can be
        target = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, depthTexture });
        target.scissorTest = true;
        uniforms.lampDepth.value = depthTexture;
      }
      const pictures = lamps.flatMap((lamp, index) =>
        Array.from({ length: shadowPictures(lamp) }, (_, face) => ({
          lamp,
          face,
          lampsDone: face === shadowPictures(lamp) - 1 ? index + 1 : index,
        })),
      );
      const columns = Math.ceil(Math.sqrt(pictures.length));
      const size = Math.min(MAX_PICTURE_SIZE, Math.floor(target.width / columns));
      uniforms.lampPictures.value.set(size, columns, 1 / target.width);
      job = { geometry, pictures, done: 0 };
    },
    /** Whether some of the shadows are still to be worked out. */
    get working() {
      return job !== undefined;
    },
    /** Works out more of the shadows, for about `budget` milliseconds. Returns whether there was anything to do. */
    step(renderer: THREE.WebGLRenderer, budget: number) {
      if (!job || !target) return false;
      const { geometry, pictures: wanted } = job;
      const current = job;
      const pictures = target;
      const { x: size, y: columns } = uniforms.lampPictures.value;
      const until = performance.now() + budget;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(size / (size - BORDER_PIXELS * 2)));
      camera.near = NEAR_METRES;
      depthScene.draw(renderer, geometry, () => {
        do {
          const { lamp, face } = wanted[current.done];
          const { position, reach } = lamp;
          const { forward, up } = FACES[face];
          camera.far = reach;
          camera.updateProjectionMatrix();
          camera.position.copy(position);
          camera.up.copy(up);
          camera.lookAt(position.clone().add(forward));
          camera.updateMatrixWorld();
          const x = (current.done % columns) * size;
          const y = Math.floor(current.done / columns) * size;
          pictures.viewport.set(x, y, size, size);
          pictures.scissor.set(x, y, size, size);
          renderer.setRenderTarget(pictures);
          renderer.clear(false, true, false);
          renderer.render(depthScene.scene, camera);
          current.done++;
        } while (current.done < wanted.length && performance.now() < until);
      });
      uniforms.lampShadowCount.value = current.done === 0 ? 0 : wanted[current.done - 1].lampsDone;
      if (current.done === wanted.length) job = undefined;
      return true;
    },
    dispose() {
      clear();
      target?.depthTexture?.dispose();
      target?.dispose();
      target = undefined;
      uniforms.lampDepth.value = noShadows;
      noShadows.dispose();
      depthScene.dispose();
    },
  };
};
