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
import type { Pack } from "./gitPack";
import { planFileWithoutHistory, readPlanFile } from "./planFile";
import { receiveHistory, writeHistory } from "./planFileHistory";
import { randomNumbers } from "./randomNumbers";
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
    const dir = unzipped(planFileWithoutHistory("{}\n"), "out");
    run(dir, "fsck", "--full", "--strict");
    expect(run(dir, "log", "--format=%an %s")).toBe("MyHome Plan without its earlier history");
    expect(run(dir, "show", "HEAD:plan.json")).toBe("{}");
  });

  it("shows textures beside the plan, and keeps them in the history", async () => {
    const name = "carpet-3f9a1c2b.jpg";
    const picture = new Uint8Array(randomBytes(3000));
    const copy = await newCopy("copy");
    fs.mkdirSync(path.join(copy.dir, "textures"));
    fs.writeFileSync(path.join(copy.dir, "textures", name), picture);
    await git.add({ fs, dir: copy.dir, filepath: `textures/${name}` });
    const files = {
      whole: (await writeHistory(copy, await commit(copy, "{}\n"))).bytes,
      latest: planFileWithoutHistory("{}\n", { textures: new Map([[name, picture]]) }),
    };
    for (const [kind, bytes] of Object.entries(files)) {
      const dir = unzipped(bytes, kind);
      run(dir, "fsck", "--full", "--strict");
      expect(new Uint8Array(fs.readFileSync(path.join(dir, "textures", name)))).toEqual(picture);
      expect(run(dir, "hash-object", `textures/${name}`)).toBe(run(dir, "rev-parse", `HEAD:textures/${name}`));
    }
  });

  it("holds every version as small differences, through saves, undos and jumps back", async () => {
    const random = randomNumbers(7);
    const pick = (count: number) => Math.floor(random() * count);
    const copy = await newCopy("copy");
    const start = Array.from({ length: 800 }, (_, i) => `  "wall${i}": { "length": ${pick(9999)}, "height": 2400 },`);
    const versions = [["{", ...start, "}"].join("\n")];
    const oids = [await commit(copy, versions[0])];
    let packs: Pack[] = [];
    let bytes = new Uint8Array();
    let saves = 0;
    while (versions.length < 330) {
      // Saves of one change or several, some going back to an earlier version, as undo does
      for (let i = pick(4); i >= 0; i--) {
        const lines = versions.at(-1)!.split("\n");
        lines[1 + pick(lines.length - 2)] = `  "wall${pick(2000)}": { "length": ${pick(9999)}, "height": 2400 },`;
        if (pick(8) === 0) lines.splice(1 + pick(lines.length - 8), pick(6));
        const text = pick(5) === 0 ? versions.at(-1 - pick(Math.min(versions.length, 12)))! : lines.join("\n");
        if (text === versions.at(-1)) continue;
        versions.push(text);
        oids.push(await commit(copy, text));
      }
      ({ bytes, packs } = await writeHistory(copy, oids.at(-1)!, packs));
      if (++saves % 40 > 0) continue;
      run(unzipped(bytes, `save${saves}`), "fsck", "--full", "--strict");
    }
    expect(packs).toHaveLength(1);
    const dir = unzipped(bytes, "out");
    expect(run(dir, "fsck", "--full", "--strict")).toBe("");
    expect(run(dir, "log", "--reverse", "--format=%H").split("\n")).toEqual(oids);
    // Every version, as git reads it
    const read = (from: string) => {
      const out = execFileSync("git", ["cat-file", "--batch"], {
        cwd: from,
        input: oids.map((oid) => `${oid}:plan.json\n`).join(""),
        maxBuffer: 1e9,
      });
      let at = 0;
      return oids.map(() => {
        const start = out.indexOf(10, at) + 1;
        const size = Number(out.subarray(at, start).toString().split(" ")[2]);
        at = start + size + 1;
        return out.subarray(start, start + size).toString();
      });
    };
    const differing = (found: string[]) => found.findIndex((text, i) => text !== versions[i]);
    expect(differing(read(dir))).toBe(-1);

    // At most 250 deltas in a row, and little besides the deltas: each commit takes about 300 bytes at least
    const name = `.git/objects/pack/${packs[0].name}.idx`;
    const depths = run(dir, "verify-pack", "-v", name).match(/^\w{40} blob +\d+ \d+ \d+ \d+/gm)!;
    expect(Math.max(...depths.map((line) => Number(line.split(" ").at(-1))))).toBeLessThanOrEqual(250);
    expect(depths.length).toBeGreaterThan(new Set(versions).size * 0.9);
    const whole = (await writeHistory(copy, oids[0])).bytes.length;
    expect(bytes.length).toBeLessThan(whole * 12 + versions.length * 600);

    // Read into another copy, and packed again from there rather than from the file
    const other = await newCopy("other");
    await receiveHistory(other, readPlanFile(bytes));
    const again = unzipped((await writeHistory(other, oids.at(-1)!)).bytes, "again");
    expect(run(again, "fsck", "--full", "--strict")).toBe("");
    expect(differing(read(again))).toBe(-1);
    for (const i of [0, 300, oids.length - 1]) {
      const { blob } = await git.readBlob({ fs, dir: other.dir, oid: oids[i], filepath: "plan.json" });
      expect(new TextDecoder().decode(blob)).toBe(versions[i]);
    }
  }, 60_000);

  it("replaces the packs it makes unnecessary in the copy that reads it", async () => {
    const copy = await newCopy("copy");
    const other = await newCopy("other");
    let packs: Pack[] = [];
    for (const text of ["one", "two", "three"]) {
      const written = await writeHistory(copy, await commit(copy, text), packs);
      packs = written.packs;
      await receiveHistory(other, readPlanFile(written.bytes));
    }
    expect(fs.readdirSync(path.join(other.dir, ".git/objects/pack")).sort()).toEqual(
      ["idx", "pack"].map((kind) => `${packs[0].name}.${kind}`),
    );
    expect(await git.log({ fs, dir: other.dir, ref: await head(copy) })).toHaveLength(3);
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
      // Saved to again, with git's own packs among the file's
      await git.writeRef({
        fs,
        dir: other.dir,
        ref: "refs/heads/main",
        value: run(dir, "rev-parse", "HEAD"),
        force: true,
      });
      const packs = readPlanFile(zipped()).packs.filter((pack): pack is Pack => !!pack.index);
      const saved = unzipped((await writeHistory(other, await commit(other, "three"), packs)).bytes, `${name}-saved`);
      expect(run(saved, "fsck", "--full", "--strict")).toBe("");
      expect(run(saved, "rev-list", "--count", "HEAD")).toBe("3");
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
