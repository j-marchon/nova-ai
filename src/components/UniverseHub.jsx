import { Globe, Minus, Plus, Smartphone, Sparkles } from "lucide-react";
import { Button, Modal } from "./ui.jsx";
import { PlayPart } from "../pages/chat/StoryText.jsx";

/* ---------- a universe's actions and news, in one place ----------

   Opened from the button beside + in a universe chat (and the strip's
   state chip). Top to bottom: what waits for the persona's move on the
   newest reply (the same cards as in the message, played the same way),
   what they have (play.js playState), and what happened lately: gains,
   losses and moments from the story, the world tracker's Happening line
   and its log. A move closes the sheet so the reply can be watched;
   buying keeps it open. */
export function UniverseHub({ title, userName, open, state, news = [], happening = "", log = [], phone = "", busy = false, actions, onWorld, onPhone, onClose }) {
  const act = {
    ...actions,
    playPick: (...a) => { onClose(); actions?.playPick?.(...a); },
    playQte: (...a) => { onClose(); actions?.playQte?.(...a); },
  };
  const rows = state ? [
    ...(state.currency ? [{ k: "currency", name: state.currency.name, n: state.currency.n }] : []),
    ...(state.others || []).map((o) => ({ k: `o:${o.name}`, name: o.name, n: o.n })),
    ...state.stats.map((s) => ({ k: `s:${s.name}`, name: s.name, n: s.n })),
  ] : [];
  const lately = happening || log.length || news.length;
  return (
    <Modal title={title || "World"} onClose={onClose}>
      <div className="space-y-5" data-testid="universe-hub">
        <section className="space-y-2" aria-label="Your move">
          <p className="nv-label px-1">Your move</p>
          {open?.parts.length ? (
            <div className="space-y-2 [&_.nv-play]:max-w-none">
              {open.parts.map((p) => <PlayPart key={p.key} m={open.m} part={p} actions={act} live={!busy} streaming={busy} />)}
            </div>
          ) : (
            <p className="px-1 text-sm text-[var(--nv-faint)]">Nothing waiting. Say what {userName} does, or let the story go on.</p>
          )}
        </section>

        {state && (
          <section className="nv-block rounded-[var(--nv-r-block)] p-4 space-y-3" aria-label={`${userName} has`} data-testid="game-sheet">
            {rows.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {rows.map((r) => (
                  <div key={r.k} className="nv-hair rounded-2xl px-3 py-2 min-w-0">
                    <p className="text-[11px] text-[var(--nv-muted)] truncate">{r.name}</p>
                    <p className="text-lg font-semibold tabular-nums text-[var(--nv-ink)]">{r.n}</p>
                  </div>
                ))}
              </div>
            )}
            <div>
              <p className="nv-label mb-2">Items</p>
              {state.items.length ? (
                <ul className="flex flex-wrap gap-2">
                  {state.items.map((i) => (
                    <li key={i.name} className="nv-hair px-3 h-8 inline-flex items-center rounded-full text-sm text-[var(--nv-ink)]">
                      {i.name}{i.n > 1 ? ` ×${i.n}` : ""}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-[var(--nv-faint)]">Nothing yet.</p>}
            </div>
          </section>
        )}

        <section className="space-y-2" aria-label="Lately">
          <p className="nv-label px-1">Lately</p>
          {lately ? (
            <ul className="space-y-1.5" data-testid="hub-news">
              {happening && (
                <li className="flex gap-2.5 items-start px-3 py-2.5 rounded-2xl border border-[var(--nv-line)]">
                  <Globe size={14} aria-hidden className="mt-0.5 shrink-0" style={{ color: "var(--acc)" }} />
                  <span className="text-sm text-[var(--nv-ink)] leading-snug">{happening}</span>
                </li>
              )}
              {news.map((n) => (
                <li key={n.id} className="flex gap-2.5 items-start px-3 py-2 text-sm leading-snug" data-kind={n.kind}>
                  {n.kind === "popup" ? <Sparkles size={14} aria-hidden className="mt-0.5 shrink-0 text-[var(--nv-muted)]" />
                    : n.kind === "gain" ? <Plus size={14} aria-hidden className="mt-0.5 shrink-0 text-[var(--nv-ink)]" />
                    : <Minus size={14} aria-hidden className="mt-0.5 shrink-0 text-[var(--nv-muted)]" />}
                  <span className="min-w-0 text-[var(--nv-ink)]">
                    {n.kind === "popup" && n.title ? <span className="font-medium">{n.title}: </span> : null}
                    <span className={n.kind === "lose" ? "text-[var(--nv-muted)]" : ""}>{n.text}</span>
                  </span>
                </li>
              ))}
              {log.map((e) => (
                <li key={e.id} className="flex gap-2.5 items-start px-3 py-2 text-sm leading-snug text-[var(--nv-muted)]">
                  <span aria-hidden className="mt-2 w-1 h-1 rounded-full shrink-0 bg-current" />
                  <span className="min-w-0">{e.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-1 text-sm text-[var(--nv-faint)]">Quiet so far.</p>
          )}
        </section>

        <div className="flex gap-2">
          <Button icon={Globe} onClick={onWorld} className="flex-1">Where everyone is</Button>
          {onPhone && (
            <Button icon={Smartphone} onClick={onPhone} className="flex-1 min-w-0" title={phone || "Phone"}>
              <span className="truncate">{phone || "Phone"}</span>
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
