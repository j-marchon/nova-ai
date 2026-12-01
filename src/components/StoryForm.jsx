import { useState } from "react";
import { AccBtn, Field, Modal, TextArea, TextInput } from "./ui.jsx";
import { AvatarPicker } from "./clip.jsx";
import { Group } from "./forms.jsx";
import { normalizeStory } from "../lib/storyMode.js";

/* ---------- a story card (Create → Stories) ----------

   Name, picture, the premise the model always sees, and the opening the
   document starts from. A new story starts its document from the opening;
   editing the opening later leaves the document as it is. */
export function StoryForm({ initial, onSave, onClose }) {
  const [f, setF] = useState(() => normalizeStory(initial || {}));
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const save = () => onSave(initial ? f : { ...f, text: f.opening });
  return (
    <Modal
      title={initial ? "Edit story" : "New story"}
      onClose={onClose}
      screen
      fill
      action={<AccBtn onClick={save} disabled={!f.name.trim()} className="shrink-0">Save</AccBtn>}
    >
      <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-6 lg:items-start">
        <div className="space-y-4">
          <AvatarPicker value={f.avatar || ""} onChange={(v) => set("avatar", v)} />
        </div>
        <Group title="Story">
          <Field label="Name">
            <TextInput value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="The Lisbon job" />
          </Field>
          <Field label="Tagline">
            <TextInput value={f.tagline} onChange={(e) => set("tagline", e.target.value)} placeholder="One line on the card" />
          </Field>
          <Field label="Premise">
            <TextArea rows={5} value={f.premise} onChange={(e) => set("premise", e.target.value)} placeholder="Genre, setting, characters, style. The model always sees this." />
          </Field>
          <Field label="Opening">
            <TextArea rows={6} value={f.opening} onChange={(e) => set("opening", e.target.value)} placeholder="The first lines of the story" />
          </Field>
        </Group>
      </div>
    </Modal>
  );
}
