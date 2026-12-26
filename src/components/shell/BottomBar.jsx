import { LayoutGrid, MessagesSquare, Settings as Cog } from "lucide-react";
import { useNavigationMarker } from "../motion/navigation.js";

/* the phone's tabs, in the order a swipe goes through them */
export const TABS = [
  { id: "history", label: "Chats", icon: MessagesSquare },
  { id: "create", label: "Library", icon: LayoutGrid },
  { id: "settings", label: "Settings", icon: Cog },
];

export function BottomBar({ page, onPage, needsKey }) {
  const row = useNavigationMarker(page);
  return (
    <nav className="nv-nav" aria-label="Main navigation">
      <div className="nv-nav-dock">
        <div className="nv-nav-inner" ref={row}>
          <span className="nv-nav-marker" aria-hidden />
          {TABS.map((t) => (
            <button key={t.id} type="button" onClick={() => onPage(t.id)} aria-current={page === t.id ? "page" : undefined}>
              <t.icon size={23} strokeWidth={1.7} aria-hidden="true" /><span>{t.label}</span>
              {t.id === "settings" && needsKey && <span className="nv-nav-badge nv-beacon" role="img" aria-label="No model connected yet" />}
            </button>
          ))}
        </div>
      </div>
    </nav>
  );
}
