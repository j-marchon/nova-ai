import { version } from "../../package.json";
import { docsRoot } from "../lib/platform.js";
import { useEffect, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { AccBtn, Block, Button, Row, ToggleRow } from "./ui.jsx";
import { usePersistence } from "./Diagnostics.jsx";
import { backupLine, lastBackup, lastDaily, markBackup } from "../lib/lastBackup.js";
import { keepDeviceDefaults } from "../lib/data.js";
import { backupName, backupParts, backupSummary, readBackup } from "../lib/backup.js";
import { saveFile } from "../lib/cards.js";
import { keepSecrets } from "../lib/sync.js";
import { cancelWhere } from "../lib/activity.js";
import { readFailure } from "./RecoveryScreen.jsx";
import { exportPacks, importPacks, skinNote } from "../skins/store.js";
import { useInstalledSkins } from "./useSkin.js";

/* Resolves once the browser has had a chance to paint, so "Saving…" is on
   screen before the work that follows holds the main thread. A hidden page
   gets no frames, hence the timeout. */
const painted = () => new Promise((resolve) => {
  const done = () => setTimeout(resolve, 0);
  const t = setTimeout(resolve, 100);
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => { clearTimeout(t); done(); });
});

/* Restoring replaces app data only after the user reviews the file. */
export function BackupPanel({ data, update }) {
  const native = !!window.Capacitor?.isNativePlatform?.();
  /* the desktop app: Nova asks where to save (in Documents/Nova by default),
     and its library lives in the app's own folder, not a browser profile */
  const desktop = !native && !!window.novaDesktop;
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(null);
  const [persistence, protectStorage] = usePersistence();
  const [last, setLast] = useState(lastBackup);
  const [note, setNote] = useState(null); // { ok, text }
  const [pending, setPending] = useState(null); // { state, createdAt }
  const [progress, setProgress] = useState(null); // whole percent while saving
  /* skins added in Look go in the file too; kept, so the daily backup follows */
  const includeSkins = !!data.settings.backupSkins;
  /* kept too, so Sync's Send follows it; the daily backup never carries keys */
  const includeCredentials = !!data.settings.backupCredentials;
  const skinCount = useInstalledSkins().length;

  /* the daily backup writes on its own: the newer of the two is the last one */
  useEffect(() => {
    if (!native) return;
    let active = true;
    lastDaily().then((d) => { if (active && d) setLast((m) => (m && m.at > d.at ? m : d)); });
    return () => { active = false; };
  }, [native]);

  const backUp = async () => {
    setBusy("backup");
    setNote(null);
    setProgress(0);
    try {
      await painted();
      const skins = includeSkins ? await exportPacks() : null;
      /* in pieces, never the whole library as one string (backupParts) */
      const parts = backupParts(data, version, { includeCredentials, skins, onProgress: (f) => setProgress(Math.floor(f * 100)) });
      const where = await saveFile(backupName(), parts, "application/json");
      markBackup(parts);
      setLast(lastBackup());
      setNote({ ok: true, text: native ? `Saved to ${where}` : desktop ? "Choose where to save the backup (Documents/Nova is suggested), and keep the file somewhere safe." : "Download requested. Check your browser’s downloads and keep the file somewhere safe." });
    } catch (e) {
      console.error("Backup failed", e);
      setNote({ ok: false, text: "Could not save the backup." });
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const pick = async (file) => {
    setNote(null);
    setPending(null);
    setBusy("reading");
    try {
      await painted();
      setPending(readBackup(await file.text()));
    } catch (e) {
      console.error("Could not read backup", e);
      setNote({ ok: false, text: readFailure(e) });
    } finally { setBusy(null); }
  };

  const restore = async () => {
    setBusy("restore");
    setNote(null);
    try {
      cancelWhere(() => true);
      await update((cur) => {
        const next = keepDeviceDefaults(cur, pending.state, pending.gen);
        return { ...next, settings: keepSecrets(next.settings, cur.settings) };
      }, { durable: true });
      /* skins first checked like any file added by hand; this device keeps
         its own, and a newer version of one replaces it */
      const s = await importPacks(pending.skins);
      /* the parsed backup can be the size of the whole library; it is the
         app's state now, so this copy goes (Cancel drops it too). After a
         failed save it stays, so Restore can be tried again. */
      setPending(null);
      setNote({ ok: true, text: `Backup restored and saved on this device.${skinNote(s)}` });
    } catch (e) {
      setNote({ ok: false, text: e?.message || "Could not save the restored backup. Try again before closing Nova." });
    } finally { setBusy(null); }
  };

  const empty = !data.characters?.length && !data.universes?.length && !data.chats?.length;
  const line = backupLine(last);
  return (
    <Block title="Backup">
      <Row
        label={line ? `Last backup ${line}` : "No backup from this device yet"}
        sub={native ? `Saved in ${docsRoot()}/Nova` : desktop ? null : "Browser storage can be cleared; keep a copy outside it"}
      />
      <div className="nv-set-pad">
        <div className="nv-set-actions">
          <Button icon={Download} onClick={backUp} disabled={!!busy}>
            {busy === "backup" ? (progress ? `Saving... ${progress}%` : "Saving...") : "Back up now"}
          </Button>
          <Button icon={Upload} onClick={() => fileRef.current?.click()} disabled={!!busy}>
            {busy === "reading" ? "Reading..." : "Restore"}
          </Button>
        </div>
        {empty && !pending && <p className="nv-set-note">Start here: add a provider and pick a model in Connection, then create or import a character. Restore brings back a backup from another device.</p>}
        {pending && (
          <div className="nv-set-ask" role="group" aria-label="Restore this backup">
            <p className="nv-set-strong">
              Replace everything in the app with this backup{pending.createdAt ? ` from ${new Date(pending.createdAt).toLocaleString()}` : ""}?
            </p>
            <p>{backupSummary(pending.state, pending.skins)}</p>
            <p>A key the backup does not include stays as it is.</p>
            <div className="nv-set-actions">
              <AccBtn onClick={restore} disabled={!!busy}>{busy === "restore" ? "Restoring..." : "Restore"}</AccBtn>
              <Button onClick={() => setPending(null)} disabled={!!busy}>Cancel</Button>
            </div>
          </div>
        )}
        {note && <p role="status" data-motion-state={note.text} className={note.ok ? "nv-set-note" : "nv-form-error"}>{note.text}</p>}
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pick(f); }}
        />
      </div>
      {native && <ToggleRow
        on={data.settings.dailyBackup !== false}
        onClick={() => update({ settings: { ...data.settings, dailyBackup: data.settings.dailyBackup === false } })}
        title="Daily backup"
        sub={`${docsRoot()}/Nova/Daily · last 7 kept`}
      />}
      <ToggleRow
        on={includeCredentials}
        onClick={() => { if (!busy) update({ settings: { ...data.settings, backupCredentials: !includeCredentials } }); }}
        title="Include API keys and credentials"
        sub="Anyone with the file can use them. Sync follows this."
      />
      <ToggleRow
        on={includeSkins}
        onClick={() => { if (!busy) update({ settings: { ...data.settings, backupSkins: !includeSkins } }); }}
        title="Include skins"
        sub={skinCount ? "A few hundred KB each" : null}
      />
      {!native && !desktop && (
        <div className="nv-set-pad nv-set-note">
          <p role="status">{({
            checking: "Checking browser storage…",
            requesting: "Requesting persistent storage…",
            persistent: "Persistent browser storage granted. Clearing site data still deletes Nova’s local data.",
            temporary: "Browser storage is not persistent. The browser may remove it under storage pressure.",
            denied: "Persistent storage was not granted. Keep downloaded backups; your browser may remove local data.",
            unsupported: "This browser cannot report persistent storage. Keep downloaded backups.",
            unavailable: "Browser storage protection could not be checked. Keep downloaded backups.",
          })[persistence]} Persistent storage is not a backup.</p>
          {(persistence === "temporary" || persistence === "denied" || persistence === "unavailable") && navigator.storage?.persist && <Button size="sm" className="justify-self-start" onClick={protectStorage}>Request persistent storage</Button>}
        </div>
      )}
    </Block>
  );
}
