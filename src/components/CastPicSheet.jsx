import { useState } from "react";
import { ImageIcon, ImagePlus } from "lucide-react";
import { Avatar, Button, Modal, TextArea, useEdited } from "./ui.jsx";
import { useAvatarFile } from "./clip.jsx";
import { asDataUrl } from "./phone/media.js";
import { DEFAULT_NEGATIVE_PROMPT, generateImage, resolveDimensions, resolveImageBackend } from "../lib/imageGen.js";
import { startActivity } from "../lib/activity.js";

/* The picture for one side character of a Nova Scope cast: choose one from
   the device or draw one from a short description. Hands back a data URL
   (or "" to remove). */
export function CastPicSheet({ member, settings, onSave, onClose }) {
  const pick = useAvatarFile((v) => { onSave(v); onClose(); }, member.name);
  const [prompt, setPrompt] = useState(() => `Portrait of ${member.name}.${member.description ? ` ${member.description.trim().slice(0, 300)}` : ""}`);
  const edited = useEdited(prompt);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(null);
  const [err, setErr] = useState(null);
  const cfg = settings?.imageGen || {};
  const backend = resolveImageBackend(settings);

  const draw = async () => {
    if (!prompt.trim() || busy) return;
    setBusy(true); setErr(null);
    const job = startActivity({ kind: "image", label: "Avatar", model: cfg.model || "", quiet: true });
    try {
      const dims = resolveDimensions("portrait");
      const url = await generateImage({
        activity: job, prompt: prompt.trim(), negativePrompt: cfg.negativePrompt ?? DEFAULT_NEGATIVE_PROMPT,
        ...backend, width: dims.width, height: dims.height,
      });
      setMade(await asDataUrl(url));
      job.done();
    } catch (e) {
      job.fail(e);
      setErr(e?.message || "The picture could not be made.");
    } finally { setBusy(false); }
  };

  return (
    <Modal title={`Picture for ${member.name}`} popup dirty={edited || !!made} onClose={onClose}
      footer={made ? (
        <div className="flex gap-2">
          <Button className="flex-1" onClick={draw} disabled={busy}>Try again</Button>
          <Button variant="primary" className="flex-1" onClick={() => { onSave(made); onClose(); }}>Use this</Button>
        </div>
      ) : member.avatar ? (
        <Button variant="danger" className="w-full" onClick={() => { onSave(""); onClose(); }}>Remove picture</Button>
      ) : undefined}>
      <div className="space-y-4">
        <div className="flex justify-center"><Avatar src={made || member.avatar} name={member.name} size="w-24 h-24" /></div>
        <Button className="w-full" icon={ImageIcon} onClick={pick.open}>Choose picture</Button>
        {pick.input}
        {pick.err && <p role="alert" className="nv-form-error">{pick.err}</p>}
        <div className="space-y-2">
          <p className="nv-label">Draw one</p>
          <TextArea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
          {backend
            ? <Button className="w-full" icon={ImagePlus} onClick={draw} disabled={busy || !prompt.trim()}>{busy ? "Drawing…" : "Generate"}</Button>
            : <p className="nv-meta">Set up an image provider in Settings to draw one.</p>}
          {err && <p role="alert" className="nv-form-error">{err}</p>}
        </div>
      </div>
      {pick.editor}
    </Modal>
  );
}
