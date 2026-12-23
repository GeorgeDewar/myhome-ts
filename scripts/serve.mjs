// Serves the built app to this PC and other devices, such as a phone or tablet, and builds it again whenever the code
// changes: `pnpm serve`, left running, then http://<this PC's name or address>:5174. With
// `pnpm serve --port 5175` it uses another port, so that several checkouts can be served at once.
//
// Vite's dev server reloads the page when code changes, and when a device that has slept connects to it again. This
// has no connection to the page, so it changes only when refreshed.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build, preview } from "vite";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const configFile = path.join(root, "vite.config.ts");

const { values } = parseArgs({ options: { port: { type: "string", default: "5174" } } });
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`${values.port} isn't a port number.`);
  process.exit(1);
}
// Checked before building, as the server already on the port may be using the folder that is about to be emptied
await new Promise((resolve) => {
  const probe = net.createServer();
  probe.once("error", (error) => {
    console.error(
      error.code === "EADDRINUSE"
        ? `Port ${port} is in use. Choose another, such as: pnpm serve --port ${port + 1}`
        : `Can't use port ${port}: ${error.message}`,
    );
    process.exit(1);
  });
  probe.listen(port, "0.0.0.0", () => probe.close(resolve));
});

// Apart from dist, so that other builds don't change what is being used. Files from earlier builds are kept while
// this runs, as a page opened before the latest build loads some of its code only when it's needed.
const outDir = path.join(root, `node_modules/.serve-${port}`);
fs.rmSync(outDir, { recursive: true, force: true });

const watcher = await build({ root, configFile, build: { outDir, emptyOutDir: false, watch: {} } });

let serving = false;
watcher.on("event", async (event) => {
  if (event.code !== "END" || serving) return;
  serving = true;
  const server = await preview({
    root,
    configFile,
    build: { outDir },
    preview: {
      host: "0.0.0.0",
      port,
      strictPort: true,
      // Any name for this PC works. The check this turns off stops other websites reading what is served by pointing
      // their own names here, but this is only the built app, which is public anyway.
      allowedHosts: true,
    },
  });
  server.printUrls();
});
