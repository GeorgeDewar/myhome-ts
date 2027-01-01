# MyHome Worker

A Cloudflare Worker that lets the app, running in a browser, use GitHub. It's needed because GitHub's token endpoint and git endpoints don't accept requests from browsers. It is stateless and stores no plans or tokens. See `docs/plan-storage.md` for the design.

- `POST /github/token` with `{ code, codeVerifier?, redirectUri? }` exchanges a sign-in code for tokens, adding the client secret.
- `POST /github/refresh` with `{ refreshToken }` refreshes them.
- `/github.com/<owner>/<repository>/(info/refs|git-upload-pack|git-receive-pack)` forwards git's requests to github.com, as isomorphic-git's `corsProxy` option builds them. The user's `Authorization` header is passed through.

Everything except `GET /` requires an `Origin` listed in `ALLOWED_ORIGINS`, separated by commas. `https://*.example.com` there allows any one-level subdomain of example.com, but not example.com itself. Other origins and requests without one are refused. Only git's endpoints on github.com are forwarded.

The tests (`src/index.test.ts`) run with the app's tests (`pnpm test` in the project root).

## Running locally

```bash
pnpm install
cp .dev.vars.example .dev.vars
pnpm dev
```

`.dev.vars` holds the GitHub App's client ID and secret, and the allowed origins, and is not committed. It serves on `http://localhost:8787`. `pnpm check` type-checks the Worker.

## Registering the GitHub App

On GitHub: Settings → Developer settings → GitHub Apps → New GitHub App.

- **Callback URLs:** the app's addresses, such as `http://localhost:5174/` and `https://myhome.dewar.co.nz/` (see `docs/hosting.md`). Up to 10 are allowed. With wildcard matching on for one, its subdomains are accepted too: use it only for the local address of the worktrees.
- **Expire user authorization tokens:** on.
- **Request user authorization (OAuth) during installation:** on, so that installing also signs in.
- **Device flow:** off.
- **Webhook:** off (untick Active).
- **Repository permissions:** Contents, read and write. Metadata, read-only, is added automatically.
- **Where can this GitHub App be installed:** only on this account, for the proof of concept.

Then generate a client secret, and note the client ID. Install the app on the repository that will hold the plan.

## Deploying

```bash
pnpm exec wrangler login
pnpm exec wrangler secret put GITHUB_CLIENT_ID
pnpm exec wrangler secret put GITHUB_CLIENT_SECRET
pnpm exec wrangler secret put ALLOWED_ORIGINS
pnpm run deploy
```

It is served at `https://myhome.<your subdomain>.workers.dev`.
