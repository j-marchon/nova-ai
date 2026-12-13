/* The browsers installed on this computer, for the Bridge window's "Open
   sign-ins in" choice. Windows: every browser registered under
   StartMenuInternet (the list Windows' own default-apps page shows).
   macOS and Linux: the common ones found on disk or on the PATH.
   Each is { name, exe }; on macOS exe is the .app, opened with `open -a`. */

const { execFile, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

/* `reg query ...\StartMenuInternet /s` output to [{ name, exe }]. The
   default value's name is localized ("(Default)", "(Padrão)"), hence any
   name in brackets. */
function parseStartMenuInternet(text) {
  const found = new Map();
  let key = null;
  for (const line of String(text).split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) { key = line.trim(); continue; }
    const value = line.match(/^\s+\([^)]*\)\s+REG_(?:EXPAND_)?SZ\s+(.+)$/)?.[1]?.trim();
    const m = value && key?.match(/\\StartMenuInternet\\([^\\]+)(\\shell\\open\\command)?$/i);
    if (!m) continue;
    const entry = found.get(m[1].toLowerCase()) || {};
    if (m[2]) entry.exe = value.match(/^"([^"]+)"/)?.[1] || value.split(/\s+-/)[0].trim();
    else entry.name = value;
    found.set(m[1].toLowerCase(), entry);
  }
  /* Internet Explorer is still registered, but only hands pages to Edge */
  return [...found.values()].filter((b) => b.exe && b.name && !/\\iexplore\.exe$/i.test(b.exe));
}

const regQuery = (root) => new Promise((resolve) => execFile("reg", ["query", `${root}\\Clients\\StartMenuInternet`, "/s"], { windowsHide: true, timeout: 15000 }, (e, out) => resolve(e ? "" : String(out))));

const isFile = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } };

async function installedBrowsers({ platform = process.platform, env = process.env } = {}) {
  let list;
  if (platform === "win32") {
    const roots = ["HKCU\\SOFTWARE", "HKLM\\SOFTWARE", "HKLM\\SOFTWARE\\WOW6432Node"];
    list = (await Promise.all(roots.map(regQuery))).flatMap(parseStartMenuInternet).filter((b) => isFile(b.exe));
  } else if (platform === "darwin") {
    list = ["Safari", "Google Chrome", "Firefox", "Microsoft Edge", "Brave Browser", "Arc", "Vivaldi", "Opera", "Chromium"]
      .map((name) => ({ name, exe: `/Applications/${name}.app` }))
      .filter((b) => fs.existsSync(b.exe));
  } else {
    const dirs = String(env.PATH || "").split(path.delimiter).filter(Boolean);
    const names = [["Firefox", "firefox"], ["Chrome", "google-chrome"], ["Chrome", "google-chrome-stable"], ["Chromium", "chromium"], ["Chromium", "chromium-browser"], ["Edge", "microsoft-edge"], ["Brave", "brave-browser"], ["Vivaldi", "vivaldi"], ["Opera", "opera"], ["LibreWolf", "librewolf"]];
    list = names.flatMap(([name, bin]) => dirs.map((d) => ({ name, exe: path.join(d, bin) }))).filter((b) => isFile(b.exe));
  }
  /* one entry per program, and one per name (google-chrome and -stable are the same browser) */
  const seen = new Set();
  return list.filter((b) => {
    const k = [b.exe.toLowerCase(), b.name.toLowerCase()];
    if (k.some((x) => seen.has(x))) return false;
    k.forEach((x) => seen.add(x));
    return true;
  });
}

/* Opens url in that browser; rejects when it cannot be started */
function openIn(browser, url, platform = process.platform) {
  return new Promise((resolve, reject) => {
    const [bin, args] = platform === "darwin" ? ["open", ["-a", browser.exe, url]] : [browser.exe, [url]];
    const child = spawn(bin, args, { detached: true, stdio: "ignore", windowsHide: false });
    child.once("error", reject);
    child.once("spawn", () => { child.unref(); resolve(); });
  });
}

module.exports = { parseStartMenuInternet, installedBrowsers, openIn };
