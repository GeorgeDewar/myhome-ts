# Hosting

The app is hosted at https://myhome.dewar.co.nz, on Cloudflare's free plan (decided 2026-12-15).

- **What:** the built files in `dist`, served by a Worker with static assets and no code of its own (`wrangler.jsonc` in the project root, named `myhome-app`). The GitHub Worker in `worker/` is separate, at `myhome.george-dewar.workers.dev`.
- **Why Cloudflare:** dewar.co.nz's DNS and the GitHub Worker are already there, so the custom domain needs no DNS changes (deploying creates the record and certificate), and static assets are free with no bandwidth limit. Hosting at home was possible but not wanted. Cloudflare now recommends Workers over Pages for new sites.
- **Deploying:** GitHub Actions (`.github/workflows/ci.yml`) runs the tests, lint, format check and build, and the visual tests in parallel jobs (visual-tests.md), on every push, and on `main` then deploys with `wrangler deploy` once they all pass. GitHub Actions was chosen over Cloudflare's own Workers Builds because it was already in use and keeps the checks and the deployment in one place, with a failed check stopping the deployment. Deployments run one at a time.
  - The workflow needs a repository secret, `CLOUDFLARE_API_TOKEN`: a Cloudflare API token made from the "Edit Cloudflare Workers" template, limited to this account and the dewar.co.nz zone.
  - The build reads `VITE_GITHUB_CLIENT_ID` and `VITE_MYHOME_WORKER_URL` from `.env.production`, which is committed because neither is secret; `.env.local` overrides them locally. Without them, GitHub sign-in is turned off in the built app.
  - `pnpm run deploy` still deploys by hand from a checkout, after `wrangler login` once.
  - pnpm 12 refuses to install while packages' build scripts are neither allowed nor denied, so `pnpm-workspace.yaml` denies those of wrangler's esbuild and workerd, which only its local dev server needs.
- **For GitHub sign-in,** the hosted address must be:
  - in the GitHub Worker's `ALLOWED_ORIGINS` secret, as `https://myhome.dewar.co.nz`;
  - a callback URL of the GitHub App, as `https://myhome.dewar.co.nz/`.
- **Old tabs** keep the version they loaded until reloaded; asset names are hashed, so a deployment doesn't break them mid-session. Reloading after a deployment, before saving, is planned (plan-storage.md).

## Worktrees on the local network

Each worktree's build is at `https://<worktree>.myhome.int.dewar.co.nz`, and the main checkout's at `https://myhome.int.dewar.co.nz` and port 5174 (decided 2027-01-01, so that port numbers needn't be remembered).

- **How:** DNS points both names at the home server, where nginx handles HTTPS and passes every request to port 5174 on the PC with its `Host` header. `pnpm serve` in the main checkout (`scripts/serve.mjs`) picks the worktree from that name. `pnpm serve` in a worktree only builds. New worktrees need no setup.
- **Always running:** on the PC it is a systemd user service, `myhome-serve` (`~/.config/systemd/user/myhome-serve.service`, 2027-01-02), which runs `node scripts/serve.mjs` in the main checkout, starts with WSL and restarts if it stops. `journalctl --user -u myhome-serve` shows its output. It was a command left running in a Claude session before, and stopped whenever the session did.
- **Names** are those of the folders in `.claude/worktrees`. Part of a name redirects to the whole one if only one worktree matches, so `lighting` finds `basic-lighting`. Any other name lists the worktrees, and when each was last built.
- **Why nginx on the server:** it already had HTTPS certificates for the local network, so nothing had to be installed on the PC. The wildcard certificate is separate from that of `*.int.dewar.co.nz`, as a wildcard covers one level only.
- **For GitHub sign-in,** `ALLOWED_ORIGINS` has `https://myhome.int.dewar.co.nz` and `https://*.myhome.int.dewar.co.nz`, and the GitHub App has the callback URL `https://myhome.int.dewar.co.nz/` with wildcard matching on.
- **Browser storage** is separate for each address, so plans and settings kept in the browser at one aren't at the others.
