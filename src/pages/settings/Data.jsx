import { ChevronRight, ShieldCheck, Trash2 } from "lucide-react";
import { BackupPanel } from "../../components/BackupPanel.jsx";
import { useChatTools } from "../../components/shell/chatTools.jsx";
import { SyncPanel } from "../../components/SyncPanel.jsx";
import { Block, Row } from "../../components/ui.jsx";

export function Data({ data, update }) {
  const { tools, node } = useChatTools({ data, update, openChat: () => {} });
  const n = data.chats?.length || 0;
  return (
    <>
      <BackupPanel data={data} update={update} />
      <SyncPanel data={data} update={update} />
      <Block>
        <a href="./privacy.html" target="_blank" rel="noopener noreferrer" className="nv-row--ui nv-set-link">
          <ShieldCheck className="nv-row-icon" strokeWidth={1.7} aria-hidden="true" /><span className="nv-row-label flex-1">Privacy and local data</span><ChevronRight className="nv-row-chevron" aria-hidden="true" />
        </a>
        {n > 0 && <Row danger icon={Trash2} label="Clear all chats" sub={`${n} chat${n === 1 ? "" : "s"} on this device`} chevron={false} onClick={() => tools.clear()} />}
      </Block>
      {node}
    </>
  );
}
