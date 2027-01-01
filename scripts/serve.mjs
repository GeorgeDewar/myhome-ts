// Serves the built app to this PC and other devices, such as a phone or tablet, and builds it again whenever the code
// changes: `pnpm serve`, left running, then http://<this PC's name or address>:5174.
//
// From the main checkout it also serves the worktrees, each by its name: https://<worktree>.myhome.int.dewar.co.nz
// (docs/hosting.md). `pnpm serve` in a worktree therefore only builds, and needs no port. With `--port 5175` a worktree
// is served on a port of its own instead.
//
// Vite's dev server reloads the page when code changes, and when a device that has slept connects to it again. This
// has no connection to the page, so it changes only when refreshed.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build } from "vite";

const ADDRESS = "myhome.int.dewar.co.nz";
const TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const worktrees = path.join(root, ".claude/worktrees");
const isWorktree = path.dirname(root).endsWith(path.join(".claude", "worktrees"));

const { values } = parseArgs({ options: { port: { type: "string" } } });
const port = values.port === undefined ? (isWorktree ? undefined : 5174) : Number(values.port);
if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) {
  console.error(`${values.port} isn't a port number.`);
  process.exit(1);
}

// Apart from dist, so that other builds don't change what is being used. Files from earlier builds are kept while
// this runs, as a page opened before the latest build loads some of its code only when it's needed.
const outDir = path.join(root, "node_modules", port === undefined ? ".serve" : `.serve-${port}`);

// Listening before the folder is emptied, as another server already on the port may be using it
if (port !== undefined) await listen(port);
fs.rmSync(outDir, { recursive: true, force: true });
await build({ root, configFile: path.join(root, "vite.config.ts"), build: { outDir, emptyOutDir: false, watch: {} } });
console.log(
  port === undefined
    ? `https://${path.basename(root)}.${ADDRESS} (needs \`pnpm serve\` running in the main checkout too)`
    : `http://localhost:${port}, or this PC's name or address from other devices`,
);

function listen(port) {
  const server = http.createServer(respond);
  return new Promise((resolve) => {
    server.once("error", (error) => {
      console.error(
        error.code === "EADDRINUSE"
          ? `Port ${port} is in use. Choose another, such as: pnpm serve --port ${port + 1}`
          : `Can't use port ${port}: ${error.message}`,
      );
      process.exit(1);
    });
    server.listen(port, "0.0.0.0", resolve);
  });
}

function respond(request, response) {
  const host = (request.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
  let folder = outDir;
  if (host.endsWith(`.${ADDRESS}`)) {
    const name = host.slice(0, -ADDRESS.length - 1);
    const names = worktreeNames();
    if (!names.includes(name)) {
      // Part of a name is enough when only one worktree has it. It's redirected, as what the browser stores is
      // separate for each address.
      const matches = names.filter((n) => n.includes(name));
      if (matches.length === 1) {
        response.writeHead(302, { location: `https://${matches[0]}.${ADDRESS}${request.url}` }).end();
      } else {
        list(response, `There is no worktree called ${name}.`);
      }
      return;
    }
    folder = latestBuild(name)?.folder;
    if (!folder) return list(response, `${name} hasn't been built. Run pnpm serve in it.`);
  }
  send(request, response, folder);
}

/** The worktrees whose names can be part of an address. */
function worktreeNames() {
  if (!fs.existsSync(worktrees)) return [];
  return fs.readdirSync(worktrees).filter((name) => /^[a-z0-9-]+$/.test(name));
}

/** A worktree's newest build, whichever port it was made for. */
function latestBuild(name) {
  const modules = path.join(worktrees, name, "node_modules");
  if (!fs.existsSync(modules)) return undefined;
  return fs
    .readdirSync(modules)
    .filter((entry) => /^\.serve(-\d+)?$/.test(entry))
    .map((entry) => path.join(modules, entry))
    .map((folder) => ({
      folder,
      built: fs.statSync(path.join(folder, "index.html"), { throwIfNoEntry: false })?.mtime,
    }))
    .filter((b) => b.built)
    .sort((a, b) => b.built - a.built)[0];
}

function send(request, response, folder) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    return response.writeHead(400).end();
  }
  const file = path.join(folder, pathname.endsWith("/") ? `${pathname}index.html` : pathname);
  const inside = file.startsWith(folder + path.sep) && !file.includes("\0");
  if (!inside || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
    return response.writeHead(404, { "content-type": "text/plain" }).end("Not found, or still being built\n");
  }
  response.writeHead(200, {
    "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
    // Names in assets change with their contents
    "cache-control": pathname.startsWith("/assets/") ? "max-age=31536000, immutable" : "no-cache",
  });
  if (request.method === "HEAD") return response.end();
  fs.createReadStream(file)
    .on("error", () => response.destroy())
    .pipe(response);
}

/** Says what is wrong, and lists the addresses that work. Worktree names are safe to put in HTML; `message` is escaped. */
function list(response, message) {
  const items = worktreeNames().map((name) => {
    const built = latestBuild(name)?.built.toLocaleString("en-NZ");
    return built
      ? `<li><a href="https://${name}.${ADDRESS}">${name}</a>, built ${built}</li>`
      : `<li>${name}, not built</li>`;
  });
  response.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  response.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>MyHome worktrees</title>
<body style="font-family: sans-serif; line-height: 1.8">
<p>${message.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</p>
<ul><li><a href="https://${ADDRESS}">Main checkout</a></li>${items.join("")}</ul>`);
}
