import { Fold, SelectRow, StopsRow } from "../../components/SettingRows.jsx";
import { useLocalServer } from "../../components/LocalServer.jsx";
import { StyleChips } from "../../components/StylePicker.jsx";
import { Block, TextArea, ToggleRow } from "../../components/ui.jsx";
import { VoiceSection } from "../../components/VoiceSection.jsx";
import { endpointFor } from "../../lib/api.js";
import { MAX_HISTORY_TOKENS } from "../../lib/data.js";
import { DEFAULT_LORE_BUDGET } from "../../lib/lore.js";
import { bannedList, historyBudget, localHistoryCap } from "../../lib/prompt.js";
import { SUPPORTED_LANGUAGES } from "../../lib/translate.js";

const k = (v) => `${+(v / 1000).toFixed(1)}k tokens`;
const stops = (list) => list.map((value) => ({ value, label: k(value) }));
const LORE = stops([500, 1000, 2000, 4000, 8000]);

/* The history window. On a local server it stops where the server's own
   context does, less the reply and the rest of the prompt, so the card is
   never cut off the front. Automatic (0) is most of that on a local server
   and a modest default elsewhere, where every token is paid for. Shown for a
   short card: each chat measures its own (prompt.js withPromptRoom). */
function HistoryRow({ settings, setS }) {
  "use no memo"; // reads the local server cache while drawing (historyBudget)
  const ep = endpointFor(settings);
  const { info } = useLocalServer(ep.src === "local" ? ep.base : "", ep.key);
  const cap = info?.ctx ? localHistoryCap(settings) : null;
  const max = Math.min(cap || MAX_HISTORY_TOKENS, MAX_HISTORY_TOKENS);
  const steps = [1000, 2000, 4000, 8000, 12000, 16000, 24000, 32000].filter((v) => v < max);
  return (
    <StopsRow label="Context window" stops={[{ value: 0, label: "Automatic" }, ...stops([...steps, max])]}
      value={settings.historyTokens ? Math.min(settings.historyTokens, max) : 0}
      note={[!settings.historyTokens && `about ${k(historyBudget(settings))}`, cap && `the server runs ${Math.round(info.ctx / 1024)}k`].filter(Boolean).join(" · ")}
      onChange={(historyTokens) => setS({ historyTokens })} />
  );
}

/* how replies are written, what is remembered, and what happens to them after */
export function Writing({ s, setS, update }) {
  const bans = bannedList(s.bannedPhrases).length;
  const lore = s.loreOn !== false;
  return (
    <>
      <StyleChips settings={s} onChange={(next) => update({ settings: next })} />
      <Block>
        <Fold label="Banned phrases" sub="Words the model must not use" value={bans ? `${bans} phrase${bans === 1 ? "" : "s"}` : "None"}>
          <TextArea aria-label="Banned phrases" rows={5} value={s.bannedPhrases || ""} onChange={(e) => setS({ bannedPhrases: e.target.value })} placeholder={"One per line, e.g.\nshivers down\nsmirk tugging"} />
        </Fold>
      </Block>
      <Block title="Memory">
        <HistoryRow settings={s} setS={setS} />
        <ToggleRow title="Story summary" sub="Old messages become a short note" on={s.memoryOn !== false} onClick={() => setS({ memoryOn: s.memoryOn === false })} />
        <SelectRow label="Scene tracker" sub="Who, where and when" value={s.sceneEvery ?? 4} onChange={(sceneEvery) => setS({ sceneEvery })}
          options={[{ value: 0, label: "Off" }, ...[2, 4, 8].map((n) => ({ value: n, label: `Every ${n} replies` }))]} />
        <ToggleRow title="Recall" sub="Older messages that match the newest one" on={!!s.ragOn} onClick={() => setS({ ragOn: !s.ragOn })} />
      </Block>
      <Block title="Lore">
        <ToggleRow title="Lorebooks" sub="World facts, added when they come up" on={lore} onClick={() => setS({ loreOn: !lore })} />
        {lore && <SelectRow label="Keyword search depth" value={s.loreDepth || 4} onChange={(loreDepth) => setS({ loreDepth })} options={[2, 4, 8].map((n) => ({ value: n, label: `Last ${n} messages` }))} />}
        {lore && <SelectRow label="Recursive scan" sub="An entry can bring in others" value={s.loreRecursion || 0} onChange={(loreRecursion) => setS({ loreRecursion })}
          options={[{ value: 0, label: "Off" }, { value: 1, label: "1 step" }, { value: 3, label: "3 steps" }, { value: 99, label: "No limit" }]} />}
        {lore && <StopsRow label="Lore budget per reply" stops={LORE} value={s.loreBudget || DEFAULT_LORE_BUDGET} onChange={(loreBudget) => setS({ loreBudget })} />}
      </Block>
      <Block title="Translation">
        <SelectRow label="Translate into" aria-label="Translation language" value={s.translateTargetLang || "en"} onChange={(translateTargetLang) => setS({ translateTargetLang })}
          options={SUPPORTED_LANGUAGES.filter((l) => l.code !== "auto").map((l) => ({ value: l.code, label: l.name }))} />
        <ToggleRow title="Translate new replies" on={!!s.translateReplies} onClick={() => setS({ translateReplies: !s.translateReplies })} />
      </Block>
      <Block title="Read aloud">
        <VoiceSection voiceSettings={s.voice} providers={s.providers || []} onChange={(voice) => setS({ voice })} />
      </Block>
    </>
  );
}
