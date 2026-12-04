import "./bufferPolyfill";
import LightningFS from "@isomorphic-git/lightning-fs";
import git from "isomorphic-git";
import http from "isomorphic-git/http/web";

export const PLAN_FILE = "plan.json";

/** Another device has pushed changes that this one hasn't got, and this one has changes of its own. */
export class DivergedError extends Error {
  constructor() {
    super("The plan has been changed elsewhere since this device last synced. Syncing has stopped.");
  }
}

export type Author = { name: string; email: string };

type Options = {
  /** `owner/name` on github.com. */
  fullName: string;
  branch: string;
  /** Our Worker, which forwards git's requests to github.com. */
  corsProxy: string;
  token: () => Promise<string | undefined>;
  author: Author;
};

// One browser database holds every repository, each in its own folder
let sharedFs: LightningFS | undefined;
const fileSystem = () => (sharedFs ??= new LightningFS("myhome-plans"));

/** A plan's GitHub repository, copied into browser storage, where commits are made before pushing. */
export class PlanRepository {
  readonly dir: string;
  readonly #fs: LightningFS;

  constructor(private readonly options: Options) {
    this.dir = `/${options.fullName}`;
    this.#fs = fileSystem();
  }

  get fullName() {
    return this.options.fullName;
  }

  async #remote() {
    const token = await this.options.token();
    if (!token) throw new Error("Sign in to GitHub again to sync.");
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

  /**
   * Copies the repository into browser storage, or brings an existing copy up to date, and returns the
   * plan file's text, or undefined if the repository has none. Local commits not yet pushed are kept.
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
      await this.#fastForward();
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

  /** Moves the local branch to GitHub's, if it has only gained commits. */
  async #fastForward() {
    const local = await this.#resolve(this.#branchRef());
    const remote = await this.#resolve(`refs/remotes/origin/${this.options.branch}`);
    if (!remote || local === remote) return;
    if (local) {
      const behind = await git.isDescendent({ fs: this.#fs, dir: this.dir, oid: remote, ancestor: local, depth: -1 });
      if (!behind) {
        const ahead = await git.isDescendent({ fs: this.#fs, dir: this.dir, oid: local, ancestor: remote, depth: -1 });
        if (ahead) return;
        throw new DivergedError();
      }
    }
    await git.writeRef({ fs: this.#fs, dir: this.dir, ref: this.#branchRef(), value: remote, force: true });
    await git.checkout({ fs: this.#fs, dir: this.dir, ref: this.options.branch, force: true });
  }

  async readPlan(): Promise<string | undefined> {
    try {
      return (await this.#fs.promises.readFile(`${this.dir}/${PLAN_FILE}`, { encoding: "utf8" })) as string;
    } catch {
      return undefined;
    }
  }

  /** The plan as of the latest commit, or undefined if no commit has one. */
  async #committedPlan(): Promise<string | undefined> {
    const head = await this.#resolve(this.#branchRef());
    if (!head) return undefined;
    try {
      const { blob } = await git.readBlob({ fs: this.#fs, dir: this.dir, oid: head, filepath: PLAN_FILE });
      return new TextDecoder().decode(blob);
    } catch {
      return undefined;
    }
  }

  /**
   * Writes and commits the plan, returning false if it is the same as in the latest commit. It compares
   * with the commit, not the file, so that a commit that failed after writing the file is made next time.
   */
  async commit(text: string, message: string): Promise<boolean> {
    if ((await this.#committedPlan()) === text) return false;
    await this.#fs.promises.writeFile(`${this.dir}/${PLAN_FILE}`, text, "utf8");
    await git.add({ fs: this.#fs, dir: this.dir, filepath: PLAN_FILE });
    await git.commit({ fs: this.#fs, dir: this.dir, message, author: this.options.author });
    return true;
  }

  /** Whether there are commits GitHub hasn't got. */
  async hasUnpushed() {
    const local = await this.#resolve(this.#branchRef());
    const remote = await this.#resolve(`refs/remotes/origin/${this.options.branch}`);
    return !!local && local !== remote;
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

  /** The state of the copy in browser storage, for the console. */
  async summary() {
    const local = await this.#resolve(this.#branchRef());
    const remote = await this.#resolve(`refs/remotes/origin/${this.options.branch}`);
    const recent = local ? await git.log({ fs: this.#fs, dir: this.dir, ref: this.options.branch, depth: 5 }) : [];
    const planFile = await git.status({ fs: this.#fs, dir: this.dir, filepath: PLAN_FILE }).catch(String);
    return {
      repository: this.fullName,
      branch: this.options.branch,
      local: local?.slice(0, 7),
      github: remote?.slice(0, 7),
      planFile,
      recent: recent.map((entry) => `${entry.oid.slice(0, 7)} ${entry.commit.message.trim()}`),
    };
  }
}
