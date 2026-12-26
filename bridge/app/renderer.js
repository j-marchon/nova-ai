const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let info = null, busy = false, skin = null;

/* redraw a list only when it changed; rows that are new arrive */
function paint(id, html) {
  const host = $(id);
  if (host._markup === html) return;
  host._markup = html;
  const before = new Set([...host.querySelectorAll("[data-key]")].map((el) => el.dataset.key));
  host.innerHTML = html;
  BridgeMotion.rows(host, before);
}

const ago = (t) => { const s = Math.max(0, (Date.now() - t) / 1000 | 0); return s < 60 ? "just now" : s < 3600 ? `${s / 60 | 0} min ago` : s < 86400 ? `${s / 3600 | 0} h ago` : `${s / 86400 | 0} d ago`; };
const up = (t) => { const m = (Date.now() - t) / 60000 | 0; return m < 1 ? "under a minute" : m < 60 ? `${m} min` : `${m / 60 | 0} h ${m % 60} min`; };
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/* the website a device request came from; "" for Nova's own app, whose origin is this device */
const site = (origin) => { try { const u = new URL(origin); return /^https?:$/.test(u.protocol) && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname) ? u.host : ""; } catch { return ""; } };

function render(i) {
  info = i;
  if (i.skin !== skin) {
    skin = i.skin;
    document.documentElement.dataset.skin = skin;
    BridgeMotion.startField();
  }
  /* the app's light or dark mode (Holo wears both) */
  const theme = i.theme === "light" ? "light" : "dark";
  if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
  const s = busy || i.starting ? "wait" : i.running ? "on" : "off";
  if ($("hero").dataset.s !== s) { $("hero").dataset.s = s; BridgeMotion.status($("state")); }
  $("state").textContent = s === "wait" ? "Starting…" : i.running ? "Running" : "Stopped";
  $("sub").textContent = i.running ? `For ${up(i.startedAt)}` : "";
  const t = $("toggle");
  t.textContent = i.running ? "Stop" : "Start";
  t.classList.toggle("primary", !i.running);
  t.disabled = busy || i.starting;

  const err = i.problem || (i.running && i.lastError && Date.now() - i.lastError.at < 60000 ? i.lastError.message : "");
  $("err").hidden = !err; $("err").textContent = err;

  const active = i.sessions.filter((d) => d.active).length;
  BridgeMotion.count($("n-subs"), i.subscriptions.filter((p) => p.connected).length);
  BridgeMotion.count($("n-dev"), i.running ? active : 0);
  BridgeMotion.count($("n-req"), i.active ? i.active : i.requests);
  $("l-req").textContent = i.active ? "Replying" : "Replies";

  /* the address a phone types (Enter address): the IP, with the port only
     when it is not Nova's usual 5005 */
  let addr = "";
  try { if (i.running && i.lan) { const u = new URL(i.lan); addr = u.port && u.port !== "5005" ? `${u.hostname}:${u.port}` : u.hostname; } } catch {}
  $("wifi-card").hidden = !addr;
  if ($("wifi-addr").textContent !== addr) $("wifi-addr").textContent = addr;

  /* Tailscale: on, the address a phone follows here when away; off, how to get it */
  let ts = "";
  try { if (i.tailnet) ts = new URL(i.tailnet).hostname; } catch {}
  $("ts-card").hidden = !i.running || !(i.lan || i.tailnet);
  $("ts-addr").textContent = ts ? `Tailscale · ${ts}` : "";
  $("ts-note").textContent = ts
    ? "Phones with Tailscale on reach this computer from anywhere. Nothing else to set up."
    : "Install Tailscale here and on your phone, signed in to the same account. No port forwarding.";
  $("ts-get").hidden = !!ts;

  $("pending-card").hidden = !i.pending.length;
  paint("pending", i.pending.map((d) => `
    <div class="ask-one" data-key="ask-${esc(d.id)}"><div class="row"><div class="grow">${esc(d.name)}<small>${esc(d.address)}${site(d.origin) ? `<br>Asked by the website ${esc(site(d.origin))}` : ""}</small></div></div>
      <div class="code">${esc(d.code)}</div>
      <div class="actions"><button class="btn primary" data-device="${esc(d.id)}" data-action="approve">Approve</button><button class="btn" data-device="${esc(d.id)}" data-action="reject">Reject</button></div></div>`).join(""));

  paint("subs", i.subscriptions.map((p) => {
    const pending = !p.connected && p.flow?.status === "pending";
    const accounts = p.reserves ? ` · ${p.reserves + 1} accounts` : "";
    /* the account in use, by name, however many there are */
    const note = p.problem || (p.connected ? `${p.account ? `Signed in as ${p.account}` : p.note || "Connected"}${accounts}` : p.flow?.message || p.unavailable || "Not connected");
    return `<div class="row" data-key="sub-${esc(p.id)}"><span class="dot ${p.connected ? (p.problem ? "bad" : "on") : ""}"></span>
      <div class="grow">${esc(p.name)}<small>${esc(note)}</small></div>
      ${pending && p.flow?.url ? `<button class="btn sm" data-open="${esc(p.flow.url)}">Open</button>` : ""}
      ${p.connected && p.accounts?.length ? `<button class="btn sm icon" data-accounts="${esc(p.id)}" title="Show the accounts signed in" aria-label="Show the ${esc(p.name)} accounts (${p.accounts.length})">${PEOPLE}<span aria-hidden="true">${p.accounts.length}</span></button>` : ""}
      ${p.connected ? `<button class="btn sm" data-out="${esc(p.id)}" ${p.reserves ? 'title="Remove this account; the next one takes over"' : ""}>Disconnect</button>` : p.unavailable ? "" : `<button class="btn sm" data-in="${esc(p.id)}" ${pending ? "disabled" : ""}>${pending ? "Signing in…" : "Sign in"}</button>`}
      ${p.connected && p.reserves !== undefined ? `<button class="btn sm" data-add="${esc(p.id)}" title="Add a reserve account, used when this one runs out" aria-label="Add a reserve ${esc(p.name)} account" ${p.flow?.status === "pending" ? "disabled" : ""}>+</button>` : ""}</div>`;
  }).join(""));

  paint("sessions", i.sessions.length ? i.sessions.map((d) => `
    <div class="row" data-key="dev-${esc(d.id)}"><span class="dot ${d.active ? "on" : ""}"></span>
      <div class="grow">${esc(d.local ? "This computer" : d.name)}<small>${d.replying ? "Replying now" : d.active ? "Active now" : d.lastSeen ? `Seen ${ago(d.lastSeen)}` : "Approved"}${d.requests ? ` · ${plural(d.requests, "request")}` : ""}${d.local ? "" : ` · ${esc(d.address)}`}</small></div>
      ${d.local ? "" : `<button class="btn sm" data-device="${esc(d.id)}" data-action="block">Block</button>`}</div>`).join("")
    : `<p class="empty">No devices</p>`);
  paint("blocked", i.blocked.map((d) => `
    <div class="row" data-key="blk-${esc(d.id)}"><div class="grow">${esc(d.name)}<small>Blocked · ${esc(d.address)}</small></div>
      <button class="btn sm" data-device="${esc(d.id)}" data-action="unblock">Unblock</button></div>`).join(""));
}

const PEOPLE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.8c1.7.8 2.7 2.6 3 5.2"/></svg>';

/* every account a service is signed in to: the one in use, then its reserves in the order they take over */
const accountsDialog = $("accounts-dialog");
function showAccounts(id) {
  const p = info?.subscriptions?.find((x) => x.id === id);
  if (!p?.accounts?.length) return;
  $("accounts-title").textContent = `${p.name} accounts`;
  $("accounts-list").innerHTML = p.accounts.map((a, i) => `<li>${esc(a)}<small>${i === 0 ? "In use" : i === 1 ? "Reserve · next to take over" : "Reserve"}</small></li>`).join("");
  BridgeMotion.open(accountsDialog);
}
$("accounts-close").onclick = () => BridgeMotion.close(accountsDialog);
accountsDialog.addEventListener("cancel", (e) => { e.preventDefault(); BridgeMotion.close(accountsDialog); });

const say = (text) => { $("sub-status").hidden = !text; $("sub-status").textContent = text || ""; };

async function act(fn) { if (!info || busy) return; busy = true; render(info); try { info = await fn(); } catch (error) { info = { ...info, problem: error.message }; } finally { busy = false; render(info); } }
$("toggle").onclick = () => act(() => (info.running ? bridge.stop() : bridge.start()));
$("minimize").onclick = () => bridge.window("minimize");
/* Start with this computer: off unless turned on here */
const autostartNote = (on) => (on ? "On: the Bridge starts without its window when you log in, so your phone can always reach it." : "Off: the Bridge runs only while you have it open.");
const showAutostart = (on) => { $("autostart").setAttribute("aria-checked", String(!!on)); $("autostart-note").textContent = autostartNote(on); };
if (bridge.autostart) bridge.autostart().then(showAutostart).catch(() => { $("autostart").closest(".card").hidden = true; });
else $("autostart").closest(".card").hidden = true;
$("autostart").onclick = async () => {
  const want = $("autostart").getAttribute("aria-checked") !== "true";
  try { showAutostart(await bridge.autostart(want)); } catch (e) { say(e.message); }
};
/* Keep running in the tray: on unless turned off here */
const trayNote = (on) => (on ? "On: closing the window hides it; the Bridge keeps running." : "Off: closing the window stops the Bridge.");
const showTray = (on) => { $("tray").setAttribute("aria-checked", String(!!on)); $("tray-note").textContent = trayNote(on); };
if (bridge.tray) bridge.tray().then(showTray).catch(() => { $("tray").closest(".row").hidden = true; });
else $("tray").closest(".row").hidden = true;
$("tray").onclick = async () => {
  const want = $("tray").getAttribute("aria-checked") !== "true";
  try { showTray(await bridge.tray(want)); } catch (e) { say(e.message); }
};
/* Open sign-ins in: the default browser, or one installed here */
const showBrowsers = ({ list, chosen }) => {
  const sel = $("browser");
  sel.replaceChildren(new Option("Default browser", ""), ...list.map((b) => new Option(b.name, b.exe)));
  sel.value = chosen;
  $("browser-row").hidden = false;
};
if (bridge.browser) bridge.browser().then(showBrowsers).catch(() => {});
$("browser").onchange = async () => {
  try { showBrowsers(await bridge.browser($("browser").value)); } catch (e) { say(e.message); bridge.browser().then(showBrowsers).catch(() => {}); }
};
$("wifi-copy").onclick = async () => {
  const b = $("wifi-copy");
  try { await navigator.clipboard.writeText($("wifi-addr").textContent); b.textContent = "Copied"; }
  catch { b.textContent = "Select it"; }
  setTimeout(() => { b.textContent = "Copy"; }, 1600);
};
$("close").onclick = () => bridge.window("close");

async function signIn(id, button, opts) {
  if (button) { button.disabled = true; button.textContent = "Opening…"; }
  say("");
  flowFor = id;
  try {
    const r = await bridge.signin(id, opts);
    if (r.error) popup({ id, title: `${nameOf(id)} did not connect`, text: r.error, ok: "OK" });
  } catch (error) { popup({ id, title: `${nameOf(id)} did not connect`, text: error.message, ok: "OK" }); }
  finally { $("subs")._markup = null; await tick(); }
}

/* ---------- the sign-in popup ----------

   Whatever a sign-in the user started needs of them shows here, not only in
   its row: agreeing to an install, approving in the browser, a code to
   enter, a step that failed. It follows the sign-in until it connects
   (then closes by itself) or fails; Hide leaves it running. */
let flowFor = null, flowShown = "", flowDone = 0;
const flowDialog = $("flow-dialog");
const nameOf = (id) => info?.subscriptions?.find((p) => p.id === id)?.name || id;
function popup(v) {
  const key = JSON.stringify(v);
  if (key === flowShown && flowDialog.open) return;
  flowShown = key;
  $("flow-title").textContent = v.title;
  $("flow-text").textContent = v.text || "";
  $("flow-code").hidden = !v.code;
  $("flow-code").textContent = v.code || "";
  $("flow-open").hidden = !v.url;
  $("flow-open").dataset.url = v.url || "";
  $("flow-ok").hidden = !v.ok;
  $("flow-ok").textContent = v.ok || "";
  $("flow-ok").dataset.kind = v.consent ? "consent" : "close";
  $("flow-cancel").textContent = v.consent ? "Cancel" : v.ok ? "Close" : "Hide";
  $("flow-cancel").hidden = !!v.ok && !v.consent;
  flowDialog.classList.toggle("warn", !!v.error);
  if (!flowDialog.open) BridgeMotion.open(flowDialog);
}
const closeFlow = (forget = true) => { if (forget) flowFor = null; flowShown = ""; if (flowDialog.open) BridgeMotion.close(flowDialog); };
function followFlow(i) {
  if (!flowFor) return;
  const p = i.subscriptions.find((x) => x.id === flowFor);
  if (!p) return closeFlow();
  const f = p.flow;
  if (p.connected && !["pending", "consent", "error"].includes(f?.status)) {
    popup({ id: p.id, title: `${p.name} is connected`, text: f?.message || p.note || "Ready to use in Nova.", ok: "Done" });
    if (!flowDone) flowDone = setTimeout(() => { flowDone = 0; closeFlow(); }, 2500);
  } else if (f?.status === "error") popup({ id: p.id, title: `${p.name} did not connect`, text: f.message, ok: "OK", error: true });
  else if (f?.status === "consent") popup({ id: p.id, title: `Set up ${p.name}?`, text: f.message, ok: "Install and sign in", consent: true });
  else if (f?.status === "pending") popup({ id: p.id, title: `Connecting ${p.name}`, text: f.message, url: f.url, code: f.code });
}
$("flow-open").onclick = () => { const url = $("flow-open").dataset.url; if (/^https:\/\//.test(url)) window.open(url); };
/* Hide stops following it here; the row keeps its state and Open button */
$("flow-cancel").onclick = () => closeFlow();
$("flow-ok").onclick = () => {
  const id = flowFor;
  if ($("flow-ok").dataset.kind === "consent" && id) { closeFlow(false); signIn(id, null, { consent: true }); }
  else closeFlow();
};
flowDialog.addEventListener("cancel", (e) => { e.preventDefault(); $("flow-cancel").click(); });

/* A service whose terms the Bridge's way in breaks gets a warning first, its
   button held for three seconds. A service not listed signs in with none. */
const RISKS = {
  zed: ["Zed", "Zed's plan is meant for its models inside the Zed editor. Using them through Nova Bridge may break Zed's terms, and Zed can limit or close your account. Connect only if you accept that risk."],
  claude: ["Claude", "Anthropic's terms only allow a Claude Pro or Max plan inside Claude Code and claude.ai. Using it through Nova Bridge breaks those terms, and Anthropic can limit or permanently ban your account. Connect only if you accept that risk."],
};
/* the same for adding a reserve account where that touches more than the Bridge */
const ADD_RISKS = {
  antigravity: ["Antigravity", "agy keeps one sign-in for this whole computer, and the Bridge switches it. While you add the account, agy is signed out for a minute. After that, whenever an account runs out and the Bridge moves to the next, the agy you use yourself, and the Antigravity app, move to that account too. If you use agy outside Nova, your session can change account under you."],
};
const claudeDialog = $("risk-dialog");
let claudeTimer = 0, claudeButton = null;
function warnRisk(button) {
  claudeButton = button;
  const add = button.dataset.add;
  const [name, text] = add ? ADD_RISKS[add] : RISKS[button.dataset.in];
  $("risk-title").textContent = add ? `Before adding another ${name} account` : `Before connecting ${name}`;
  $("risk-text").textContent = text;
  const ok = $("risk-ok");
  const verb = add ? "Add anyway" : "Connect anyway";
  let left = 3;
  const label = () => { ok.innerHTML = left ? `${verb}<span class="count">${left}</span>` : verb; ok.disabled = left > 0; };
  label();
  clearInterval(claudeTimer);
  claudeTimer = setInterval(() => { left--; label(); if (!left) clearInterval(claudeTimer); }, 1000);
  BridgeMotion.open(claudeDialog);
}
const closeClaude = () => { clearInterval(claudeTimer); BridgeMotion.close(claudeDialog); };
$("risk-cancel").onclick = closeClaude;
claudeDialog.addEventListener("cancel", (e) => { e.preventDefault(); closeClaude(); });
$("risk-ok").onclick = () => {
  if ($("risk-ok").disabled) return;
  closeClaude();
  if (claudeButton.dataset.add) signIn(claudeButton.dataset.add, null, { reserve: true });
  else signIn(claudeButton.dataset.in, claudeButton);
};

document.addEventListener("click", async (e) => {
  const link = e.target.closest("[data-open]");
  /* a sign-in page the Bridge started (Google, Claude): opened in the browser
     by the host's window-open handler, for when it did not open by itself */
  if (link && /^https:\/\//.test(link.dataset.open)) window.open(link.dataset.open);
  const list = e.target.closest("[data-accounts]");
  if (list) showAccounts(list.dataset.accounts);
  const add = e.target.closest("[data-add]");
  if (add) {
    if (ADD_RISKS[add.dataset.add]) warnRisk(add);
    else signIn(add.dataset.add, null, { reserve: true });
  }
  const s = e.target.closest("[data-in]");
  if (s) {
    if (RISKS[s.dataset.in]) warnRisk(s);
    else signIn(s.dataset.in, s);
  }
  const out = e.target.closest("[data-out]");
  if (out) {
    out.disabled = true;
    try { const r = await bridge.signout(out.dataset.out); if (r.error) throw new Error(r.error); say(""); }
    catch (error) { say(error.message); }
    finally { out.disabled = false; await tick(); }
  }
  const device = e.target.closest("[data-device]");
  if (device) {
    device.disabled = true;
    try { render(await bridge.device(device.dataset.device, device.dataset.action)); }
    catch (error) { say(error.message); }
    finally { device.disabled = false; }
  }
});

const closeDialog = $("close-dialog");
bridge.onConfirmClose((i) => {
  const active = i.sessions.filter((d) => d.active).length;
  const bits = [];
  if (active) bits.push(plural(active, "active device"));
  if (i.active) bits.push(`${i.active} unfinished repl${i.active === 1 ? "y" : "ies"}`);
  $("close-detail").textContent = bits.join(" · ");
  $("close-detail").hidden = !bits.length;
  if (!closeDialog.open) BridgeMotion.open(closeDialog);
});
$("keep-running").onclick = () => BridgeMotion.close(closeDialog);
closeDialog.addEventListener("cancel", (event) => { event.preventDefault(); BridgeMotion.close(closeDialog); });
$("stop-close").onclick = async () => {
  $("stop-close").disabled = true;
  $("keep-running").disabled = true;
  $("stop-close").textContent = "Closing…";
  await bridge.closeConfirmed();
};
const tick = async () => { try { const i = await bridge.info(); render(i); followFlow(i); } catch {} };
tick(); setInterval(tick, 1000);
