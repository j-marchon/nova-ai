import { Modal } from "../ui.jsx";
import { keyText, useAllCommands } from "../../lib/command.js";

/* the desktop window's own keys (desktop/main.cjs) */
const WINDOW = [["Zoom in", "mod+="], ["Zoom out", "mod+-"], ["Normal size", "mod+0"], ["Full screen", "F11"], ["Reload", "mod+r"], ["Nova Bridge window", "mod+shift+b"]];

/* every key that works right now (Ctrl+/) */
export function Shortcuts({ onClose }) {
  const all = useAllCommands();
  const groups = new Map(); // heading → label → its keys
  for (const c of all) {
    if (!c.key) continue;
    const at = c.group || "On this page";
    if (!groups.has(at)) groups.set(at, new Map());
    const keys = groups.get(at);
    keys.set(c.label, [...(keys.get(c.label) || []), c.key]);
  }
  if (window.novaDesktop) groups.set("The window", new Map(WINDOW.map(([label, key]) => [label, [key]])));
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <div className="grid gap-5">
        {[...groups].map(([title, rows]) => (
          <section key={title} aria-label={title}>
            <h3 className="nv-label mb-1.5">{title}</h3>
            <dl className="nv-keys">{[...rows].map(([label, keys]) => <div key={label}><dt>{label}</dt><dd>{keys.map((k) => <kbd key={k}>{keyText(k)}</kbd>)}</dd></div>)}</dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
