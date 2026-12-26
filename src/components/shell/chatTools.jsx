import { useMemo, useRef, useState } from "react";
import { Download, Pencil, Trash2, Upload } from "lucide-react";
import { ActionMenu, Button, Modal, TextInput } from "../ui.jsx";
import { useStableActions } from "../stable.js";
import { userNameOf } from "../../lib/data.js";
import { fileSafe, saveFile } from "../../lib/cards.js";
import { chatFromImport, chatToJsonl, readChatJsonl } from "../../lib/chatFile.js";
import { showToast, undoToast } from "../../lib/toast.js";
import { undoPatch } from "../../lib/undo.js";
import { describer } from "./chats.js";
import { useWide } from "../../lib/wide.js";

const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/* What can be done with a chat and with all of them, for every list that shows
   them. Returns { about, tools, node }: `about(chat)` is its name, picture and
   last line; `tools` never changes; `node` holds the menus and dialogs and is
   drawn once. `menu(chat, anchor)`, `listMenu(anchor)`, `rename(chat)`,
   `exportChat(chat)`, `remove(chat)`, `pickFile()`, `clear()`. */
export function useChatTools({ data, update, openChat }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const about = useMemo(() => describer(data), [data.characters, data.universes]);
  const [open, setOpen] = useState(null); // { kind: chat | list | rename | clear, chat, anchor }
  const wide = useWide();
  const file = useRef(null);

  /* Gone at once, with Undo for a few seconds; clearing every chat still asks
     first, and can be undone too. */
  const removeChats = (keep, label) => {
    const before = data;
    const patch = { chats: data.chats.filter(keep) };
    update(patch);
    undoToast(label, () => update((d) => undoPatch(d, before, patch)));
  };

  /* SillyTavern .jsonl both ways (chatFile.js). An import joins the card of
     the same name, which has to exist here first. */
  const importChat = async (picked) => {
    if (!picked) return;
    try {
      const parsed = readChatJsonl(await picked.text());
      const chat = chatFromImport(parsed, data.characters);
      if (!chat) {
        showToast(`This chat is with ${parsed.characterName || "a character"} who is not in your library. Import their card first, then the chat.`, { tone: "warn", ms: 12000 });
        return;
      }
      update((d) => ({ ...d, chats: [...d.chats, chat] }));
      const left = parsed.skipped ? ` ${many(parsed.skipped, "damaged line")} ${parsed.skipped === 1 ? "was" : "were"} left out.` : "";
      showToast(`Imported ${many(chat.messages.length, "message")} with ${parsed.characterName}.${left}`, { ms: 10000, action: { label: "Open", run: () => openChat(chat.id) } });
    } catch (e) {
      showToast(e?.message || "Could not read that file.", { tone: "warn", ms: 10000 });
    }
  };

  const tools = useStableActions({
    menu: (chat, anchor) => setOpen({ kind: "chat", chat, anchor }),
    listMenu: (anchor) => setOpen({ kind: "list", anchor }),
    rename: (chat) => setOpen({ kind: "rename", chat }),
    clear: () => setOpen({ kind: "clear" }),
    pickFile: () => file.current?.click(),
    remove: (chat) => removeChats((x) => x.id !== chat.id, `Chat with ${about(chat).who} deleted`),
    exportChat: async (chat) => {
      const { who, name } = about(chat);
      const persona = data.personas.find((p) => p.id === chat.personaId);
      try {
        const where = await saveFile(`${fileSafe(name)}.jsonl`, chatToJsonl(chat, { user: userNameOf(data, chat, persona), char: who }), "application/jsonl");
        showToast(`Saved to ${where}`);
      } catch (e) {
        showToast(`Could not save: ${e?.message || e}`, { tone: "warn" });
      }
    },
  });

  const close = () => setOpen(null);
  const node = (
    <>
      <input
        ref={file}
        type="file"
        accept=".jsonl,application/jsonl,application/json,text/plain"
        className="hidden"
        data-testid="chat-import-input"
        aria-label="Import a chat"
        onChange={(e) => { importChat(e.target.files?.[0]); e.target.value = ""; }}
      />
      {open?.kind === "chat" && (
        <ActionMenu
          title={about(open.chat).name} anchor={open.anchor} onClose={() => setOpen((o) => (o?.kind === "chat" ? null : o))}
          actions={[
            { icon: Pencil, label: "Rename", run: () => tools.rename(open.chat) },
            { icon: Download, label: "Export", run: () => tools.exportChat(open.chat) },
            { icon: Trash2, label: "Delete chat", danger: true, sub: many(open.chat.messages.length, "message"), run: () => tools.remove(open.chat) },
          ]}
        />
      )}
      {open?.kind === "list" && (
        <ActionMenu
          title="Chats" anchor={open.anchor} onClose={() => setOpen((o) => (o?.kind === "list" ? null : o))}
          actions={[
            /* a wide window has it at the foot of the sidebar; with no chats it is the only row, so the menu is never empty */
            ...(wide && data.chats.length ? [] : [{ icon: Upload, label: "Import a chat", run: () => tools.pickFile() }]),
            ...(data.chats.length ? [{ icon: Trash2, label: "Clear all chats", danger: true, run: () => tools.clear() }] : []),
          ]}
        />
      )}
      {open?.kind === "rename" && (
        <RenameChat
          initial={open.chat.title || ""} placeholder={about(open.chat).cast || about(open.chat).who} onClose={close}
          onSave={(title) => { update((d) => ({ ...d, chats: d.chats.map((c) => (c.id === open.chat.id ? { ...c, title } : c)) })); close(); }}
        />
      )}
      {open?.kind === "clear" && (
        <Modal title="Clear all chats" onClose={close}>
          <p className="nv-sub">Delete {data.chats.length === 1 ? "your one chat" : `all ${data.chats.length} chats`}? Your characters, universes, personas and lorebooks stay.</p>
          <div className="flex items-center gap-2 mt-5">
            <Button onClick={close} className="flex-1">Cancel</Button>
            <Button variant="danger" onClick={() => { removeChats(() => false, `${many(data.chats.length, "chat")} deleted`); close(); }} className="flex-1">Delete all</Button>
          </div>
        </Modal>
      )}
    </>
  );
  return { about, tools, node };
}

/* an empty name gives the chat its character's name back */
function RenameChat({ initial, placeholder, onSave, onClose }) {
  const [name, setName] = useState(initial);
  return (
    <Modal title="Rename chat" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(name.trim()); }}>
        <TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} placeholder={placeholder} aria-label="Name of the chat" maxLength={120} />
        <div className="flex items-center justify-end gap-2 mt-5">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">Save</Button>
        </div>
      </form>
    </Modal>
  );
}
