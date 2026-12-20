import { AppWindow, FolderGit2, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PlanRef } from "../storage/recentPlans";
import "./AddBuildingDialog.css";
import "./PlanChooser.css";

type Place = PlanRef["place"];

const PLACE_KEY = "myhome.place";

/** Where the last new plan was kept, to suggest again. */
const lastPlace = (): Place => {
  try {
    return localStorage.getItem(PLACE_KEY) === "GitHub" ? "GitHub" : "browser";
  } catch {
    return "browser";
  }
};

const rememberPlace = (place: Place) => {
  try {
    localStorage.setItem(PLACE_KEY, place);
  } catch {
    // Just not suggested next time
  }
};

// Safari, and every browser on an iPhone or iPad, deletes what pages store once they go a week without a visit
const deletesAfterWeek = () =>
  /iPhone|iPad/.test(navigator.userAgent) ||
  (/Safari\//.test(navigator.userAgent) && !/Chrom|Android/.test(navigator.userAgent));

const PlaceChoice = ({
  icon: Icon,
  name,
  checked,
  disabled,
  onChoose,
  children,
}: {
  icon: LucideIcon;
  name: string;
  checked: boolean;
  disabled?: boolean;
  onChoose: () => void;
  children: string;
}) => (
  <label className="plan-place">
    <input type="radio" name="plan-place" checked={checked} disabled={disabled} onChange={onChoose} />
    <Icon size={18} aria-hidden="true" />
    <span>{name}</span>
    <p>{children}</p>
  </label>
);

/** Chooses where a new plan, or the one that's open, is to be kept, explaining each place. */
export const PlanPlaceDialog = ({
  keeping,
  gitHub,
  onBrowser,
  onGitHub,
  onClose,
}: {
  /** The plan that's open, to keep somewhere else; left out for a new plan. */
  keeping?: { name: string; place: Place };
  /** Whether GitHub is set up. */
  gitHub: boolean;
  onBrowser: (name: string) => void;
  /** Goes on to choose a repository. */
  onGitHub: () => void;
  onClose: () => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(keeping?.name ?? "");
  const [place, setPlace] = useState<Place>(() => {
    if (!gitHub) return "browser";
    if (keeping) return keeping.place === "browser" ? "GitHub" : "browser";
    return lastPlace();
  });
  const [error, setError] = useState<string>();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const submit = () => {
    if (place === "browser" && !name.trim()) {
      setError("Give the plan a name.");
      return;
    }
    if (!keeping) rememberPlace(place);
    if (place === "GitHub") onGitHub();
    else onBrowser(name.trim());
  };

  const inBrowserNow = keeping?.place === "browser";
  return (
    <dialog
      ref={dialogRef}
      className="add-building-dialog plan-dialog"
      aria-labelledby="plan-place-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <h2 id="plan-place-title">{keeping ? "Keep somewhere else" : "New plan"}</h2>
        {place === "browser" && (
          <label>
            Name
            <input
              value={name}
              autoFocus
              aria-invalid={!!error}
              aria-describedby={error ? "plan-place-name-error" : undefined}
              onChange={(event) => {
                setName(event.target.value);
                setError(undefined);
              }}
            />
            {error && (
              <span className="add-building-error" id="plan-place-name-error" role="alert">
                {error}
              </span>
            )}
          </label>
        )}
        <fieldset className="plan-places">
          <legend>Where should this plan be kept?</legend>
          <PlaceChoice
            icon={AppWindow}
            name={inBrowserNow ? "In this browser (where it is now)" : "In this browser"}
            checked={place === "browser"}
            disabled={inBrowserNow}
            onChoose={() => setPlace("browser")}
          >
            {`The simplest. No account needed, and your plan isn't uploaded anywhere. You can only open it in this browser on this device. If you clear your browser's data, or lose this device, the plan will be gone.${
              deletesAfterWeek() ? " Your browser may also delete it if you go a week without opening MyHome." : ""
            }`}
          </PlaceChoice>
          {gitHub && (
            <PlaceChoice
              icon={FolderGit2}
              name="GitHub"
              checked={place === "GitHub"}
              onChoose={() => {
                setPlace("GitHub");
                setError(undefined);
              }}
            >
              For people who already use GitHub. Saved to a repository you choose, where you can see every change, and
              open it on your other devices.
            </PlaceChoice>
          )}
        </fieldset>
        <p className="add-building-hint">
          {keeping
            ? "The plan will be copied to the new place, and changes will be saved there from now on. The old copy stays where it is, but won't be updated."
            : "MyHome saves your changes as you make them, wherever you keep the plan. You can move it later."}
        </p>
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="add-building-primary">
            {place === "GitHub" ? "Choose a repository…" : keeping ? "Keep it here" : "Create"}
          </button>
        </footer>
      </form>
    </dialog>
  );
};
