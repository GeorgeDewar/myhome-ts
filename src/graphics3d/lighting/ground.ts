import * as THREE from "three";
import { replaceInShader } from "../shaderPatch";

/**
 * Draws a 1m grid on the ground, over the same area as the grid shown with simple lighting. It is part of the ground's
 * shader, as lines just above the ground flicker. The lines are about a pixel wide, with soft edges. They are a little
 * brighter than the ground is drawn, so that they show by day without glaring at night, and fade out where they are too
 * close together to tell apart.
 */
const drawGrid = (material: THREE.Material) => {
  const patch = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    patch.call(material, shader, renderer);
    shader.fragmentShader = replaceInShader(
      shader.fragmentShader,
      "#include <colorspace_fragment>",
      `{
  vec2 gridAcross = dFdx(vSurfaceWorld.xz);
  vec2 gridDown = dFdy(vSurfaceWorld.xz);
  // How far it is across a pixel, in metres
  vec2 gridPixel = max(sqrt(gridAcross * gridAcross + gridDown * gridDown), vec2(1e-5));
  vec2 gridAway = abs(fract(vSurfaceWorld.xz - 0.5) - 0.5) / gridPixel;
  vec2 gridLines = (1.0 - min(gridAway, 1.0)) * (1.0 - smoothstep(0.15, 0.5, gridPixel));
  vec2 gridInside = step(abs(vSurfaceWorld.xz), vec2(50.0) + gridPixel);
  float gridLine = max(gridLines.x, gridLines.y) * gridInside.x * gridInside.y;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 1.5 + 0.02, gridLine);
}
#include <colorspace_fragment>`,
    );
  };
  material.customProgramCacheKey = () => "ground";
};

/** The ground outside, with a grid. `light` has its material lit like the plan's, which the grid's place comes from. */
export const createGround = (light: (material: THREE.Material) => void) => {
  const material = new THREE.MeshStandardMaterial({ color: 0x9aa58a, roughness: 1 });
  light(material);
  drawGrid(material);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(200, 64), material);
  ground.rotation.x = -Math.PI / 2;
  // Just below the ground floor, so that it doesn't flicker through floors at 0
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  return ground;
};
