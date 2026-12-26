import { ChevronLeft, Globe, Search, SlidersHorizontal, Smartphone } from "lucide-react";
import { GroupPic } from "../../components/GroupPic.jsx";
import { Media } from "../../components/media.jsx";
import { Button } from "../../components/ui.jsx";

/* The bar over the conversation: who it is with, then Find, the in-chat phone
   and the chat's settings. A phone also has the way back and the picture.
   Over a picture of the chat's own (`overlay`) the bar is clear, and the name
   and the buttons each stand on a small card of their own. */
export function ChatHeader({
  wide, title, people = [], picture, isUni, busy,
  onBack, onAbout, onFind, onPhone, phoneUnread = 0, phoneOff = false, overlay = false,
}) {
  return (
    <header className={`nv-chat-header ${overlay ? "" : "nv-chat-head"}`}>
      {!wide && <Button variant="icon" size="lg" icon={ChevronLeft} onClick={onBack} aria-label="Go back" className="nv-chat-back" />}
      <button type="button" className="nv-chat-who" onClick={onAbout} tabIndex={wide ? -1 : 0} aria-label={`About this chat with ${title}`}>
        {!wide && (
          <span className="nv-chat-pic" data-morph-to="1">
            {people.filter((p) => p.src).length > 1 ? <GroupPic people={people} className="w-full h-full" />
              : picture ? <Media src={picture} alt="" thumb={160} className="w-full h-full object-cover" />
                : isUni ? <Globe size={17} strokeWidth={1.6} aria-hidden /> : null}
          </span>
        )}
        <span className="nv-chat-name nv-wide">{title}</span>
      </button>
      <div className="nv-chat-icons">
        <Button variant="icon" size={wide ? "md" : "lg"} icon={Search} onClick={onFind} aria-label="Find in chat" title="Find in chat" data-key="mod+f" />
        {onPhone && (
          <span className="relative">
            <Button variant="icon" size={wide ? "md" : "lg"} icon={Smartphone} onClick={onPhone} aria-label={phoneOff ? "In-chat phone, off" : phoneUnread ? `In-chat phone, ${phoneUnread} new` : "In-chat phone"} title={phoneOff ? "The phone is off" : "In-chat phone"} data-off={phoneOff || undefined} />
            {!phoneOff && phoneUnread > 0 && <span className="nv-chat-count nv-num" aria-hidden>{phoneUnread > 9 ? "9+" : phoneUnread}</span>}
          </span>
        )}
        <Button
          variant="icon" size={wide ? "md" : "lg"} icon={SlidersHorizontal} onClick={onAbout}
          aria-label="Chat settings" title={busy ? `Updating ${busy === "memory" ? "the story so far" : "the scene notes"}…` : "Chat settings"}
          aria-haspopup="dialog" className={`nv-chat-gear ${busy ? "nv-breathe" : ""}`}
        />
      </div>
    </header>
  );
}
