import { Sun } from "lucide-react";
import * as Tabs from "@radix-ui/react-tabs";
import { useEffect, useState } from "react";
import { drawnLampTemperature } from "./colourTemperature";
import type { FrameStats } from "./frameStats";
import { ADAPT_SECONDS, LIGHTING_RANGES, type LightingSettings } from "./lightingSettings";
import "./LightingPanel.css";

const pad = (value: number) => String(value).padStart(2, "0");
const dateText = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const minutesOf = (date: Date) => date.getHours() * 60 + date.getMinutes();

const stopsText = (stops: number) => `${stops > 0 ? "+" : ""}${Number(stops.toFixed(1))}`;

// The colour temperature of a common warm white bulb, to show what drawing lights cooler does
const WARM_WHITE = 3000;

/** Chooses daylight lighting, the date and time, whether the room lights are on, and how light is exposed and shown. */
export const LightingPanel = ({
  settings,
  onChange,
  stats,
}: {
  settings: LightingSettings;
  onChange: (settings: LightingSettings) => void;
  stats: FrameStats;
}) => {
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState(stats.summary());
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => setSummary(stats.summary()), 500);
    return () => window.clearInterval(timer);
  }, [open, stats]);

  const withTime = (date: Date, minutes: number) => {
    const next = new Date(date);
    next.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    return next;
  };
  const daylight = settings.mode === "realistic";
  return (
    <div className="lighting-panel" onPointerDown={(event) => event.stopPropagation()}>
      <button
        type="button"
        className={`lighting-panel-toggle${daylight ? " is-on" : ""}`}
        aria-label="Lighting"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Sun size={18} />
      </button>
      {open && (
        <Tabs.Root className="lighting-panel-body" defaultValue="general">
          <Tabs.List className="lighting-panel-tabs" aria-label="Lighting settings">
            <Tabs.Trigger className="lighting-panel-tab" value="general">
              General
            </Tabs.Trigger>
            <Tabs.Trigger className="lighting-panel-tab" value="advanced">
              Advanced
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content className="lighting-panel-settings" value="general">
            <label className="lighting-panel-check">
              <input
                type="checkbox"
                checked={daylight}
                onChange={(event) => onChange({ ...settings, mode: event.target.checked ? "realistic" : "simple" })}
              />
              Realistic lighting
            </label>
            <label>
              Date
              <input
                type="date"
                value={dateText(settings.date)}
                disabled={!daylight}
                onChange={(event) => {
                  const [year, month, day] = event.target.value.split("-").map(Number);
                  if (!year || !month || !day) return;
                  const next = new Date(settings.date);
                  next.setFullYear(year, month - 1, day);
                  onChange({ ...settings, date: next });
                }}
              />
            </label>
            <label>
              Time {pad(settings.date.getHours())}:{pad(settings.date.getMinutes())}
              <input
                type="range"
                min={0}
                max={1435}
                step={5}
                value={minutesOf(settings.date)}
                disabled={!daylight}
                onChange={(event) =>
                  onChange({ ...settings, date: withTime(settings.date, Number(event.target.value)) })
                }
              />
            </label>
            <label className="lighting-panel-check">
              <input
                type="checkbox"
                checked={settings.lightsOn}
                disabled={!daylight}
                onChange={(event) => onChange({ ...settings, lightsOn: event.target.checked })}
              />
              Room lights on
            </label>
            <label className="lighting-panel-check">
              <input
                type="checkbox"
                checked={settings.autoExposure}
                disabled={!daylight}
                onChange={(event) => {
                  // By hand, it starts from what it is now, so that the view doesn't change
                  const { min, max } = LIGHTING_RANGES.manualStops;
                  const manualStops = Math.min(max, Math.max(min, Math.round(stats.exposure * 10) / 10));
                  onChange(
                    event.target.checked
                      ? { ...settings, autoExposure: true }
                      : { ...settings, autoExposure: false, manualStops },
                  );
                }}
              />
              Automatic exposure{daylight && settings.autoExposure && ` (now ${stopsText(summary.exposure)})`}
            </label>
            {settings.autoExposure ? (
              <label>
                Adjust by {stopsText(settings.exposureStops)}
                <input
                  type="range"
                  {...LIGHTING_RANGES.exposureStops}
                  value={settings.exposureStops}
                  disabled={!daylight}
                  onChange={(event) => onChange({ ...settings, exposureStops: Number(event.target.value) })}
                />
              </label>
            ) : (
              <label>
                Exposure {stopsText(settings.manualStops)}
                <input
                  type="range"
                  {...LIGHTING_RANGES.manualStops}
                  value={settings.manualStops}
                  disabled={!daylight}
                  onChange={(event) => onChange({ ...settings, manualStops: Number(event.target.value) })}
                />
              </label>
            )}
          </Tabs.Content>
          <Tabs.Content className="lighting-panel-settings" value="advanced">
            <label>
              Room lights cooler by {settings.lampCoolerMireds} mireds
              <input
                type="range"
                {...LIGHTING_RANGES.lampCoolerMireds}
                value={settings.lampCoolerMireds}
                disabled={!daylight}
                onChange={(event) => onChange({ ...settings, lampCoolerMireds: Number(event.target.value) })}
              />
              <span className="lighting-panel-note">
                {WARM_WHITE} K looks like{" "}
                {Math.round(drawnLampTemperature(WARM_WHITE, settings.lampCoolerMireds) / 10) * 10} K
              </span>
            </label>
            <label>
              Adapting speed: about {settings.adaptSeconds} s
              <input
                type="range"
                min={0}
                max={ADAPT_SECONDS.length - 1}
                step={1}
                value={ADAPT_SECONDS.indexOf(settings.adaptSeconds)}
                aria-valuetext={`${settings.adaptSeconds} seconds`}
                disabled={!daylight || !settings.autoExposure}
                onChange={(event) => onChange({ ...settings, adaptSeconds: ADAPT_SECONDS[Number(event.target.value)] })}
              />
            </label>
            <fieldset className="lighting-panel-parts" disabled={!daylight}>
              <legend>Show light</legend>
              {(
                [
                  ["sun", "Sun"],
                  ["sky", "Sky"],
                  ["bounce", "Bounce"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="lighting-panel-check">
                  <input
                    type="checkbox"
                    checked={settings[key]}
                    onChange={(event) => onChange({ ...settings, [key]: event.target.checked })}
                  />
                  {label}
                </label>
              ))}
              <label>
                Bounce strength {Math.round(settings.bounceStrength * 100)}%
                <input
                  type="range"
                  {...LIGHTING_RANGES.bounceStrength}
                  value={settings.bounceStrength}
                  disabled={!settings.bounce}
                  onChange={(event) => onChange({ ...settings, bounceStrength: Number(event.target.value) })}
                />
              </label>
            </fieldset>
            <p className="lighting-panel-stats">
              Frame {summary.frameMs.toFixed(1)} ms ({summary.frameMs > 0 ? Math.round(1000 / summary.frameMs) : 0} fps)
              · JavaScript {summary.renderMs.toFixed(1)} ms · {summary.draws} draws · {summary.pixelRatio.toFixed(1)}x
              sharpness
              {summary.skyDone > 0 &&
                (summary.skyDone < 1
                  ? ` · sky ${Math.round(summary.skyDone * 100)}% worked out`
                  : ` · sky worked out in ${(summary.skyMs / 1000).toFixed(1)} s`)}
              <br />
              {summary.gpu}
            </p>
          </Tabs.Content>
        </Tabs.Root>
      )}
    </div>
  );
};
