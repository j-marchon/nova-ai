import { Plus } from "lucide-react";
import { MotionList } from "../../components/motion/MotionList.jsx";
import { Button } from "../../components/ui.jsx";
import { ChoiceRow } from "./ChoiceRow.jsx";

const firstLine = (t) => String(t || "").split("\n").find((l) => l.trim())?.trim() || "";

/* You are, in the chat's settings: every persona in a list. Tapping one plays as it in this
   chat; tapping the one in use goes back to playing as yourself. Edit and
   New open the same persona form as the Create tab (App.jsx), over this
   page, so closing it comes back here. */
export function PersonaTab({ personas, current, username = "You", onPick, onEdit, onNew, onRemove }) {
  const list = Array.isArray(personas) ? personas : [];
  const active = list.some((p) => p.id === current);
  return (
    <div className="space-y-4">
      {!active && (
        <div className="flex items-center gap-2">
          <p className="nv-sub flex-1 min-w-0">{list.length ? "Playing as yourself" : "No personas yet. You play as yourself"}: {username}.</p>
          <Button type="button" size="sm" variant="ghost" onClick={() => onPick("")}>Change name</Button>
        </div>
      )}
      {list.length > 0 && (
        <MotionList className="nv-choices">
          {list.map((p) => {
            const on = p.id === current;
            return (
              <ChoiceRow
                key={p.id}
                on={on}
                onPick={() => onPick(on ? "" : p.id)}
                pic={p.avatar || ""}
                label={p.name || "Untitled"}
                sub={firstLine(p.description) || null}
                onEdit={() => onEdit(p)}
                onRemove={() => onRemove(p)}
              />
            );
          })}
        </MotionList>
      )}
      <Button type="button" onClick={onNew} icon={Plus} className="w-full">
        New persona
      </Button>
    </div>
  );
}
