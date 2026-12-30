import { useState } from "react";
import { Check, Compass, Pencil, Upload } from "lucide-react";
import { ActionMenu, Button, PageHead } from "../ui.jsx";

/* A new library: what to do, in order, each going to its place. Gone with the
   first chat, or with "Skip". { hasModel, hasPeople, alone (nothing else is on
   the page), onModel, onWrite, onImport, onBrowse, onChat, onSkip } */
export function FirstSteps({ hasModel, hasPeople, alone, onModel, onWrite, onImport, onBrowse, onChat, onSkip }) {
  const [adding, setAdding] = useState(null);
  const steps = [
    { title: "Connect a model", text: "Your own key, a local server, or your subscriptions.", done: hasModel, go: onModel, does: "Connect" },
    { title: "Add a character", text: "Pick one on Chub, write your own, or import a card.", done: hasPeople, go: (e) => setAdding(e.currentTarget), does: "Add" },
    { title: "Start a chat", text: "Pick who you talk to and say something.", done: false, go: onChat, does: "Start" },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <div className="nv-page-wrap nv-first" data-alone={alone ? "1" : undefined}>
      {alone && <PageHead mark title="Welcome to Nova" />}
      <section className="nv-first-frame" aria-label="First steps">
        <ol>
          {steps.map((s, i) => (
            <li key={s.title} data-next={i === next ? "1" : undefined} data-done={s.done ? "1" : undefined}>
              <span className="nv-first-n" aria-hidden="true">{s.done ? <Check size={15} /> : i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block nv-first-title">{s.title}{s.done && <span className="sr-only">, done</span>}</span>
                <span className="block nv-sub">{s.text}</span>
              </span>
              {!s.done && <Button variant={i === next ? "primary" : "secondary"} onClick={s.go} aria-label={s.title}>{s.does}</Button>}
            </li>
          ))}
        </ol>
      </section>
      <Button variant="ghost" onClick={onSkip}>{alone ? "Skip and look around" : "Hide these steps"}</Button>
      {adding && <ActionMenu title="Add a character" anchor={adding} onClose={() => setAdding(null)} actions={[{ icon: Compass, label: "Browse Chub", sub: "Characters made by others", lead: true, run: onBrowse }, { icon: Pencil, label: "Write one", run: onWrite }, { icon: Upload, label: "Import a card", run: onImport }]} />}
    </div>
  );
}
