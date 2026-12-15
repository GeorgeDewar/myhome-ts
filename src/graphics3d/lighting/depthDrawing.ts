import * as THREE from "three";

/** Draws to render targets, without clearing them, and puts the renderer's state back afterwards. */
export const drawing = (renderer: THREE.WebGLRenderer, draw: () => void) => {
  const previousTarget = renderer.getRenderTarget();
  const previousClear = renderer.getClearColor(new THREE.Color());
  const previousAlpha = renderer.getClearAlpha();
  const previousShadows = renderer.shadowMap.enabled;
  const previousAutoClear = renderer.autoClear;
  renderer.shadowMap.enabled = false;
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  try {
    draw();
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClear, previousAlpha);
    renderer.shadowMap.enabled = previousShadows;
    renderer.autoClear = previousAutoClear;
  }
};

/** A scene for drawing only the depth of what is in it. */
export const createDepthScene = () => {
  const scene = new THREE.Scene();
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  scene.overrideMaterial = material;
  return {
    scene,
    /** Puts the plan's geometry in the scene while drawing, with only what casts shadows: not glass. */
    draw(renderer: THREE.WebGLRenderer, geometry: THREE.Object3D, draw: () => void) {
      const parent = geometry.parent;
      const hidden: THREE.Object3D[] = [];
      geometry.traverse((object) => {
        if (object instanceof THREE.Mesh && object.visible && !object.castShadow) {
          object.visible = false;
          hidden.push(object);
        }
      });
      scene.add(geometry);
      try {
        drawing(renderer, draw);
      } finally {
        parent?.add(geometry);
        hidden.forEach((object) => (object.visible = true));
      }
    },
    dispose: () => material.dispose(),
  };
};

export type DepthScene = ReturnType<typeof createDepthScene>;
