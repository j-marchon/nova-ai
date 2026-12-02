import { useState } from "react";
import { ChevronRight, ImageIcon, MessageSquare, PenLine, Volume2 } from "lucide-react";
import { ModelPicker } from "./models.jsx";
import { inputCls } from "./ui.jsx";
import { activeModel, writerModelOf, writerModelPatch } from "../lib/api.js";
import { activeProvider } from "../lib/providers.js";
import { imageChoices } from "../lib/imageGen.js";
import { speechChoices } from "../lib/tts.js";
import { DEFAULT_IMAGE_GEN, DEFAULT_VOICE_SETTINGS } from "../lib/data.js";

/* ============================================================
   Models used

   Every model the app picks, in one place: the chat, the one that writes
   cards, the one that makes pictures and the one that reads aloud. Each opens
   the same picker, with the same search, favourites and availability. What
   is not set follows the chat, or the device.
   ============================================================ */

function Row({ icon: Icon, label, value, hint, onOpen, children }) {
  return (
    <div className="nv-hair rounded-xl">
      <button onClick={onOpen} disabled={!onOpen} className="w-full flex items-center gap-3 px-3.5 py-3 min-h-[56px] text-left rounded-xl hover:bg-[var(--nv-control)] disabled:hover:bg-transparent">
        <Icon size={17} strokeWidth={1.6} className="shrink-0 text-zinc-400" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] nv-label">{label}</p>
          <p className="text-sm text-zinc-100 truncate">{value}</p>
          {hint && <p className="text-[11px] text-zinc-500 mt-0.5 truncate">{hint}</p>}
        </div>
        {onOpen && <ChevronRight size={15} className="text-zinc-600 shrink-0" />}
      </button>
      {children && <div className="px-3.5 pb-3">{children}</div>}
    </div>
  );
}

export function ModelRoles({ settings, onChange }) {
  const [open, setOpen] = useState(null);
  const providers = settings.providers || [];
  const chatProvider = activeProvider(settings);
  const chat = activeModel(settings);

  /* the saved provider a picture or voice source points at, if any */
  const image = { ...DEFAULT_IMAGE_GEN, ...(settings.imageGen || {}) };
  const imageChoice = imageChoices(settings).find((c) => c.id === image.provider);
  const imageSaved = image.provider.startsWith("saved:") ? providers.find((p) => p.id === image.provider.slice(6)) : null;
  const voice = { ...DEFAULT_VOICE_SETTINGS, ...(settings.voice || {}) };
  const voiceChoices = speechChoices(providers);
  const voiceSource = voice.source || "system";
  const voiceSaved = voiceSource.startsWith("saved:") ? providers.find((p) => p.id === voiceSource.slice(6)) : null;

  const writer = writerModelOf(settings);
  const writerOwn = writer && writer !== chat;
  const close = () => setOpen(null);

  return (
    <div className="space-y-3 p-4 sm:p-5 nv-block">
      <h3 className="nv-label">Models used</h3>
      <div className="space-y-2">
        <Row icon={MessageSquare} label="Chat" value={chat || "Not chosen"} hint={chatProvider?.name} onOpen={() => setOpen("chat")} />

        <Row icon={PenLine} label="Card writer" value={writerOwn ? writer : "Same as chat"} onOpen={() => setOpen("writer")}>
          {writerOwn && (
            <button className="text-[11px] text-zinc-400 underline underline-offset-2" onClick={() => onChange(writerModelPatch(settings, ""))}>Follow the chat model</button>
          )}
        </Row>

        <Row
          icon={ImageIcon}
          label="Pictures"
          value={imageSaved ? image.model || "Provider's default" : imageChoice?.label || "Removed provider"}
          hint={imageSaved ? imageChoice?.label : imageChoice?.sub}
          onOpen={imageSaved ? () => setOpen("image") : undefined}
        >
          <select
            aria-label="Pictures from"
            value={imageChoice ? image.provider : ""}
            onChange={(e) => onChange({ imageGen: { ...image, provider: e.target.value, model: "" } })}
            className={inputCls + " cursor-pointer"}
          >
            {!imageChoice && <option value="">Removed provider</option>}
            {imageChoices(settings).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Row>

        <Row
          icon={Volume2}
          label="Voice"
          value={voiceSaved ? voice.model || "Not chosen" : voiceChoices.find((c) => c.id === voiceSource)?.label || "This device"}
          hint={voiceSaved ? voiceChoices.find((c) => c.id === voiceSource)?.label : undefined}
          onOpen={voiceSaved ? () => setOpen("speech") : undefined}
        >
          <select
            aria-label="Voice from"
            value={voiceChoices.some((c) => c.id === voiceSource) ? voiceSource : ""}
            onChange={(e) => onChange({ voice: { ...voice, source: e.target.value, voice: "", model: "" } })}
            className={inputCls + " cursor-pointer"}
          >
            {!voiceChoices.some((c) => c.id === voiceSource) && <option value="">Removed provider</option>}
            {voiceChoices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Row>
      </div>

      {open === "chat" && <ModelPicker settings={settings} onChange={onChange} onClose={close} />}
      {open === "writer" && (
        <ModelPicker settings={settings} onChange={onChange} onClose={close} current={writer} onPick={(id) => onChange(writerModelPatch(settings, id))} title="Choose the card writer" />
      )}
      {open === "image" && imageSaved && (
        <ModelPicker
          settings={settings}
          onChange={onChange}
          onClose={close}
          kind="image"
          providerId={imageSaved.id}
          current={image.model}
          onPick={(id) => onChange({ imageGen: { ...image, model: id } })}
        />
      )}
      {open === "speech" && voiceSaved && (
        <ModelPicker
          settings={settings}
          onChange={onChange}
          onClose={close}
          kind="speech"
          providerId={voiceSaved.id}
          current={voice.model}
          onPick={(id) => onChange({ voice: { ...voice, model: id } })}
        />
      )}
    </div>
  );
}
