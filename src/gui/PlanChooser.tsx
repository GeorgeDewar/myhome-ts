import { AppWindow, EllipsisVertical, FolderGit2, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BrowserPlan } from "../storage/browserPlans";
import { planAddress, planName, type RecentPlan } from "../storage/recentPlans";
import { openedText } from "./openedText";
import "./AddBuildingDialog.css";
import "./PlanChooser.css";

export type PlanChooserProps = {
  plans: RecentPlan[];
  /** The address of the plan that's open, if any. */
  current?: string;
  onNew: () => void;
  /** Left out when GitHub isn't set up. */
  onGitHub?: () => void;
  onOpen: (plan: RecentPlan) => void;
  onRename: (plan: RecentPlan & BrowserPlan) => void;
  /** Deletes a plan kept in this browser, or takes another off the list. */
  onRemove: (plan: RecentPlan) => void;
};

/** Starts a new plan, or opens one: from GitHub, or any opened on this device before. */
export const PlanChooser = ({ plans, current, onNew, onGitHub, onOpen, onRename, onRemove }: PlanChooserProps) => {
  const [now] = useState(() => Date.now());
  // The plan whose further choices are shown
  const [expanded, setExpanded] = useState<string>();
  return (
    <div className="plan-chooser">
      <button type="button" className="plan-chooser-action is-primary" onClick={onNew}>
        <Plus size={18} aria-hidden="true" />
        New plan…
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
              const Icon = plan.place === "browser" ? AppWindow : FolderGit2;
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
                          {plan.place === "browser" ? "In this browser" : "GitHub"} ·{" "}
                          {open ? "open now" : openedText(plan.opened, now)}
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
                        {plan.place === "browser" ? "Delete…" : "Remove from this list"}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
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
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </footer>
      </div>
    </dialog>
  );
};
