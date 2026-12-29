import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { TEXTURES_FOLDER } from "../../model/textureFiles";
import { gitObject, wholeEntry, writePack, type Pack } from "./gitPack";
import { fromHex } from "./sha1";

export const PLAN_FILE_EXTENSION = ".myhome";
export const PLAN_FILE_TYPE = "application/x-myhome";
/** The most a file's contents may come to, so that a damaged or hostile one can't use up the memory. */
const MAX_CONTENTS_BYTES = 1_000_000_000;

/** What a `.myhome` file holds, as read. */
export type PlanFile = {
  /** The text of plan.json. */
  plan: string;
  /** The latest commit of its history, if it has one. */
  head?: string;
  /** Packs whose indexes are missing are read too, as other tools may leave them out. */
  packs: (Omit<Pack, "index"> & { index?: Uint8Array })[];
  /** Objects outside packs, as left by committing to an unzipped plan with ordinary git, by path under `objects`. */
  loose: { path: string; bytes: Uint8Array }[];
};

const README = `This is a plan made with MyHome. It is a zip file.

plan.json is the plan as it is now, and the textures folder, if there is one,
holds the pictures its materials use.

The plan's history is kept with git. To see it, rename this file so that it ends
in .zip, unzip it, and run "git log" in the folder.
`;

const HEAD_REF = "refs/heads/main";
const OID = /^[0-9a-f]{40}$/;

/** The textures in a plan file, by name. */
export type Textures = ReadonlyMap<string, Uint8Array>;

/** Writes a plan file: the plan, its textures, and its history as a git repository that ordinary git can read. */
export function writePlanFile({
  plan,
  textures = new Map(),
  head,
  packs,
}: {
  plan: string;
  textures?: Textures;
  head: string;
  packs: Pack[];
}) {
  const text = (value: string) => strToU8(value);
  const entries: Zippable = {
    // First and uncompressed, so that tools can recognise the file by its start
    mimetype: [text(PLAN_FILE_TYPE), { level: 0 }],
    "README.txt": text(README),
    "plan.json": text(plan),
    // Compressed already
    ...Object.fromEntries(
      Array.from(textures, ([name, bytes]) => [`${TEXTURES_FOLDER}/${name}`, [bytes, { level: 0 }] as const]),
    ),
    ".git/HEAD": text(`ref: ${HEAD_REF}\n`),
    ".git/packed-refs": text(`# pack-refs with: peeled fully-peeled sorted \n${head} ${HEAD_REF}\n`),
    // Git doesn't take a folder for a repository without this one
    ".git/refs/": new Uint8Array(),
  };
  for (const { name, pack, index } of packs) {
    entries[`.git/objects/pack/${name}.pack`] = [pack, { level: 0 }];
    entries[`.git/objects/pack/${name}.idx`] = [index, { level: 0 }];
  }
  return zipSync(entries);
}

const WANTED =
  /^(plan\.json|\.git\/(HEAD|packed-refs|refs\/heads\/.+|objects\/([0-9a-f]{2}\/[0-9a-f]{38}|pack\/pack-[0-9a-f]+\.(pack|idx))))$/;

/**
 * Reads a plan file, ignoring anything in it that isn't the plan or its history, which has its textures too. Throws if it isn't one.
 */
export function readPlanFile(bytes: Uint8Array): PlanFile {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (!WANTED.test(name)) return false;
        total += originalSize;
        if (total > MAX_CONTENTS_BYTES) throw new Error("too large");
        return true;
      },
    });
  } catch (error) {
    throw new Error("it isn't a MyHome plan, or it's damaged.", { cause: error });
  }
  const text = (name: string) => (files[name] ? strFromU8(files[name]) : undefined);
  const plan = text("plan.json");
  if (plan === undefined) throw new Error("it isn't a MyHome plan, as there's no plan.json in it.");

  // HEAD names a branch, kept in a file of its own or in packed-refs, or else a commit
  const pointer = text(".git/HEAD")?.trim();
  const ref = pointer?.startsWith("ref: ") ? pointer.slice(5) : undefined;
  const head = ref
    ? (text(`.git/${ref}`)?.trim() ??
      text(".git/packed-refs")
        ?.split("\n")
        .find((line) => line.endsWith(` ${ref}`))
        ?.slice(0, 40))
    : pointer;

  const packs: PlanFile["packs"] = [];
  const loose: PlanFile["loose"] = [];
  for (const [name, content] of Object.entries(files)) {
    const path = name.replace(".git/objects/", "");
    if (path === name) continue;
    if (!path.startsWith("pack/")) loose.push({ path, bytes: content });
    else if (path.endsWith(".pack"))
      packs.push({ name: path.slice(5, -5), pack: content, index: files[name.replace(/pack$/, "idx")] });
  }
  return { plan, head: head && OID.test(head) ? head : undefined, packs, loose };
}

/** A git tree of files and folders, which must be in order of name. */
const treeOf = (entries: { mode: string; name: string; oid: string }[]) => {
  const parts = entries.flatMap(({ mode, name, oid }) => [strToU8(`${mode} ${name}\0`), fromHex(oid)]);
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return gitObject("tree", bytes);
};

/** A plan file whose history is only the plan as it is now, in one commit with the message given. */
export function planFileWithoutHistory(
  plan: string,
  {
    now = Date.now(),
    message = "Plan without its earlier history",
    textures = new Map(),
  }: { now?: number; message?: string; textures?: Textures } = {},
) {
  const blob = gitObject("blob", strToU8(plan));
  const pictures = [...textures.keys()]
    .sort()
    .map((name) => ({ mode: "100644", name, object: gitObject("blob", textures.get(name)!) }));
  const folder = pictures.length > 0 && treeOf(pictures.map(({ object, ...entry }) => ({ ...entry, oid: object.oid })));
  const tree = treeOf([
    { mode: "100644", name: "plan.json", oid: blob.oid },
    ...(folder ? [{ mode: "40000", name: TEXTURES_FOLDER, oid: folder.oid }] : []),
  ]);
  const who = `MyHome <> ${Math.floor(now / 1000)} +0000`;
  const commit = gitObject("commit", strToU8(`tree ${tree.oid}\nauthor ${who}\ncommitter ${who}\n\n${message}\n`));
  const objects = [commit, tree, blob, ...(folder ? [folder] : []), ...pictures.map(({ object }) => object)];
  return writePlanFile({ plan, textures, head: commit.oid, packs: [writePack(objects.map(wholeEntry))] });
}
