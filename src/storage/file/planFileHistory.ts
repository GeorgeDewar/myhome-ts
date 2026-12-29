import { strFromU8, unzlibSync } from "fflate";
import git from "isomorphic-git";
import { TEXTURES_FOLDER } from "../../model/textureFiles";
import { PLAN_FILE, type PlanCopy } from "../PlanRepository";
import { makeDelta } from "./delta";
import {
  deltaEntry,
  PackedObjects,
  packedOids,
  readPack,
  wholeEntry,
  writePack,
  type GitObject,
  type ObjectType,
  type Pack,
  type PackEntry,
} from "./gitPack";
import { writePlanFile, type PlanFile } from "./planFile";
import { toHex } from "./sha1";

/** How many deltas in a row it may take to read a version of the plan. */
const MAX_DELTAS = 250;
/** How long to work before letting the page respond. */
const SLICE_MS = 12;

const AUTHOR = { name: "MyHome", email: "" };

const isFile = (fs: PlanCopy["fs"], path: string) =>
  fs.promises.stat(path).then(
    () => true,
    () => false,
  );

const planAt = async (copy: PlanCopy, oid: string) => {
  const { blob } = await git.readBlob({ fs: copy.fs, dir: copy.dir, oid, filepath: PLAN_FILE });
  return new TextDecoder().decode(blob);
};

/** The textures in a commit, by name. */
const texturesAt = async ({ fs, dir }: PlanCopy, oid: string) => {
  const folder = await git.readTree({ fs, dir, oid, filepath: TEXTURES_FOLDER }).catch(() => undefined);
  const textures = new Map<string, Uint8Array>();
  for (const { path, oid: file, type } of folder?.tree ?? [])
    if (type === "blob") textures.set(path, (await git.readBlob({ fs, dir, oid: file })).blob);
  return textures;
};

/** The copy's packs whose objects are all in another pack, going by its index. */
async function packsWithin({ fs, dir }: PlanCopy, index: Uint8Array) {
  const folder = `${dir}/.git/objects/pack`;
  const oids = new Set(packedOids(index));
  const within = [];
  for (const name of await fs.promises.readdir(folder)) {
    if (!name.endsWith(".idx")) continue;
    const held = packedOids((await fs.promises.readFile(`${folder}/${name}`)) as Uint8Array);
    if (held?.every((oid) => oids.has(oid))) within.push(name.slice(0, -4));
  }
  return within;
}

/**
 * Removes packs from a copy. They are renamed first so that git passes them over, and that is stored before
 * they go, as a page closed in between would otherwise leave git looking for a pack that isn't there.
 */
async function removePacks({ fs, dir }: PlanCopy, names: string[]) {
  if (names.length === 0) return;
  const paths = names.flatMap((name) => ["idx", "pack"].map((kind) => `${dir}/.git/objects/pack/${name}.${kind}`));
  await fs.promises.flush();
  for (const path of paths) await fs.promises.rename(path, `${path}.old`);
  await fs.promises.flush();
  for (const path of paths) await fs.promises.unlink(`${path}.old`);
  await fs.promises.flush();
}

/**
 * Brings the history in a plan file into a copy, and returns its latest commit. If plan.json was changed
 * outside the app, or has no history, that is a commit of its own. It is the same commit however often the
 * file is read, so that reading it twice doesn't look like two changes.
 */
export async function receiveHistory(copy: PlanCopy, file: PlanFile): Promise<string> {
  const { fs, dir } = copy;
  const objects = `${dir}/.git/objects`;
  for (const folder of [objects, `${objects}/pack`]) await fs.promises.mkdir(folder).catch(() => undefined);
  for (const { name, pack, index } of file.packs) {
    const path = `${objects}/pack/${name}`;
    if (await isFile(fs, `${path}.idx`)) continue;
    const replaced = index ? await packsWithin(copy, index) : [];
    await fs.promises.writeFile(`${path}.pack`, pack);
    if (index) await fs.promises.writeFile(`${path}.idx`, index);
    else await git.indexPack({ fs, dir, filepath: `.git/objects/pack/${name}.pack` });
    await removePacks(copy, replaced);
  }
  for (const { path, bytes } of file.loose) {
    await fs.promises.mkdir(`${objects}/${path.slice(0, 2)}`).catch(() => undefined);
    await fs.promises.writeFile(`${objects}/${path}`, bytes);
  }
  const { head } = file;
  let timestamp = 0;
  let tree: { mode: string; path: string; oid: string; type: "blob" | "tree" | "commit" }[] = [];
  if (head) {
    try {
      if ((await planAt(copy, head).catch(() => undefined)) === file.plan) return head;
      timestamp = (await git.readCommit({ fs, dir, oid: head })).commit.committer.timestamp;
      tree = (await git.readTree({ fs, dir, oid: head })).tree;
    } catch (error) {
      throw new Error("its history is damaged.", { cause: error });
    }
  }
  const blob = await git.writeBlob({ fs, dir, blob: new TextEncoder().encode(file.plan) });
  const author = { ...AUTHOR, timestamp, timezoneOffset: 0 };
  return git.commit({
    fs,
    dir,
    tree: await git.writeTree({
      fs,
      dir,
      tree: [
        ...tree.filter(({ path }) => path !== PLAN_FILE),
        { mode: "100644", path: PLAN_FILE, oid: blob, type: "blob" },
      ],
    }),
    parent: head ? [head] : [],
    message: head ? "Edited outside MyHome" : "Plan from a file without its history",
    author,
    committer: author,
    noUpdateBranch: true,
  });
}

/** Reads the objects of a copy, whether in packs or files of their own. */
function objectReader({ fs, dir }: PlanCopy) {
  const objects = `${dir}/.git/objects`;
  let packed: Promise<PackedObjects> | undefined;
  const readPacks = async () => {
    const all = new PackedObjects();
    for (const name of await fs.promises.readdir(`${objects}/pack`).catch(() => [])) {
      if (!name.endsWith(".idx")) continue;
      const path = `${objects}/pack/${name.slice(0, -4)}`;
      const index = (await fs.promises.readFile(`${path}.idx`)) as Uint8Array;
      all.add(readPack({ pack: (await fs.promises.readFile(`${path}.pack`)) as Uint8Array, index }));
    }
    return all;
  };
  return async (oid: string): Promise<GitObject> => {
    const loose = await fs.promises.readFile(`${objects}/${oid.slice(0, 2)}/${oid.slice(2)}`).catch(() => undefined);
    if (loose) {
      // Its type and size come first, ending with a zero
      const bytes = unzlibSync(loose as Uint8Array);
      const start = bytes.indexOf(0) + 1;
      return { oid, type: strFromU8(bytes.subarray(0, 8)).split(" ")[0] as ObjectType, bytes: bytes.subarray(start) };
    }
    const object = (await (packed ??= readPacks())).read(oid);
    if (!object) throw new Error("part of the plan's history is missing.");
    return object;
  };
}

/** The tree a commit holds, and the commits before it, from the lines at its start. */
const readCommit = (bytes: Uint8Array) => {
  const [start] = strFromU8(bytes).split("\n\n", 1);
  const named = (name: string) =>
    start.split("\n").flatMap((line) => (line.startsWith(`${name} `) ? [line.slice(name.length + 1)] : []));
  return { tree: named("tree")[0], parents: named("parent") };
};

/** What a tree holds: each entry is its mode, a space, its name, a zero, and its hash. */
const readTree = (bytes: Uint8Array) => {
  const entries = [];
  for (let at = 0; at < bytes.length;) {
    const zero = bytes.indexOf(0, at);
    const [mode, ...name] = strFromU8(bytes.subarray(at, zero)).split(" ");
    entries.push({ mode, name: name.join(" "), oid: toHex(bytes.subarray(zero + 1, zero + 21)) });
    at = zero + 21;
  }
  return entries;
};
const FOLDER = "40000";
/** Another repository's commit, which isn't in this one. */
const SUBMODULE = "160000";

/** A delta on `base` if that is smaller, or else the whole object. */
const smaller = (object: GitObject, base: GitObject) => {
  const delta = deltaEntry(object.oid, base.oid, makeDelta(base.bytes, object.bytes));
  if (delta.size < object.bytes.length / 20) return delta;
  const whole = wholeEntry(object);
  return delta.data.length < whole.data.length ? delta : whole;
};

/**
 * Packs a copy's history up to the commit `head`: the entries in `earlier`, and what's new since. Each version of
 * the plan is stored as its differences from the next newer one, so that the latest is quick to read, with a
 * whole one every so often. Everything else is small, and stored whole.
 */
async function packHistory(copy: PlanCopy, head: string, earlier: Map<string, PackEntry>): Promise<Pack> {
  const read = objectReader(copy);
  const added = new Map<string, PackEntry>();
  const isNew = (oid: string) => !earlier.has(oid) && !added.has(oid);
  let sliceEnd = performance.now() + SLICE_MS;
  const add = async (entry: PackEntry) => {
    added.set(entry.oid, entry);
    if (performance.now() < sliceEnd) return;
    await new Promise((resolve) => setTimeout(resolve));
    sliceEnd = performance.now() + SLICE_MS;
  };

  // The last version of the plan added, which is the oldest so far, and how many deltas it takes to read
  let last: { object: GitObject; depth: number } | undefined;
  const addPlan = async (oid: string) => {
    const object = await read(oid);
    const entry = last && last.depth < MAX_DELTAS ? smaller(object, last.object) : wholeEntry(object);
    last = { object, depth: entry.base ? last!.depth + 1 : 0 };
    await add(entry);
  };
  const addTree = async (oid: string, top: boolean) => {
    const tree = await read(oid);
    await add(wholeEntry(tree));
    for (const entry of readTree(tree.bytes)) {
      if (entry.mode === SUBMODULE || !isNew(entry.oid)) continue;
      if (entry.mode === FOLDER) await addTree(entry.oid, false);
      else if (top && entry.name === PLAN_FILE) await addPlan(entry.oid);
      else await add(wholeEntry(await read(entry.oid)));
    }
  };
  let before: string | undefined;
  const commits = [head];
  while (commits.length > 0) {
    const oid = commits.pop()!;
    if (!isNew(oid)) {
      if (earlier.has(oid)) before ??= oid;
      continue;
    }
    const object = await read(oid);
    await add(wholeEntry(object));
    const { tree, parents } = readCommit(object.bytes);
    if (isNew(tree)) await addTree(tree, true);
    commits.push(...parents);
  }

  // The version that was the latest before was stored whole, and can now be a delta too
  const entries = new Map(earlier);
  if (before && last) {
    const { tree } = readCommit((await read(before)).bytes);
    let plan = readTree((await read(tree)).bytes).find(({ name }) => name === PLAN_FILE)?.oid;
    // An undo may have brought back a version that was a delta already, in which case it is the one under it
    for (let base = plan && earlier.get(plan)?.base; base; base = earlier.get(base)?.base) plan = base;
    if (plan && earlier.has(plan) && last.depth + 1 + deltasOn(earlier, plan) <= MAX_DELTAS)
      entries.set(plan, smaller(await read(plan), last.object));
  }
  return writePack([...added.values(), ...entries.values()]);
}

/** The most deltas there are on top of an entry, one after another. */
const deltasOn = (entries: Map<string, PackEntry>, oid: string) => {
  const depths = new Map([[oid, 0]]);
  const depthOf = (entry: PackEntry) => {
    const chain: string[] = [];
    let next: PackEntry | undefined = entry;
    while (next && !depths.has(next.oid)) {
      chain.push(next.oid);
      next = next.base === undefined ? undefined : entries.get(next.base);
    }
    let depth = next ? depths.get(next.oid)! : -Infinity;
    for (const name of chain.reverse()) depths.set(name, ++depth);
    return depth;
  };
  let most = 0;
  for (const entry of entries.values()) most = Math.max(most, depthOf(entry));
  return most;
};

/**
 * Writes a copy's plan and history, up to the commit `head`, as a plan file. `packs` are those the file had
 * before, which are combined with what's new without being read in full.
 */
export async function writeHistory(
  copy: PlanCopy,
  head: string,
  packs: Pack[] = [],
): Promise<{ bytes: Uint8Array<ArrayBuffer>; packs: Pack[] }> {
  const earlier = new Map<string, PackEntry>();
  // Where packs share an object, the first pack's is kept, so that two deltas can't end up each on the other
  for (const pack of packs)
    for (const entry of readPack(pack)) if (!earlier.has(entry.oid)) earlier.set(entry.oid, entry);
  const pack = await packHistory(copy, head, earlier);
  const [plan, textures] = [await planAt(copy, head), await texturesAt(copy, head)];
  return { bytes: writePlanFile({ plan, textures, head, packs: [pack] }), packs: [pack] };
}
