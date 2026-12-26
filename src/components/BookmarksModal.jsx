import { MotionList } from "./motion/MotionList.jsx";
import React, { useState } from "react";
import { ArrowDown, GitBranch, Trash2 } from "lucide-react";
import { AccBtn, Button, Modal, TextInput } from "./ui.jsx";
import { timeAgo } from "../lib/util.js";
import { tidyRP } from "../lib/text.js";

/**
 * BookmarksModal provides:
 * 1. An overview of saved checkpoints and bookmarks for this story.
 * 2. Ability to jump directly to any bookmarked message.
 * 3. Ability to branch the chat into a new storyline starting from any checkpoint.
 * 4. A form to create a new bookmark at the latest or a target message.
 */
export function BookmarksModal({
  chat,
  characterName = "Character",
  targetMessage = null,
  onClose,
  onJump,
  onBranch,
  onAddBookmark,
  onDeleteBookmark,
  bare = false,
}) {
  const messages = Array.isArray(chat?.messages) ? chat.messages : [];
  const bookmarks = Array.isArray(chat?.bookmarks) ? chat.bookmarks : [];

  // Default target is the passed targetMessage or the latest message
  const defaultTarget = targetMessage || (messages.length > 0 ? messages[messages.length - 1] : null);
  const [selectedMsgId, setSelectedMsgId] = useState(defaultTarget?.id || "");
  const [label, setLabel] = useState("");

  const currentTargetMsg = messages.find((m) => m.id === selectedMsgId) || defaultTarget;
  const currentTargetIdx = currentTargetMsg ? messages.findIndex((m) => m.id === currentTargetMsg.id) : -1;

  const handleAdd = () => {
    if (!selectedMsgId && defaultTarget?.id) {
      setSelectedMsgId(defaultTarget.id);
    }
    const msgId = selectedMsgId || defaultTarget?.id;
    if (!msgId) return;

    const cleanLabel = label.trim() || "Checkpoint";
    onAddBookmark?.({ messageId: msgId, label: cleanLabel });
    setLabel("");
  };

  const getMessageSnippet = (msg) => {
    if (!msg) return "";
    const clean = tidyRP(msg.content || "");
    return clean.length > 130 ? clean.slice(0, 127) + "..." : clean;
  };

  const who = (m) => m.speaker || (m.role === "user" ? "You" : characterName);
  const body = (
      <div className="space-y-6">
        {!currentTargetMsg ? (
          <p className="nv-sub">No messages to bookmark yet.</p>
        ) : (
          <div className="space-y-2">
            <p className="nv-label">Message {currentTargetIdx + 1} of {messages.length}</p>
            <p className="nv-sub line-clamp-2">{who(currentTargetMsg)}: {getMessageSnippet(currentTargetMsg)}</p>
            <div className="flex items-center gap-2">
              <TextInput
                placeholder="A name for this place"
                aria-label="Bookmark name"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAdd();
                  }
                }}
                className="flex-1 min-w-0"
              />
              <AccBtn type="button" onClick={handleAdd} className="shrink-0">Bookmark</AccBtn>
            </div>
          </div>
        )}

        {bookmarks.length > 0 && (
          <div>
            <p className="nv-label">Saved</p>
            <MotionList>
              {bookmarks.map((bm) => {
                const msgIdx = messages.findIndex((m) => m.id === bm.messageId);
                const msg = messages[msgIdx];
                return (
                  <div key={bm.id} className="nv-cast-row">
                    <div className="flex items-center gap-1">
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-medium truncate">{bm.label || "Checkpoint"}</p>
                        <p className="nv-meta">{timeAgo(bm.createdAt)}{msg ? `, message ${msgIdx + 1}` : ""}</p>
                      </div>
                      {msg && <Button type="button" variant="icon" icon={ArrowDown} onClick={() => onJump?.(bm)} title="Go to this message" aria-label="Jump" />}
                      <Button type="button" variant="icon" icon={GitBranch} onClick={() => onBranch?.(bm)} title="New chat from here" aria-label="Branch" />
                      <Button type="button" variant="icon" icon={Trash2} onClick={() => onDeleteBookmark?.(bm.id)} title="Delete bookmark" aria-label="Delete bookmark" />
                    </div>
                    <p className="nv-sub line-clamp-2 mt-1">{msg ? `${who(msg)}: ${getMessageSnippet(msg)}` : "Message no longer in the chat"}</p>
                  </div>
                );
              })}
            </MotionList>
          </div>
        )}
      </div>
  );
  return bare ? body : <Modal title="Bookmarks" onClose={onClose}>{body}</Modal>;
}
