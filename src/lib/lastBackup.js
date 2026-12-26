import { DAILY_FOLDER } from "./backup.js";
import { timeOf } from "../components/shell/chats.js";

/* When this device last wrote a backup. Kept beside the library, not in its
   settings: those travel to other devices with Sync. */
const KEY = "nova-last-backup";

export function lastBackup() {
  try { const m = JSON.parse(localStorage.getItem(KEY)); return m?.at > 0 ? m : null; } catch { return null; }
}

export function markBackup(parts, at = Date.now()) {
  try { localStorage.setItem(KEY, JSON.stringify({ at, bytes: parts.reduce((n, p) => n + (p.size ?? p.length ?? 0), 0) })); } catch {}
}

/* the newest file the daily backup wrote (Android only), or null */
export async function lastDaily(fs = globalThis.window?.Capacitor?.Plugins?.Filesystem) {
  try {
    const { files } = await fs.readdir({ path: DAILY_FOLDER, directory: "DOCUMENTS" });
    const newest = files.filter((f) => f.mtime && /^nova-daily-.*\.json$/.test(f.name)).sort((a, b) => b.mtime - a.mtime)[0];
    return newest ? { at: newest.mtime, bytes: newest.size || 0 } : null;
  } catch { return null; }
}

const size = (b) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB`);
/* "today 14:02 · 12 MB"; "" when there is none */
export function backupLine(m, now = Date.now()) {
  if (!m) return "";
  const when = timeOf(m.at, now);
  return `${/^\d\d:/.test(when) ? "today " : ""}${when}${m.bytes ? ` · ${size(m.bytes)}` : ""}`;
}
