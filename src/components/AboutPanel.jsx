import { Keyboard, Terminal, Zap } from "lucide-react";
import { GUIDE_STEPS, GuideList } from "./StartGuide.jsx";
import { SUPPORT_URL } from "../skins/skins.js";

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

/* Nova Bridge, start to finish: [heading, lines] */
const BRIDGE = [
  ["What it is", [
    "Runs on your computer and lets Nova use subscriptions you already pay for, with no API key.",
    "The computer and the Bridge must be running.",
  ]],
  ["Start it", [
    "Desktop app: Settings → Nova Bridge → Start Bridge.",
    "Otherwise run bridgeStart.cmd (Windows) or bridgeStart.sh.",
  ]],
  ["Other devices", [
    "Same Wi-Fi: tap Request access, approve it in the Bridge window if the codes match.",
    "Away from home: Tailscale on both, signed in to the same account.",
  ]],
  ["Services", [
    "Settings → Nova Bridge lists each one with Connect.",
    "Claude, Antigravity, Hoplite, OpenCode and Kilo need their own tool installed and signed in on the computer.",
    "ChatGPT: turn on device code sign-in in its security settings first.",
    "Gemini: paste your gemini.google.com cookies (chat only).",
  ]],
  ["Use it", [
    "Pick Nova Bridge and a model in Settings → Model.",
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
  <ul className="grid grid-cols-[max-content_1fr] items-baseline gap-x-3 gap-y-2 text-sm text-zinc-300 leading-snug">
    {rows.map(([k, t]) => (
      <li key={k} className="contents">
        <kbd className="px-1.5 py-0.5 rounded-md nv-hair text-[11px] text-zinc-100 font-sans">{k}</kbd>
        <span>{t}</span>
      </li>
    ))}
  </ul>
);

const Head = ({ icon: Icon, children }) => <h2 className="flex items-center gap-2 text-sm font-medium text-zinc-100"><Icon size={15} strokeWidth={1.6} aria-hidden />{children}</h2>;

/* Settings → Info: the guide, Nova Bridge and shortcuts, under the Ko-fi button. */
export function AboutPanel({ settings, onSettings, onGo }) {
  const done = (settings?.guideDone || []).filter((id) => GUIDE_STEPS.some((s) => s.id === id));
  return (
    <div className="space-y-3">
      <div className="nv-rise nv-block p-4 sm:p-5 flex flex-wrap items-center gap-4">
        <p className="min-w-0 flex-1 basis-40 text-lg text-zinc-100 font-medium">Nova</p>
        <a
          href={SUPPORT_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="nv-kofi inline-flex basis-full sm:basis-auto justify-center items-center gap-2 min-h-12 py-2 px-5 rounded-full text-[15px] font-semibold leading-tight text-center"
          /* inline: the light theme remaps text-white */
          style={{ color: "#fff" }}
        >
          <KofiCup />
          Support Nova on Ko-fi
        </a>
      </div>
      <div className="nv-about-flow space-y-2 sm:space-y-0">
        <section className="nv-rise nv-block p-4 sm:p-5 space-y-3 sm:mb-3" aria-label="Starting guide">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-medium text-zinc-100">Starting guide</h2>
            <span className="text-[11px] text-zinc-500">{done.length} of {GUIDE_STEPS.length} done</span>
          </div>
          <GuideList done={done} onDone={(guideDone) => onSettings({ guideDone })} onGo={onGo} />
        </section>
        <section className="nv-rise nv-block p-4 sm:p-5 space-y-4 sm:mb-3" style={{ "--i": 1 }} aria-label="Nova Bridge">
          <Head icon={Zap}>Nova Bridge</Head>
          {BRIDGE.map(([h, lines]) => (
            <div key={h} className="space-y-1.5">
              <p className="text-sm text-zinc-100">{h}</p>
              <ul className="space-y-1.5 text-sm text-zinc-300 leading-snug">
                {lines.map((t) => <li key={t} className="flex gap-2"><span aria-hidden className="text-zinc-500">·</span><span>{t}</span></li>)}
              </ul>
            </div>
          ))}
        </section>
        <section className="nv-rise nv-block p-4 sm:p-5 space-y-3 sm:mb-3" style={{ "--i": 2 }} aria-label="Slash commands">
          <Head icon={Terminal}>Slash commands</Head>
          <Pairs rows={COMMANDS} />
        </section>
        <section className="nv-rise nv-block p-4 sm:p-5 space-y-3 sm:mb-3" style={{ "--i": 3 }} aria-label="Shortcuts">
          <Head icon={Keyboard}>Shortcuts</Head>
          <Pairs rows={SHORTCUTS} />
        </section>
      </div>
    </div>
  );
}
