import { Sun } from "lucide-react";
import { useEffect, useState } from "react";
import type { FrameStats } from "./frameStats";
import type { IndoorBoost, LightingSettings, SkyMethod } from "./lighting";
import "./LightingPanel.css";

const pad = (value: number) => String(value).padStart(2, "0");
const dateText = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const minutesOf = (date: Date) => date.getHours() * 60 + date.getMinutes();

const stopsText = (stops: number) => `${stops > 0 ? "+" : ""}${Number(stops.toFixed(1))}`;

// The range of manual exposure, from a sunny garden to a room at night
const MANUAL_STOPS = { min: -7, max: 8, step: 0.1 };
// The choices of how many seconds exposure takes to adapt, from slow to fast
const ADAPT_SECONDS = [30, 20, 15, 12, 10, 8, 7, 6, 5, 4, 3, 2, 1];

/** Proof of concept: chooses daylight lighting, the date and time, and whether the room lights are on. */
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
  const daylight = settings.mode === "daylight";
  const [gpuName] = useState(() => {
    try {
      const context = document.createElement("canvas").getContext("webgl2");
      const info = context?.getExtension("WEBGL_debug_renderer_info");
      return info ? String(context?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    } catch {
      return "";
    }
  });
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
        <div className="lighting-panel-body">
          <label className="lighting-panel-check">
            <input
              type="checkbox"
              checked={daylight}
              onChange={(event) => onChange({ ...settings, mode: event.target.checked ? "daylight" : "simple" })}
            />
            Sun and shadows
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
              onChange={(event) => onChange({ ...settings, date: withTime(settings.date, Number(event.target.value)) })}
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
                const { min, max } = MANUAL_STOPS;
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
            <>
              <label>
                Adjust by {stopsText(settings.exposureStops)}
                <input
                  type="range"
                  min={-3}
                  max={3}
                  step={0.5}
                  value={settings.exposureStops}
                  disabled={!daylight}
                  onChange={(event) => onChange({ ...settings, exposureStops: Number(event.target.value) })}
                />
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
                  disabled={!daylight}
                  onChange={(event) =>
                    onChange({ ...settings, adaptSeconds: ADAPT_SECONDS[Number(event.target.value)] })
                  }
                />
              </label>
            </>
          ) : (
            <label>
              Exposure {stopsText(settings.manualStops)}
              <input
                type="range"
                {...MANUAL_STOPS}
                value={settings.manualStops}
                disabled={!daylight}
                onChange={(event) => onChange({ ...settings, manualStops: Number(event.target.value) })}
              />
            </label>
          )}
          <label>
            Brighten indoors
            <select
              value={settings.indoorBoost}
              disabled={!daylight}
              onChange={(event) => onChange({ ...settings, indoorBoost: event.target.value as IndoorBoost })}
            >
              <option value="off">Off</option>
              <option value="outside">Only when outside</option>
              <option value="always">Always</option>
            </select>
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
                min={0}
                max={1.5}
                step={0.05}
                value={settings.bounceStrength}
                disabled={!settings.bounce}
                onChange={(event) => onChange({ ...settings, bounceStrength: Number(event.target.value) })}
              />
            </label>
          </fieldset>
          <label>
            Sky light from
            <select
              value={settings.skyMethod}
              disabled={!daylight}
              onChange={(event) => onChange({ ...settings, skyMethod: event.target.value as SkyMethod })}
            >
              <option value="precomputed">Whole sky, worked out once</option>
              <option value="lights">7 lights with shadows</option>
            </select>
          </label>
          <label className="lighting-panel-check">
            <input
              type="checkbox"
              checked={settings.skyShadows}
              disabled={!daylight || settings.skyMethod !== "lights"}
              onChange={(event) => onChange({ ...settings, skyShadows: event.target.checked })}
            />
            Sky shadows (for comparing speed)
          </label>
          <p className="lighting-panel-stats">
            Frame {summary.frameMs.toFixed(1)} ms ({summary.frameMs > 0 ? Math.round(1000 / summary.frameMs) : 0} fps) ·
            JavaScript {summary.renderMs.toFixed(1)} ms · {summary.draws} draws
            {summary.skyDone > 0 &&
              (summary.skyDone < 1
                ? ` · sky ${Math.round(summary.skyDone * 100)}% worked out`
                : ` · sky worked out in ${(summary.skyMs / 1000).toFixed(1)} s`)}
            <br />
            {gpuName}
          </p>
        </div>
      )}
    </div>
  );
};
