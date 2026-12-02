/* Stands in for the agy CLI. FAKE_AGY_OUT=1: signed out. FAKE_AGY_LOG: every
   run's arguments are appended there. FAKE_AGY_USAGE: what `agy usage` prints. */
import fs from "node:fs";

const args = process.argv.slice(2);
if (process.env.FAKE_AGY_LOG) fs.appendFileSync(process.env.FAKE_AGY_LOG, `${JSON.stringify(args)}\n`);
if (process.env.FAKE_AGY_OUT === "1") { console.error("error: not signed in"); process.exit(1); }
if (args[0] === "models") {
  console.log("Fetching available models...\ngemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\ngemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)");
} else if (args[0] === "usage") {
  console.log(process.env.FAKE_AGY_USAGE || "");
} else if (args[0]?.startsWith("-p=")) {
  const prompt = args[0].slice(3);
  console.log(JSON.stringify({ event: "init", conversation_id: "c1" }));
  console.log(JSON.stringify({ event: "result", result: { conversation_id: "c1", status: "SUCCESS", response: `Hello from agy (${prompt.length})`, usage: { input_tokens: 5, output_tokens: 3 } } }));
}
