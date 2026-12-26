import { Check, Pencil } from "lucide-react";
import { Button, ConfirmDelete, Row } from "../../components/ui.jsx";

/* One of a list where one can be on, with its Edit and Delete beside it:
   personas and note presets. */
export function ChoiceRow({ on, pic, label, sub, onPick, onEdit, onRemove }) {
  return (
    <Row className="nv-choice" pic={pic} label={label} sub={sub} onClick={onPick} aria-pressed={on} data-on={on ? "1" : undefined}
      trailing={(
        <>
          {on && <Check size={17} className="text-[var(--nv-key)]" aria-hidden="true" />}
          <Button type="button" variant="icon" icon={Pencil} onClick={onEdit} aria-label={`Edit ${label}`} title={`Edit ${label}`} />
          <ConfirmDelete label={label} onConfirm={onRemove} />
        </>
      )} />
  );
}
