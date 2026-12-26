import { memo } from "react";
import { Globe, MoreHorizontal, User } from "lucide-react";
import { useLongPress } from "../gestures.js";
import { GroupPic } from "../GroupPic.jsx";
import { Media } from "../media.jsx";
import { MotionList } from "../motion/MotionList.jsx";
import { morphFrom } from "../motion/effects.js";
import { MoreBtn } from "../ui.jsx";
import { dayOf, phoneNews, timeOf } from "./chats.js";

/* the picture of a chat: its character, two of a group, a globe for a world without one */
export function ChatPic({ about }) {
  const { target, people, isUni } = about;
  if (people.filter((p) => p.src).length > 1) return <GroupPic people={people} />;
  const src = target?.avatar || people.find((p) => p.src)?.src;
  const Icon = isUni ? Globe : User;
  return src ? <Media src={src} alt="" thumb={160} /> : <span className="nv-chat-nopic"><Icon size={18} strokeWidth={1.6} aria-hidden="true" /></span>;
}

/* The whole row opens the chat (a click on its button bubbles to it); its menu
   is at the "…", at the pointer with a right click, and under a held finger. */
const ChatRow = memo(function ChatRow({ chat, about, time, news, on, morph, tip, onOpen, onMenu }) {
  const hold = useLongPress();
  return (
    <div
      className="nv-row nv-row--ui nv-hold nv-chat-row"
      data-on={on ? "1" : undefined}
      {...hold(() => onMenu(chat))}
      onClick={(e) => { if (morph) morphFrom(e.currentTarget.querySelector(".nv-row-pic")); onOpen(chat.id); }}
      onContextMenu={(e) => { e.preventDefault(); if (e.nativeEvent.pointerType !== "touch") onMenu(chat, { x: e.clientX, y: e.clientY }); }}
    >
      <button type="button" className="nv-row-main" aria-current={on ? "page" : undefined} data-tip={tip ? about.name : undefined} data-tip-side="right">
        <span className="nv-row-pic"><ChatPic about={about} /></span>
        <span className="nv-row-text">
          <span className="nv-chat-top">
            <span className="nv-row-label">{about.name}</span>
            {news && <span className="nv-dot" role="img" aria-label="Something new on the phone" />}
            <span className="nv-chat-time">{time}</span>
          </span>
          <span className="nv-row-sub">{about.line}</span>
        </span>
      </button>
      <MoreBtn onClick={(e) => onMenu(chat, e.currentTarget)} label={`Options for ${about.name}`} className="nv-chat-more"><MoreHorizontal /></MoreBtn>
    </div>
  );
});

/* Chats in the order given, under the day they were last used: the desktop sidebar and the phone's Chats page.
   { data, chats, about, activeId, morph, tips, onOpen(id), onMenu(chat, anchor) }
   morph: the picture travels into the chat that opens; tips: only pictures are
   showing, so the name comes as a tooltip. */
export function ChatList({ data, chats, about, activeId, morph = false, tips = false, onOpen, onMenu }) {
  const phones = data.settings.phoneOn !== false;
  const now = Date.now();
  return (
    <MotionList className="nv-chats">
      {chats.flatMap((chat, i) => {
        const day = dayOf(chat.updatedAt, now);
        const row = <ChatRow
          key={chat.id} chat={chat} about={about(chat)} morph={morph} tip={tips}
          time={timeOf(chat.updatedAt, now)} news={phones && phoneNews(chat, data)} on={chat.id === activeId}
          onOpen={onOpen} onMenu={onMenu}
        />;
        return i && day === dayOf(chats[i - 1].updatedAt, now) ? [row] : [<h3 key={day} className="nv-label nv-chats-day"><span>{day}</span></h3>, row];
      })}
    </MotionList>
  );
}
