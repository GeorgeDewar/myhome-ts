import "./bufferPolyfill";
import LightningFS from "@isomorphic-git/lightning-fs";
import git from "isomorphic-git";
import http from "isomorphic-git/http/web";
import { SignInNeededError } from "./auth";

export const PLAN_FILE = "plan.json";

/** Another device has pushed changes that this one hasn't got, and this one has changes of its own. */
export class DivergedError extends Error {
  constructor() {
    super(
      "The plan has been changed on GitHub since this device last synced, and this device has changes of its own. Syncing has stopped.",
    );
  }
}

export type Author = { name: string; email: string };

/** How this copy's branch stands against GitHub's, as of the last fetch. */
export type Relation = "same" | "behind" | "ahead" | "diverged";

/** A commit, newest first in `log`. */
export type LoggedCommit = { oid: string; parent?: string; message: string };

type Options = {
  /** `owner/name` on github.com. */
  fullName: string;
  branch: string;
  /** Our Worker, which forwards git's requests to github.com. */
  corsProxy: string;
  token: () => Promise<string | undefined>;
  /** Asked for only when committing, as it may need GitHub. */
  author: () => Promise<Author>;
};

// Each repository has its own browser database. LightningFS lets one tab use a database at a time, so tabs
// with different plans open would otherwise wait for each other.
const fileSystems = new Map<string, LightningFS>();
const fileSystem = (fullName: string) => {
  let fs = fileSystems.get(fullName);
  if (!fs) {
    fs = new LightningFS(`myhome-plan:${fullName}`);
    fileSystems.set(fullName, fs);
  }
  return fs;
};

/** A plan's GitHub repository, copied into browser storage, where commits are made before pushing. */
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

  async #remote() {
    const token = await this.options.token();
    if (!token) throw new SignInNeededError();
    return {
      fs: this.#fs,
      http,
      dir: this.dir,
      corsProxy: this.options.corsProxy,
      onAuth: () => ({ username: "x-access-token", password: token }),
    };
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

  async #resolve(ref: string) {
    try {
      return await git.resolveRef({ fs: this.#fs, dir: this.dir, ref });
    } catch {
      return undefined;
    }
  }

  /** Whether the repository has been copied into browser storage. */
  hasCopy() {
    return this.#exists();
  }

  /**
   * Opens the copy in browser storage without going to GitHub, returning the plan file's text, or
   * undefined if the copy has none. Changes on GitHub are brought in afterwards (`GitHubSync.check`).
   */
  async openCopy(): Promise<string | undefined> {
    await this.#useBranch();
    return this.readPlan();
  }

  /**
   * Copies the repository into browser storage, or brings an existing copy up to date if it has no
   * changes of its own, and returns the plan file's text, or undefined if the repository has none. Local
   * commits not yet pushed are kept, even if GitHub has others; pushing then reports the divergence.
   */
  async open(): Promise<string | undefined> {
    const remote = await this.#remote();
    if (!(await this.#exists())) {
      await git.clone({
        ...remote,
        url: `https://github.com/${this.options.fullName}.git`,
        ref: this.options.branch,
        singleBranch: true,
      });
    } else {
      await git.fetch({ ...remote, ref: this.options.branch, singleBranch: true });
      if ((await this.relation()) === "behind") await this.fastForward();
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

  /** Fetches GitHub's branch, without changing this copy's. */
  async fetch(): Promise<Relation> {
    await git.fetch({ ...(await this.#remote()), ref: this.options.branch, singleBranch: true });
    return this.relation();
  }

  /** GitHub's branch as of the last fetch. */
  remoteHead() {
    return this.#resolve(`refs/remotes/origin/${this.options.branch}`);
  }

  async relation(): Promise<Relation> {
    const local = await this.#resolve(this.#branchRef());
    const remote = await this.remoteHead();
    if (local === remote) return "same";
    if (!remote) return "ahead";
    if (!local) return "behind";
    const isAncestor = (oid: string, ancestor: string) =>
      git.isDescendent({ fs: this.#fs, dir: this.dir, oid, ancestor, depth: -1 });
    if (await isAncestor(remote, local)) return "behind";
    if (await isAncestor(local, remote)) return "ahead";
    return "diverged";
  }

  /** Moves this copy's branch to GitHub's, as of the last fetch, and checks it out. */
  async fastForward() {
    const remote = await this.remoteHead();
    if (!remote) return;
    await git.writeRef({ fs: this.#fs, dir: this.dir, ref: this.#branchRef(), value: remote, force: true });
    await git.checkout({ fs: this.#fs, dir: this.dir, ref: this.options.branch, force: true });
  }

  /**
   * Replaces this copy's branch with GitHub's, dropping commits GitHub hasn't got, and returns the plan
   * file's text. The dropped commits stay in browser storage until it is cleaned up.
   */
  async useGitHubVersion(): Promise<string | undefined> {
    await this.fetch();
    if (!(await this.remoteHead())) throw new Error("GitHub has no plan in this repository yet.");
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
   * Writes and commits the plan, returning the commit and its parent, or undefined if the plan is the same
   * as in the latest commit. It compares with the commit, not the file, so that a commit that failed after
   * writing the file is made next time.
   */
  async commit(text: string, message: string): Promise<{ oid: string; parent?: string } | undefined> {
    const parent = await this.#resolve(this.#branchRef());
    if (parent && (await this.planAt(parent)) === text) return undefined;
    await this.#fs.promises.writeFile(`${this.dir}/${PLAN_FILE}`, text, "utf8");
    await git.add({ fs: this.#fs, dir: this.dir, filepath: PLAN_FILE });
    const oid = await git.commit({ fs: this.#fs, dir: this.dir, message, author: await this.options.author() });
    return { oid, parent };
  }

  /** Whether there are commits GitHub hasn't got, as of the last fetch or push. */
  async hasUnpushed() {
    const relation = await this.relation();
    return relation === "ahead" || relation === "diverged";
  }

  async push() {
    const remote = await this.#remote();
    const result = await git.push({ ...remote, ref: this.options.branch }).catch((error: unknown) => {
      if (error instanceof Error && (error as { code?: string }).code === "PushRejectedError")
        throw new DivergedError();
      throw error;
    });
    const update = result.refs?.[this.#branchRef()];
    if (!result.ok || update?.ok === false) {
      throw new Error(`GitHub refused the push: ${update?.error ?? result.error ?? "unknown reason"}`);
    }
  }
}
