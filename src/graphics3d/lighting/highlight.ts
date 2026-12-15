import type * as THREE from "three";
import { replaceInShader } from "../shaderPatch";

// How much of a highlighted surface's own light is shown with realistic lighting, so that the colour shows on bright ones
const LIGHT_SHARE = 0.5;

/**
 * Has a lit material's shader add its emissive colour, which is only used for highlighting what is selected, to the
 * colour it is drawn in rather than to its light. A highlight then looks the same by day and by night, whatever the
 * exposure.
 */
export const patchHighlight = (shader: { fragmentShader: string }) => {
  shader.fragmentShader = replaceInShader(
    shader.fragmentShader,
    "vec3 totalEmissiveRadiance = emissive;",
    "vec3 totalEmissiveRadiance = vec3(0.0);",
  );
  shader.fragmentShader = replaceInShader(
    shader.fragmentShader,
    "#include <tonemapping_fragment>",
    `#include <tonemapping_fragment>
#ifdef TONE_MAPPING
  if (emissive != vec3(0.0)) gl_FragColor.rgb *= ${LIGHT_SHARE.toFixed(2)};
#endif
  gl_FragColor.rgb += emissive;`,
  );
};

/** Has a material that isn't otherwise changed show its highlight that way. */
export const applyHighlight = (material: THREE.Material) => {
  material.onBeforeCompile = patchHighlight;
  material.customProgramCacheKey = () => "highlight";
};
