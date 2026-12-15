# Hosting

The app is hosted at https://myhome.dewar.co.nz, on Cloudflare's free plan (decided 2026-12-15).

- **What:** the built files in `dist`, served by a Worker with static assets and no code of its own (`wrangler.jsonc` in the project root, named `myhome-app`). The GitHub Worker in `worker/` is separate, at `myhome.george-dewar.workers.dev`.
- **Why Cloudflare:** dewar.co.nz's DNS and the GitHub Worker are already there, so the custom domain needs no DNS changes (deploying creates the record and certificate), and static assets are free with no bandwidth limit. Hosting at home was possible but not wanted. Cloudflare now recommends Workers over Pages for new sites.
- **Deploying:** `pnpm run deploy` builds and uploads. It needs `wrangler login` once. The build reads `VITE_GITHUB_CLIENT_ID` and `VITE_MYHOME_WORKER_URL` from `.env.local` (neither is secret); without them, GitHub sign-in is turned off in the hosted copy. Deploying is by hand for now; Cloudflare's Workers Builds could deploy on each push to `main`, with those two values as build variables.
- **For GitHub sign-in,** the hosted address must be:
  - in the GitHub Worker's `ALLOWED_ORIGINS` secret, as `https://myhome.dewar.co.nz`;
  - a callback URL of the GitHub App, as `https://myhome.dewar.co.nz/`.
- **Old tabs** keep the version they loaded until reloaded; asset names are hashed, so a deployment doesn't break them mid-session. Reloading after a deployment, before saving, is planned (plan-storage.md).
