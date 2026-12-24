import { useEffect, useRef, useState } from "react";
import { accessibleRepositories, type GitHubRepository } from "../storage/github/api";
import {
  accessToken,
  installUrl,
  isSignedIn,
  signOut,
  startSignIn,
  type GitHubConfig,
  type RepositoryPurpose,
} from "../storage/github/auth";
import { SignInNeededError } from "../storage/place";
import "./AddBuildingDialog.css";
import "./GitHubDialog.css";

const titles: Record<RepositoryPurpose, string> = {
  open: "Open from GitHub",
  new: "New plan on GitHub",
  keep: "Keep the plan on GitHub",
};

type Repositories =
  { state: "loading" } | { state: "loaded"; list: GitHubRepository[] } | { state: "failed"; error: string };

/** Signs in to GitHub and chooses the repository holding the plan. */
export const GitHubDialog = ({
  config,
  purpose,
  current,
  keepAddress,
  onChoose,
  onClose,
}: {
  config: GitHubConfig | undefined;
  purpose: RepositoryPurpose;
  /** The repository the plan is open from, if any. */
  current?: string;
  /** Whether signing in brings back the part of the address after `#`, which names the plan to open. */
  keepAddress?: boolean;
  onChoose: (repository: GitHubRepository) => void;
  onClose: () => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [signedIn, setSignedIn] = useState(isSignedIn);
  const [repositories, setRepositories] = useState<Repositories>({ state: "loading" });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    if (!config || !signedIn) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await accessToken(config);
        if (!token) {
          if (!cancelled) setSignedIn(false);
          return;
        }
        const list = await accessibleRepositories(token);
        if (!cancelled) setRepositories({ state: "loaded", list });
      } catch (error) {
        if (cancelled) return;
        if (error instanceof SignInNeededError) setSignedIn(false);
        else setRepositories({ state: "failed", error: String(error) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [config, signedIn]);

  const body = !config ? (
    <p className="add-building-hint">
      GitHub isn't set up for this copy of the app. It needs <code>VITE_GITHUB_CLIENT_ID</code> and{" "}
      <code>VITE_MYHOME_WORKER_URL</code> (see <code>worker/README.md</code>).
    </p>
  ) : !signedIn ? (
    <>
      <p className="github-text">
        Keep the plan in a GitHub repository, with every change saved in its history. GitHub asks which repositories
        MyHome may use.
      </p>
      <footer>
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="button is-primary"
          autoFocus
          onClick={() => void startSignIn(config, { purpose, keepAddress })}
        >
          Sign in with GitHub
        </button>
      </footer>
    </>
  ) : (
    <>
      {repositories.state === "loading" && <p className="add-building-hint">Finding repositories…</p>}
      {repositories.state === "failed" && (
        <p className="add-building-error" role="alert">
          {repositories.error}
        </p>
      )}
      {repositories.state === "loaded" &&
        (repositories.list.length ? (
          <ul className="github-repositories" aria-label="Repositories">
            {repositories.list.map((repository) => (
              <li key={repository.fullName}>
                <button
                  type="button"
                  className="button"
                  disabled={purpose !== "open" && repository.fullName === current}
                  aria-current={repository.fullName === current ? "true" : undefined}
                  onClick={() => onChoose(repository)}
                >
                  <span>{repository.fullName}</span>
                  <span className="github-repository-note">
                    {repository.fullName === current ? "open now" : repository.private ? "private" : "public"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="github-text">MyHome hasn't been given any repositories yet.</p>
        ))}
      <p className="add-building-hint">
        {purpose === "open"
          ? "Choose the repository your plan is in. "
          : "Choose a repository without a plan. You can make an empty one on GitHub. "}
        <a href={installUrl(config)} target="_blank" rel="noreferrer">
          Choose which repositories MyHome may use
        </a>
      </p>
      <footer>
        <button
          type="button"
          className="button github-sign-out"
          onClick={() => {
            signOut();
            setSignedIn(false);
          }}
        >
          Sign out
        </button>
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
      </footer>
    </>
  );

  return (
    <dialog
      ref={dialogRef}
      className="add-building-dialog github-dialog"
      aria-labelledby="github-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="github-dialog-body">
        <h2 id="github-dialog-title">{titles[purpose]}</h2>
        {body}
      </div>
    </dialog>
  );
};
