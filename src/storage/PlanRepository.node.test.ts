import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { textureFiles } from "../model/textureFiles";
import { PlanRepository } from "./PlanRepository";

const disk = vi.hoisted(() => ({ root: "" }));

// Files on disk stand in for browser storage
vi.mock("@isomorphic-git/lightning-fs", async () => {
  const { default: nodeFs } = await import("node:fs");
  const { default: nodePath } = await import("node:path");
  const files = nodeFs.promises as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const rooted = (name: string) => [
    name,
    async (file: string, ...rest: unknown[]) => files[name](nodePath.join(disk.root, file), ...rest),
  ];
  const names = [
    "readFile",
    "writeFile",
    "mkdir",
    "rmdir",
    "unlink",
    "stat",
    "lstat",
    "readdir",
    "readlink",
    "symlink",
  ];
  return {
    default: class {
      promises = { ...Object.fromEntries(names.map(rooted)), flush: async () => {} };
    },
  };
});

beforeEach(() => {
  disk.root = fs.mkdtempSync(path.join(os.tmpdir(), "myhome-repository-"));
});
afterEach(() => {
  textureFiles.setSource(undefined);
  fs.rmSync(disk.root, { recursive: true });
});

const newRepository = async (name: string) => {
  // Not made with a directory first, as the browser's storage makes them for the database
  fs.mkdirSync(path.join(disk.root, name));
  const author = async () => ({ name: "MyHome", email: "" });
  const repository = new PlanRepository({ fullName: name, branch: "main", author });
  await repository.create();
  return repository;
};

it("saves a texture with the plan that uses it, and takes it along to copies", async () => {
  const picture = Uint8Array.from({ length: 5000 }, (_, i) => (i * i) % 251);
  const name = textureFiles.add("carpet", picture);
  expect(name).toMatch(/^carpet-[0-9a-f]{8}\.jpg$/);
  const repository = await newRepository("first");
  await repository.commit("one", "Start");
  expect(await repository.readTexture(name)).toBeUndefined();
  await repository.commit("two", "Add material", [name]);
  // Undone, it stays for a redo
  await repository.commit("one", "Undo Add material", []);
  expect(Buffer.from((await repository.readTexture(name))!)).toEqual(Buffer.from(picture));

  const copy = await newRepository("copy");
  await copy.copyHistoryFrom(repository);
  expect(Buffer.from((await copy.readTexture(name))!)).toEqual(Buffer.from(picture));

  const fromFile = await newRepository("file");
  await fromFile.copyPlanFile(await repository.toPlanFile());
  expect(Buffer.from((await fromFile.readTexture(name))!)).toEqual(Buffer.from(picture));
});
