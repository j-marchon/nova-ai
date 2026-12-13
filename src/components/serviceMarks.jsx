import { useId } from "react";

/* ---------- Nova Bridge's subscription services ----------

   Each Bridge model id starts with its service ("claude/…"). The picker
   shows the service's mark and its colour instead of the name in brackets;
   the one place brand colour is allowed (nova-ui, Dark mode / Pop-ups). */

const ClaudeMark = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
    <g stroke="#D97757" strokeWidth="2.4" strokeLinecap="round">
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i * Math.PI) / 6, r = i % 2 ? 7.5 : 10;
        return <line key={i} x1={12 + 2.2 * Math.cos(a)} y1={12 + 2.2 * Math.sin(a)} x2={12 + r * Math.cos(a)} y2={12 + r * Math.sin(a)} />;
      })}
    </g>
  </svg>
);

const ChatGptMark = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0" fill="none" stroke="#10A37F" strokeWidth="1.9">
    {[0, 60, 120].map((r) => <ellipse key={r} cx="12" cy="12" rx="9.2" ry="4.4" transform={`rotate(${r} 12 12)`} />)}
  </svg>
);

const GeminiMark = ({ size = 16 }) => {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#4796E3" /><stop offset=".55" stopColor="#9177C7" /><stop offset="1" stopColor="#CA6673" />
        </linearGradient>
      </defs>
      <path d="M12 2C12 7.5 16.5 12 22 12C16.5 12 12 16.5 12 22C12 16.5 7.5 12 2 12C7.5 12 12 7.5 12 2Z" fill={`url(#${id})`} />
    </svg>
  );
};

const AntigravityMark = ({ size = 16 }) => {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4285F4" /><stop offset=".35" stopColor="#EA4335" /><stop offset=".65" stopColor="#FBBC04" /><stop offset="1" stopColor="#34A853" />
        </linearGradient>
      </defs>
      <path d="M3.5 20C3.5 12 7.5 4 12 4C16.5 4 20.5 12 20.5 20" fill="none" stroke={`url(#${id})`} strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
};

/* a plain shield: Hoplite's name, not its logo */
const HopliteMark = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
    <path d="M12 2.5 19.5 5.5V11c0 4.6-3.1 8.6-7.5 10.5C7.6 19.6 4.5 15.6 4.5 11V5.5L12 2.5Z" fill="#C8553D" />
    <path d="M12 6v12" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity=".85" />
  </svg>
);

/* a plain monogram: Zed's name, not its logo */
const ZedMark = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
    <circle cx="12" cy="12" r="10" fill="#2F6FEB" />
    <path d="M8 8h8l-8 8h8" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const OpenCodeMark = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
    <rect x="2" y="2" width="20" height="20" rx="5" fill="#3B3B3B" />
    <rect x="7.5" y="7" width="9" height="10" fill="none" stroke="#fff" strokeWidth="2" />
  </svg>
);
const KiloMark = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
    <rect x="2" y="2" width="20" height="20" rx="5" fill="#E6CF3A" />
    <path d="M8.5 7v10M15.5 7l-5 5 5 5" fill="none" stroke="#1d1d1d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const SERVICES = {
  claude: { id: "claude", name: "Claude", color: "#D97757", Mark: ClaudeMark },
  openai: { id: "openai", name: "ChatGPT", color: "#10A37F", Mark: ChatGptMark },
  "gemini-web": { id: "gemini-web", name: "Gemini", color: "#9177C7", Mark: GeminiMark },
  antigravity: { id: "antigravity", name: "Antigravity", color: "#4285F4", Mark: AntigravityMark },
  hoplite: { id: "hoplite", name: "Hoplite", color: "#C8553D", Mark: HopliteMark },
  zed: { id: "zed", name: "Zed", color: "#2F6FEB", Mark: ZedMark },
  opencode: { id: "opencode", name: "OpenCode", color: "#8C8C8C", Mark: OpenCodeMark },
  kilo: { id: "kilo", name: "Kilo", color: "#E6CF3A", Mark: KiloMark },
};

/* the service a Bridge model id belongs to, or null */
export const serviceOf = (id) => SERVICES[String(id || "").split("/")[0]] || null;
