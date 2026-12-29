import type { JsonPlan, MaterialType } from "./json/Document";
import { sha256 } from "./sha256";

/** The folder beside plan.json that holds a plan's textures. */
export const TEXTURES_FOLDER = "textures";

/** The name of a texture: the type of material it was made for, and the start of a hash of the file's contents. */
export const textureFileName = (type: MaterialType, bytes: Uint8Array) => `${type}-${sha256(bytes).slice(0, 8)}.jpg`;

/** The textures a plan uses, each once. */
export const texturesUsed = ({ materials = [] }: Pick<JsonPlan, "materials">) => [
  ...new Set(materials.map(({ texture }) => texture.file)),
];

/** Where the open plan's textures are kept. */
export type TextureSource = (name: string) => Promise<Uint8Array | undefined>;

/**
 * The textures made or used so far, by name. As a name comes from the file's contents, the files are good for any plan,
 * so there is one of these for the app, kept from one plan to the next.
 */
export class TextureFiles {
  readonly #files = new Map<string, Uint8Array>();
  readonly #listeners = new Set<() => void>();
  #source?: TextureSource;

  /** Where to look for textures that aren't held yet, which changes as plans are opened. */
  setSource(source: TextureSource | undefined) {
    this.#source = source;
    for (const listener of this.#listeners) listener();
  }

  /** Calls `listener` when textures that couldn't be found may now be. */
  subscribe(listener: () => void) {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Holds a new texture, to be saved with the first change to the plan that uses it, and returns its name. */
  add(type: MaterialType, bytes: Uint8Array) {
    const name = textureFileName(type, bytes);
    this.#files.set(name, bytes);
    return name;
  }

  /** A texture's contents, or undefined if it can't be found or isn't what its name says. */
  async load(name: string): Promise<Uint8Array | undefined> {
    const held = this.#files.get(name);
    if (held) return held;
    const bytes = await this.#source?.(name).catch(() => undefined);
    if (!bytes) return undefined;
    if (!name.endsWith(`-${sha256(bytes).slice(0, 8)}.jpg`)) {
      console.warn(`The texture ${name} is damaged, so it isn't shown.`);
      return undefined;
    }
    this.#files.set(name, bytes);
    return bytes;
  }
}

export const textureFiles = new TextureFiles();
