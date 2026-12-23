import { useState } from "react";
import { ImageIcon, MessageSquare, PenLine, Volume2 } from "lucide-react";
import { ModelPicker } from "./models.jsx";
import { Button, Modal, PickRow } from "./ui.jsx";
import { useLocalServers } from "./LocalServer.jsx";
import { activeModel, shownModel, writerModelOf, writerModelPatch } from "../lib/api.js";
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

/* One line: icon, what it is for, its name, and the button to change it. */
function Row({ icon: Icon, label, onOpen, children }) {
  return (
    <div className="flex items-center gap-2.5 min-h-10">
      <Icon size={16} strokeWidth={1.6} className="shrink-0 text-zinc-400" aria-label={label} />
      <span className="text-[11px] text-zinc-500 w-16 shrink-0">{label}</span>
      <div className="min-w-0 flex-1 text-sm text-zinc-100 truncate">{children}</div>
      {onOpen && <Button size="sm" variant="ghost" onClick={onOpen} aria-label={`Change ${label}`}>Change</Button>}
    </div>
  );
}

/* where pictures or voice come from: one list, like the model pickers */
function SourcePicker({ title, choices, value, onPick, onClose }) {
  return (
    <Modal title={title} onClose={onClose} popup>
      <div className="space-y-2">
        {choices.map((c) => <PickRow key={c.id} compact on={c.id === value} onPick={() => onPick(c.id)} title={<span className="min-w-0 truncate">{c.label}</span>} />)}
      </div>
    </Modal>
  );
}

export function ModelRoles({ settings, onChange }) {
  "use no memo"; // reads the local server cache while drawing (useLocalServers)
  const [open, setOpen] = useState(null);
  /* a local server's model name arrives after the first draw */
  useLocalServers();
  const providers = settings.providers || [];
  const chatProvider = activeProvider(settings);
  const chat = shownModel(settings);

  /* the saved provider a picture or voice source points at, if any */
  const image = { ...DEFAULT_IMAGE_GEN, ...(settings.imageGen || {}) };
  const imageChoice = imageChoices(settings).find((c) => c.id === image.provider);
  const imageSaved = image.provider.startsWith("saved:") ? providers.find((p) => p.id === image.provider.slice(6)) : null;
  const voice = { ...DEFAULT_VOICE_SETTINGS, ...(settings.voice || {}) };
  const voiceChoices = speechChoices(providers);
  const voiceSource = voice.source || "system";
  const voiceSaved = voiceSource.startsWith("saved:") ? providers.find((p) => p.id === voiceSource.slice(6)) : null;

  const writer = writerModelOf(settings);
  const writerOwn = writer && writer !== activeModel(settings);
  const close = () => setOpen(null);

  return (
    <div className="space-y-1 p-4 sm:p-5 nv-block">
      <h3 className="nv-label pb-1">Models used</h3>
      <Row icon={MessageSquare} label="Chat" onOpen={() => setOpen("chat")}>{chat || "Not chosen"}</Row>
      <Row icon={PenLine} label="Writer" onOpen={() => setOpen("writer")}>
        {writerOwn ? <>{writer} <button className="text-[11px] text-zinc-500 underline underline-offset-2 ml-1" onClick={() => onChange(writerModelPatch(settings, ""))}>reset</button></> : "Same as chat"}
      </Row>
      <Row icon={ImageIcon} label="Pictures" onOpen={() => setOpen("image-source")}>
        {imageChoice ? imageChoice.label + (imageSaved && image.model ? ` · ${image.model}` : "") : "Removed provider"}
      </Row>
      <Row icon={Volume2} label="Voice" onOpen={() => setOpen("speech-source")}>
        {voiceChoices.some((c) => c.id === voiceSource) ? voiceChoices.find((c) => c.id === voiceSource).label + (voiceSaved && voice.model ? ` · ${voice.model}` : "") : "Removed provider"}
      </Row>

      {open === "image-source" && (
        <SourcePicker title="Pictures from" choices={imageChoices(settings)} value={image.provider} onClose={close}
          onPick={(id) => { onChange({ imageGen: { ...image, provider: id, model: "" } }); id.startsWith("saved:") ? setOpen("image") : close(); }} />
      )}
      {open === "speech-source" && (
        <SourcePicker title="Voice from" choices={voiceChoices} value={voiceSource} onClose={close}
          onPick={(id) => { onChange({ voice: { ...voice, source: id, voice: "", model: "" } }); id.startsWith("saved:") ? setOpen("speech") : close(); }} />
      )}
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
