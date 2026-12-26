import { MotionList } from "./motion/MotionList.jsx";
import { useState } from "react";
import { BookOpen, Plus, RefreshCw, X } from "lucide-react";
import { CastPicSheet } from "./CastPicSheet.jsx";
import { Avatar, Button, Modal, Pic, Segmented, TextArea, TextInput, ToggleRow, selStyle } from "./ui.jsx";

/* ============================================================
   Nova Scope: the cast strip and the sheet
   (the logic is in lib/scope.js)
   ============================================================ */

const MODE_INFO = {
  off: "Off: the chat works exactly as it always has.",
  manual: "Manual: people found in the story are offered above the message box; tap one to bring them in.",
  auto: "Auto: people who keep coming up join the scene on their own.",
};

const avatarOf = (member, characters) =>
  (member.characterId ? characters.find((c) => c.id === member.characterId)?.avatar : null) || member.avatar || null;

/* Who is in the story, just above the message box. Tapping someone has
   them lead the next reply, once (tap again to take it back); nobody picked
   leaves it to the model. `leads` are the chat's own people. A universe
   has no strip: its play area sits there (StoryText.jsx PlayDock). */
export function ScopeStrip({ scope, active = true, leads = [], lead, characters, suggestions, describing, scanning, onAdd, onLead }) {
  const cast = active ? scope.cast : [];
  if (!leads.length && !scanning && !cast.length && !suggestions.length) return null;
  const chip = "nv-chip inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs whitespace-nowrap shrink-0";
  /* a picture sits close to the chip's edge; without one the name is
     centred, padded the same on both sides */
  const pad = (src) => (src ? "pl-1" : "");
  const leadChip = (who, { src, title, extra, dim } = {}) => {
    const on = lead?.id === who.id;
    return (
      <button
        key={who.id}
        onClick={() => onLead(who)}
        aria-pressed={on}
        className={`${chip} ${who.narrator ? "" : pad(src)} ${on ? "" : `nv-glass ${dim ? "text-zinc-300" : "text-zinc-200"}`} ${describing === who.name ? "nv-breathe" : ""}`}
        style={on ? { ...selStyle(true), color: "var(--acc)" } : undefined}
        data-tip={on ? `${who.name} leads the next reply` : title || `Have ${who.name} lead the next reply`}
      >
        {who.narrator ? <BookOpen size={12} /> : <Pic src={src} name={who.name} size="w-5 h-5" />}
        {who.name}
        {extra}
      </button>
    );
  };
  return (
    <MotionList horizontal className="nv-fade-x flex items-center gap-1.5 overflow-x-auto pb-2 -mx-1 px-1" style={{ scrollbarWidth: "none" }} data-noswipe data-wheel-x>
      {leads.map((l) => leadChip(l, { src: l.avatar }))}
      {cast.map((m) => leadChip(
        { id: m.id, name: m.name, ...(m.characterId ? { characterId: m.characterId } : {}) },
        {
          src: avatarOf(m, characters),
          dim: true,
          title: m.characterId ? undefined : m.description || "Description on its way",
          extra: !m.description && !m.characterId ? <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "var(--acc)" }} /> : null,
        }
      ))}
      {scanning && (
        <span className={`${chip} border-[var(--nv-line)] text-zinc-400 nv-breathe`}>
          Reading for the cast…
        </span>
      )}
      {suggestions.map((n) => (
        <button
          key={n}
          onClick={() => onAdd(n)}
          className={`${chip} pl-2 border-dashed border-zinc-600 text-zinc-400 hover:text-zinc-100`}
         
          aria-label={`Add ${n}`}
        >
          <Plus size={12} /> {n}
        </button>
      ))}
    </MotionList>
  );
}

/* The sheet: its switch, who to add, the cast, and how it finds people. */
/* What the leads are called in the sheet, and what gets read for the cast. */
const KIND = {
  card: { lead: "The card's character", reading: "Reading the card for the people in it…", read: "the card is read for its cast" },
  universe: { lead: "From the universe", reading: "Reading the world for the people in it…", read: "the world is read for its cast" },
};

/* `bare`: the content alone, for the Cast tab of a universe's menu (UniverseMenu.jsx) */
export function ScopeSheet({ bare = false, settings, onAutoPics, scope, kind = "card", leads = [], characters, suggestions, describing, sceneOn, scanning, newChats, onNewChats, onClose, onChange, onAdd, onAddCharacter, onEdit, onRemove, onRedescribe }) {
  const [name, setName] = useState("");
  const on = scope.mode !== "off";
  const k = KIND[kind] || KIND.card;
  /* a member linked to one of your cards that still exists */
  const [picFor, setPicFor] = useState(null);
  const picMember = scope.cast.find((m) => m.id === picFor);
  const linkedCard = (m) => (m.characterId ? characters.find((c) => c.id === m.characterId) : null);
  const library = characters.filter((c) => !leads.some((l) => l.id === c.id) && !scope.cast.some((m) => m.characterId === c.id));
  const add = () => { if (name.trim()) { onAdd(name); setName(""); } };

  const body = (
      <div className="space-y-6">
        <div className="space-y-2">
          <Segmented
            value={scope.mode}
            onChange={(mode) => onChange({ mode })}
            options={[{ id: "off", label: "Off" }, { id: "manual", label: "Manual" }, { id: "auto", label: "Auto" }]}
          />
          <p className="nv-sub">{MODE_INFO[scope.mode]}</p>
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <TextInput
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
              placeholder="Add someone by name"
            />
            <Button variant="icon" icon={Plus} onClick={add} disabled={!name.trim()} aria-label="Add to the scene" />
          </div>
          {suggestions.length > 0 && (
            <div className="space-y-2">
              <p className="nv-label">Found in the story</p>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((n) => <Button key={n} size="sm" icon={Plus} onClick={() => onAdd(n)}>{n}</Button>)}
              </div>
            </div>
          )}
          {library.length > 0 && (
            <div className="space-y-2">
              <p className="nv-label">Your characters</p>
              <div className="nv-scope-pics nv-fade-x flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" style={{ scrollbarWidth: "none" }} data-noswipe>
                {library.map((c) => (
                  <button key={c.id} onClick={() => onAddCharacter(c)} className="flex flex-col items-center gap-1.5 w-16 shrink-0" aria-label={`Bring in ${c.name}`}>
                    <Avatar src={c.avatar} name={c.name} size="w-12 h-12" />
                    <span className="text-xs text-zinc-300 truncate w-full text-center">{c.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div>
          <p className="nv-label mb-1">In this story</p>
          {scanning && <p className="nv-sub nv-breathe">{k.reading}</p>}
          {leads.map((l) => (
            <div key={l.id || l.name} className="nv-cast-row">
              <div className="flex items-center gap-3">
                <Pic src={l.avatar} name={l.name} size="w-10 h-10" />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-medium truncate">{l.name}</p>
                  <p className="nv-meta">{k.lead}</p>
                </div>
              </div>
            </div>
          ))}
          {scope.cast.map((m) => (
            <div key={m.id} className="nv-cast-row space-y-2">
              <div className="flex items-center gap-3">
                {linkedCard(m) ? <Pic src={avatarOf(m, characters)} name={m.name} size="w-10 h-10" /> : (
                  <button type="button" onClick={() => setPicFor(m.id)} aria-label={`Picture for ${m.name}`} className="relative shrink-0">
                    <Pic src={m.avatar} name={m.name} size="w-10 h-10" />
                    {!m.avatar && <Plus size={16} className="absolute -bottom-1 -right-1 rounded-full bg-[var(--nv-s3)] text-[var(--nv-ink)] p-0.5" aria-hidden />}
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-medium truncate">{m.name}</p>
                  <p className="nv-meta">{linkedCard(m) ? "From your characters" : m.fromCard ? "From the card" : m.auto ? "Joined from the story" : "Added by you"}</p>
                </div>
                {!linkedCard(m) && (
                  <Button variant="icon" onClick={() => onRedescribe(m)} disabled={!!describing} aria-label={`Describe ${m.name} again`}>
                    <RefreshCw className={`nv-btn-icon ${describing === m.name ? "nv-spin" : ""}`} />
                  </Button>
                )}
                <Button variant="icon" icon={X} onClick={() => onRemove(m)} aria-label={`Remove ${m.name}`} />
              </div>
              {linkedCard(m) ? (
                <p className="nv-meta">Full card: {linkedCard(m).name}'s whole card goes with every reply.</p>
              ) : describing === m.name && !m.description ? (
                <p className="nv-meta nv-breathe">Writing a description from the chat…</p>
              ) : (
                <TextArea
                  rows={3}
                  value={m.description || ""}
                  onChange={(e) => onEdit(m.id, { description: e.target.value })}
                  placeholder="Who they are. Written from the chat after the next reply, or type it here."
                />
              )}
            </div>
          ))}
          {!on && scope.cast.length > 0 && <p className="nv-meta pt-2">The cast is kept while Scope is off.</p>}
        </div>

        {on && (
          <div>
            <p className="nv-label">How people are found</p>
            <div className="nv-row nv-row--ui">
              <span className="nv-row-text"><span className="nv-row-label">Mentions before someone counts</span></span>
              <div className="w-32 shrink-0">
                <Segmented value={String(scope.threshold)} onChange={(n) => onChange({ threshold: Number(n) })} options={[2, 3, 5].map((n) => ({ id: String(n), label: String(n) }))} />
              </div>
            </div>
            <ToggleRow on={!!settings?.autoCastPics} onClick={() => onAutoPics(!settings?.autoCastPics)} title="Draw pictures for new people"
              sub={settings?.imageGen?.provider ? "Small, one try each, with your image model." : "Needs an image model first, in Picture this."} />
            <ToggleRow on={newChats === scope.mode} onClick={() => onNewChats(newChats === scope.mode ? "off" : scope.mode)} title="Start new chats like this"
              sub={`New chats open with Scope ${scope.mode === "auto" ? "on Auto" : "on Manual"}, and ${k.read}.`} />
            {!sceneOn && <p className="nv-meta pt-1">Scene tracking is off in Settings, so Scope keeps it running for this chat, every two replies.</p>}
          </div>
        )}
        {picMember && <CastPicSheet member={picMember} settings={settings} onSave={(avatar) => onEdit(picMember.id, { avatar })} onClose={() => setPicFor(null)} />}
      </div>
  );
  return bare ? body : <Modal title="Nova Scope" onClose={onClose} wide>{body}</Modal>;
}
