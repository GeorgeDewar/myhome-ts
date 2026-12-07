import {
  AppWindow,
  CloudAlert,
  CloudCheck,
  CloudDownload,
  CloudOff,
  CloudUpload,
  KeyRound,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { SyncState, SyncStatus } from "../storage/github/GitHubSync";
import "./SyncIndicator.css";

const icons: Record<SyncState, LucideIcon> = {
  synced: CloudCheck,
  saving: CloudUpload,
  fetching: CloudDownload,
  offline: CloudOff,
  signedOut: KeyRound,
  stopped: CloudAlert,
  error: CloudAlert,
  elsewhere: AppWindow,
  outdated: CloudAlert,
};

const labels: Record<SyncState, string> = {
  synced: "Saved to GitHub",
  saving: "Saving to GitHub",
  fetching: "Checking GitHub for changes",
  offline: "Saved on this device; GitHub can't be reached",
  signedOut: "Saved on this device; sign in to GitHub to sync",
  stopped: "Syncing stopped",
  error: "Not saved",
  elsewhere: "Open in another tab; not saved here",
  outdated: "Saved by a newer version; not saved here",
};

/** States that need the user, for which the panel opens by itself. */
const needsAttention = (state: SyncState) =>
  state === "signedOut" || state === "stopped" || state === "error" || state === "elsewhere" || state === "outdated";

/**
 * For the end of the top bar: an icon showing whether the plan is saved to GitHub, which opens a panel saying
 * what that means, with the choices when syncing has stopped, GitHub needs signing in to again, or another tab
 * is syncing the plan. The panel opens by itself when syncing stops, a change can't be saved, signing in is
 * needed, or another tab takes the plan over.
 */
export const SyncIndicator = ({
  sync,
  onDownload,
  onUseGitHubVersion,
  onTakeOver,
  onSignIn,
  iconSize = 22,
}: {
  sync: SyncStatus;
  iconSize?: number;
  onDownload: () => void;
  onUseGitHubVersion?: () => void;
  onTakeOver?: () => void;
  onSignIn?: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Opened once each time the state comes to need attention
  const [attention, setAttention] = useState(false);
  if (needsAttention(sync.state) !== attention) {
    setAttention(needsAttention(sync.state));
    if (needsAttention(sync.state)) setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const Icon = icons[sync.state];
  const name = sync.repository.split("/").at(-1) ?? sync.repository;
  return (
    <div className="sync-indicator" ref={rootRef}>
      <button
        type="button"
        className="menubar-trigger menubar-icon sync-indicator-button"
        data-state={sync.state}
        aria-label={labels[sync.state]}
        title={labels[sync.state]}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon size={iconSize} aria-hidden="true" />
      </button>
      {open && (
        <section className="sync-panel" role="dialog" aria-label="Syncing with GitHub">
          <strong title={sync.repository}>{name}</strong>
          {sync.state === "synced" && (
            <>
              <p>Saved to GitHub.</p>
              <p className="sync-panel-note">
                Changes are saved as you make them, and changes from your other devices appear here.
              </p>
            </>
          )}
          {sync.state === "saving" && <p>Saving to GitHub…</p>}
          {sync.state === "fetching" && <p>Checking GitHub for changes from your other devices…</p>}
          {sync.state === "offline" && (
            <>
              <p>Saved on this device. GitHub can't be reached, so changes will be sent when it can.</p>
              {sync.message && <p className="sync-panel-note">{sync.message}</p>}
            </>
          )}
          {sync.state === "signedOut" && (
            <>
              <p>Saved on this device. Sign in to GitHub again to send changes and get those from other devices.</p>
              {sync.message && <p className="sync-panel-note">{sync.message}</p>}
              {onSignIn && (
                <div className="sync-panel-actions">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSignIn();
                    }}
                  >
                    Sign in to GitHub
                  </button>
                </div>
              )}
            </>
          )}
          {(sync.state === "stopped" ||
            sync.state === "error" ||
            sync.state === "elsewhere" ||
            sync.state === "outdated") && <p>{sync.message}</p>}
          {sync.state === "outdated" && (
            <div className="sync-panel-actions">
              <button type="button" onClick={() => window.location.reload()}>
                Reload
              </button>
            </div>
          )}
          {sync.state === "elsewhere" && onTakeOver && (
            <div className="sync-panel-actions">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onTakeOver();
                }}
              >
                Use it here
              </button>
            </div>
          )}
          {sync.state === "stopped" && (
            <div className="sync-panel-actions">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onDownload();
                }}
              >
                Download this device's version
              </button>
              {onUseGitHubVersion && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onUseGitHubVersion();
                  }}
                >
                  Use GitHub's version
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
