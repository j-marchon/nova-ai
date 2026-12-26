import React from "react";
import { useChatTools } from "../src/components/shell/chatTools.jsx";
import { newestFirst } from "../src/components/shell/chats.js";
import { HistoryPage } from "../src/pages/HistoryPage.jsx";

/* the Chats page with its menus, wired as App.jsx does it */
export function ChatsList({ data, update, openChat = () => {} }) {
  const { about, tools, node } = useChatTools({ data, update, openChat });
  return <><HistoryPage data={data} chats={newestFirst(data.chats)} about={about} tools={tools} openChat={openChat} onNew={() => {}} />{node}</>;
}
