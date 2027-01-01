// MyHome's Cloudflare Worker: GitHub sign-in, and a proxy for git's smart HTTP requests to github.com.
// Both are needed because GitHub's token endpoint and git endpoints don't accept requests from browsers.
// It is stateless: it stores no plans and no tokens.

export interface Env {
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  /**
   * The app's origins, separated by commas, such as `http://localhost:5174`. `https://*.app.example` allows every
   * single-label subdomain of app.example, but not app.example itself.
   */
  ALLOWED_ORIGINS: string;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const GITHUB = "https://github.com";
const USER_AGENT = "git/myhome-worker";

/** `/github.com/<owner>/<repository>/<endpoint>`, as isomorphic-git's `corsProxy` option builds it. */
const GIT_PATH =
  /^\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})\/(info\/refs|git-upload-pack|git-receive-pack)$/;
const SERVICES = new Set(["git-upload-pack", "git-receive-pack"]);

/** Request headers passed on to GitHub's git endpoints. */
const GIT_REQUEST_HEADERS = ["authorization", "content-type", "accept", "git-protocol"];
/** Response headers passed back from GitHub. `www-authenticate` is left out so browsers don't show a login dialog. */
const RESPONSE_HEADERS = ["content-type", "cache-control", "expires", "pragma", "etag", "last-modified"];
const ALLOWED_REQUEST_HEADERS = "authorization, content-type, accept, git-protocol, user-agent";

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, fetch);
  },
};

function originMatches(origin: string, allowed: string): boolean {
  const [start, end, ...rest] = allowed.split("://*.");
  if (end === undefined) return origin === allowed;
  if (!start || !end || rest.length > 0) return false;
  const prefix = `${start}://`;
  const suffix = `.${end}`;
  if (!origin.startsWith(prefix) || !origin.endsWith(suffix)) return false;
  return /^[a-z0-9-]+$/.test(origin.slice(prefix.length, -suffix.length));
}

export async function handle(request: Request, env: Env, upstream: Fetch): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/") {
    return new Response("MyHome sign-in and git proxy\n", { headers: { "content-type": "text/plain" } });
  }

  const origin = request.headers.get("origin");
  // Tolerate spaces, quotes and trailing slashes, as when copied from the GitHub App's callback URLs
  const allowed = (env.ALLOWED_ORIGINS ?? "")
    .split(/[,\s]+/)
    .map((o) => o.replace(/^["']|["']$/g, "").replace(/\/+$/, ""));
  if (!origin || !allowed.some((a) => originMatches(origin, a))) return text(403, "Origin not allowed");
  const cors = corsHeaders(origin);

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        "access-control-allow-methods": "GET, POST",
        "access-control-allow-headers": ALLOWED_REQUEST_HEADERS,
        "access-control-max-age": "86400",
      },
    });
  }

  let response: Response;
  try {
    if (url.pathname === "/github/token" || url.pathname === "/github/refresh") {
      response = await signIn(request, env, upstream, url.pathname === "/github/refresh");
    } else {
      const match = GIT_PATH.exec(url.pathname);
      response = match ? await proxyGit(request, url, match, upstream) : text(404, "Not found");
    }
  } catch {
    response = text(502, "GitHub could not be reached");
  }
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(cors)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    "access-control-allow-origin": origin,
    "access-control-expose-headers": RESPONSE_HEADERS.join(", "),
    vary: "Origin",
  };
}

function text(status: number, message: string) {
  return new Response(`${message}\n`, { status, headers: { "content-type": "text/plain" } });
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** A string from a JSON body, or undefined if missing or unreasonable. */
function field(body: Record<string, unknown>, name: string): string | undefined {
  const value = body[name];
  return typeof value === "string" && value.length > 0 && value.length <= 2048 ? value : undefined;
}

/**
 * Exchange a sign-in code for tokens (`{ code, codeVerifier?, redirectUri? }`), or refresh them
 * (`{ refreshToken }`), adding the client secret.
 */
async function signIn(request: Request, env: Env, upstream: Fetch, refresh: boolean): Promise<Response> {
  if (request.method !== "POST") return text(405, "Use POST");
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object") throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return json(400, { error: "invalid_request", error_description: "The body must be a JSON object." });
  }

  const params: Record<string, string> = { client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET };
  if (refresh) {
    const refreshToken = field(body, "refreshToken");
    if (!refreshToken) return json(400, { error: "invalid_request", error_description: "refreshToken is required." });
    params.grant_type = "refresh_token";
    params.refresh_token = refreshToken;
  } else {
    const code = field(body, "code");
    if (!code) return json(400, { error: "invalid_request", error_description: "code is required." });
    params.code = code;
    const codeVerifier = field(body, "codeVerifier");
    if (codeVerifier) params.code_verifier = codeVerifier;
    const redirectUri = field(body, "redirectUri");
    if (redirectUri) params.redirect_uri = redirectUri;
  }

  const reply = await upstream(`${GITHUB}/login/oauth/access_token`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", "user-agent": USER_AGENT },
    body: JSON.stringify(params),
  });
  let result: Record<string, unknown>;
  try {
    result = (await reply.json()) as Record<string, unknown>;
  } catch {
    return json(502, { error: "bad_gateway", error_description: "GitHub's reply could not be read." });
  }
  // GitHub reports errors with status 200 and an `error` field.
  if (!reply.ok || typeof result.error === "string" || typeof result.access_token !== "string") {
    return json(reply.ok ? 400 : 502, {
      error: typeof result.error === "string" ? result.error : "bad_gateway",
      error_description: typeof result.error_description === "string" ? result.error_description : undefined,
    });
  }
  const keep = ["access_token", "token_type", "scope", "expires_in", "refresh_token", "refresh_token_expires_in"];
  return json(200, Object.fromEntries(keep.filter((k) => k in result).map((k) => [k, result[k]])));
}

async function proxyGit(request: Request, url: URL, match: RegExpExecArray, upstream: Fetch): Promise<Response> {
  const [, owner, repository, endpoint] = match;
  let target = `${GITHUB}/${owner}/${repository}/${endpoint}`;
  if (endpoint === "info/refs") {
    if (request.method !== "GET") return text(405, "Use GET");
    const service = url.searchParams.get("service");
    if (!service || !SERVICES.has(service)) return text(400, "Unknown service");
    target += `?service=${service}`;
  } else {
    if (request.method !== "POST") return text(405, "Use POST");
    if (request.headers.get("content-type") !== `application/x-${endpoint}-request`) {
      return text(400, "Wrong content type");
    }
  }

  const headers: Record<string, string> = { "user-agent": USER_AGENT };
  for (const name of GIT_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  const reply = await upstream(target, {
    method: request.method,
    headers,
    body: request.method === "POST" ? request.body : undefined,
    redirect: "follow",
  });
  const passed = new Headers({ "cache-control": "no-store" });
  for (const name of RESPONSE_HEADERS) {
    const value = reply.headers.get(name);
    if (value) passed.set(name, value);
  }
  return new Response(reply.body, { status: reply.status, headers: passed });
}
