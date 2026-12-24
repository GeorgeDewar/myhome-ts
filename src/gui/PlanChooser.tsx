import { AppWindow, EllipsisVertical, File, FolderGit2, House, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BrowserPlan } from "../storage/devicePlans";
import { canSaveToFiles } from "../storage/file/fileHandles";
import { planAddress, planName, type RecentPlan } from "../storage/recentPlans";
import { samplePlans, type SamplePlan } from "../storage/samplePlans";
import { openedText } from "./openedText";
import "./AddBuildingDialog.css";
import "./PlanChooser.css";

export type PlanChooserProps = {
  plans: RecentPlan[];
  /** The address of the plan that's open, if any. */
  current?: string;
  onNew: () => void;
  /** Chooses a plan file to open. Called from the click, as browsers require. */
  onFile: () => void;
  /** Left out when GitHub isn't set up. */
  onGitHub?: () => void;
  onOpen: (plan: RecentPlan) => void;
  /** Opens a new copy of a sample plan, kept in this browser. */
  onSample: (sample: SamplePlan) => void;
  onRename: (plan: RecentPlan & BrowserPlan) => void;
  /** Deletes a plan kept in this browser, or takes another off the list. */
  onRemove: (plan: RecentPlan) => void;
};

const places = {
  browser: { icon: AppWindow, label: "In this browser", remove: "Delete…" },
  file: { icon: File, label: "File on this computer", remove: "Remove from this list" },
  GitHub: { icon: FolderGit2, label: "GitHub", remove: "Remove from this list" },
};

/** Starts a new plan, or opens one: from a file or GitHub, any opened on this device before, or a sample. */
export const PlanChooser = ({
  plans,
  current,
  onNew,
  onFile,
  onGitHub,
  onOpen,
  onSample,
  onRename,
  onRemove,
}: PlanChooserProps) => {
  const [now] = useState(() => Date.now());
  // The plan whose further choices are shown
  const [expanded, setExpanded] = useState<string>();
  return (
    <div className="plan-chooser">
      <button type="button" className="plan-chooser-action is-primary" onClick={onNew}>
        <Plus size={18} aria-hidden="true" />
        New plan…
      </button>
      <button type="button" className="plan-chooser-action" onClick={onFile}>
        <File size={18} aria-hidden="true" />
        <span>
          From a file…
          {!canSaveToFiles() && <small>Opens a copy in this browser; the file itself isn't changed</small>}
        </span>
      </button>
      {onGitHub && (
        <button type="button" className="plan-chooser-action" onClick={onGitHub}>
          <FolderGit2 size={18} aria-hidden="true" />
          From GitHub…
        </button>
      )}
      {plans.length > 0 && (
        <section aria-labelledby="plan-chooser-recent">
          <h2 id="plan-chooser-recent">Recent plans</h2>
          <ul>
            {plans.map((plan) => {
              const address = planAddress(plan);
              const name = planName(plan);
              const open = address === current;
              const { icon: Icon, label, remove } = places[plan.place];
              return (
                <li key={address}>
                  <div className="plan-chooser-row">
                    <button
                      type="button"
                      className="plan-chooser-plan"
                      aria-current={open ? "true" : undefined}
                      title={plan.place === "GitHub" ? plan.repository.fullName : undefined}
                      onClick={() => onOpen(plan)}
                    >
                      <Icon size={18} aria-hidden="true" />
                      <span>
                        <b>{name}</b>
                        <small>
                          {label} · {open ? "open now" : openedText(plan.opened, now)}
                        </small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="plan-chooser-more"
                      aria-label={`More for ${name}`}
                      aria-expanded={expanded === address}
                      onClick={() => setExpanded(expanded === address ? undefined : address)}
                    >
                      <EllipsisVertical size={18} aria-hidden="true" />
                    </button>
                  </div>
                  {expanded === address && (
                    <div className="plan-chooser-choices">
                      {plan.place === "browser" && (
                        <button type="button" onClick={() => onRename(plan)}>
                          Rename…
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={open}
                        title={open ? "Open another plan first" : undefined}
                        onClick={() => onRemove(plan)}
                      >
                        {remove}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section aria-labelledby="plan-chooser-samples">
        <h2 id="plan-chooser-samples">Sample plans</h2>
        <ul>
          {samplePlans.map((sample) => (
            <li key={sample.id}>
              <button type="button" className="plan-chooser-plan" onClick={() => onSample(sample)}>
                <House size={18} aria-hidden="true" />
                <span>
                  <b>{sample.name}</b>
                  <small>{sample.description}. Opens a copy in this browser.</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};

/** The plan chooser as a dialog, for when a plan is open. */
export const OpenPlanDialog = ({ onClose, ...props }: PlanChooserProps & { onClose: () => void }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={dialogRef}
      className="add-building-dialog plan-dialog"
      aria-labelledby="open-plan-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="plan-dialog-body">
        <h2 id="open-plan-title">Open a plan</h2>
        <PlanChooser {...props} />
        <footer>
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
        </footer>
      </div>
    </dialog>
  );
};
