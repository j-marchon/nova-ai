import { useState } from "react";
import { EditorPage, EditorPicture, TextField } from "./EditorPage.jsx";
import { useEdited } from "./ui.jsx";
import { normalizeStory } from "../lib/storyMode.js";

/* ---------- a story card (Create → Stories) ----------

   Name, picture, the premise the model always sees, and the opening the
   document starts from. A new story starts its document from the opening;
   editing the opening later leaves the document as it is. */
export function StoryForm({ initial, onSave, onClose }) {
  const [f, setF] = useState(() => normalizeStory(initial || {}));
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  return (
    <EditorPage
      title={f.name.trim() || (initial ? "Edit story" : "New story")}
      dirty={useEdited(f)}
      onClose={onClose}
      onSave={() => onSave(initial ? f : { ...f, text: f.opening })}
      canSave={!!f.name.trim()}
    >
      <EditorPicture value={f.avatar || ""} onChange={set("avatar")} />
      <TextField line label="Name" value={f.name} onChange={set("name")} placeholder="The Lisbon job" />
      <TextField line label="Tagline" value={f.tagline} onChange={set("tagline")} placeholder="One line on the card" />
      <TextField label="Premise" rows={6} value={f.premise} onChange={set("premise")} placeholder="Genre, setting, characters, style. The model always sees this." />
      <TextField label="Opening" rows={8} value={f.opening} onChange={set("opening")} placeholder="The first lines of the story"
        hint={initial ? "The story you already have stays as it is. Start over from the opening is in its settings." : undefined} />
    </EditorPage>
  );
}
