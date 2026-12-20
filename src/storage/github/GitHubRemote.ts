import "../bufferPolyfill";
import git from "isomorphic-git";
import http from "isomorphic-git/http/web";
import type { PlanCopy, PlanRemote } from "../PlanRepository";
import { DivergedError, SignInNeededError } from "../place";

type Options = {
  /** `owner/name` on github.com. */
  fullName: string;
  /** Our Worker, which forwards git's requests to github.com. */
  corsProxy: string;
  token: () => Promise<string | undefined>;
};

/** A plan's repository on GitHub, reached with git through our Worker. */
export class GitHubRemote implements PlanRemote {
  readonly place = "GitHub";

  constructor(private readonly options: Options) {}

  async #access() {
    const token = await this.options.token();
    if (!token) throw new SignInNeededError("GitHub");
    return { http, corsProxy: this.options.corsProxy, onAuth: () => ({ username: "x-access-token", password: token }) };
  }

  async clone({ fs, dir, branch }: PlanCopy) {
    await git.clone({
      ...(await this.#access()),
      fs,
      dir,
      url: `https://github.com/${this.options.fullName}.git`,
      ref: branch,
      singleBranch: true,
    });
  }

  async fetch({ fs, dir, branch }: PlanCopy) {
    await git.fetch({ ...(await this.#access()), fs, dir, ref: branch, singleBranch: true });
  }

  async push({ fs, dir, branch }: PlanCopy) {
    const result = await git.push({ ...(await this.#access()), fs, dir, ref: branch }).catch((error: unknown) => {
      if (error instanceof Error && (error as { code?: string }).code === "PushRejectedError")
        throw new DivergedError("GitHub");
      throw error;
    });
    const update = result.refs?.[`refs/heads/${branch}`];
    if (!result.ok || update?.ok === false) {
      throw new Error(`GitHub refused the push: ${update?.error ?? result.error ?? "unknown reason"}`);
    }
  }
}
