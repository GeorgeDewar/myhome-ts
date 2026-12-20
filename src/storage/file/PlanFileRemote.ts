import git from "isomorphic-git";
import type { PlanCopy, PlanRemote } from "../PlanRepository";
import { DivergedError, SignInNeededError } from "../place";
import type { PlanFileHandle } from "./fileHandles";
import { packedOids, type Pack } from "./gitPack";
import { readPlanFile } from "./planFile";
import { receiveHistory, writeHistory } from "./planFileHistory";

/** The file as it was last read or written: when it was changed, its latest commit, and packs to keep. */
type Known = { modified: number; size: number; head?: string; packs: Pack[] };

/** A plan file on this computer, read and written through the browser, in Chrome and Edge. */
export class PlanFileRemote implements PlanRemote {
  readonly place = "the file";
  #known?: Known;

  constructor(private readonly handle: PlanFileHandle) {}

  async #need(mode: "read" | "readwrite") {
    if ((await this.handle.queryPermission({ mode })) !== "granted") throw new SignInNeededError(this.place);
  }

  #ref({ branch }: PlanCopy) {
    return `refs/remotes/origin/${branch}`;
  }

  async #setRef(copy: PlanCopy, value: string) {
    const { fs, dir } = copy;
    await fs.promises.flush();
    await git.writeRef({ fs, dir, ref: this.#ref(copy), value, force: true });
    await fs.promises.flush();
  }

  /** Makes the plan count as unsaved. */
  async #nothingSaved(copy: PlanCopy) {
    await git.deleteRef({ fs: copy.fs, dir: copy.dir, ref: this.#ref(copy) }).catch(() => undefined);
  }

  /** Reads the file if it has changed since it was last read or written. An empty one is yet to be written. */
  async #read(copy: PlanCopy): Promise<Known> {
    const file = await this.handle.getFile().catch(async (error: unknown) => {
      if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
      this.#known = undefined;
      await this.#nothingSaved(copy);
      throw new Error("The file has been moved, renamed or deleted.", { cause: error });
    });
    const { lastModified: modified, size } = file;
    if (this.#known?.modified === modified && this.#known.size === size) return this.#known;
    let head: string | undefined;
    let packs: Pack[] = [];
    if (size === 0) await this.#nothingSaved(copy);
    else {
      const contents = readPlanFile(new Uint8Array(await file.arrayBuffer()));
      head = await receiveHistory(copy, contents);
      packs = contents.packs.filter((pack): pack is Pack => !!pack.index && !!packedOids(pack.index));
    }
    return (this.#known = { modified, size, head, packs });
  }

  async clone(copy: PlanCopy) {
    await this.#need("read");
    const contents = readPlanFile(new Uint8Array(await (await this.handle.getFile()).arrayBuffer()));
    await git.init({ fs: copy.fs, dir: copy.dir, defaultBranch: copy.branch });
    const head = await receiveHistory(copy, contents);
    await this.#setRef(copy, head);
    await git.writeRef({ fs: copy.fs, dir: copy.dir, ref: `refs/heads/${copy.branch}`, value: head, force: true });
    await git.checkout({ fs: copy.fs, dir: copy.dir, ref: copy.branch, force: true });
    await copy.fs.promises.flush();
  }

  async fetch(copy: PlanCopy) {
    await this.#need("readwrite");
    const { head } = await this.#read(copy);
    if (head) await this.#setRef(copy, head);
  }

  async push(copy: PlanCopy) {
    const { fs, dir, branch } = copy;
    await this.#need("readwrite");
    const before = await git.resolveRef({ fs, dir, ref: this.#ref(copy) }).catch(() => undefined);
    const { head: found, packs } = await this.#read(copy);
    const head = await git.resolveRef({ fs, dir, ref: `refs/heads/${branch}` });
    const follows = async (oid: string, ancestor: string) =>
      oid === ancestor || (await git.isDescendent({ fs, dir, oid, ancestor, depth: -1 }));
    // Changed by something else, or put back to an earlier version, such as from a backup
    if (found && (!(await follows(head, found)) || (before && !(await follows(found, before)))))
      throw new DivergedError(this.place);
    const written = await writeHistory(copy, head, packs);
    // The browser writes elsewhere and then swaps the file, so a page closed part-way does it no harm
    const stream = await this.handle.createWritable();
    await stream.write(written.bytes);
    await stream.close();
    const { lastModified: modified, size } = await this.handle.getFile();
    this.#known = { modified, size, head, packs: written.packs };
    await this.#setRef(copy, head);
  }
}
