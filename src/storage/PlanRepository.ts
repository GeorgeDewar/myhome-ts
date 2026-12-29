import "./bufferPolyfill";
import LightningFS from "@isomorphic-git/lightning-fs";
import git from "isomorphic-git";
import { textureFiles, TEXTURES_FOLDER } from "../model/textureFiles";
import type { PlaceName, RemoteName } from "./place";

export const PLAN_FILE = "plan.json";

export type Author = { name: string; email: string };

/** How this copy's branch stands against the remote's, as of the last fetch. */
export type Relation = "same" | "behind" | "ahead" | "diverged";

/** A commit, newest first in `log`. */
export type LoggedCommit = { oid: string; parent?: string; message: string };

/** The copy of a plan's repository in browser storage, for a remote to work on. */
export type PlanCopy = { fs: LightningFS; dir: string; branch: string };

/** Where a plan's repository is synced to, such as GitHub. */
export type PlanRemote = {
  readonly place: RemoteName;
  /** Makes the copy, from what is kept there. */
  clone(copy: PlanCopy): Promise<void>;
  /** Brings the remote's commits into the copy, as `origin`'s branch, without changing the copy's own branch. */
  fetch(copy: PlanCopy): Promise<void>;
  /** Sends the copy's commits, throwing a `DivergedError` if the remote has others. */
  push(copy: PlanCopy): Promise<void>;
};

type Options = {
  /** Names the plan's copy in browser storage: for GitHub, `owner/name`; for this browser, `browser:` and an ID. */
  fullName: string;
  branch: string;
  /** Left out for a plan kept only in this browser. */
  remote?: PlanRemote;
  /** Asked for only when committing, as it may need the network. */
  author: () => Promise<Author>;
};

// Each repository has its own browser database. LightningFS lets one tab use a database at a time, so tabs
// with different plans open would otherwise wait for each other.
const databaseName = (fullName: string) => `myhome-plan:${fullName}`;
/** The databases holding a plan's copy: its files, and LightningFS's lock where Web Locks aren't available. */
export const planDatabases = (fullName: string) => [databaseName(fullName), `${databaseName(fullName)}_lock`];
const fileSystems = new Map<string, LightningFS>();
const fileSystem = (fullName: string) => {
  let fs = fileSystems.get(fullName);
  if (!fs) {
    fs = new LightningFS(databaseName(fullName));
    fileSystems.set(fullName, fs);
  }
  return fs;
};

/** A plan's git repository in browser storage, where commits are made before they are pushed to its remote. */
export class PlanRepository {
  readonly dir: string;
  readonly #fs: LightningFS;

  constructor(private readonly options: Options) {
    this.dir = `/${options.fullName}`;
    this.#fs = fileSystem(options.fullName);
  }

  get fullName() {
    return this.options.fullName;
  }

  get place(): PlaceName {
    return this.options.remote?.place ?? "this browser";
  }

  /** Whether it syncs to somewhere, rather than being kept only in this browser. */
  get hasRemote() {
    return !!this.options.remote;
  }

  get #remote() {
    if (!this.options.remote) throw new Error("This plan is kept only in this browser.");
    return this.options.remote;
  }

  get #copy(): PlanCopy {
    return { fs: this.#fs, dir: this.dir, branch: this.options.branch };
  }

  async #exists() {
    try {
      await this.#fs.promises.stat(`${this.dir}/.git`);
      return true;
    } catch {
      return false;
    }
  }

  #branchRef() {
    return `refs/heads/${this.options.branch}`;
  }

  /**
   * Points the branch at a commit, once everything before it is in storage. LightningFS stores files at once,
   * but its list of them only after a pause, so a page closed in between would leave the branch pointing at a
   * commit that can't be found.
   */
  async #moveBranch(oid: string) {
    await this.#fs.promises.flush();
    await git.writeRef({ fs: this.#fs, dir: this.dir, ref: this.#branchRef(), value: oid, force: true });
    await this.#fs.promises.flush();
  }

  async #resolve(ref: string) {
    try {
      return await git.resolveRef({ fs: this.#fs, dir: this.dir, ref });
    } catch {
      return undefined;
    }
  }

  /** Starts an empty repository in browser storage, for a plan kept only there. */
  async create() {
    await git.init({ fs: this.#fs, dir: this.dir, defaultBranch: this.options.branch });
  }

  /** Whether there are no commits yet, as in a repository just made. */
  async isEmpty() {
    return !(await this.#resolve(this.#branchRef()));
  }

  /**
   * Brings in all the commits of another plan's repository, for carrying on from them here. Only for a
   * repository that is empty. The other is left as it was.
   */
  async copyHistoryFrom(source: PlanRepository) {
    const head = await source.#resolve(source.#branchRef());
    if (!head) return;
    const copy = async (path: string) => {
      await this.#fs.promises.mkdir(`${this.dir}/${path}`).catch(() => undefined);
      for (const name of await source.#fs.promises.readdir(`${source.dir}/${path}`)) {
        const child = `${path}/${name}`;
        if ((await source.#fs.promises.stat(`${source.dir}/${child}`)).isDirectory()) await copy(child);
        else {
          const bytes = (await source.#fs.promises.readFile(`${source.dir}/${child}`)) as Uint8Array;
          await this.#fs.promises.writeFile(`${this.dir}/${child}`, bytes);
        }
      }
    };
    await copy(".git/objects");
    await this.#moveBranch(head);
    await this.#useBranch();
    await git.checkout({ fs: this.#fs, dir: this.dir, ref: this.options.branch, force: true });
    await this.#fs.promises.flush();
  }

  /** Brings in the plan and history of a plan file. Only for a repository that is empty. */
  async copyPlanFile(bytes: Uint8Array) {
    const [{ readPlanFile }, { receiveHistory }] = await Promise.all([
      import("./file/planFile"),
      import("./file/planFileHistory"),
    ]);
    await this.#moveBranch(await receiveHistory(this.#copy, readPlanFile(bytes)));
    await git.checkout({ fs: this.#fs, dir: this.dir, ref: this.options.branch, force: true });
    await this.#fs.promises.flush();
  }

  /** The plan as last committed, and its history, as a plan file. */
  async toPlanFile() {
    const { writeHistory } = await import("./file/planFileHistory");
    const head = await this.#resolve(this.#branchRef());
    if (!head) throw new Error("nothing has been saved yet.");
    return (await writeHistory(this.#copy, head)).bytes;
  }

  /** Whether the repository has been copied into browser storage. */
  hasCopy() {
    return this.#exists();
  }

  /**
   * Opens the copy in browser storage without going to the remote, returning the plan file's text, or
   * undefined if the copy has none. The remote's changes are brought in afterwards (`PlanSync.check`).
   */
  async openCopy(): Promise<string | undefined> {
    await this.#useBranch();
    return this.readPlan();
  }

  /**
   * Copies the repository into browser storage, or brings an existing copy up to date if it has no
   * changes of its own, and returns the plan file's text, or undefined if the repository has none. Local
   * commits not yet pushed are kept, even if the remote has others; pushing then reports the divergence.
   */
  async open(): Promise<string | undefined> {
    if (!(await this.#exists())) await this.#remote.clone(this.#copy);
    else {
      if ((await this.fetch()) === "behind") await this.fastForward();
    }
    await this.#useBranch();
    return this.readPlan();
  }

  /**
   * Makes commits go on the plan's branch. Cloning an empty repository leaves the copy on git's default
   * branch, which may not be the repository's; commits already made there are moved over.
   */
  async #useBranch() {
    const ref = this.#branchRef();
    if (!(await this.#resolve(ref))) {
      const head = await this.#resolve("HEAD");
      if (head) await git.writeRef({ fs: this.#fs, dir: this.dir, ref, value: head, force: true });
    }
    // HEAD read one level deep is `ref: refs/heads/<branch>`
    const current = await git.resolveRef({ fs: this.#fs, dir: this.dir, ref: "HEAD", depth: 1 }).catch(() => undefined);
    if (current?.replace(/^ref: /, "") !== ref) {
      await git.writeRef({ fs: this.#fs, dir: this.dir, ref: "HEAD", value: ref, symbolic: true, force: true });
    }
  }

  /** Fetches the remote's branch, without changing this copy's. */
  async fetch(): Promise<Relation> {
    const before = await this.remoteHead();
    await this.#remote.fetch(this.#copy);
    const after = await this.remoteHead();
    const relation = await this.relation();
    if (!before || !after || before === after || (await this.#isAncestor(before, after))) return relation;
    // The remote has been put back to an earlier version, or to another one, such as a file from a backup. That
    // is brought in if this copy has nothing the remote didn't, rather than taken as lacking what was dropped.
    if ((await this.#resolve(this.#branchRef())) === before) return "behind";
    if (relation !== "ahead") return relation;
    // Remembered as it was, so that this is still known after a reload
    await this.#setRemoteHead(before);
    return "diverged";
  }

  #isAncestor(ancestor: string, oid: string) {
    return git.isDescendent({ fs: this.#fs, dir: this.dir, oid, ancestor, depth: -1 });
  }

  #setRemoteHead(value: string) {
    const ref = `refs/remotes/origin/${this.options.branch}`;
    return git.writeRef({ fs: this.#fs, dir: this.dir, ref, value, force: true });
  }

  /** The remote's branch as of the last fetch. */
  remoteHead() {
    return this.#resolve(`refs/remotes/origin/${this.options.branch}`);
  }

  async relation(): Promise<Relation> {
    const local = await this.#resolve(this.#branchRef());
    const remote = await this.remoteHead();
    if (local === remote) return "same";
    if (!remote) return "ahead";
    if (!local) return "behind";
    if (await this.#isAncestor(local, remote)) return "behind";
    if (await this.#isAncestor(remote, local)) return "ahead";
    return "diverged";
  }

  /** Moves this copy's branch to the remote's, as of the last fetch, and checks it out. */
  async fastForward() {
    const remote = await this.remoteHead();
    if (!remote) return;
    await this.#moveBranch(remote);
    await git.checkout({ fs: this.#fs, dir: this.dir, ref: this.options.branch, force: true });
  }

  /**
   * Replaces this copy's branch with the remote's, dropping commits it hasn't got, and returns the plan
   * file's text. The dropped commits stay in browser storage until it is cleaned up.
   */
  async useRemoteVersion(): Promise<string | undefined> {
    await this.#remote.fetch(this.#copy);
    if (!(await this.remoteHead())) throw new Error(`${this.place} has no plan here yet.`);
    await this.fastForward();
    return this.readPlan();
  }

  /** The plan file's text in a commit, or undefined if it has none. */
  async planAt(oid: string): Promise<string | undefined> {
    try {
      const { blob } = await git.readBlob({ fs: this.#fs, dir: this.dir, oid, filepath: PLAN_FILE });
      return new TextDecoder().decode(blob);
    } catch {
      return undefined;
    }
  }

  /** The branch's latest commits, newest first. */
  async log(depth: number): Promise<LoggedCommit[]> {
    if (!(await this.#resolve(this.#branchRef()))) return [];
    const entries = await git.log({ fs: this.#fs, dir: this.dir, ref: this.options.branch, depth });
    return entries.map((entry) => ({ oid: entry.oid, parent: entry.commit.parent[0], message: entry.commit.message }));
  }

  async readPlan(): Promise<string | undefined> {
    try {
      return (await this.#fs.promises.readFile(`${this.dir}/${PLAN_FILE}`, { encoding: "utf8" })) as string;
    } catch {
      return undefined;
    }
  }

  /**
   * A texture's contents, or undefined if it isn't here. The remote's plan is shown before its files are checked out,
   * so its latest commit is looked in too.
   */
  async readTexture(name: string): Promise<Uint8Array | undefined> {
    const filepath = `${TEXTURES_FOLDER}/${name}`;
    try {
      return (await this.#fs.promises.readFile(`${this.dir}/${filepath}`)) as Uint8Array;
    } catch {
      for (const oid of [await this.remoteHead(), await this.#resolve(this.#branchRef())]) {
        const found =
          oid && (await git.readBlob({ fs: this.#fs, dir: this.dir, oid, filepath }).catch(() => undefined));
        if (found) return found.blob;
      }
      return undefined;
    }
  }

  /**
   * Adds the textures that the latest commit doesn't have to the next one. Those no longer used are left in, as an undo
   * may bring them back.
   */
  async #addTextures(names: readonly string[], parent: string | undefined) {
    if (names.length === 0) return;
    const committed = parent
      ? await git
          .readTree({ fs: this.#fs, dir: this.dir, oid: parent, filepath: TEXTURES_FOLDER })
          .then(({ tree }) => new Set(tree.map(({ path }) => path)))
          .catch(() => undefined)
      : undefined;
    for (const name of names) {
      if (committed?.has(name)) continue;
      const bytes = await textureFiles.load(name);
      if (!bytes) {
        // Its material is shown in its plain colour
        console.warn(`The texture ${name} couldn't be found, so it isn't saved with the plan.`);
        continue;
      }
      const filepath = `${TEXTURES_FOLDER}/${name}`;
      await this.#fs.promises.mkdir(`${this.dir}/${TEXTURES_FOLDER}`).catch(() => undefined);
      await this.#fs.promises.writeFile(`${this.dir}/${filepath}`, bytes);
      await git.add({ fs: this.#fs, dir: this.dir, filepath });
    }
  }

  /**
   * Writes and commits the plan, with the textures it uses, returning the commit and its parent, or undefined if the plan is the same
   * as in the latest commit. It compares with the commit, not the file, so that a commit that failed after
   * writing the file is made next time.
   */
  async commit(
    text: string,
    message: string,
    textures: readonly string[] = [],
  ): Promise<{ oid: string; parent?: string } | undefined> {
    const parent = await this.#resolve(this.#branchRef());
    if (parent && (await this.planAt(parent)) === text) return undefined;
    await this.#addTextures(textures, parent);
    await this.#fs.promises.writeFile(`${this.dir}/${PLAN_FILE}`, text, "utf8");
    await git.add({ fs: this.#fs, dir: this.dir, filepath: PLAN_FILE });
    const oid = await git.commit({
      fs: this.#fs,
      dir: this.dir,
      message,
      author: await this.options.author(),
      parent: parent ? [parent] : [],
      noUpdateBranch: true,
    });
    await this.#moveBranch(oid);
    return { oid, parent };
  }

  /** Whether there are commits the remote hasn't got, as of the last fetch or push. */
  async hasUnpushed() {
    const relation = await this.relation();
    return relation === "ahead" || relation === "diverged";
  }

  push() {
    return this.#remote.push(this.#copy);
  }
}
