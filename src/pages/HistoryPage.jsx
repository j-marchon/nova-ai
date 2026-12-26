import { MoreHorizontal, Search, SquarePen } from "lucide-react";
import { useLongPress } from "../components/gestures.js";
import { Media } from "../components/media.jsx";
import { morphFrom } from "../components/motion/effects.js";
import { Button, EmptyState, MoreBtn, PageHead } from "../components/ui.jsx";
import { ChatList } from "../components/shell/ChatList.jsx";
import { timeOf } from "../components/shell/chats.js";
import { keyText, openCommand } from "../lib/command.js";
import { lit, useLight } from "../lib/keyLight.js";

/* The phone's Chats tab: the newest chat big, in its character's light, then
   the others. On a wide window the sidebar has the list instead.
   { data, chats (newest first), about, tools (useChatTools), openChat(id), onNew } */
export function HistoryPage({ data, chats, about, tools, openChat, onNew }) {
  const [first] = chats;
  const cover = first && about(first).target?.avatar;
  return (
    <div className="nv-page-wrap max-w-2xl">
      <PageHead mark title="Chats" actions={<>
        <button type="button" className="nv-head-btn" onClick={() => openCommand()} aria-label="Search" data-tip="Search" data-key={keyText("mod+k")}><Search size={22} strokeWidth={1.8} aria-hidden="true" /></button>
        <button type="button" className="nv-head-btn" onClick={onNew} aria-label="New chat" data-tip="New chat" data-key={keyText("mod+n")}><SquarePen size={21} strokeWidth={1.8} aria-hidden="true" /></button>
        <button type="button" className="nv-head-btn" onClick={(e) => tools.listMenu(e.currentTarget)} aria-label="All chats" data-tip="More"><MoreHorizontal size={22} strokeWidth={1.8} aria-hidden="true" /></button>
      </>} />
      {cover && <Continue chat={first} about={about(first)} onOpen={openChat} onMenu={tools.menu} />}
      {chats.length > 0
        ? <ChatList data={data} chats={cover ? chats.slice(1) : chats} about={about} morph onOpen={openChat} onMenu={tools.menu} />
        : <EmptyState title="No chats yet" subtitle="Pick a character and say something." action={<Button variant="primary" icon={SquarePen} onClick={onNew}>New chat</Button>} />}
    </div>
  );
}

function Continue({ chat, about, onOpen, onMenu }) {
  const hold = useLongPress();
  const light = useLight(about.target.avatar);
  return (
    <div
      className="nv-continue nv-hold" {...lit(light)} {...hold(() => onMenu(chat))}
      onClick={(e) => { morphFrom(e.currentTarget.querySelector(".nv-continue-pic")); onOpen(chat.id); }}
      onContextMenu={(e) => { e.preventDefault(); if (e.nativeEvent.pointerType !== "touch") onMenu(chat, { x: e.clientX, y: e.clientY }); }}
    >
      <span className="nv-continue-pic"><Media src={about.target.avatar} alt="" lazy={false} /></span>
      <button type="button" className="nv-continue-main">
        <span className="nv-continue-name nv-wide">{about.name}</span>
        <span className="nv-continue-line">{about.line}</span>
      </button>
      <span className="nv-continue-time">{timeOf(chat.updatedAt)}</span>
      <MoreBtn onClick={(e) => onMenu(chat, e.currentTarget)} label={`Options for ${about.name}`} className="nv-continue-more"><MoreHorizontal /></MoreBtn>
    </div>
  );
}
