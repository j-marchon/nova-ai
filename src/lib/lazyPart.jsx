import { lazy, Suspense, useState } from "react";

/* A part of a screen that comes in its own file, drawn when it is first used.
   Once `preload()` has run it renders straight away: React.lazy would still
   suspend on its first render. Each mount picks once, so a part that started
   lazy is never remounted. */
export function lazyPart(load, name) {
  let Ready = null;
  const preload = () => load().then((m) => (Ready = m[name]));
  const Lazy = lazy(() => preload().then((C) => ({ default: C })));
  function Part(props) {
    const [C] = useState(() => Ready || Lazy);
    return <Suspense fallback={null}><C {...props} /></Suspense>;
  }
  Part.preload = preload;
  return Part;
}
