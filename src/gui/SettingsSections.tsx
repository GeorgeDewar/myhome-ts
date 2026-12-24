import { Fragment, type ReactNode } from "react";
import "./SettingsSections.css";

/** A page of an item's or a scope's settings. */
export type SettingsSection = {
  id: string;
  name: string;
  /** A heading above it in the list, where a different kind of section starts. */
  heading?: string;
  /** A line about its values, below its name. */
  summary?: string;
  /** How many of its settings are set here. */
  count?: number;
  /** Whether it has too much for one column, or groups to compare side by side. */
  columns?: boolean;
  content: ReactNode;
};

export const SetCount = ({ count }: { count?: number }) =>
  count ? <span className="set-count">{count} set</span> : null;

/** The list of sections down the side of a window, with a summary of each. */
export const SectionNav = ({
  label,
  sections,
  active,
  onSelect,
  children,
}: {
  label: string;
  sections: readonly SettingsSection[];
  active?: string;
  onSelect: (id: string) => void;
  /** Shown below the list. */
  children?: ReactNode;
}) => (
  <nav className="settings-nav" aria-label={label}>
    {sections.map((section) => (
      <Fragment key={section.id}>
        {section.heading && <div className="settings-nav-heading">{section.heading}</div>}
        <button
          type="button"
          className="settings-nav-item"
          data-section={section.id}
          aria-current={section.id === active ? "true" : undefined}
          onClick={() => onSelect(section.id)}
        >
          <span className="settings-nav-name">{section.name}</span>
          <SetCount count={section.count} />
          {section.summary && (
            <span className="settings-nav-summary" title={section.summary}>
              {section.summary}
            </span>
          )}
        </button>
      </Fragment>
    ))}
    {children && <div className="settings-nav-end">{children}</div>}
  </nav>
);

/** The section shown, with the setting in use described below it, which stays in view as the section scrolls. */
export const SectionPane = ({
  name,
  columns = true,
  setHost,
  children,
}: {
  name: string;
  /** Whether its groups go in two columns. */
  columns?: boolean;
  /** Told of the element for the description, from `useActiveSetting`. */
  setHost: (element: HTMLElement | null) => void;
  children: ReactNode;
}) => (
  <section className="settings-pane" aria-label={name}>
    {/* Starts at the top for each section */}
    <div key={name} className="settings-pane-content">
      <div className={`settings-columns${columns ? "" : " is-single"}`}>{children}</div>
    </div>
    <div ref={setHost} className="settings-description" />
  </section>
);

/** The sections one below another, each opening in place, for a phone. */
export const SectionAccordion = ({
  sections,
  open,
  onToggle,
  forceOpen = false,
}: {
  sections: readonly SettingsSection[];
  open: ReadonlySet<string>;
  onToggle: (id: string, open: boolean) => void;
  forceOpen?: boolean;
}) =>
  sections.map((section) => (
    <details
      key={section.id}
      className="settings-section"
      data-section={section.id}
      open={open.has(section.id) || forceOpen}
      onToggle={(event) => {
        if (!forceOpen) onToggle(section.id, event.currentTarget.open);
      }}
    >
      <summary>
        <span className="settings-nav-name">{section.name}</span>
        <SetCount count={section.count} />
        {section.summary && <span className="settings-nav-summary">{section.summary}</span>}
      </summary>
      <div className="settings-section-content">{section.content}</div>
    </details>
  ));
