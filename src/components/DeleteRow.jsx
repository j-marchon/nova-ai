import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Row } from "./ui.jsx";

/* The last row of a page: the first tap asks, the second deletes. */
export function DeleteRow({ label, onConfirm }) {
  const [arm, setArm] = useState(false);
  useEffect(() => {
    if (!arm) return;
    const t = setTimeout(() => setArm(false), 3000);
    return () => clearTimeout(t);
  }, [arm]);
  return <Row danger icon={Trash2} label={arm ? "Tap again to delete" : label} onClick={() => (arm ? onConfirm() : setArm(true))} />;
}
