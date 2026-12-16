// Takes shots of the 2D and 3D views, drawn in software as in the screenshot tests: the screenshot tests' views, or custom ones listed in a JSON file, of
// the working tree or a commit, and before-and-after sheets. See docs/visual-tests.md.
//
//   pnpm shots [views.json] [--plan plan.json] [--ref <commit>] [--compare <commit>] [--out <dir>]
//              [-- <vitest options, such as -t name>]
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { PNG } from "pngjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const split = process.argv.indexOf("--");
const { values, positionals } = parseArgs({
  args: process.argv.slice(2, split < 0 ? undefined : split),
  allowPositionals: true,
  options: { plan: { type: "string" }, ref: { type: "string" }, compare: { type: "string" }, out: { type: "string" } },
});
const vitestOptions = split < 0 ? [] : process.argv.slice(split + 1);
const specs = positionals[0] && resolve(positionals[0]);
const plan = values.plan && resolve(values.plan);
const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

// A commit's files, with the working tree's screenshot tests and their harness, so that both show the same views
const treeOf = (ref) => {
  const sha = git("rev-parse", "--short", ref).stdout.trim();
  if (!sha) throw new Error(`No commit ${ref}`);
  const tree = join(root, ".shots", "trees", sha);
  if (!existsSync(tree)) {
    mkdirSync(tree, { recursive: true });
    const archive = spawnSync("git", ["archive", sha], { cwd: root, maxBuffer: 1 << 30 });
    spawnSync("tar", ["-x", "-C", tree], { input: archive.stdout });
    symlinkSync(join(root, "node_modules"), join(tree, "node_modules"));
  }
  copyFileSync(join(root, "vitest.visual.config.ts"), join(tree, "vitest.visual.config.ts"));
  for (const file of readdirSync(join(root, "src", "visual")).filter((name) => name.endsWith(".tsx")))
    copyFileSync(join(root, "src", "visual", file), join(tree, "src", "visual", file));
  return { tree, label: sha };
};

const take = (ref, out) => {
  const { tree, label } = ref ? treeOf(ref) : { tree: root, label: "working" };
  const dir = resolve(out ?? join(root, ".shots", label));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  console.log(`Shots of ${ref ?? "the working tree"} in ${dir}`);
  const env = { ...process.env, SHOTS_DIR: dir };
  if (specs) env.SHOTS_SPECS = specs;
  if (plan) env.SHOTS_PLAN = plan;
  const run = spawnSync(
    join(root, "node_modules", ".bin", "vitest"),
    ["run", "--config", "vitest.visual.config.ts", ...vitestOptions],
    { cwd: tree, env, stdio: "inherit" },
  );
  if (run.status !== 0) process.exit(run.status ?? 1);
  return dir;
};

const read = (file) => PNG.sync.read(readFileSync(file));

// Before on the left and after on the right, for each shot that changed
const sheets = (beforeDir, afterDir, out) => {
  mkdirSync(out, { recursive: true });
  for (const name of readdirSync(afterDir).filter((file) => file.endsWith(".png"))) {
    const after = read(join(afterDir, name));
    const beforeFile = join(beforeDir, name);
    const before = existsSync(beforeFile) ? read(beforeFile) : undefined;
    if (before && before.data.equals(after.data)) {
      console.log(`unchanged  ${basename(name, ".png")}`);
      continue;
    }
    const gap = 8;
    const width = (before?.width ?? 0) + gap + after.width;
    const height = Math.max(before?.height ?? 0, after.height);
    const sheet = new PNG({ width, height });
    sheet.data.fill(255);
    if (before) PNG.bitblt(before, sheet, 0, 0, before.width, before.height, 0, 0);
    PNG.bitblt(after, sheet, 0, 0, after.width, after.height, width - after.width, 0);
    writeFileSync(join(out, name), PNG.sync.write(sheet));
    console.log(`${before ? "changed   " : "new       "} ${join(out, name)}`);
  }
};

if (values.compare) {
  const before = take(values.compare, values.out && join(values.out, "before"));
  const after = take(values.ref, values.out && join(values.out, "after"));
  sheets(before, after, resolve(values.out ? join(values.out, "compare") : join(root, ".shots", "compare")));
} else {
  take(values.ref, values.out);
}
