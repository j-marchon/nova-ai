import { useEffect, useState } from "react";
import { version } from "../../package.json";
import { saveFile } from "../lib/cards.js";
import { Row } from "./ui.jsx";

const isNative = () => !!window.Capacitor?.isNativePlatform?.();

/* Whether the browser promised to keep Nova's data. [status, ask]; the apps
   keep their own files and have no such question. */
export function usePersistence() {
  const native = isNative();
  const [status, setStatus] = useState(native ? "native" : "checking");
  useEffect(() => {
    if (native) return;
    let active = true;
    (async () => {
      let found = "unsupported";
      try {
        if (navigator.storage?.persisted) found = await navigator.storage.persisted() ? "persistent" : "temporary";
      } catch { found = "unavailable"; }
      if (active) setStatus(found);
    })();
    return () => { active = false; };
  }, [native]);
  const ask = async () => {
    setStatus("requesting");
    try { setStatus(await navigator.storage.persist() ? "persistent" : "denied"); }
    catch { setStatus("unavailable"); }
  };
  return [status, ask];
}

export function DiagnosticsRow() {
  const [persistence] = usePersistence();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const save = async () => {
    setBusy(true);
    setNote("");
    try {
      let localStorageSupported = false;
      try { localStorageSupported = !!window.localStorage; } catch {}
      const report = {
        version,
        platform: navigator.userAgentData?.platform || navigator.platform || "unknown",
        storage: {
          indexedDB: !!window.indexedDB,
          localStorage: localStorageSupported,
          persistenceApi: typeof navigator.storage?.persist === "function",
          persistenceStatus: persistence,
        },
      };
      const where = await saveFile("nova-diagnostics.json", JSON.stringify(report, null, 2), "application/json");
      setNote(isNative() ? `Saved to ${where}` : window.novaDesktop ? "Choose where to save the diagnostics file." : "Diagnostic download requested. Check your browser’s downloads.");
    } catch {
      setNote("Could not export diagnostics.");
    } finally { setBusy(false); }
  };
  return (
    <Row label="Export diagnostics" sub={<span role="status">{busy ? "Exporting..." : note || "No addresses, keys or chats"}</span>} onClick={save} disabled={busy} chevron={false} />
  );
}
