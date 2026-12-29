import { useEffect, useState } from "react";
import { textureFiles } from "../model/textureFiles";

// Kept for as long as the app is open, as there are few and they are used again and again
const urls = new Map<string, string>();

/** An address to show a texture with, once it has loaded; undefined if it can't be found. */
export const useTextureUrl = (name: string | undefined) => {
  const [, setShown] = useState<string>();
  useEffect(() => {
    if (name === undefined) return;
    let current = true;
    const load = async () => {
      if (urls.has(name)) return;
      const bytes = await textureFiles.load(name);
      if (!bytes) return;
      if (!urls.has(name)) {
        urls.set(name, URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/jpeg" })));
      }
      if (current) setShown(name);
    };
    void load();
    const unsubscribe = textureFiles.subscribe(() => void load());
    return () => {
      current = false;
      unsubscribe();
    };
  }, [name]);
  return name === undefined ? undefined : urls.get(name);
};
