import { unzlibSync, zlibSync } from "fflate";
import { applyDelta } from "./delta";
import { fromHex, sha1, toHex } from "./sha1";

const TYPES = { commit: 1, tree: 2, blob: 3, tag: 4 } as const;
const TYPE_NAMES = ["", "commit", "tree", "blob", "tag"] as const;
const OFFSET_DELTA = 6;
const NAMED_DELTA = 7;

export type ObjectType = keyof typeof TYPES;
export type GitObject = { oid: string; type: ObjectType; bytes: Uint8Array };

/** A git pack, and its index. `name` is `pack-` and a hash, without an extension. */
export type Pack = { name: string; pack: Uint8Array; index: Uint8Array };

/** An object as a pack holds it: whole, or as a delta on another, its `base`. */
export type PackEntry = {
  oid: string;
  /** Left out for a delta, which has its base's type. */
  type?: ObjectType;
  base?: string;
  /** The size of `data` before it was compressed. */
  size: number;
  /** The object or delta, compressed. */
  data: Uint8Array;
};

const ascii = (text: string) => new TextEncoder().encode(text);

/** Makes an object of git's, named by its hash. */
export const gitObject = (type: ObjectType, bytes: Uint8Array): GitObject => ({
  type,
  bytes,
  oid: toHex(sha1(ascii(`${type} ${bytes.length}\0`), bytes)),
});

export const wholeEntry = ({ oid, type, bytes }: GitObject): PackEntry => ({
  oid,
  type,
  size: bytes.length,
  data: zlibSync(bytes),
});

export const deltaEntry = (oid: string, base: string, delta: Uint8Array): PackEntry => ({
  oid,
  base,
  size: delta.length,
  data: zlibSync(delta),
});

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
const crc32 = (bytes: Uint8Array) => {
  let crc = -1;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
};

/** An entry's type and size, in 4 bits of the first byte and then 7 a byte, least significant first. */
const entryHeader = (type: number, size: number) => {
  const header = [];
  let byte = (type << 4) | (size & 15);
  for (let rest = Math.floor(size / 16); rest > 0; rest = Math.floor(rest / 128)) {
    header.push(byte | 0x80);
    byte = rest & 0x7f;
  }
  return [...header, byte];
};

/** How far back a delta's base is, 7 bits a byte, most significant first, each but the last less one. */
const distanceBytes = (distance: number) => {
  const bytes = [distance % 128];
  for (let rest = Math.floor(distance / 128); rest > 0; rest = Math.floor(rest / 128)) {
    rest--;
    bytes.unshift((rest % 128) | 0x80);
  }
  return bytes;
};

/**
 * Writes a pack and its index (version 2), in the formats described by gitformat-pack, keeping the order except
 * that each delta's base goes before it. Every base must be among the entries.
 */
export function writePack(entries: Iterable<PackEntry>): Pack {
  const byOid = new Map<string, PackEntry>();
  for (const entry of entries) byOid.set(entry.oid, entry);
  const start = new Uint8Array(12);
  start.set(ascii("PACK"));
  new DataView(start.buffer).setUint32(4, 2);
  new DataView(start.buffer).setUint32(8, byOid.size);
  const placed = new Map<string, { offset: number; head: Uint8Array; data: Uint8Array }>();
  let offset = start.length;
  for (const entry of byOid.values()) {
    const chain: PackEntry[] = [];
    for (let next = entry; !placed.has(next.oid);) {
      chain.push(next);
      if (next.base === undefined) break;
      const base = byOid.get(next.base);
      if (!base || chain.length > byOid.size) throw new Error("A delta's base is missing from its pack.");
      next = base;
    }
    for (const { oid, type, base, size, data } of chain.reverse()) {
      const head = Uint8Array.from(
        base === undefined
          ? entryHeader(TYPES[type!], size)
          : [...entryHeader(OFFSET_DELTA, size), ...distanceBytes(offset - placed.get(base)!.offset)],
      );
      placed.set(oid, { offset, head, data });
      offset += head.length + data.length;
    }
  }

  const pack = new Uint8Array(offset + 20);
  pack.set(start);
  for (const entry of placed.values()) {
    pack.set(entry.head, entry.offset);
    pack.set(entry.data, entry.offset + entry.head.length);
  }
  const checksum = sha1(pack.subarray(0, offset));
  pack.set(checksum, offset);

  const oids = [...placed.keys()].sort();
  const count = oids.length;
  const index = new Uint8Array(8 + 1024 + count * 28 + 40);
  const view = new DataView(index.buffer);
  index.set([0xff, 0x74, 0x4f, 0x63]);
  view.setUint32(4, 2);
  // How many objects have names starting with each byte or a lower one
  for (let byte = 0, seen = 0; byte < 256; byte++) {
    while (seen < count && parseInt(oids[seen].slice(0, 2), 16) <= byte) seen++;
    view.setUint32(8 + byte * 4, seen);
  }
  oids.forEach((oid, i) => {
    const entry = placed.get(oid)!;
    index.set(fromHex(oid), 1032 + i * 20);
    const end = entry.offset + entry.head.length + entry.data.length;
    view.setUint32(1032 + count * 20 + i * 4, crc32(pack.subarray(entry.offset, end)));
    view.setUint32(1032 + count * 24 + i * 4, entry.offset);
  });
  index.set(checksum, 1032 + count * 28);
  index.set(sha1(index.subarray(0, -20)), index.length - 20);
  return { name: `pack-${toHex(checksum)}`, pack, index };
}

/** The objects in a pack and where each starts, from its index, or undefined if the index isn't one this reads. */
function readIndex(index: Uint8Array) {
  if (index.length < 1032 + 40) return undefined;
  const view = new DataView(index.buffer, index.byteOffset, index.byteLength);
  if (view.getUint32(0) !== 0xff744f63 || view.getUint32(4) !== 2) return undefined;
  const count = view.getUint32(8 + 255 * 4);
  if (index.length < 1032 + count * 28 + 40) return undefined;
  return Array.from({ length: count }, (_, i) => ({
    oid: toHex(index.subarray(1032 + i * 20, 1052 + i * 20)),
    offset: view.getUint32(1032 + count * 24 + i * 4),
  }));
}

/** The names of the objects in a pack, from its index, or undefined if the index isn't one this reads. */
export const packedOids = (index: Uint8Array) => readIndex(index)?.map(({ oid }) => oid);

/** Reads the entries of a pack, in order, without decompressing them. */
export function readPack({ pack, index }: Pick<Pack, "pack" | "index">): PackEntry[] {
  const places = readIndex(index)?.sort((a, b) => a.offset - b.offset);
  if (!places) throw new Error("A pack's index can't be read.");
  const oidAt = new Map(places.map(({ oid, offset }) => [offset, oid]));
  return places.map(({ oid, offset }, i) => {
    let at = offset;
    let byte = pack[at++];
    const type = (byte >> 4) & 7;
    let size = byte & 15;
    for (let scale = 16; byte & 0x80; scale *= 128) {
      byte = pack[at++];
      size += (byte & 0x7f) * scale;
    }
    let base: string | undefined;
    if (type === OFFSET_DELTA) {
      byte = pack[at++];
      let distance = byte & 0x7f;
      while (byte & 0x80) {
        byte = pack[at++];
        distance = (distance + 1) * 128 + (byte & 0x7f);
      }
      base = oidAt.get(offset - distance);
      if (!base) throw new Error("A delta's base is missing from its pack.");
    } else if (type === NAMED_DELTA) {
      base = toHex(pack.subarray(at, at + 20));
      at += 20;
    }
    const end = places[i + 1]?.offset ?? pack.length - 20;
    return { oid, type: base ? undefined : (TYPE_NAMES[type] as ObjectType), base, size, data: pack.subarray(at, end) };
  });
}

/** How much to keep of the objects read last, as the next delta is most likely on one of them. */
const CACHE_BYTES = 4_000_000;

/** Reads objects from packs' entries. */
export class PackedObjects {
  readonly #entries = new Map<string, PackEntry>();
  readonly #recent = new Map<string, GitObject>();
  #recentBytes = 0;

  add(entries: PackEntry[]) {
    for (const entry of entries) if (!this.#entries.has(entry.oid)) this.#entries.set(entry.oid, entry);
  }

  read(oid: string): GitObject | undefined {
    // Down to an object read lately, or one that's whole, then back up through the deltas
    const deltas: PackEntry[] = [];
    let object: GitObject | undefined;
    for (let next = oid; !object;) {
      object = this.#recent.get(next);
      if (object) break;
      const entry = this.#entries.get(next);
      if (!entry || deltas.length > this.#entries.size) return undefined;
      if (entry.base === undefined) object = { oid: next, type: entry.type!, bytes: unzlibSync(entry.data) };
      else {
        deltas.push(entry);
        next = entry.base;
      }
    }
    for (const entry of deltas.reverse())
      object = { oid: entry.oid, type: object.type, bytes: applyDelta(object.bytes, unzlibSync(entry.data)) };
    this.#keep(object);
    return object;
  }

  #keep(object: GitObject) {
    if (this.#recent.delete(object.oid)) this.#recentBytes -= object.bytes.length;
    this.#recent.set(object.oid, object);
    this.#recentBytes += object.bytes.length;
    for (const [oid, { bytes }] of this.#recent) {
      if (this.#recentBytes <= CACHE_BYTES || oid === object.oid) break;
      this.#recent.delete(oid);
      this.#recentBytes -= bytes.length;
    }
  }
}
