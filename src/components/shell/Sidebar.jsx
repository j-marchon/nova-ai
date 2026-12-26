import { useEffect, useRef } from "react";
import { LayoutGrid, MoreHorizontal, PanelLeft, Search, Settings as Cog, SquarePen, Upload } from "lucide-react";
import { openCommand, keyText } from "../../lib/command.js";
import { MoreBtn, NovaMark } from "../ui.jsx";
import { ChatList } from "./ChatList.jsx";

function Item({ icon: Icon, label, keys, closed, on, badge, className = "", onClick }) {
  return (
    <button
      type="button" className={`nv-side-item ${className}`} onClick={onClick} aria-label={badge ? `${label}, ${badge}` : label}
      aria-current={on ? "page" : undefined} aria-keyshortcuts={keys && keys.replace("mod", "Control").replace(",", "Comma")}
      data-tip={closed ? label : undefined} data-key={closed && keys ? keyText(keys) : undefined} data-tip-side="right"
    >
      <Icon aria-hidden="true" />
      <span className="nv-side-label">{label}</span>
      {badge ? <span className="nv-dot nv-side-dot" /> : keys && <kbd>{keyText(keys)}</kbd>}
    </button>
  );
}

/* The left of a wide window, always there: 64px of icons and pictures, or
   284px once opened. A click on the mark also goes to the Library. The Library, a chat, a
   story or Settings is open at its right. */
export function Sidebar({ data, chats, about, tools, page, activeChatId, closed, onToggle, onNew, onPage, onOpen, needsKey }) {
  const list = useRef(null);
  const current = page === "chat" ? activeChatId : null;
  /* the open chat is in view, however it was opened */
  useEffect(() => { if (current) list.current?.querySelector('[data-on="1"]')?.scrollIntoView?.({ block: "nearest" }); }, [current]);
  const toggle = closed ? "Open the sidebar" : "Close the sidebar";
  return (
    <nav className="nv-side" aria-label="Main navigation">
      <div className="nv-nav-dock">
        <div className="nv-rail-brand">
          {/* not a button to the eye or the keyboard: Library, below, is that */}
          <span className="nv-side-brand" onClick={() => onPage("create")}><NovaMark size={30} /></span>
          <button type="button" className="nv-side-fold" onClick={onToggle} aria-expanded={!closed} aria-label={toggle} data-tip={toggle} data-key={keyText("mod+b")} data-tip-side="right"><PanelLeft aria-hidden="true" /></button>
        </div>
        <Item icon={LayoutGrid} label="Library" className="nv-side-lib" closed={closed} on={page === "create" || page === "story"} onClick={() => onPage("create")} />
        <Item icon={SquarePen} label="New chat" keys="mod+n" closed={closed} onClick={onNew} />
        <Item icon={Search} label="Search" keys="mod+k" closed={closed} onClick={() => openCommand()} />
        <div className="nv-side-head">
          <h2 className="nv-label">Chats</h2>
          <MoreBtn onClick={(e) => tools.listMenu(e.currentTarget)} label="All chats" className="nv-side-more"><MoreHorizontal /></MoreBtn>
        </div>
        <div className="nv-side-list" ref={list}>
          {chats.length
            ? <ChatList data={data} chats={chats} about={about} activeId={current} tips={closed} onOpen={onOpen} onMenu={tools.menu} />
            : <p className="nv-side-none nv-sub">Your chats will be listed here.</p>}
        </div>
        <div className="nv-side-foot">
          <Item icon={Upload} label="Import a chat" closed={closed} onClick={() => tools.pickFile()} />
          <Item icon={Cog} label="Settings" className="nv-side-set" closed={closed} on={page === "settings"} badge={needsKey ? "no model connected yet" : ""} onClick={() => onPage("settings")} />
        </div>
      </div>
    </nav>
  );
}
