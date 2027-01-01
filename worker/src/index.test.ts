import { describe, expect, it } from "vitest";
import { handle, type Env } from "./index";

const env: Env = {
  GITHUB_CLIENT_ID: "client-id",
  GITHUB_CLIENT_SECRET: "client-secret",
  ALLOWED_ORIGINS: "http://localhost:5174, https://app.example",
};
const ORIGIN = "http://localhost:5174";
const WORKER = "https://worker.example";

interface Call {
  url: string;
  init?: RequestInit;
}

function fakeGitHub(reply: () => Response) {
  const calls: Call[] = [];
  const upstream = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return reply();
  };
  return { calls, upstream };
}

function request(path: string, init: RequestInit & { origin?: string | null } = {}) {
  const { origin = ORIGIN, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (origin) headers.set("origin", origin);
  return new Request(`${WORKER}${path}`, { ...rest, headers });
}

const post = (path: string, body: unknown) =>
  request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("origins", () => {
  it("answers a preflight from an allowed origin", async () => {
    const { upstream, calls } = fakeGitHub(() => new Response());
    const response = await handle(request("/github/token", { method: "OPTIONS" }), env, upstream);
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(response.headers.get("access-control-allow-headers")).toContain("authorization");
    expect(calls).toHaveLength(0);
  });

  it("refuses other origins and requests without one", async () => {
    const { upstream, calls } = fakeGitHub(() => new Response());
    for (const origin of ["https://evil.example", null]) {
      const response = await handle(
        request("/github.com/a/b.git/info/refs?service=git-upload-pack", { origin }),
        env,
        upstream,
      );
      expect(response.status).toBe(403);
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
    }
    expect(calls).toHaveLength(0);
  });

  it("allows any origin in the list", async () => {
    const { upstream } = fakeGitHub(() => new Response());
    const response = await handle(
      request("/github/token", { method: "OPTIONS", origin: "https://app.example" }),
      env,
      upstream,
    );
    expect(response.status).toBe(204);
  });
});

it("tolerates spaces, quotes and trailing slashes in the allowed origins", async () => {
  const { upstream } = fakeGitHub(() => new Response());
  const loose = { ...env, ALLOWED_ORIGINS: '"http://localhost:5174/", http://raptor:5174/' };
  for (const origin of ["http://localhost:5174", "http://raptor:5174"]) {
    const response = await handle(request("/github/token", { method: "OPTIONS", origin }), loose, upstream);
    expect(response.status).toBe(204);
  }
});

it("allows subdomains where an allowed origin has a wildcard", async () => {
  const { upstream } = fakeGitHub(() => new Response());
  const wildcard = { ...env, ALLOWED_ORIGINS: "https://*.app.example" };
  const statusFrom = async (origin: string) =>
    (await handle(request("/github/token", { method: "OPTIONS", origin }), wildcard, upstream)).status;
  expect(await statusFrom("https://lighting.app.example")).toBe(204);
  for (const origin of [
    "https://app.example",
    "http://lighting.app.example",
    "https://a.b.app.example",
    "https://evilapp.example",
    "https://lighting.app.example.evil.example",
    "https://lighting.app.example:8443",
  ]) {
    expect(await statusFrom(origin), origin).toBe(403);
  }
});

describe("sign-in", () => {
  it("exchanges a code for tokens, adding the client secret", async () => {
    const tokens = { access_token: "ghu_a", expires_in: 28800, refresh_token: "ghr_b", other: "dropped" };
    const { upstream, calls } = fakeGitHub(() => Response.json(tokens));
    const response = await handle(
      post("/github/token", { code: "abc", codeVerifier: "verifier", redirectUri: "http://localhost:5174/" }),
      env,
      upstream,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(await response.json()).toEqual({ access_token: "ghu_a", expires_in: 28800, refresh_token: "ghr_b" });
    expect(calls[0].url).toBe("https://github.com/login/oauth/access_token");
    expect(JSON.parse(calls[0].init?.body as string)).toEqual({
      client_id: "client-id",
      client_secret: "client-secret",
      code: "abc",
      code_verifier: "verifier",
      redirect_uri: "http://localhost:5174/",
    });
  });

  it("refreshes tokens", async () => {
    const { upstream, calls } = fakeGitHub(() => Response.json({ access_token: "ghu_c", refresh_token: "ghr_d" }));
    const response = await handle(post("/github/refresh", { refreshToken: "ghr_b" }), env, upstream);
    expect(response.status).toBe(200);
    expect(JSON.parse(calls[0].init?.body as string)).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "ghr_b",
      client_secret: "client-secret",
    });
  });

  it("reports GitHub's errors, which come with status 200", async () => {
    const { upstream } = fakeGitHub(() =>
      Response.json({ error: "bad_verification_code", error_description: "The code is incorrect or expired." }),
    );
    const response = await handle(post("/github/token", { code: "old" }), env, upstream);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "bad_verification_code",
      error_description: "The code is incorrect or expired.",
    });
  });

  it("refuses a request without a code, or that isn't JSON", async () => {
    const { upstream, calls } = fakeGitHub(() => Response.json({}));
    expect((await handle(post("/github/token", { code: 5 }), env, upstream)).status).toBe(400);
    expect((await handle(post("/github/refresh", {}), env, upstream)).status).toBe(400);
    const notJson = request("/github/token", { method: "POST", body: "code=abc" });
    expect((await handle(notJson, env, upstream)).status).toBe(400);
    expect((await handle(request("/github/token"), env, upstream)).status).toBe(405);
    expect(calls).toHaveLength(0);
  });

  it("reports GitHub being unreachable", async () => {
    const upstream = () => Promise.reject(new Error("offline"));
    const response = await handle(post("/github/token", { code: "abc" }), env, upstream);
    expect(response.status).toBe(502);
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });
});

describe("git proxy", () => {
  it("passes ref discovery to github.com with the user's token", async () => {
    const { upstream, calls } = fakeGitHub(
      () =>
        new Response("refs", {
          headers: { "content-type": "application/x-git-upload-pack-advertisement", "set-cookie": "x=y" },
        }),
    );
    const response = await handle(
      request("/github.com/owner/plan.git/info/refs?service=git-upload-pack&extra=1", {
        headers: { authorization: "Basic abc", cookie: "secret", "git-protocol": "version=2" },
      }),
      env,
      upstream,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("refs");
    expect(response.headers.get("content-type")).toBe("application/x-git-upload-pack-advertisement");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(calls[0].url).toBe("https://github.com/owner/plan.git/info/refs?service=git-upload-pack");
    expect(calls[0].init?.headers).toEqual({
      "user-agent": "git/myhome-worker",
      authorization: "Basic abc",
      "git-protocol": "version=2",
    });
  });

  it("passes pushes on, but not GitHub's login challenge", async () => {
    const { upstream, calls } = fakeGitHub(
      () => new Response("denied", { status: 401, headers: { "www-authenticate": 'Basic realm="GitHub"' } }),
    );
    const response = await handle(
      request("/github.com/owner/plan/git-receive-pack", {
        method: "POST",
        headers: { "content-type": "application/x-git-receive-pack-request" },
        body: "pack",
      }),
      env,
      upstream,
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBeNull();
    expect(calls[0].url).toBe("https://github.com/owner/plan/git-receive-pack");
    expect(calls[0].init?.method).toBe("POST");
  });

  it("refuses anything but git's endpoints on github.com", async () => {
    const { upstream, calls } = fakeGitHub(() => new Response());
    const refused = [
      request("/example.com/owner/plan.git/info/refs?service=git-upload-pack"),
      request("/github.com/owner/plan.git/HEAD"),
      request("/github.com/owner/plan.git/objects/info/packs"),
      request("/github.com/-owner/plan.git/info/refs?service=git-upload-pack"),
      request("/github.com/owner/../other/info/refs?service=git-upload-pack"),
      request("/github.com/owner/plan.git/info/refs?service=git-upload-archive"),
      request("/github.com/owner/plan.git/info/refs"),
      request("/github.com/owner/plan.git/git-upload-pack"),
      request("/github.com/owner/plan.git/git-upload-pack", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "x",
      }),
      request("/login/oauth/access_token", { method: "POST" }),
    ];
    for (const r of refused) {
      const response = await handle(r, env, upstream);
      expect(response.status, r.url).toBeGreaterThanOrEqual(400);
    }
    expect(calls).toHaveLength(0);
  });
});

it("says what it is at the root, without CORS", async () => {
  const { upstream } = fakeGitHub(() => new Response());
  const response = await handle(request("/", { origin: null }), env, upstream);
  expect(response.status).toBe(200);
  expect(response.headers.get("access-control-allow-origin")).toBeNull();
});
