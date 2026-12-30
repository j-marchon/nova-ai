/* One drawing for each stage of a reply, moving in a way of its own
   (styles/motion.css): sending flies off, reading runs down a page, thinking
   sends sparks round, writing lays down a line. The words beside it say
   which; the drawing is hidden from screen readers. */
const ART = {
  sending: <><g className="nv-ph-plane"><path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5Z" /></g><g className="nv-ph-trail"><path d="M2.5 17.500h4M4 21h5" /></g></>,
  reading: <><path d="M5 3h10l4 4v14H5Z" opacity=".45" /><path d="M8.5 9h5M8.5 13h7M8.5 17h6" opacity=".55" /><g className="nv-ph-scan"><path d="M3 6h18" /></g></>,
  thinking: <><path className="nv-ph-core" d="M12 7.500c.6 2.8 1.7 3.9 4.5 4.5-2.8.6-3.9 1.7-4.5 4.5-.6-2.8-1.7-3.9-4.5-4.5 2.8-.6 3.9-1.7 4.5-4.500Z" fill="currentColor" /><g className="nv-ph-orbit"><circle cx="12" cy="2.5" r="1.4" fill="currentColor" /><circle cx="20.2" cy="16.75" r="1.1" fill="currentColor" opacity=".65" /><circle cx="3.8" cy="16.75" r=".9" fill="currentColor" opacity=".4" /></g></>,
  writing: <><path className="nv-ph-line" d="M3 21h18" /><g className="nv-ph-pen"><path d="m5 17 1-4L15.5 3.500a2.1 2.1 0 0 1 3 3L9 16Z" /></g></>,
};

export function PhaseSign({ phase, size = 18, className = "" }) {
  return (
    <svg className={`nv-phase ${className}`} data-phase={phase} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ART[phase] || ART.sending}
    </svg>
  );
}
