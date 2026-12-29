import * as THREE from "three";
import type { TextureFiles } from "../model/textureFiles";

const decode = async (bytes: Uint8Array) => {
  // WebGL can't flip an image in this form as it takes it in, so it is flipped here
  const image = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }), {
    imageOrientation: "flipY",
  });
  const texture = new THREE.Texture(image);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  // Floors are mostly seen at a low angle, where they would otherwise blur
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
};

/**
 * Puts pictures on the materials in a view that name one in `userData.texture`, which show their plain colour until it
 * has loaded, or if it can't be found. Each picture is kept for as long as the view, as geometry is made again with
 * every edit. `onChange` is called when pictures start loading, and when each is ready or can't be found.
 */
export const createTextureLoader = (files: TextureFiles, onChange: (loading: boolean) => void) => {
  const loaded = new Map<string, THREE.Texture>();
  let loading = new Set<string>();
  let group: THREE.Object3D | undefined;
  let disposed = false;

  const load = async (name: string) => {
    // Replaced when there is somewhere else to look
    const current = loading;
    if (current.has(name)) return;
    current.add(name);
    onChange(true);
    try {
      const bytes = await files.load(name);
      const texture = bytes && (await decode(bytes));
      if (!texture) return;
      if (disposed || loaded.has(name)) disposeTexture(texture);
      else {
        loaded.set(name, texture);
        show();
      }
    } catch (error) {
      console.warn(`Couldn't show the texture ${name}`, error);
    } finally {
      current.delete(name);
      if (!disposed) onChange(loading.size > 0);
    }
  };

  const show = () =>
    group?.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
      const { material } = object;
      const name = material.userData.texture as string | undefined;
      if (name === undefined || material.map) return;
      const texture = loaded.get(name);
      if (!texture) {
        void load(name);
        return;
      }
      material.map = texture;
      material.color.setHex(0xffffff);
      material.needsUpdate = true;
    });

  const unsubscribe = files.subscribe(() => {
    loading = new Set();
    show();
  });
  return {
    /** Sets the geometry in the view. */
    setPlan(next: THREE.Object3D) {
      group = next;
      show();
    },
    dispose() {
      disposed = true;
      group = undefined;
      unsubscribe();
      loaded.forEach(disposeTexture);
      loaded.clear();
    },
  };
};

const disposeTexture = (texture: THREE.Texture) => {
  texture.dispose();
  (texture.image as ImageBitmap).close();
};
