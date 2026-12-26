import { SelectRow, StopsRow } from "../../components/SettingRows.jsx";
import { Block, ToggleRow } from "../../components/ui.jsx";
import { normalizeBubbleScale } from "../../lib/uiScale.js";

const SIZES = [["Smallest", .8], ["Small", .9], ["Normal", 1], ["Large", 1.15], ["Larger", 1.3], ["Largest", 1.5]].map(([label, value]) => ({ label, value }));

/* what every chat looks and works like */
export function Chats({ s, setS, ap, setAp }) {
  return (
    <>
      <Block>
        <ToggleRow title="Phone in chats" sub="Messages, posts and pictures inside the story" on={s.phoneOn !== false} onClick={() => setS({ phoneOn: s.phoneOn === false })} />
        <ToggleRow title="Show what the AI is doing" sub="Off: only the thinking animation" on={ap.replyActivity !== false} onClick={() => setAp({ replyActivity: ap.replyActivity === false })} />
        <ToggleRow title="One colour per character" sub="Names and speech in group chats" on={!!s.voiceColours} onClick={() => setS({ voiceColours: !s.voiceColours })} />
      </Block>
      <Block title="Messages">
        <SelectRow label="Bubble width" value={ap.bubbles === "aligned" ? "aligned" : "full"} onChange={(bubbles) => setAp({ bubbles })}
          options={[{ value: "full", label: "Full width" }, { value: "aligned", label: "Aligned" }]} />
        <StopsRow label="Text size in chats" stops={SIZES} value={normalizeBubbleScale(ap.bubbleScale)} onChange={(v) => setAp({ bubbleScale: normalizeBubbleScale(v) })} />
      </Block>
    </>
  );
}
