import { useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { Button } from "./ui.jsx";

/* The starting guide: one short step per thing to do, in the order a new
   person needs them. Each step says what it is for in a line, takes you
   there, and ticks off (kept in settings.guideDone). `go` is { tab } for a
   Settings tab or { page } for a main page. */
export const GUIDE_STEPS = [
  { id: "model", title: "Connect a model", text: "Add a key or sign in through Nova Bridge, then pick the chat model.", go: { tab: "model" }, cta: "Open Model" },
  { id: "card", title: "Get a character", text: "Write one, import a card file or Chub, or let the Card Studio draft it.", go: { page: "create" }, cta: "Open Create" },
  { id: "chat", title: "Start a chat", text: "Open a character. Swipe a reply for another version, double-tap to edit.", go: { page: "history" }, cta: "Open Chats" },
  { id: "scope", title: "Add more people", text: "The Scope icon by the message box adds side characters or ones from your library.", go: null },
  { id: "story", title: "Write a story", text: "One document the model keeps writing from where you stop. Create → Stories.", go: { page: "create" }, cta: "Open Create" },
  { id: "universe", title: "Build a universe", text: "A world with its own characters and places. Create → Universes.", go: { page: "create" }, cta: "Open Create" },
  { id: "phone", title: "Use the phone", text: "Your persona's phone follows the story. Open it from the chat.", go: null },
  { id: "tune", title: "Tune replies and memory", text: "Pick a reply style, ban phrases, set what is sent word for word.", go: { tab: "replies" }, cta: "Open Replies" },
  { id: "yours", title: "Make it yours, keep it safe", text: "Skin, light or dark, text size, then backup or sync.", go: { tab: "look" }, cta: "Open Look" },
];

/* The guide as a list on the Info page: tick a step, open it for its line and a way there. */
export function GuideList({ done = [], onDone, onGo }) {
  const [open, setOpen] = useState(() => GUIDE_STEPS.find((s) => !done.includes(s.id))?.id || null);
  const flip = (id) => onDone(done.includes(id) ? done.filter((d) => d !== id) : [...done, id]);
  return (
    <ol className="space-y-1.5">
        {GUIDE_STEPS.map((s, i) => {
          const on = open === s.id, ok = done.includes(s.id);
          return (
            <li key={s.id} className="nv-hair rounded-xl">
              <div className="flex items-center gap-3 px-3 py-2.5 min-h-[48px]">
                <button type="button" role="checkbox" aria-checked={ok} aria-label={`${s.title} done`} onClick={() => flip(s.id)}
                  className="w-6 h-6 rounded-full nv-hair flex items-center justify-center shrink-0" style={ok ? { background: "var(--nv-ink)", color: "var(--nv-bg)" } : undefined}>
                  {ok ? <Check size={14} /> : <span className="text-[10px] text-zinc-500">{i + 1}</span>}
                </button>
                <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : s.id)} className="flex-1 min-w-0 flex items-center gap-2 text-left">
                  <span className={`text-sm flex-1 ${ok ? "text-zinc-500" : "text-zinc-100"}`}>{s.title}</span>
                  <ChevronRight size={15} className="text-zinc-500 shrink-0" style={{ transform: on ? "rotate(90deg)" : undefined, transition: "transform .2s" }} aria-hidden />
                </button>
              </div>
              {on && (
                <div className="px-3 pb-3 space-y-2.5">
                  <p className="text-[13px] text-zinc-400 leading-snug">{s.text}</p>
                  {s.go && <Button size="sm" onClick={() => onGo(s.go)}>{s.cta}</Button>}
                </div>
              )}
            </li>
          );
        })}
    </ol>
  );
}
