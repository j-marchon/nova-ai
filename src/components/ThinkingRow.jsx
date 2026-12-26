import { Row, Segmented, ToggleRow } from "./ui.jsx";
import { thinkingControl, thinkingFor } from "../lib/api.js";
import { useLocalServers } from "./LocalServer.jsx";

const LABELS = { off: "Off", auto: "Auto", low: "Low", medium: "Medium", high: "High" };

/* A switch, levels or neither, as the active model takes it (api.js thinkingControl) */
export function ThinkingRow({ settings, onChange }) {
  "use no memo"; // reads the local server's details, which change without the props
  useLocalServers();
  const control = thinkingControl(settings);
  const value = thinkingFor(settings, control);
  if (control.levels.length) {
    const ids = [...(control.off ? ["off"] : []), "auto", ...control.levels];
    return (
      <div className="nv-think-row">
        <span className="nv-row-label">Model thinking</span>
        <Segmented
          options={ids.map((id) => ({ id, label: LABELS[id] }))}
          value={value === true ? "auto" : value || "off"}
          onChange={(id) => onChange(id === "auto" ? true : id === "off" ? false : id)}
        />
      </div>
    );
  }
  if (control.fixed) return <Row label="Model thinking" sub={control.fixed} value={control.off ? "Off" : "On"} />;
  return <ToggleRow on={!!value} onClick={() => onChange(!value)} title="Model thinking" />;
}
