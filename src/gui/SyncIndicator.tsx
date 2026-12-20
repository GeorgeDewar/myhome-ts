import {
  AppWindow,
  CloudAlert,
  CloudCheck,
  CloudDownload,
  CloudOff,
  CloudUpload,
  FileCheck,
  FileUp,
  FileWarning,
  KeyRound,
  MonitorCheck,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PlaceName } from "../storage/place";
import type { SyncState, SyncStatus } from "../storage/PlanSync";
import { openedText } from "./openedText";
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

const fileIcons: Partial<Record<SyncState, LucideIcon>> = {
  synced: FileCheck,
  saving: FileUp,
  fetching: FileCheck,
  offline: FileWarning,
  stopped: FileWarning,
  error: FileWarning,
};

const destination = (place: PlaceName) => (place === "this browser" ? "in this browser" : `to ${place}`);

const labels = (place: PlaceName): Record<SyncState, string> => ({
  synced: `Saved ${destination(place)}`,
  saving: `Saving ${destination(place)}`,
  fetching: `Checking ${place} for changes`,
  offline: `Saved ${place === "the file" ? "in this browser" : "on this device"}; ${place} can't be reached`,
  signedOut:
    place === "the file"
      ? "Saved in this browser; allow access to the file to save there"
      : `Saved on this device; sign in to ${place} to sync`,
  stopped: "Syncing stopped",
  error: "Not saved",
  elsewhere: "Open in another tab; not saved here",
  outdated: "Saved by a newer version; not saved here",
});

/** States that need the user, for which the panel opens by itself. */
const needsAttention = (state: SyncState) =>
  state === "signedOut" || state === "stopped" || state === "error" || state === "elsewhere" || state === "outdated";

/**
 * For the end of the top bar: an icon showing whether the plan is saved where it is kept, such as GitHub, which opens a panel saying
 * what that means, with the choices when syncing has stopped, signing in is needed again, or another tab
 * is syncing the plan. The panel opens by itself when syncing stops, a change can't be saved, signing in is
 * needed, or another tab takes the plan over.
 */
export const SyncIndicator = ({
  sync,
  onDownload,
  onUseRemoteVersion,
  onTakeOver,
  onSignIn,
  onKeepElsewhere,
  copied,
  iconSize = 22,
}: {
  sync: SyncStatus;
  iconSize?: number;
  onDownload: () => void;
  onUseRemoteVersion?: () => void;
  onTakeOver?: () => void;
  onSignIn?: () => void;
  onKeepElsewhere?: () => void;
  /** When a copy of the plan was last downloaded, shown for a plan kept only in this browser. */
  copied?: number;
}) => {
  const [open, setOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(0);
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

  const inBrowser = sync.place === "this browser";
  const inFile = sync.place === "the file";
  const Icon =
    inBrowser && (sync.state === "synced" || sync.state === "saving")
      ? MonitorCheck
      : (inFile && fileIcons[sync.state]) || icons[sync.state];
  const place = sync.place;
  const label = labels(place)[sync.state];
  const name = sync.plan.split("/").at(-1) ?? sync.plan;
  return (
    <div className="sync-indicator" ref={rootRef}>
      <button
        type="button"
        className="menubar-trigger menubar-icon sync-indicator-button"
        data-state={sync.state}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={() => {
          setOpenedAt(Date.now());
          setOpen((current) => !current);
        }}
      >
        <Icon size={iconSize} aria-hidden="true" />
      </button>
      {open && (
        <section className="sync-panel" role="dialog" aria-label="Where the plan is saved">
          <strong title={sync.plan}>{name}</strong>
          {sync.state === "synced" && (
            <>
              <p>Saved {destination(place)}.</p>
              <p className="sync-panel-note">
                {inBrowser
                  ? "Only on this device, so it will be gone if you clear your browser's data."
                  : inFile
                    ? "Changes are saved as you make them. If something else changes the file, that appears here too."
                    : "Changes are saved as you make them, and changes from your other devices appear here."}
              </p>
              {inBrowser && copied && (
                <p className="sync-panel-note">Last copy downloaded {openedText(copied, openedAt)}.</p>
              )}
              {inBrowser && (
                <div className="sync-panel-actions">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onDownload();
                    }}
                  >
                    Download a copy…
                  </button>
                </div>
              )}
              {inBrowser && onKeepElsewhere && (
                <div className="sync-panel-actions">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onKeepElsewhere();
                    }}
                  >
                    Keep somewhere else…
                  </button>
                </div>
              )}
            </>
          )}
          {sync.state === "saving" && <p>Saving {destination(place)}…</p>}
          {sync.state === "fetching" && (
            <p>
              Checking {place} for changes{inFile ? "" : " from your other devices"}…
            </p>
          )}
          {sync.state === "offline" && (
            <>
              <p>
                {inFile
                  ? "Saved in this browser, but not to the file, which can't be saved to just now. You can keep the plan somewhere else from the File menu."
                  : `Saved on this device. ${place} can't be reached, so changes will be sent when it can.`}
              </p>
              {sync.message && <p className="sync-panel-note">{sync.message}</p>}
            </>
          )}
          {sync.state === "signedOut" && (
            <>
              <p>
                {inFile
                  ? "Saved in this browser. Allow access to the file to save your changes there too."
                  : `Saved on this device. Sign in to ${place} again to send changes and get those from other devices.`}
              </p>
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
                    {inFile ? "Allow access" : `Sign in to ${place}`}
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
              {onUseRemoteVersion && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onUseRemoteVersion();
                  }}
                >
                  Use {place}'s version
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
