// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { SyncStatus } from "../storage/PlanSync";
import { SyncIndicator } from "./SyncIndicator";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("shows the state, says more when tapped, and opens by itself when syncing stops", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const useRemoteVersion = vi.fn();
  const render = (sync: SyncStatus) =>
    act(() => root.render(<SyncIndicator sync={sync} onDownload={() => {}} onUseRemoteVersion={useRemoteVersion} />));
  const button = () => document.querySelector<HTMLButtonElement>(".sync-indicator-button")!;
  const panel = () => document.querySelector(".sync-panel");

  render({ place: "GitHub", plan: "owner/home-plan", state: "synced" });
  expect(button().getAttribute("aria-label")).toBe("Saved to GitHub");
  expect(panel()).toBeNull();
  act(() => button().click());
  expect(panel()?.textContent).toContain("Saved to GitHub.");
  act(() => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  expect(panel()).toBeNull();

  render({ place: "GitHub", plan: "owner/home-plan", state: "saving" });
  expect(panel()).toBeNull();
  render({ place: "GitHub", plan: "owner/home-plan", state: "stopped", message: "Syncing has stopped." });
  expect(panel()?.textContent).toContain("Syncing has stopped.");
  const useGitHub = [...panel()!.querySelectorAll("button")].find((b) => b.textContent === "Use GitHub's version")!;
  act(() => useGitHub.click());
  expect(useRemoteVersion).toHaveBeenCalledOnce();
  expect(panel()).toBeNull();
  // Only once while it stays stopped
  render({ place: "GitHub", plan: "owner/home-plan", state: "stopped", message: "Syncing has stopped." });
  expect(panel()).toBeNull();
  act(() => root.unmount());
});

it("offers to take the plan over from another tab", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const takeOver = vi.fn();
  act(() =>
    root.render(
      <SyncIndicator
        sync={{ place: "GitHub", plan: "owner/home-plan", state: "elsewhere", message: "Open in another tab." }}
        onDownload={() => {}}
        onTakeOver={takeOver}
      />,
    ),
  );
  const panel = document.querySelector(".sync-panel")!;
  expect(panel.textContent).toContain("Open in another tab.");
  act(() => [...panel.querySelectorAll("button")].find((b) => b.textContent === "Use it here")!.click());
  expect(takeOver).toHaveBeenCalledOnce();
  act(() => root.unmount());
});

it("opens by itself to offer signing in to GitHub again, saying why", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const signIn = vi.fn();
  act(() =>
    root.render(
      <SyncIndicator
        sync={{ place: "GitHub", plan: "owner/home-plan", state: "signedOut", message: "The sign-in has run out." }}
        onDownload={() => {}}
        onSignIn={signIn}
      />,
    ),
  );
  const panel = document.querySelector(".sync-panel")!;
  expect(panel.textContent).toContain("Sign in to GitHub again");
  expect(panel.textContent).toContain("The sign-in has run out.");
  act(() => [...panel.querySelectorAll("button")].find((b) => b.textContent === "Sign in to GitHub")!.click());
  expect(signIn).toHaveBeenCalledOnce();
  act(() => root.unmount());
});

it("says that a plan kept in the browser is only there, and offers to keep it somewhere else", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const keepElsewhere = vi.fn();
  act(() =>
    root.render(
      <SyncIndicator
        sync={{ place: "this browser", plan: "Beach house", state: "synced" }}
        onDownload={() => {}}
        onKeepElsewhere={keepElsewhere}
      />,
    ),
  );
  act(() => document.querySelector<HTMLButtonElement>(".sync-indicator-button")!.click());
  const panel = document.querySelector(".sync-panel")!;
  expect(panel.textContent).toContain("Saved in this browser.");
  expect(panel.textContent).toContain("Only on this device");
  act(() => [...panel.querySelectorAll("button")].find((b) => b.textContent === "Keep somewhere else…")!.click());
  expect(keepElsewhere).toHaveBeenCalledOnce();
  act(() => root.unmount());
});
