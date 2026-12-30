/* One account of a reply in progress, the same for every provider: sending
   (the prompt is on its way, no numbers), reading (the model is going through
   it), thinking and writing (only the ones the model actually does), then
   done. Reports go to `onStats`. */

/* how fast each remote model has started before, in prompt tokens a second */
const learned = new Map();

export function createMeter(onStats, { promptTokens, estimated = true, readTokens, ppSpeed = 0, exact = false, key = "", uploadMs = 1500 }) {
  const t0 = Date.now();
  const remembered = !ppSpeed && learned.get(key);
  const s = { stage: "sending", promptTokens, estimated, readTokens, ppSpeed: remembered || ppSpeed, ...(remembered ? { guessed: true } : {}), tokens: 0, thinkTokens: 0, tps: 0, ...(exact ? {} : { approx: true }), at: t0 };
  let last = 0, from = 0, base = 0, served = false, first = false;
  const report = () => { last = Date.now(); onStats?.({ ...s }); };
  const accepted = () => { clearTimeout(timer); if (s.stage === "sending") { s.stage = "reading"; report(); } };
  /* shortcut: not every server answers before its first token, so the upload is
     taken to be over after a moment; a progress event from fetch would say so */
  const timer = onStats ? setTimeout(accepted, uploadMs) : null;
  report();
  return {
    accepted,
    /* one piece of output; `n` tokens, one a frame on a local server */
    out(stage, text) {
      clearTimeout(timer);
      const now = Date.now();
      if (!first) { first = true; if (key && promptTokens >= 200 && now - t0 > 200) learned.set(key, promptTokens / ((now - t0) / 1000)); }
      const field = stage === "thinking" ? "thinkTokens" : "tokens";
      const n = exact ? 1 : String(text || "").length / 3.6;
      const changed = s.stage !== stage;
      s[field] += n;
      if (changed) { s.stage = stage; from = now; base = s[field]; }
      else if (!served && now - from > 300) s.tps = (s[field] - base) / ((now - from) / 1000);
      if (changed || now - last > 250) report();
    },
    /* numbers the server itself reports, which beat the ones worked out here */
    server(fields) {
      if (fields.tps > 0) served = true;
      if (fields.tokens != null) delete s.approx;
      Object.assign(s, fields);
      if (fields.ppSpeed > 0) delete s.guessed;
      if (Date.now() - last > 250) report();
    },
    done(fields) { clearTimeout(timer); Object.assign(s, fields, { stage: "done" }); report(); },
    stop() { clearTimeout(timer); },
  };
}

/* llama.cpp's live numbers (return_progress, timings_per_token) */
export function serverFrame(meter, f) {
  const p = f.prompt_progress;
  if (p?.total > 0) {
    const cache = p.cache || 0, done = Math.max(0, p.processed - cache);
    meter.server({ promptTokens: p.total, estimated: false, readTokens: p.total - cache, readDone: done, readAt: Date.now(), ...(p.time_ms > 200 && done ? { ppSpeed: done / (p.time_ms / 1000) } : {}) });
  }
  if (f.timings?.predicted_per_second > 0 && f.timings.predicted_n > 1) meter.server({ tps: Number(f.timings.predicted_per_second) });
}
