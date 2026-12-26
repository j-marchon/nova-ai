/* The Bridge window's motion: what a skin does once when it is put on (Aero's
   clouds drift in and its bubbles rise, Holo's band of spectrum crosses),
   cards arriving, rows coming and going, presses. Web Animations only,
   transform and opacity only, and all of it ends: a window left alone draws
   nothing. Reduced motion keeps arrivals to a fade. Nothing here reads or
   changes what the Bridge does. */
(() => {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const full = () => !reduced.matches && !document.hidden;
  const EASE = "cubic-bezier(.16, 1, .3, 1)";
  let field = [];

  /* Aero: two clouds drift to their place, bubbles rise through the lake */
  function aeroField() {
    const h = document.querySelector(".frame").clientHeight;
    const host = document.querySelector(".bubbles");
    for (let n = 0; n < 9; n++) {
      const b = document.createElement("span");
      const size = 6 + ((n * 7) % 14), drift = ((n % 2) * 2 - 1) * (8 + (n * 5) % 16);
      b.className = "bubble";
      b.style.cssText = `left:${6 + ((n * 37) % 88)}%;width:${size}px;height:${size}px`;
      host.append(b);
      field.push(b.animate([
        { transform: "translate(0, 0) scale(.6)", opacity: 0 },
        { transform: `translate(${drift * .4}px, ${-h * .25}px) scale(1)`, opacity: .95, offset: .25 },
        { transform: `translate(${drift}px, ${-h * .75}px) scale(1.1)`, opacity: 0 },
      ], { duration: 6000 + n * 500, delay: n * 260, fill: "backwards", easing: "cubic-bezier(.3, .1, .6, 1)" }));
    }
    for (const [n, c] of [...document.querySelectorAll(".cloud")].entries()) {
      field.push(c.animate([{ transform: `translateX(${n ? 60 : -60}px)`, opacity: 0 }, { transform: "none" }], { duration: 7000 + n * 2000, easing: EASE }));
    }
  }

  /* Holo: the prism strips settle over the chrome and a band of spectrum crosses */
  function holoField() {
    field.push(document.querySelector(".fold").animate([
      { transform: "translate(-14px, 10px) rotate(-1.5deg) scale(1.05)" }, { transform: "none" },
    ], { duration: 6000, easing: EASE }));
    field.push(document.querySelector(".sweep").animate([
      { transform: "translateX(-100%)", opacity: 0 }, { opacity: 1, offset: .4 }, { transform: "translateX(100%)", opacity: 0 },
    ], { duration: 2600, delay: 500, easing: "cubic-bezier(.45, 0, .55, 1)" }));
  }

  function startField() {
    for (const a of field) a.cancel();
    field = [];
    document.querySelector(".bubbles").replaceChildren();
    if (!full()) return;
    const skin = document.documentElement.dataset.skin;
    if (skin === "aero") aeroField(); else if (skin === "holo") holoField();
  }

  function enter(el, delay = 0) {
    if (!el?.animate) return;
    el.animate(full() ? [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }] : [{ opacity: 0 }, { opacity: 1 }],
      { duration: full() ? 420 : 120, delay: full() ? delay : 0, easing: EASE, fill: "backwards" });
  }

  /* presses: a small give under the pointer, back with a spring */
  let pressed = null;
  const release = () => {
    if (!pressed) return;
    pressed.animate([{ transform: "scale(.965)" }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.3, 1.4, .5, 1)" });
    pressed = null;
  };
  document.addEventListener("pointerdown", (e) => {
    const el = e.target.closest("button:not(:disabled)");
    if (!el || e.button > 0 || !full()) return;
    pressed = el;
    el.animate([{ transform: "none" }, { transform: "scale(.965)" }], { duration: 90, easing: "ease-out", fill: "forwards" });
  });
  ["pointerup", "pointercancel", "blur"].forEach((n) => window.addEventListener(n, () => {
    if (pressed) { pressed.getAnimations().forEach((a) => a.cancel()); release(); }
  }, true));

  window.BridgeMotion = {
    enter,
    startField,
    /* a status change: the light comes up, the words settle */
    status(el) { enter(el); },
    count(el, value) {
      if (el.dataset.value === String(value)) return;
      const first = el.dataset.value === undefined;
      el.dataset.value = String(value);
      el.textContent = value;
      if (!first) el.animate([{ opacity: .3, transform: full() ? "translateY(4px)" : "none" }, { opacity: 1, transform: "none" }], { duration: 300, easing: EASE });
    },
    /* new rows in a list arrive; the rest stay put */
    rows(host, before) {
      let i = 0;
      for (const el of host.querySelectorAll("[data-key]")) if (!before.has(el.dataset.key)) enter(el, Math.min(i++ * 40, 200));
    },
    open(dialog) {
      dialog.showModal();
      dialog.animate(full() ? [{ opacity: 0, transform: "scale(.94) translateY(8px)" }, { opacity: 1, transform: "none" }] : [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: EASE });
    },
    close(dialog) {
      const a = dialog.animate([{ opacity: 1 }, { opacity: 0, transform: full() ? "scale(.97)" : "none" }], { duration: 160, easing: "ease-in", fill: "forwards" });
      /* closed when the fade ends, or shortly after in any case: a hidden or
         busy window can hold an animation back, and the dialog must still go */
      const done = () => { clearTimeout(late); if (dialog.open) dialog.close(); a.cancel(); };
      const late = setTimeout(done, 400);
      a.finished.then(done, done);
    },
  };

  document.querySelectorAll("main > section.card").forEach((el, n) => enter(el, Math.min(n * 45, 300)));
})();
