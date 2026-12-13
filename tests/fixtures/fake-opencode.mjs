/* A stand-in for `opencode serve` / `kilo serve` (bridge/opencode-cli.mjs):
   the same routes, basic auth and event stream, no model behind it. Every
   request is logged to requests.jsonl in the folder it runs in.
   A prompt with "[fake: limit]" in it is put off for an hour, as OpenCode
   does when the free tier is used up. */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const kind = process.env.KILO_SERVER_PASSWORD ? "kilo" : "opencode";
const password = process.env.KILO_SERVER_PASSWORD || process.env.OPENCODE_SERVER_PASSWORD;
const LOG = path.join(process.cwd(), "requests.jsonl");
const log = (x) => fs.appendFileSync(LOG, JSON.stringify(x) + "\n");
const sessions = new Set();
const clients = new Set();
let n = 0, signedIn = false;
const send = (type, properties) => { for (const c of clients) c.write(`data: ${JSON.stringify({ type, properties })}\n\n`); };
const json = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(body === undefined ? "" : JSON.stringify(body)); };

const provider = (id, name, models) => ({ id, name, models: Object.fromEntries(models.map((m) => [m.id, { status: "active", capabilities: { output: { text: true, image: false } }, limit: { context: 200000 }, ...m }])) });

http.createServer(async (req, res) => {
  if (req.headers.authorization !== `Basic ${Buffer.from(`${kind}:${password}`).toString("base64")}`) return json(res, 401, {});
  let body = "";
  for await (const c of req) body += c;
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  log({ method: req.method, path: p, body: body ? JSON.parse(body) : null });
  if (p === "/event") {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ type: "server.connected", properties: {} })}\n\n`);
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  if (p === "/provider") return json(res, 200, {
    connected: ["openrouter", kind],
    all: [
      provider("openrouter", "OpenRouter", [{ id: "vendor/model-a", name: "Model A" }, { id: "vendor/painter", name: "Painter", capabilities: { output: { text: true, image: true } } }]),
      provider(kind, kind === "kilo" ? "Kilo Gateway" : "OpenCode Zen", [{ id: "free-one", name: "Free One" }]),
      provider("anthropic", "Anthropic", [{ id: "not-signed-in", name: "Nope" }]),
    ],
  });
  if (p === "/session" && req.method === "POST") { const id = `ses_fake${++n}`; sessions.add(id); return json(res, 200, { id }); }
  const m = p.match(/^\/session\/(ses_\w+)(\/\w+)?$/);
  if (m) {
    const [, id, what] = m;
    if (!sessions.has(id)) return json(res, 404, { name: "NotFoundError" });
    if (!what && req.method === "DELETE") { sessions.delete(id); return json(res, 200, true); }
    if (what === "/abort") return json(res, 200, true);
    if (what === "/prompt_async") {
      json(res, 204);
      const msg = `msg_${++n}`;
      setTimeout(() => {
        send("session.status", { sessionID: id, status: { type: "busy" } });
        if (JSON.parse(body).parts[0].text.includes("[fake: limit]")) return send("session.status", { sessionID: id, status: { type: "retry", attempt: 1, message: "Free usage exceeded, subscribe to Go", next: Date.now() + 3600000 } });
        send("message.updated", { sessionID: id, info: { id: msg, role: "assistant" } });
        send("message.part.updated", { sessionID: id, part: { id: "prt_r", messageID: msg, type: "reasoning", text: "" } });
        send("message.part.delta", { sessionID: id, messageID: msg, partID: "prt_r", field: "text", delta: "Thinking." });
        send("message.part.updated", { sessionID: id, part: { id: "prt_t", messageID: msg, type: "text", text: "" } });
        send("message.part.delta", { sessionID: id, messageID: msg, partID: "prt_t", field: "text", delta: "Evening, " });
        send("message.part.delta", { sessionID: id, messageID: msg, partID: "prt_t", field: "text", delta: "keeper." });
        send("message.part.updated", { sessionID: id, part: { id: "prt_t", messageID: msg, type: "text", text: "Evening, keeper." } });
        send("session.idle", { sessionID: id });
      }, 20);
      return;
    }
  }
  if (p === "/kilo/auth-status") return json(res, 200, { authenticated: signedIn });
  if (p === "/kilo/profile") return json(res, 200, signedIn ? { email: "mara@example.com" } : {});
  if (p === "/provider/kilo/oauth/authorize") return json(res, 200, { url: "https://app.kilo.ai/device-auth?code=ABCD-1234", method: "auto", instructions: "Open it" });
  if (p === "/provider/kilo/oauth/callback") { setTimeout(() => { signedIn = true; json(res, 200, true); }, 300); return; }
  json(res, 404, {});
}).listen(0, "127.0.0.1", function () {
  console.log(`${kind} server listening on http://127.0.0.1:${this.address().port}`);
});
