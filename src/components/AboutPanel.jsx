import { useState } from "react";
import { version } from "../../package.json";
import { openCommand } from "../lib/command.js";
import { isIOS } from "../lib/platform.js";
import { shortVersion } from "../lib/updates.js";
import { SUPPORT_URL } from "../skins/skins.js";
import { DiagnosticsRow } from "./Diagnostics.jsx";
import { Fold } from "./SettingRows.jsx";
import { Shortcuts } from "./shell/Shortcuts.jsx";
import { Block, NovaMark, Row } from "./ui.jsx";
import { ChangelogList, UpdatePanel } from "./UpdatePanel.jsx";

/* Ko-fi's mark: a white mug with a red heart */
function KofiCup({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <path d="M3 6h13v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z" fill="#fff" />
      <path d="M16 8h1.5a3 3 0 0 1 0 6H16" stroke="#fff" strokeWidth="2" fill="none" />
      <path d="M9.5 15l-2.7-2.6a1.65 1.65 0 0 1 2.7-1.9 1.65 1.65 0 0 1 2.7 1.9z" fill="#ff5e5b" />
    </svg>
  );
}

/* the first steps, for someone who skipped them: [heading, lines] */
const START = [
  ["Connect a model", ["Add a key or sign in through Nova Bridge in Connection, then pick the chat model."]],
  ["Get a character", ["Write one, import a card file or Chub, or let Fill with AI write it, all in Library."]],
  ["Start a chat", [
    "Open a character. Swipe a reply for another version, double-tap to edit.",
    "People, in the + menu by the message box, adds side characters or ones from your library.",
    "Your persona's phone follows the story. Open it from the chat.",
  ]],
  ["Stories and universes", [
    "A story is one document the model keeps writing from where you stop.",
    "A universe is a world with its own characters and places. Both are in Library.",
  ]],
];

/* Nova Bridge, start to finish: [heading, lines] */
const BRIDGE = [
  ["What it is", [
    "Runs on your computer and lets Nova use subscriptions you already pay for, with no API key.",
    "The computer and the Bridge must be running.",
  ]],
  ["Start it", [
    "Desktop app: Settings → Connection → Start Bridge.",
    "Otherwise run bridgeStart.cmd (Windows) or bridgeStart.sh.",
  ]],
  ["Other devices", [
    "Same Wi-Fi: tap Request access, approve it in the Bridge window if the codes match.",
    "Away from home: Tailscale on both, signed in to the same account.",
  ]],
  ["Services", [
    "Settings → Connection lists each one with Connect.",
    "Claude, Antigravity, Hoplite, OpenCode and Kilo need their own tool installed and signed in on the computer.",
    "ChatGPT: turn on device code sign-in in its security settings first.",
    "Gemini: paste your gemini.google.com cookies (chat only).",
  ]],
  ["Use it", [
    "Pick Subscriptions and a model in Settings → Connection.",
  ]],
];

/* typed in the message box: [command, what it does] */
const COMMANDS = [
  ["/help", "List the commands"],
  ["/roll 1d20+5", "Roll dice"],
  ["/sendas <name> <text>", "Send as someone else"],
  ["/impersonate [hint]", "Write your next turn"],
  ["/continue", "Carry the scene on"],
  ["/note <text>", "Set the author's note"],
  ["/setvar <name> <value>", "Keep a chat variable"],
  ["/think off|on|low|medium|high", "How much the model thinks"],
  ["/branch <name>", "Save a checkpoint"],
  ["/imagine <prompt>", "Draw a picture"],
  ["/visualize [prompt]", "Draw the scene"],
  ["/clear", "Empty the chat"],
];

/* keys and mouse, as the app handles them: [keys, what it does] */
const SHORTCUTS = [
  ["Enter", "Send (Shift+Enter: new line)"],
  ["/", "Slash commands"],
  ["Double-click", "Edit a message"],
  ["Right-click", "Message menu"],
  ["Esc", "Close the top pop-up"],
  ["Ctrl or Cmd+Enter", "Story: keep writing"],
  ["Tab", "Story: take the suggestion"],
  ["Ctrl or Cmd+B / I", "Story: bold / italic"],
  ["← →", "Phone: previous or next story"],
];

/* a key or command beside what it does */
const Pairs = ({ rows }) => (
  <dl className="nv-pairs">
    {rows.map(([k, t]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{t}</dd></div>)}
  </dl>
);

const Lines = ({ parts }) => (
  <div className="nv-help">
    {parts.map(([h, lines]) => (
      <div key={h}>
        <p className="nv-set-strong">{h}</p>
        <ul>{lines.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
    ))}
  </div>
);

/* Settings → About */
export function AboutPanel({ data, update }) {
  const [keys, setKeys] = useState(false);
  return (
    <>
      <Block>
        <div className="nv-set-pad nv-about-top">
          <NovaMark size={36} />
          <p className="nv-set-strong">Nova {shortVersion(version)}</p>
          {/* inline: the light theme remaps white text */}
          <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="nv-kofi" style={{ color: "#fff" }}>
            <KofiCup />
            Support Nova on Ko-fi
          </a>
        </div>
        {!isIOS() && <UpdatePanel data={data} update={update} />}
      </Block>
      <Block title="Help">
        <Fold label="Getting started"><Lines parts={START} /></Fold>
        <Fold label="Nova Bridge help"><Lines parts={BRIDGE} /></Fold>
        <Fold label="Slash commands"><Pairs rows={COMMANDS} /></Fold>
        <Fold label="Mouse and typing"><Pairs rows={SHORTCUTS} /></Fold>
        <Row label="Keyboard shortcuts" onClick={() => setKeys(true)} />
        <Row label="Search everything" sub="Chats, characters, settings and actions" onClick={() => openCommand()} />
        <DiagnosticsRow />
      </Block>
      <ChangelogList />
      {keys && <Shortcuts onClose={() => setKeys(false)} />}
    </>
  );
}
