import git from "isomorphic-git";
import { PLAN_FILE, type PlanCopy } from "../PlanRepository";
import { packedOids, writePack, type GitObject, type Pack } from "./gitPack";
import { writePlanFile, type PlanFile } from "./planFile";

/** How many packs a file has before they are combined into one. */
const MAX_PACKS = 10;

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
    await fs.promises.writeFile(`${path}.pack`, pack);
    if (index) await fs.promises.writeFile(`${path}.idx`, index);
    else await git.indexPack({ fs, dir, filepath: `.git/objects/pack/${name}.pack` });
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

/** Reads every object a commit needs, newest first, except those in `known` and what they need. */
async function readObjects({ fs, dir }: PlanCopy, head: string, known: Set<string>): Promise<GitObject[]> {
  const seen = new Set(known);
  const cache = {};
  const objects: GitObject[] = [];
  const read = async (oid: string) => {
    const { type, object } = await git.readObject({ fs, dir, oid, format: "content", cache });
    objects.push({ oid, type: type as GitObject["type"], bytes: object as Uint8Array });
  };
  const isNew = (oid: string) => !seen.has(oid) && !!seen.add(oid);
  const readTree = async (oid: string) => {
    if (!isNew(oid)) return;
    await read(oid);
    for (const entry of (await git.readTree({ fs, dir, oid, cache })).tree) {
      if (entry.type === "tree") await readTree(entry.oid);
      else if (entry.type === "blob" && isNew(entry.oid)) await read(entry.oid);
    }
  };
  const commits = [head];
  while (commits.length > 0) {
    const oid = commits.pop()!;
    if (!isNew(oid)) continue;
    await read(oid);
    const { commit } = await git.readCommit({ fs, dir, oid, cache });
    await readTree(commit.tree);
    commits.push(...commit.parent);
  }
  return objects;
}

/**
 * Writes a copy's plan and history, up to the commit `head`, as a plan file. `packs` are those the file had
 * before, which are kept, with a pack of what's new, until there are so many that they are combined.
 */
export async function writeHistory(
  copy: PlanCopy,
  head: string,
  packs: Pack[] = [],
): Promise<{ bytes: Uint8Array<ArrayBuffer>; packs: Pack[] }> {
  const kept = packs.length < MAX_PACKS ? packs : [];
  const known = new Set(kept.flatMap(({ index }) => packedOids(index) ?? []));
  const objects = await readObjects(copy, head, known);
  const written = objects.length > 0 ? [...kept, await writePack(objects)] : kept;
  return { bytes: writePlanFile({ plan: await planAt(copy, head), head, packs: written }), packs: written };
}
