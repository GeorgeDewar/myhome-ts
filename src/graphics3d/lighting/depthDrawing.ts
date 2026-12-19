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

/**
 * The triangles of what casts shadows in `geometry` (not glass), in world space, as one mesh, so that drawing its depth
 * takes one draw call rather than one for each of its many meshes.
 */
const mergedCasters = (geometry: THREE.Object3D) => {
  geometry.updateMatrixWorld(true);
  const parts: Float32Array[] = [];
  let length = 0;
  const point = new THREE.Vector3();
  const visit = (object: THREE.Object3D) => {
    if (!object.visible) return;
    if (object instanceof THREE.Mesh && object.castShadow) {
      const source = object.geometry as THREE.BufferGeometry;
      const position = source.getAttribute("position");
      const index = source.getIndex();
      const count = index ? index.count : position.count;
      const part = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        point.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(object.matrixWorld);
        part[i * 3] = point.x;
        part[i * 3 + 1] = point.y;
        part[i * 3 + 2] = point.z;
      }
      parts.push(part);
      length += part.length;
    }
    object.children.forEach(visit);
  };
  visit(geometry);
  const positions = new Float32Array(length);
  let offset = 0;
  for (const part of parts) {
    positions.set(part, offset);
    offset += part.length;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return merged;
};

/** A scene for drawing only the depth of what is in it. */
export const createDepthScene = () => {
  const scene = new THREE.Scene();
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  let drawn: THREE.Object3D | undefined;
  return {
    scene,
    /** Draws with the plan's geometry in the scene, with only what casts shadows: not glass. */
    draw(renderer: THREE.WebGLRenderer, geometry: THREE.Object3D, draw: () => void) {
      if (drawn !== geometry) {
        mesh.geometry.dispose();
        mesh.geometry = mergedCasters(geometry);
        drawn = geometry;
      }
      drawing(renderer, draw);
    },
    /** Makes the next drawing gather the geometry's triangles again, as what is shown in it may have changed. */
    forget: () => {
      drawn = undefined;
    },
    dispose: () => {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
};

export type DepthScene = ReturnType<typeof createDepthScene>;
