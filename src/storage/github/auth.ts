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

type Pending = { state: string; verifier?: string };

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

/** Leaves for GitHub's sign-in page, which returns to the app with a code. */
export async function startSignIn(config: GitHubConfig) {
  const state = randomString();
  // PKCE needs crypto.subtle, which only secure contexts have (not plain HTTP other than localhost).
  // It is optional on GitHub; the state check and the client secret still apply without it.
  let verifier: string | undefined;
  let challenge: string | undefined;
  if (globalThis.crypto?.subtle) {
    verifier = randomString();
    challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  }
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state, verifier } satisfies Pending));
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

function storedTokens(): Tokens | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(TOKENS_KEY) ?? "null") as Tokens | null;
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

let memoryTokens: Tokens | undefined;
const currentTokens = () => memoryTokens ?? storedTokens();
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
    throw new Error(`GitHub sign-in failed: ${String(detail ?? response.status)}`);
  }
  return reply;
}

/**
 * Finishes signing in if GitHub has just sent the browser back with a code, and removes the code from
 * the address. Installing the GitHub App also sends a code, without our state, along with the installation.
 */
export async function completeSignIn(config: GitHubConfig, url = new URL(location.href)): Promise<boolean> {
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
  return true;
}

let refreshing: Promise<string | undefined> | undefined;

/** A current access token, refreshed if it is about to expire, or undefined if signed out. */
export async function accessToken(config: GitHubConfig): Promise<string | undefined> {
  const tokens = currentTokens();
  if (!tokens) return undefined;
  if (!needsRefresh(tokens)) return tokens.accessToken;
  if (!tokens.refreshToken || (tokens.refreshExpires !== undefined && tokens.refreshExpires <= Date.now())) {
    setTokens(undefined);
    return undefined;
  }
  refreshing ??= callWorker(config, "/github/refresh", { refreshToken: tokens.refreshToken })
    .then((reply) => {
      const fresh = tokensFromReply(reply);
      setTokens(fresh);
      return fresh?.accessToken;
    })
    // Kept for another try, as this may only be a lost connection
    .catch(() => undefined)
    .finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}
