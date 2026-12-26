/* Stands in for the agy CLI. FAKE_AGY_OUT=1: signed out. FAKE_AGY_BROKEN: no network. FAKE_AGY_LOG: every
   run's arguments are appended there. FAKE_AGY_USAGE: what `agy usage` prints.
   `signin` (the Bridge's sign-in window) writes FAKE_AGY_NEXT_CRED to the
   keyring file, NOVA_BRIDGE_AGY_CRED_FILE. A reply fails on a used-up quota
   while that file holds FAKE_AGY_LIMITED. FAKE_AGY_DELAY: ms before a reply. */
import fs from "node:fs";

const args = process.argv.slice(2);
if (process.env.FAKE_AGY_LOG) fs.appendFileSync(process.env.FAKE_AGY_LOG, `${JSON.stringify(args)}\n`);
if (process.env.FAKE_AGY_BROKEN) { console.error("dial tcp: lookup failed: no such host"); process.exit(1); }
if (process.env.FAKE_AGY_OUT === "1") { console.error("error: not signed in"); process.exit(1); }
const cred = () => { try { return fs.readFileSync(process.env.NOVA_BRIDGE_AGY_CRED_FILE, "utf8"); } catch { return ""; } };
if (args[0] === "signin") {
  fs.writeFileSync(process.env.NOVA_BRIDGE_AGY_CRED_FILE, process.env.FAKE_AGY_NEXT_CRED);
} else if (args[0]?.startsWith("-p=") && process.env.FAKE_AGY_LIMITED && cred() === process.env.FAKE_AGY_LIMITED) {
  console.log(JSON.stringify({ event: "result", result: { status: "ERROR", error: "Quota exhausted for this account." } }));
} else if (args[0] === "models") {
  console.log("Fetching available models...\ngemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\ngemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)");
} else if (args[0] === "usage") {
  console.log(process.env.FAKE_AGY_USAGE || "");
} else if (args[0]?.startsWith("-p=")) {
  const prompt = args[0].slice(3);
  console.log(JSON.stringify({ event: "init", conversation_id: "c1" }));
  await new Promise((r) => setTimeout(r, Number(process.env.FAKE_AGY_DELAY) || 0));
  /* a long prompt comes in a file, read a moment after the start; the word that ends its run of "long" is said back */
  const file = prompt.match(/conversation[\w-]*\.txt/)?.[0];
  if (file) await new Promise((r) => setTimeout(r, 400));
  const last = file ? ` ${fs.readFileSync(file, "utf8").match(/(?:long )+(\w+)/)?.[1]}` : "";
  console.log(JSON.stringify({ event: "result", result: { conversation_id: "c1", status: "SUCCESS", response: `Hello from agy (${prompt.length})${last}`, usage: { input_tokens: 5, output_tokens: 3 } } }));
}
