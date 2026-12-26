/* Stands in for the hoplite CLI. FAKE_HOPLITE_OUT=1: signed out.
   FAKE_HOPLITE_LOG: every run's arguments and stdin are appended there.
   FAKE_HOPLITE_FAIL=limit: `ask` fails on a used-up allowance, as it does
   while the stored key is FAKE_HOPLITE_LIMITED. The key lives in
   $XDG_CONFIG_HOME/hoplite/credentials.json: `auth login --api-key-stdin`
   stores one, `login` stores FAKE_HOPLITE_NEXT_KEY. A new thread is
   thr_<n>; --resume=<id> continues it, its usage counted from 100/10.
   FAKE_HOPLITE_FAIL=sandbox: a new thread fails on the sandbox limit.
   FAKE_HOPLITE_ORGS=1: signed in to several workspaces, so `auth status`
   needs --org-id, as the real one does.
   FAKE_HOPLITE_FAIL=hang: a new thread never answers. */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => { input += c; });
process.stdin.on("end", () => {
  if (process.env.FAKE_HOPLITE_LOG) fs.appendFileSync(process.env.FAKE_HOPLITE_LOG, `${JSON.stringify({ args, input })}\n`);
  const out = (o) => console.log(JSON.stringify(o));
  const creds = path.join(process.env.XDG_CONFIG_HOME || ".", "hoplite", "credentials.json");
  const saveKey = (key) => { fs.mkdirSync(path.dirname(creds), { recursive: true }); fs.writeFileSync(creds, JSON.stringify({ key })); };
  const key = () => { try { return JSON.parse(fs.readFileSync(creds, "utf8")).key; } catch { return null; } };
  if (args[0] === "auth" && args[1] === "login") { saveKey(input.trim()); return; }
  if (args[0] === "login") {
    console.log("visit https://hoplite.sh/device?user_code=ABCD1234");
    saveKey(process.env.FAKE_HOPLITE_NEXT_KEY);
    return;
  }
  if (args[0] === "auth") {
    if (process.env.FAKE_HOPLITE_OUT === "1") { console.error("Not signed in. Run hoplite login."); process.exit(1); }
    if (process.env.FAKE_HOPLITE_ORGS === "1" && !args.includes("--org-id")) { console.error("error: multiple stored organizations for https://api.hoplite.sh; pass --org-id or set HOPLITE_ORG_ID"); process.exit(1); }
    console.log("Using API key hop_****abcd (stored) for workspace Test");
    return;
  }
  if (args[0] !== "ask") return;
  const resume = args.find((a) => a.startsWith("--resume="))?.slice(9);
  const thread = resume || `thr_${fs.existsSync(process.env.FAKE_HOPLITE_LOG || "") ? fs.readFileSync(process.env.FAKE_HOPLITE_LOG, "utf8").split("\n").length : 0}`;
  out({ type: "thread", threadId: thread });
  if (process.env.FAKE_HOPLITE_FAIL === "hang" && !resume) { setInterval(() => {}, 1000); return; }
  if (resume) out({ type: "usage", input_tokens: 100, output_tokens: 10 });
  if (process.env.FAKE_HOPLITE_FAIL === "limit" || (process.env.FAKE_HOPLITE_LIMITED && key() === process.env.FAKE_HOPLITE_LIMITED)) {
    out({ error: "HopliteTurnFailed", failure: { code: "UsageLimitReached", message: "Daily included usage reached.", resetsAt: "2026-12-05T00:00:00Z" }, exit_code: 1 });
    process.exit(1);
  }
  if (process.env.FAKE_HOPLITE_FAIL === "sandbox" && !resume) {
    console.error("Couldn't finish this turn: The sandbox limit has been reached");
    out({ output: "", final_output: "", exit_code: 1, steps: 0, tool_calls: [], error: "HopliteTurnFailed" });
    process.exit(1);
  }
  out({ type: "assistant_text", text: "Hello " });
  out({ type: "assistant_text", text: "from Hoplite" });
  out({ type: "usage", input_tokens: resume ? 107 : 7, output_tokens: resume ? 14 : 4 });
  out({ output: "Hello from Hoplite", final_output: "Hello from Hoplite", threadId: thread, exit_code: 0, steps: 1, tool_calls: [] });
});
