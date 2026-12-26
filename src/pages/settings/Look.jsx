import { useEffect, useRef, useState } from "react";
import { Check, Lock } from "lucide-react";
import { useSystemLight } from "../../components/scheme.js";
import { SelectRow, StopsRow } from "../../components/SettingRows.jsx";
import { Block, Button, ToggleRow } from "../../components/ui.jsx";
import { useInstalledSkins, useLoadedSkins } from "../../components/useSkin.js";
import { isIOS } from "../../lib/platform.js";
import { normalizeUiScale } from "../../lib/uiScale.js";
import { iconChoices, iconFor, iconPick, iconSrc } from "../../skins/icons.js";
import { MAX_ZIP_BYTES, SkinError } from "../../skins/pack.js";
import { LIT, LookTile, SkinTile, TILE_INK } from "../../skins/SkinTile.jsx";
import { STANDARD, SUPPORT_URL, canWear, isBuiltInSkin, isBundledSkin, loadSkin, sceneSetOf, skinList, skinOf, skinScheme, skinTileArt } from "../../skins/skins.js";
import { installPack, removePack } from "../../skins/store.js";

/* ---------- Skin ----------
   The skins that come with the app, then every paid
   skin. One not unlocked on this device shows locked; tapping it asks for
   its .zip, which is checked against the published file (skins/official.js)
   and kept on this device, so the download can go. No other file can be
   added. There are no paid skins yet (PAID_SKINS). */
const SKIN_FILES = ".zip,application/zip,application/x-zip-compressed,application/octet-stream";

function SkinPicker({ value, theme, onChange }) {
  const skins = skinList(useInstalledSkins());
  const rev = useLoadedSkins();
  const fileRef = useRef(null);
  const [unlocking, setUnlocking] = useState(null); // the locked skin whose file is being asked for
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null); // { ok, text }
  const [removing, setRemoving] = useState(null);

  async function add(file) {
    setBusy(true);
    setNote(null);
    try {
      if (file.size > MAX_ZIP_BYTES) throw new SkinError(`That file is larger than a skin can be (${MAX_ZIP_BYTES / 1048576} MB).`);
      const { meta, status } = await installPack(await file.arrayBuffer(), { expect: unlocking?.id || null });
      onChange(meta.id);
      setNote({ ok: true, text: status === "added" ? `${meta.name} unlocked. It is on now.` : `${meta.name} updated to ${meta.version}.` });
    } catch (e) {
      console.warn("Could not add the skin", e);
      setNote({ ok: false, text: e instanceof SkinError ? e.message : "Nova could not save the skin on this device." });
    } finally { setBusy(false); }
  }

  async function remove(skin) {
    setRemoving(null);
    if (value === skin.id) onChange("nova");
    try {
      await removePack(skin.id);
      setNote({ ok: true, text: `${skin.name} removed from this device.` });
    } catch { setNote({ ok: false, text: `Could not remove ${skin.name}.` }); }
  }

  const picked = skins.find((k) => k.id === value);
  return (
    <div className="nv-set-pad">
      <div className="nv-looks" role="radiogroup" aria-label="Skin">
        {skins.map((k) => {
          const on = value === k.id;
          return (
            <button
              key={k.id}
              type="button"
              role="radio"
              aria-checked={on}
              data-on={on ? "1" : undefined}
              aria-disabled={k.locked || undefined}
              onClick={() => {
                if (!k.locked) { onChange(k.id); return; }
                /* a supporter skin: ask for its file */
                setUnlocking(k); setNote({ ok: true, locked: k });
                fileRef.current?.click();
              }}
              className="nv-look"
            >
              {/* the skin's first background, or its colours when it has none */}
              {isBuiltInSkin(k.id) ? <LookTile theme={k.scheme || theme} lit={k.id === "nova"} className="nv-look-pic" /> : skinTileArt(k.id, rev)
                ? (
                  <span className="nv-look-pic relative overflow-hidden">
                    <SkinTile {...skinTileArt(k.id, rev)} on={on} className="w-full h-full object-cover" />
                    {TILE_INK[k.id] && <LookTile ink={TILE_INK[k.id]} className="absolute inset-0 w-full h-full" />}
                  </span>
                )
                : <span aria-hidden className="nv-look-pic" style={{ background: k.swatch || STANDARD.swatch, opacity: k.locked ? 0.45 : undefined }} />}
              <span className="nv-look-name">
                <span className="truncate">{k.name}</span>
                {on && <Check size={14} aria-hidden />}
                {k.locked && <Lock size={13} aria-label="Not added" />}
              </span>
            </button>
          );
        })}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept={SKIN_FILES}
        data-skin-file=""
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) add(f); }}
      />
      {busy && <p role="status" className="nv-set-note">Checking the file…</p>}
      {picked && !isBuiltInSkin(picked.id) && !isBundledSkin(picked.id) && !picked.locked && (removing === picked.id ? (
        <span className="nv-set-actions">
          <Button variant="danger" size="sm" onClick={() => remove(picked)}>Remove {picked.name}</Button>
          <Button variant="ghost" size="sm" onClick={() => setRemoving(null)}>Keep</Button>
        </span>
      ) : (
        <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setRemoving(picked.id)}>Remove {picked.name} from this device</Button>
      ))}
      {note?.locked ? (
        <p role="status" className="nv-set-note">
          Supporter skin. Pick its .zip, still zipped, to unlock it.
          {SUPPORT_URL && <> <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Get {note.locked.name}</a></>}
        </p>
      ) : note && <p role={note.ok ? "status" : "alert"} className="nv-set-note" style={note.ok ? undefined : { color: "var(--nv-danger)" }}>{note.text}</p>}
    </div>
  );
}

/* The skin's backgrounds, when it has layered scenes (skins/LayeredScene):
   a tile for each, its still plate as the picture. */
function ScenePicker({ skin, theme, value, onChange }) {
  useInstalledSkins();
  /* a pack's scenes are known once it has loaded: ask for it; the
     revision redraws this when it lands */
  const rev = useLoadedSkins();
  useEffect(() => { if (canWear(skin)) loadSkin(skin).catch(() => {}); }, [skin]);
  const set = sceneSetOf(skin, rev);
  if (!set) return null;
  const on = set.scenes.some((s) => s.id === value) ? value : set.scenes[0].id;
  return (
    <Block title="Background">
      <div className="nv-set-pad">
        <div className="nv-looks" role="radiogroup" aria-label="Background">
          {set.scenes.map((s) => {
            const picked = s.id === on;
            const plate = s.thumb || (s.desktop || s.phone).layers[0].src;
            return (
              <button key={s.id} type="button" role="radio" aria-checked={picked} data-on={picked ? "1" : undefined} onClick={() => onChange(s.id)} className="nv-look">
                {/* Key light is drawn by the app; Nova's night scenes show as their negative in light, as behind the screens */}
                {skin === "nova" && s.id === "light"
                  ? <span aria-hidden data-theme={theme} className="nv-look-pic" style={{ background: LIT }} />
                  : <img src={set.base + plate} alt="" loading="lazy" decoding="async" className="nv-look-pic" style={skin === "nova" && theme === "light" ? { filter: "invert(1)" } : undefined} />}
                <span className="nv-look-name"><span className="truncate">{s.name}</span>{picked && <Check size={14} aria-hidden />}</span>
              </button>
            );
          })}
        </div>
      </div>
    </Block>
  );
}

/* ---------- the app icon ----------
   Auto wears the skin's own icon; any other is kept whatever the skin
   (skins/icons.js). */
function IconPicker({ ap, onChange }) {
  const pick = iconPick(ap);
  const names = Object.fromEntries(skinList().map((k) => [k.id, k.name]));
  return (
    <Block title="App icon">
      <div className="nv-set-pad">
        <div className="nv-looks nv-looks--icons" role="radiogroup" aria-label="App icon">
          {["auto", ...iconChoices()].map((id) => (
            <button key={id} type="button" role="radio" aria-checked={pick === id} data-on={pick === id ? "1" : undefined} onClick={() => onChange({ icon: id })} className="nv-look">
              <img src={iconSrc(id === "auto" ? iconFor(skinOf(ap)) : id)} alt="" />
              <span className="nv-look-name"><span className="truncate">{id === "auto" ? "Auto" : names[id] || id}</span></span>
            </button>
          ))}
        </div>
        {window.Capacitor?.isNativePlatform?.() && <p className="nv-set-note">Changes the next time Nova starts.</p>}
      </div>
    </Block>
  );
}

const SIZES = [["Smallest", .7], ["Smaller", .8], ["Small", .9], ["Normal", 1], ["Large", 1.1], ["Larger", 1.2], ["Largest", 1.3]].map(([label, value]) => ({ label, value }));

/* how the app looks: { ap, onChange(patch) } */
export function AppearancePanel({ ap, onChange }) {
  useInstalledSkins();
  const skin = skinOf(ap);
  /* a skin drawn for one mode (Aero is light) holds Theme while it is worn */
  const fixed = skinScheme(skin);
  const sysLight = useSystemLight();
  const theme = ap.scheme === "light" || (ap.scheme === "auto" && sysLight) ? "light" : "dark";
  const name = skinList().find((k) => k.id === skin)?.name;
  return (
    <>
      <Block>
        <SelectRow label="Theme" sub={fixed && `${name} is a ${fixed} skin`} disabled={!!fixed} value={fixed || ap.scheme || "dark"} onChange={(scheme) => onChange({ scheme })}
          options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }, { value: "auto", label: "Like the device" }]} />
        <ToggleRow title="Colour from the character" sub="The picture lights Send, your bubble and the edges" on={ap.keyLight !== false} onClick={() => onChange({ keyLight: ap.keyLight === false })} />
      </Block>
      <Block title="Skin"><SkinPicker value={skin} theme={theme} onChange={(id) => onChange({ skin: id })} /></Block>
      <ScenePicker skin={skin} theme={theme} value={ap.scenes?.[skin]} onChange={(id) => onChange({ scenes: { ...(ap.scenes || {}), [skin]: id } })} />
      <Block title="Reading">
        <SelectRow label="Reading font" sub="For stories and replies" value={ap.reading === "book" ? "book" : ""} onChange={(reading) => onChange({ reading })}
          options={[{ value: "", label: "Archivo" }, { value: "book", label: "Book" }]} />
        <StopsRow settle label="Size" stops={SIZES} value={normalizeUiScale(ap.uiScale)} onChange={(uiScale) => onChange({ uiScale: normalizeUiScale(uiScale) })} />
        <SelectRow label="Motion" value={ap.motion || "full"} onChange={(motion) => onChange({ motion })}
          options={[{ value: "full", label: "Full" }, { value: "calm", label: "Calm" }, { value: "off", label: "Off" }]} />
        <ToggleRow title="Skin background in chats" sub="Off: a plain page behind the chat" on={ap.skinInChat === true} onClick={() => onChange({ skinInChat: ap.skinInChat !== true })} />
      </Block>
      {!isIOS() && <IconPicker ap={ap} onChange={onChange} />}
    </>
  );
}
