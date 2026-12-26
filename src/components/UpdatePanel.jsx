import { version } from "../../package.json";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import CHANGELOG from "../../CHANGELOG.md?raw";
import { Block, Button, Row, ToggleRow } from "./ui.jsx";
import { Fold } from "./SettingRows.jsx";
import { timeAgo } from "../lib/util.js";
import { RELEASES_PAGE, checkForUpdate, isNewer, lastCheck, shortVersion } from "../lib/updates.js";

const ago = (at) => { const t = timeAgo(at); return t === "now" ? "just now" : /\d$/.test(t) ? `on ${t}` : `${t} ago`; };

/* Check for updates (lib/updates.js). Off by default: nothing is asked of
   GitHub until it is turned on or Check now is pressed. */
export function UpdatePanel({ data, update }) {
  const on = data.settings.updateCheck === true;
  const [result, setResult] = useState(() => lastCheck());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const check = async () => {
    setBusy(true); setError("");
    try { setResult(await checkForUpdate(version)); }
    catch (e) { setError(`Could not check: ${e?.message || "GitHub could not be reached."}`); }
    finally { setBusy(false); }
  };
  const newer = result && isNewer(result.latest, version);

  return (
    <>
      <Row
        label="Updates"
        sub={<span role="status">
          {error || (result
            ? newer
              ? <>Nova {result.latest} is out. <a href={result.url || RELEASES_PAGE} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Get it</a></>
              : `Nova ${shortVersion(version)} is the newest. Checked ${ago(result.at)}.`
            : `This is Nova ${shortVersion(version)}.`)}
        </span>}
        trailing={<Button size="sm" icon={RefreshCw} onClick={check} disabled={busy}>{busy ? "Checking…" : "Check now"}</Button>}
      />
      <ToggleRow
        on={on}
        onClick={() => update({ settings: { ...data.settings, updateCheck: !on } })}
        title="Check for updates"
        sub="Asks GitHub at each start. Nothing about you is sent."
      />
    </>
  );
}

/* CHANGELOG.md as [{ version, date, lines }], newest first: each release is
   a "## [x.y.z] — date" heading over "### group" and "- item" lines. */
export function parseChangelog(text) {
  return String(text).split(/^## /m).slice(1).map((block) => {
    const [head, ...rest] = block.split("\n");
    const m = head.match(/\[?([^\]\s]+)\]?\s*(?:—|-)?\s*(.*)/);
    return { version: m?.[1] || head.trim(), date: m?.[2]?.trim() || "", lines: rest.map((l) => l.trim()).filter(Boolean) };
  });
}

/* **bold** and `code` inside a line */
const inline = (t) => t.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
  part.startsWith("**") ? <b key={i}>{part.slice(2, -2)}</b>
  : part.startsWith("`") ? <code key={i} className="text-[0.92em]">{part.slice(1, -1)}</code>
  : part);

const Notes = ({ release }) => (
  <div className="nv-help">
    <ul>
      {release.lines.map((l, i) => l.startsWith("#")
        ? <li key={i} className="nv-help-head">{l.replace(/^#+\s*/, "")}</li>
        : <li key={i}>{inline(l.replace(/^[-*]\s*/, ""))}</li>)}
    </ul>
  </div>
);

const RELEASES = parseChangelog(CHANGELOG);
const FIRST = 6;

/* Every release's notes, the newest first. */
export function ChangelogList() {
  const [all, setAll] = useState(false);
  return (
    <Block title="What is new">
      {(all ? RELEASES : RELEASES.slice(0, FIRST)).map((r) => (
        <Fold key={r.version} label={`Nova ${shortVersion(r.version)}`} value={r.date}><Notes release={r} /></Fold>
      ))}
      {!all && RELEASES.length > FIRST && <Row label="Older versions" onClick={() => setAll(true)} />}
    </Block>
  );
}
