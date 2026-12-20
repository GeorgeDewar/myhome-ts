import { SignInNeededError } from "../place";

// Signing in to GitHub as a GitHub App user, with the code exchanged by our Worker (worker/), which holds
// the client secret. Tokens are kept in local storage: any script on the app's origin can read them.

export type GitHubConfig = {
  clientId: string;
  /** Our Worker, without a trailing slash. */
  workerUrl: string;
  /** The GitHub App's URL name, for linking to its installation page. */
  appSlug?: string;
};

export type Tokens = {
  accessToken: string;
  /** Milliseconds since the epoch. */
  accessExpires?: number;
  refreshToken?: string;
  refreshExpires?: number;
};

/** What a repository is being chosen for: opening its plan, or keeping a new plan or the one that's open in it. */
export type RepositoryPurpose = "open" | "new" | "keep";

/** `resume` reopens the last plan after signing in, rather than choosing a repository for `purpose`. */
type Pending = { state: string; verifier?: string; resume?: boolean; purpose?: RepositoryPurpose; hash?: string };

/** A reply from our Worker that wasn't a success, with its status. */
export class WorkerError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "WorkerError";
  }
}

const TOKENS_KEY = "myhome.github.tokens";
const PENDING_KEY = "myhome.github.signIn";
/** Refresh this long before the access token expires. */
const REFRESH_MARGIN_MS = 5 * 60_000;

export function githubConfig(env: Record<string, string | undefined> = import.meta.env): GitHubConfig | undefined {
  const clientId = env.VITE_GITHUB_CLIENT_ID?.trim();
  const workerUrl = env.VITE_MYHOME_WORKER_URL?.trim().replace(/\/+$/, "");
  if (!clientId || !workerUrl) return undefined;
  return { clientId, workerUrl, appSlug: env.VITE_GITHUB_APP_SLUG?.trim() || undefined };
}

/** Where GitHub sends the browser back to: one of the GitHub App's callback URLs. */
export const redirectUri = (origin = location.origin) => `${origin}/`;

export function installUrl(config: GitHubConfig) {
  return config.appSlug
    ? `https://github.com/apps/${encodeURIComponent(config.appSlug)}/installations/new`
    : "https://github.com/settings/installations";
}

export function authorizeUrl(config: GitHubConfig, state: string, redirect: string, challenge?: string) {
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", redirect);
  url.searchParams.set("state", state);
  if (challenge) {
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
  }
  return url.toString();
}

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const randomString = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

/**
 * Leaves for GitHub's sign-in page, which returns to the app with a code. With `resume`, the last plan is
 * reopened afterwards; otherwise `purpose` comes back, to carry on choosing a repository. With `keepAddress`, the part of the address after `#` comes back too, as GitHub
 * returns only to the app's own address.
 */
export async function startSignIn(
  config: GitHubConfig,
  {
    resume = false,
    purpose,
    keepAddress = false,
  }: { resume?: boolean; purpose?: RepositoryPurpose; keepAddress?: boolean } = {},
) {
  const state = randomString();
  // PKCE needs crypto.subtle, which only secure contexts have (not plain HTTP other than localhost).
  // It is optional on GitHub; the state check and the client secret still apply without it.
  let verifier: string | undefined;
  let challenge: string | undefined;
  if (globalThis.crypto?.subtle) {
    verifier = randomString();
    challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  }
  const hash = keepAddress && location.hash ? location.hash : undefined;
  sessionStorage.setItem(
    PENDING_KEY,
    JSON.stringify({ state, verifier, ...(resume && { resume }), purpose, ...(hash && { hash }) } satisfies Pending),
  );
  location.assign(authorizeUrl(config, state, redirectUri(), challenge));
}

/** Tokens from the Worker's reply, with expiry times made absolute. */
export function tokensFromReply(reply: Record<string, unknown>, now = Date.now()): Tokens | undefined {
  if (typeof reply.access_token !== "string") return undefined;
  const at = (seconds: unknown) => (typeof seconds === "number" ? now + seconds * 1000 : undefined);
  return {
    accessToken: reply.access_token,
    accessExpires: at(reply.expires_in),
    refreshToken: typeof reply.refresh_token === "string" ? reply.refresh_token : undefined,
    refreshExpires: at(reply.refresh_token_expires_in),
  };
}

export const needsRefresh = (tokens: Tokens, now = Date.now()) =>
  tokens.accessExpires !== undefined && tokens.accessExpires - REFRESH_MARGIN_MS <= now;

/** The tokens in local storage, or `unavailable` when it can't be read. */
function storedTokens(): Tokens | undefined | "unavailable" {
  let text: string | null;
  try {
    text = localStorage.getItem(TOKENS_KEY);
  } catch {
    return "unavailable";
  }
  try {
    const value = JSON.parse(text ?? "null") as Tokens | null;
    return value && typeof value.accessToken === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

function storeTokens(tokens: Tokens | undefined) {
  try {
    if (tokens) localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
    else localStorage.removeItem(TOKENS_KEY);
  } catch {
    // Without storage, sign-in lasts until the page is reloaded
  }
}

// Only for when local storage can't be used. Otherwise tabs share the tokens there, as each refresh
// replaces the refresh token, so a tab holding its own copy would be left with a used one.
let memoryTokens: Tokens | undefined;
const currentTokens = () => {
  const stored = storedTokens();
  return stored === "unavailable" ? memoryTokens : stored;
};
const setTokens = (tokens: Tokens | undefined) => {
  memoryTokens = tokens;
  storeTokens(tokens);
};

export const isSignedIn = () => !!currentTokens();

export function signOut() {
  setTokens(undefined);
  try {
    localStorage.removeItem(AUTHOR_KEY);
  } catch {
    // Nothing kept
  }
}

const AUTHOR_KEY = "myhome.github.author";

/** The commit author for the signed-in GitHub user, kept so that opening a plan needn't ask GitHub. */
export function loadAuthor(): { name: string; email: string } | undefined {
  try {
    return JSON.parse(localStorage.getItem(AUTHOR_KEY) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveAuthor(author: { name: string; email: string }) {
  try {
    localStorage.setItem(AUTHOR_KEY, JSON.stringify(author));
  } catch {
    // Asked of GitHub again next time
  }
}

async function callWorker(config: GitHubConfig, path: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(`${config.workerUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const reply = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const detail = typeof reply.error_description === "string" ? reply.error_description : reply.error;
    throw new WorkerError(`GitHub sign-in failed: ${String(detail ?? response.status)}`, response.status);
  }
  return reply;
}

/**
 * Finishes signing in if GitHub has just sent the browser back with a code, and removes the code from
 * the address. Installing the GitHub App also sends a code, without our state, along with the installation.
 */
export async function completeSignIn(
  config: GitHubConfig,
  url = new URL(location.href),
): Promise<false | { resume: boolean; purpose?: RepositoryPurpose }> {
  const code = url.searchParams.get("code");
  if (!code) return false;
  const state = url.searchParams.get("state");
  const fromInstallation = url.searchParams.has("installation_id");
  let pending: Pending | undefined;
  try {
    pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "null") ?? undefined;
  } catch {
    pending = undefined;
  }
  sessionStorage.removeItem(PENDING_KEY);
  for (const name of ["code", "state", "installation_id", "setup_action"]) url.searchParams.delete(name);
  if (state && state === pending?.state && pending.hash && !url.hash) url.hash = pending.hash;
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);

  if (state ? state !== pending?.state : !fromInstallation)
    throw new Error("GitHub sign-in didn't match this browser. Please try again.");
  const reply = await callWorker(config, "/github/token", {
    code,
    codeVerifier: state ? pending?.verifier : undefined,
    redirectUri: redirectUri(),
  });
  const tokens = tokensFromReply(reply);
  if (!tokens) throw new Error("GitHub sign-in failed: no token was returned.");
  setTokens(tokens);
  return { resume: !!state && !!pending?.resume, purpose: state ? pending?.purpose : undefined };
}

let refreshing: Promise<string> | undefined;

/** Whether GitHub turned the refresh down, rather than not being reached. */
const rejected = (error: unknown) => error instanceof WorkerError && error.status >= 400 && error.status < 500;

/**
 * A current access token, refreshed if it is about to expire, or undefined if signed out. Throws
 * `SignInNeededError` when the sign-in has run out or GitHub turns down refreshing it, having signed out,
 * and other errors when GitHub can't be reached to refresh it, keeping the tokens to try again.
 */
export async function accessToken(config: GitHubConfig): Promise<string | undefined> {
  const tokens = currentTokens();
  if (!tokens) return undefined;
  if (!needsRefresh(tokens)) return tokens.accessToken;
  if (!tokens.refreshToken || (tokens.refreshExpires !== undefined && tokens.refreshExpires <= Date.now())) {
    setTokens(undefined);
    throw new SignInNeededError("GitHub", "The sign-in has run out.");
  }
  const refreshToken = tokens.refreshToken;
  refreshing ??= callWorker(config, "/github/refresh", { refreshToken })
    .then((reply) => {
      const fresh = tokensFromReply(reply);
      if (!fresh) throw new WorkerError("GitHub sign-in failed: no token was returned.", 400);
      setTokens(fresh);
      return fresh.accessToken;
    })
    .catch((error: unknown) => {
      // Another tab may have refreshed with the same token first
      const now = currentTokens();
      if (now && now.refreshToken !== refreshToken && !needsRefresh(now)) return now.accessToken;
      if (!rejected(error)) throw error;
      setTokens(undefined);
      throw new SignInNeededError("GitHub", error instanceof Error ? error.message : String(error));
    })
    .finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}
