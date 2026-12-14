import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBounce } from "./bounce";
import { createGround } from "./ground";
import { applyHighlight } from "./highlight";
import { createLampShadows } from "./lampShadows";
import { thickSlabDepth } from "./planGeometry";
import { createSkyBake } from "./skyBake";

/** A material's shaders once changed, from those of three.js, which an update to it could change. */
const compile = (material: THREE.Material, { vertexShader, fragmentShader }: THREE.ShaderLibShader) => {
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, undefined as never);
  return shader;
};

// Each change fails if the part of the shader it replaces isn't there
describe("changes to three.js's shaders", () => {
  const bounce = createBounce(createSkyBake(() => bounce.uniforms).light, createLampShadows().lookup);

  it("lights surfaces and the ground only while the light is on", () => {
    const surface = new THREE.MeshStandardMaterial();
    bounce.apply(surface);
    const ground = createGround(bounce.apply).material;
    expect(compile(surface, THREE.ShaderLib.physical).fragmentShader).toBe(THREE.ShaderLib.physical.fragmentShader);
    const offKey = surface.customProgramCacheKey();
    bounce.enable(true);
    expect(surface.customProgramCacheKey()).not.toBe(offKey);
    expect(compile(surface, THREE.ShaderLib.physical).fragmentShader).toContain("bounceSpreadAt(bounceProbe");
    expect(compile(ground, THREE.ShaderLib.physical).fragmentShader).toContain("gridLine");
  });

  it("highlights glass", () => {
    const glass = new THREE.MeshPhysicalMaterial();
    applyHighlight(glass);
    expect(compile(glass, THREE.ShaderLib.physical).fragmentShader).toContain("gl_FragColor.rgb += emissive;");
  });

  it("thickens ceilings in shadows", () => {
    expect(compile(thickSlabDepth, THREE.ShaderLib.depth).vertexShader).toContain("transformed.z -= 0.05;");
  });
});
