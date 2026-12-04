import { describe, expect, it } from "vitest";
import { authorizeUrl, githubConfig, installUrl, needsRefresh, tokensFromReply } from "./auth";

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
