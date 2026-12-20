import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { strToU8, unzipSync, zipSync } from "fflate";
import git from "isomorphic-git";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PlanCopy } from "../PlanRepository";
import { DivergedError, SignInNeededError } from "../place";
import { PlanFileRemote } from "./PlanFileRemote";
import type { PlanFileHandle } from "./fileHandles";
import { planFileWithoutHistory, readPlanFile } from "./planFile";
import { receiveHistory, writeHistory } from "./planFileHistory";
import { sha1, toHex } from "./sha1";

let root: string;
beforeEach(() => void (root = fs.mkdtempSync(path.join(os.tmpdir(), "myhome-file-"))));
afterEach(() => fs.rmSync(root, { recursive: true }));

const run = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** A copy of a plan on disk, standing in for browser storage. */
const newCopy = async (name: string): Promise<PlanCopy> => {
  const dir = path.join(root, name);
  fs.mkdirSync(dir);
  await git.init({ fs, dir, defaultBranch: "main" });
  return {
    fs: { promises: { ...fs.promises, flush: async () => {} } } as unknown as PlanCopy["fs"],
    dir,
    branch: "main",
  };
};
const commit = async ({ dir }: PlanCopy, text: string) => {
  fs.writeFileSync(path.join(dir, "plan.json"), text);
  await git.add({ fs, dir, filepath: "plan.json" });
  return git.commit({ fs, dir, message: `Set ${text.slice(0, 20)}`, author: { name: "MyHome", email: "" } });
};
const head = ({ dir }: PlanCopy) => git.resolveRef({ fs, dir, ref: "refs/heads/main" });
const fileHead = ({ dir }: PlanCopy) => git.resolveRef({ fs, dir, ref: "refs/remotes/origin/main" });

/** Unzips a plan file with the unzip command, as someone looking inside it would. */
const unzipped = (bytes: Uint8Array, name: string) => {
  const dir = path.join(root, name);
  fs.writeFileSync(`${dir}.zip`, bytes);
  execFileSync("unzip", ["-q", `${dir}.zip`, "-d", dir]);
  return dir;
};

/** A file on the computer, as the browser gives access to it. */
const fakeFile = (contents: Uint8Array = new Uint8Array()) => {
  const fake = {
    contents: contents as Uint8Array<ArrayBuffer>,
    modified: 1,
    permission: "granted" as PermissionState,
    missing: false,
    replace(bytes: Uint8Array) {
      fake.contents = bytes as Uint8Array<ArrayBuffer>;
      fake.modified++;
    },
    queryPermission: async () => fake.permission,
    getFile: async () => {
      if (fake.missing) throw new DOMException("gone", "NotFoundError");
      return new File([fake.contents], "Home.myhome", { lastModified: fake.modified });
    },
    createWritable: async () => ({ write: async (bytes: Uint8Array) => fake.replace(bytes), close: async () => {} }),
  };
  return fake;
};
const remoteFor = (file: ReturnType<typeof fakeFile>) => new PlanFileRemote(file as unknown as PlanFileHandle);

it("hashes as SHA-1 does, whatever the length", () => {
  for (const length of [0, 1, 55, 56, 63, 64, 65, 1000]) {
    const bytes = randomBytes(length);
    expect(toHex(sha1(bytes.subarray(0, 10), bytes.subarray(10)))).toBe(createHash("sha1").update(bytes).digest("hex"));
  }
});

describe("a plan file", () => {
  it("unzips to a repository that git accepts, with the whole history", async () => {
    const copy = await newCopy("copy");
    // Objects of every size of header, including ones that don't compress
    for (const size of [0, 15, 16, 2047, 2048, 300_000]) await commit(copy, randomBytes(size).toString("base64"));
    const dir = unzipped((await writeHistory(copy, await head(copy))).bytes, "out");
    expect(run(dir, "fsck", "--full", "--strict")).toBe("");
    expect(run(dir, "log", "--format=%H").split("\n")).toHaveLength(6);
    expect(run(dir, "rev-parse", "HEAD")).toBe(await head(copy));
    const pack = fs.readdirSync(path.join(dir, ".git/objects/pack")).find((name) => name.endsWith(".idx"))!;
    run(dir, "verify-pack", path.join(".git/objects/pack", pack));
    expect(run(dir, "hash-object", "plan.json")).toBe(run(dir, "rev-parse", "HEAD:plan.json"));
    expect(fs.readFileSync(path.join(dir, "mimetype"), "utf8")).toBe("application/x-myhome");
  });

  it("can leave the history out", async () => {
    const dir = unzipped(await planFileWithoutHistory("{}\n"), "out");
    run(dir, "fsck", "--full", "--strict");
    expect(run(dir, "log", "--format=%an %s")).toBe("MyHome Plan without its earlier history");
    expect(run(dir, "show", "HEAD:plan.json")).toBe("{}");
  });

  it("adds only what's new to the packs it had, and combines them once there are many", async () => {
    const copy = await newCopy("copy");
    let packs: Awaited<ReturnType<typeof writeHistory>>["packs"] = [];
    const counts = [];
    for (let i = 0; i < 12; i++) {
      const oid = await commit(copy, `${i}`);
      const written = await writeHistory(copy, oid, packs);
      packs = written.packs;
      counts.push(packs.length);
      const dir = unzipped(written.bytes, `out${i}`);
      run(dir, "fsck", "--full", "--strict");
      expect(run(dir, "rev-list", "--count", "HEAD")).toBe(`${i + 1}`);
    }
    expect(counts).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 1, 2]);
  });

  it("is read after being changed and packed by ordinary git", async () => {
    const copy = await newCopy("copy");
    await commit(copy, "one");
    const dir = unzipped((await writeHistory(copy, await head(copy))).bytes, "out");
    const zipped = () => {
      const entries: Record<string, Uint8Array> = {};
      for (const name of fs.readdirSync(dir, { recursive: true, encoding: "utf8" }))
        if (fs.statSync(path.join(dir, name)).isFile()) entries[name] = fs.readFileSync(path.join(dir, name));
      return zipSync(entries);
    };
    fs.writeFileSync(path.join(dir, "plan.json"), "two");
    run(dir, "add", "plan.json");
    run(dir, "commit", "-qm", "By hand");
    for (const name of ["loose", "packed"]) {
      if (name === "packed") run(dir, "gc", "-q");
      const other = await newCopy(name);
      expect(await receiveHistory(other, readPlanFile(zipped()))).toBe(run(dir, "rev-parse", "HEAD"));
      expect((await git.log({ fs, dir: other.dir, ref: run(dir, "rev-parse", "HEAD") })).length).toBe(2);
    }
  });

  it("with plan.json edited outside the app has that as a commit, the same one each time", async () => {
    const copy = await newCopy("copy");
    const before = await commit(copy, "one");
    const entries = unzipSync((await writeHistory(copy, before)).bytes);
    const file = readPlanFile(zipSync({ ...entries, "plan.json": strToU8("edited") }));
    const oid = await receiveHistory(await newCopy("a"), file);
    expect(await receiveHistory(await newCopy("b"), file)).toBe(oid);
    expect(await receiveHistory(copy, file)).toBe(oid);
    const { commit: made } = await git.readCommit({ fs, dir: copy.dir, oid });
    expect(made.parent).toEqual([before]);
    expect(made.message).toContain("Edited outside MyHome");
  });

  it("is refused if it isn't one", () => {
    expect(() => readPlanFile(strToU8("{}"))).toThrow("isn't a MyHome plan");
    expect(() => readPlanFile(zipSync({ "other.txt": strToU8("hi") }))).toThrow("no plan.json");
  });
});

describe("saving to a file", () => {
  const setUp = async () => {
    const copy = await newCopy("copy");
    const file = fakeFile();
    const remote = remoteFor(file);
    await commit(copy, "one");
    await remote.push(copy);
    return { copy, file, remote };
  };

  it("writes the plan, and opens it again elsewhere", async () => {
    const { copy, file, remote } = await setUp();
    await commit(copy, "two");
    await remote.push(copy);
    expect(await fileHead(copy)).toBe(await head(copy));
    const other = await newCopy("other");
    await remoteFor(file).clone(other);
    expect(await head(other)).toBe(await head(copy));
    expect(fs.readFileSync(path.join(other.dir, "plan.json"), "utf8")).toBe("two");
  });

  it("doesn't write over changes made to the file by something else", async () => {
    const { copy, file, remote } = await setUp();
    const other = await newCopy("other");
    const otherRemote = remoteFor(file);
    await otherRemote.clone(other);
    await commit(other, "theirs");
    await otherRemote.push(other);
    await commit(copy, "mine");
    const contents = file.contents;
    await expect(remote.push(copy)).rejects.toThrow(DivergedError);
    expect(file.contents).toBe(contents);
  });

  it("doesn't write over a file put back to an earlier version", async () => {
    const { copy, file, remote } = await setUp();
    const backup = file.contents;
    await commit(copy, "two");
    await remote.push(copy);
    file.replace(backup);
    await commit(copy, "three");
    await expect(remote.push(copy)).rejects.toThrow(DivergedError);
    // Still known after a reload
    await expect(remoteFor(file).push(copy)).rejects.toThrow(DivergedError);
  });

  it("counts the plan as unsaved once the file is gone", async () => {
    const { copy, file, remote } = await setUp();
    file.missing = true;
    await expect(remote.fetch(copy)).rejects.toThrow("moved, renamed or deleted");
    await expect(fileHead(copy)).rejects.toThrow();
  });

  it("asks to be allowed again when permission has run out", async () => {
    const { copy, file, remote } = await setUp();
    file.permission = "prompt";
    await expect(remote.fetch(copy)).rejects.toThrow(SignInNeededError);
  });
});
