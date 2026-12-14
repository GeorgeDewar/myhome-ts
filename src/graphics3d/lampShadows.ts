import * as THREE from "three";
import type { BounceLamp } from "./bounce";
import { createDepthScene } from "./depthDrawing";

/**
 * Proof of concept: shadows from the room lights, worked out once for a plan rather than each frame.
 *
 * The plan is drawn from each light in five directions, as depth pictures like shadow maps, side by side in one
 * texture. A surface looks up whether each light in reach sees it. Lights are just under their ceilings, so the sixth
 * direction, up, would only see the ceiling.
 */

// Which way each picture looks, and which way is up in it
const FACES = [
  { forward: [1, 0, 0], up: [0, 1, 0] },
  { forward: [-1, 0, 0], up: [0, 1, 0] },
  { forward: [0, 0, 1], up: [0, 1, 0] },
  { forward: [0, 0, -1], up: [0, 1, 0] },
  { forward: [0, -1, 0], up: [0, 0, -1] },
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
export type LampShadowLookup = { uniforms: Record<string, THREE.IUniform>; declarations: string };

const declarations = `
// The sky as several lights already takes most of the textures a shader can have, so then there are no lamp shadows
#if NUM_DIR_LIGHT_SHADOWS < 2
#define LAMP_SHADOWS
uniform highp sampler2DShadow lampDepth;
#endif
// How many lamps' shadows are worked out
uniform int lampShadowCount;
// The pictures' size in pixels, how many are in each row, and one over the texture's size
uniform vec3 lampPictures;
// How much of a lamp, by its index from 1, a surface sees, from 0 to 1, given where it is from the lamp, its normal, how
// far above the lamp the ceiling is, and how far the lamp reaches
float lampSeen(int lamp, vec3 from, vec3 normal, float ceiling, float reach) {
#ifdef LAMP_SHADOWS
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
  if (size.y >= ahead) {
    // Straight up is only the ceiling
    if (from.y > 0.0) return from.y > ceiling + 0.05 ? 0.0 : 1.0;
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
  int picture = (lamp - 1) * ${FACES.length} + face;
  int columns = int(lampPictures.y + 0.5);
  at += vec2(picture % columns, picture / columns) * lampPictures.x;
  float near = ${NEAR_METRES.toFixed(2)};
  float distance = max(ahead - ${BIAS_METRES.toFixed(2)}, near);
  float depth = reach * (distance - near) / ((reach - near) * distance);
  at *= lampPictures.z;
  float apart = ${SOFT_PIXELS.toFixed(1)} * lampPictures.z;
  float middle = texture(lampDepth, vec3(at, depth));
  float corners = 0.0;
  for (int i = 0; i < 4; i++) corners += texture(lampDepth, vec3(at + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * apart, depth));
  // Most lights are wholly hidden, or in plain sight
  if (middle + corners <= 0.0) return 0.0;
  if (middle + corners >= 5.0) return 1.0;
  float sides = 0.0;
  for (int i = 0; i < 4; i++) {
    float to = float(i & 1) * 2.0 - 1.0;
    sides += texture(lampDepth, vec3(at + (i < 2 ? vec2(to, 0.0) : vec2(0.0, to)) * apart, depth));
  }
  return (middle * 4.0 + sides * 2.0 + corners) / 16.0;
#else
  return 1.0;
#endif
}`;

const createDepthTexture = (size: number) => {
  const texture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  texture.compareFunction = THREE.LessEqualCompare;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
};

export const createLampShadows = () => {
  // Used until there are shadows. Without a depth texture, nothing that uses the shader is drawn, even if it doesn't
  // look anything up, and three.js's own stand-in is never sent to the graphics card.
  const noShadows = createDepthTexture(1);
  noShadows.needsUpdate = true;
  const uniforms = {
    lampDepth: { value: noShadows },
    lampShadowCount: { value: 0 },
    lampPictures: { value: new THREE.Vector3(1, 1, 1) },
  };
  const lookup: LampShadowLookup = { uniforms, declarations };
  const depthScene = createDepthScene();
  const camera = new THREE.PerspectiveCamera();
  let target: THREE.WebGLRenderTarget | undefined;
  let job: { geometry: THREE.Object3D; lamps: BounceLamp[]; done: number } | undefined;

  const clear = () => {
    job = undefined;
    uniforms.lampShadowCount.value = 0;
  };
  return {
    lookup,
    /** Starts working out the shadows of lights in the plan's geometry, which is in the scene. */
    start(renderer: THREE.WebGLRenderer, geometry: THREE.Object3D, lamps: BounceLamp[]) {
      clear();
      if (lamps.length === 0) return;
      if (!target) {
        const size = Math.min(TEXTURE_SIZE, renderer.capabilities.maxTextureSize);
        const depthTexture = createDepthTexture(size);
        // Only the depth is used, so the colour is as small as it can be
        target = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, depthTexture });
        target.scissorTest = true;
        uniforms.lampDepth.value = depthTexture;
      }
      const columns = Math.ceil(Math.sqrt(lamps.length * FACES.length));
      const size = Math.min(MAX_PICTURE_SIZE, Math.floor(target.width / columns));
      uniforms.lampPictures.value.set(size, columns, 1 / target.width);
      job = { geometry, lamps, done: 0 };
    },
    /** Works out more of the shadows, for about `budget` milliseconds. Returns whether there was anything to do. */
    step(renderer: THREE.WebGLRenderer, budget: number) {
      if (!job || !target) return false;
      const { geometry, lamps } = job;
      const current = job;
      const pictures = target;
      const { x: size, y: columns } = uniforms.lampPictures.value;
      const until = performance.now() + budget;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(size / (size - BORDER_PIXELS * 2)));
      camera.near = NEAR_METRES;
      depthScene.draw(renderer, geometry, () => {
        do {
          const { position, reach } = lamps[Math.floor(current.done / FACES.length)];
          const { forward, up } = FACES[current.done % FACES.length];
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
        } while (current.done < lamps.length * FACES.length && performance.now() < until);
      });
      uniforms.lampShadowCount.value = Math.floor(current.done / FACES.length);
      if (current.done === lamps.length * FACES.length) job = undefined;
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
