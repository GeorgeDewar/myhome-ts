import { zlibSync } from "fflate";
import { fromHex, sha1, toHex } from "./sha1";

export type GitObject = { oid: string; type: "commit" | "tree" | "blob" | "tag"; bytes: Uint8Array };

/** A git pack, and its index. `name` is `pack-` and a hash, without an extension. */
export type Pack = { name: string; pack: Uint8Array; index: Uint8Array };

const TYPE_NUMBERS = { commit: 1, tree: 2, blob: 3, tag: 4 };
/** How long to work before letting the page respond. */
const SLICE_MS = 12;

const ascii = (text: string) => new TextEncoder().encode(text);

/** Makes an object of git's, named by its hash. */
export const gitObject = (type: GitObject["type"], bytes: Uint8Array): GitObject => ({
  type,
  bytes,
  oid: toHex(sha1(ascii(`${type} ${bytes.length}\0`), bytes)),
});

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
const crc32 = (bytes: Uint8Array) => {
  let crc = -1;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
};

const concat = (parts: Uint8Array[]) => {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
};

/** An object's type and size, in 4 bits of the first byte and then 7 a byte, least significant first. */
const entryHeader = ({ type, bytes }: GitObject) => {
  const header = [];
  let byte = (TYPE_NUMBERS[type] << 4) | (bytes.length & 15);
  for (let size = Math.floor(bytes.length / 16); size > 0; size = Math.floor(size / 128)) {
    header.push(byte | 0x80);
    byte = size & 0x7f;
  }
  return Uint8Array.from([...header, byte]);
};

/**
 * Writes a pack of whole objects, without deltas, and its index (version 2), in the formats described by
 * gitformat-pack. Lets the page respond as it goes.
 */
export async function writePack(objects: GitObject[]): Promise<Pack> {
  const start = new Uint8Array(12);
  start.set(ascii("PACK"));
  new DataView(start.buffer).setUint32(4, 2);
  new DataView(start.buffer).setUint32(8, objects.length);
  const parts: Uint8Array[] = [start];
  const entries: { oid: string; offset: number; crc: number }[] = [];
  let offset = start.length;
  let sliceEnd = performance.now() + SLICE_MS;
  for (const object of objects) {
    const entry = concat([entryHeader(object), zlibSync(object.bytes)]);
    entries.push({ oid: object.oid, offset, crc: crc32(entry) });
    parts.push(entry);
    offset += entry.length;
    if (performance.now() > sliceEnd) {
      await new Promise((resolve) => setTimeout(resolve));
      sliceEnd = performance.now() + SLICE_MS;
    }
  }
  const body = concat(parts);
  const checksum = sha1(body);

  entries.sort((a, b) => (a.oid < b.oid ? -1 : 1));
  const count = entries.length;
  const index = new Uint8Array(8 + 1024 + count * 28 + 40);
  const view = new DataView(index.buffer);
  index.set([0xff, 0x74, 0x4f, 0x63]);
  view.setUint32(4, 2);
  // How many objects have names starting with each byte or a lower one
  for (let byte = 0, seen = 0; byte < 256; byte++) {
    while (seen < count && parseInt(entries[seen].oid.slice(0, 2), 16) <= byte) seen++;
    view.setUint32(8 + byte * 4, seen);
  }
  entries.forEach((entry, i) => {
    index.set(fromHex(entry.oid), 1032 + i * 20);
    view.setUint32(1032 + count * 20 + i * 4, entry.crc);
    view.setUint32(1032 + count * 24 + i * 4, entry.offset);
  });
  index.set(checksum, 1032 + count * 28);
  index.set(sha1(index.subarray(0, -20)), index.length - 20);
  return { name: `pack-${toHex(checksum)}`, pack: concat([body, checksum]), index };
}

/** The names of the objects in a pack, from its index, or undefined if the index isn't one this reads. */
export function packedOids(index: Uint8Array): string[] | undefined {
  if (index.length < 1032 + 40) return undefined;
  const view = new DataView(index.buffer, index.byteOffset, index.byteLength);
  if (view.getUint32(0) !== 0xff744f63 || view.getUint32(4) !== 2) return undefined;
  const count = view.getUint32(8 + 255 * 4);
  if (index.length < 1032 + count * 28 + 40) return undefined;
  return Array.from({ length: count }, (_, i) => toHex(index.subarray(1032 + i * 20, 1052 + i * 20)));
}
