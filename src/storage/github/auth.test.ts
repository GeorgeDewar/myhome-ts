// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  accessToken,
  authorizeUrl,
  githubConfig,
  installUrl,
  isSignedIn,
  needsRefresh,
  tokensFromReply,
  type Tokens,
} from "./auth";
import { SignInNeededError } from "../place";

const config = { clientId: "Iv23abc", workerUrl: "https://worker.example" };

describe("githubConfig", () => {
  it("needs a client ID and the Worker's address, dropping a trailing slash", () => {
    expect(githubConfig({})).toBeUndefined();
    expect(githubConfig({ VITE_GITHUB_CLIENT_ID: "Iv23abc" })).toBeUndefined();
    expect(
      githubConfig({ VITE_GITHUB_CLIENT_ID: " Iv23abc ", VITE_MYHOME_WORKER_URL: "https://worker.example/" }),
    ).toEqual({ ...config, appSlug: undefined });
  });
});

describe("authorizeUrl", () => {
  it("asks GitHub to return to the app with our state, and a PKCE challenge when there is one", () => {
    const url = new URL(authorizeUrl(config, "state-1", "http://localhost:5174/", "challenge-1"));
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "Iv23abc",
      redirect_uri: "http://localhost:5174/",
      state: "state-1",
      code_challenge: "challenge-1",
      code_challenge_method: "S256",
    });
    expect(new URL(authorizeUrl(config, "s", "http://raptor:5174/")).searchParams.has("code_challenge")).toBe(false);
  });
});

it("links to the app's installation page when its name is known", () => {
  expect(installUrl({ ...config, appSlug: "myhome-plans" })).toBe(
    "https://github.com/apps/myhome-plans/installations/new",
  );
  expect(installUrl(config)).toBe("https://github.com/settings/installations");
});

describe("tokens", () => {
  it("records when they expire", () => {
    const tokens = tokensFromReply(
      { access_token: "ghu_a", expires_in: 28800, refresh_token: "ghr_b", refresh_token_expires_in: 100 },
      1000,
    );
    expect(tokens).toEqual({
      accessToken: "ghu_a",
      accessExpires: 1000 + 28_800_000,
      refreshToken: "ghr_b",
      refreshExpires: 101_000,
    });
    expect(tokensFromReply({ error: "bad" })).toBeUndefined();
  });

  it("refresh five minutes before expiry, and never for tokens that don't expire", () => {
    const tokens = { accessToken: "a", accessExpires: 10 * 60_000 };
    expect(needsRefresh(tokens, 4 * 60_000)).toBe(false);
    expect(needsRefresh(tokens, 5 * 60_000)).toBe(true);
    expect(needsRefresh({ accessToken: "a" }, Number.MAX_VALUE)).toBe(false);
  });
});

describe("accessToken", () => {
  const TOKENS_KEY = "myhome.github.tokens";
  const store = (tokens: Tokens) => localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
  const expired = { accessToken: "old", accessExpires: 0, refreshToken: "ghr_old" };
  const reply = (status: number, body: object) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("refreshes an expiring token, keeping the new tokens where other tabs read them", async () => {
    store(expired);
    vi.stubGlobal("fetch", reply(200, { access_token: "new", expires_in: 28800, refresh_token: "ghr_new" }));
    expect(await accessToken(config)).toBe("new");
    expect(JSON.parse(localStorage.getItem(TOKENS_KEY)!).refreshToken).toBe("ghr_new");
    // Another tab refreshing later is seen here
    store({ accessToken: "other", accessExpires: Date.now() + 3_600_000, refreshToken: "ghr_other" });
    expect(await accessToken(config)).toBe("other");
  });

  it("signs out and says why when GitHub turns the refresh down", async () => {
    store(expired);
    vi.stubGlobal(
      "fetch",
      reply(400, { error: "bad_refresh_token", error_description: "The refresh token is wrong." }),
    );
    const error = await accessToken(config).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SignInNeededError);
    expect((error as SignInNeededError).reason).toBe("GitHub sign-in failed: The refresh token is wrong.");
    expect(isSignedIn()).toBe(false);
  });

  it("keeps the tokens to try again when GitHub can't be reached", async () => {
    store(expired);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(accessToken(config)).rejects.toThrow("Failed to fetch");
    expect(isSignedIn()).toBe(true);
    vi.stubGlobal("fetch", reply(502, { error: "bad_gateway" }));
    await expect(accessToken(config)).rejects.not.toBeInstanceOf(SignInNeededError);
    expect(isSignedIn()).toBe(true);
  });

  it("signs out when the refresh token has run out", async () => {
    store({ ...expired, refreshExpires: 1 });
    await expect(accessToken(config)).rejects.toBeInstanceOf(SignInNeededError);
    expect(isSignedIn()).toBe(false);
  });
});
