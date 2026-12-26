// @vitest-environment jsdom
// The shared parts of ui.jsx: menus at their button, stops on a slider, rows with a control.
import { act, createElement as h, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ActionMenu, Block, Button, Modal, PageHead, Popover, Row, Slider, topModal } from "../src/components/ui.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const Icon = () => h("svg");
let host, root;
const wide = (yes) => { window.matchMedia = (query) => ({ matches: yes && query.includes("min-width"), media: query, addEventListener() {}, removeEventListener() {} }); };
const render = (el) => act(() => root.render(el));
const settle = () => act(() => new Promise((ok) => setTimeout(ok, 250)));
const key = (k) => act(() => { document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); });
const press = (el) => act(() => { el.dispatchEvent(new Event("pointerdown", { bubbles: true })); });

beforeEach(() => { host = document.createElement("div"); host.className = "nv-root"; document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); delete window.matchMedia; });

function menu(props = {}) {
  const ran = vi.fn(), closed = vi.fn();
  const Page = () => {
    const [open, setOpen] = useState(true);
    return open && h(ActionMenu, {
      title: "Chat options", anchor: { x: 20, y: 30 }, onClose: () => { closed(); setOpen(false); },
      actions: [{ icon: Icon, label: "Delete", danger: true, run: ran }, { icon: Icon, label: "Rename", run: ran }, { icon: Icon, label: "Pin", compact: true, run: ran }], ...props,
    });
  };
  render(h(Page));
  return { ran, closed };
}

it("opens a menu at the pointer in a wide window, deleting last, arrow keys walk it", async () => {
  wide(true);
  const { ran, closed } = menu();
  const items = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')];
  expect(items.map((i) => i.textContent)).toEqual(["Rename", "Pin", "Delete"]);
  expect(document.querySelector(".nv-scrim")).toBeNull();
  key("ArrowDown"); expect(document.activeElement).toBe(items[0]);
  key("ArrowUp"); expect(document.activeElement).toBe(items[2]);
  key("Home"); expect(document.activeElement).toBe(items[0]);
  act(() => items[0].click());
  await settle();
  expect(ran).toHaveBeenCalledTimes(1);
  expect(closed).toHaveBeenCalledTimes(1);
  expect(topModal()).toBeFalsy();
});

it("closes the menu once on a press beside it, and on Escape before the dialog under it", async () => {
  wide(true);
  const first = menu();
  const catcher = document.querySelector('[role="menu"]').parentElement;
  press(catcher.firstChild); await settle();
  expect(first.closed).not.toHaveBeenCalled();
  press(catcher); press(catcher); await settle();
  expect(first.closed).toHaveBeenCalledTimes(1);

  const under = vi.fn(), over = vi.fn();
  const page = (open) => h(Modal, { title: "Under", onClose: under }, open && h(Popover, { title: "Over", anchor: { x: 5, y: 5 }, onClose: over }, "text"));
  render(page(false));
  render(page(true));
  key("Escape"); await settle();
  expect(over).toHaveBeenCalledTimes(1);
  expect(under).not.toHaveBeenCalled();
});

it("shows the same menu as a centred pop-up on a phone, and when the anchor is hidden", () => {
  wide(false);
  menu();
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(document.querySelector('.nv-sheet[aria-label="Chat options"]')).toBeTruthy();
  expect(document.querySelector(".nv-row--danger").textContent).toBe("Delete");
  wide(true);
  act(() => root.render(null));
  menu({ anchor: document.createElement("button") });
  expect(document.querySelector(".nv-sheet")).toBeTruthy();
});

it("puts a slider with stops on the nearest stop, says its word and steps by one", () => {
  const change = vi.fn();
  const stops = [{ value: .9, label: "Small" }, { value: 1, label: "Normal" }, { value: 1.2, label: "Large" }];
  render(h(Slider, { label: "Text size", value: 1.07, stops, onChange: change }));
  const input = host.querySelector('input[type="range"]');
  expect([input.value, input.max, input.getAttribute("aria-valuetext"), input.getAttribute("aria-label")]).toEqual(["1", "2", "Normal", "Text size"]);
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "2"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(change).toHaveBeenCalledExactlyOnceWith(1.2);
});

it("keeps a row and its own control apart", () => {
  const open = vi.fn(), more = vi.fn();
  render(h(Block, { title: "Chats" }, h(Row, { label: "Mara", value: "2m", onClick: open, "aria-current": "true", trailing: h(Button, { icon: Icon, variant: "icon", title: "More", "data-key": "M", onClick: more }) }), h(Row, { label: "Plain" })));
  const [main, btn] = host.querySelectorAll("button");
  expect(host.querySelectorAll("button button, a button")).toHaveLength(0);
  act(() => btn.click());
  expect(open).not.toHaveBeenCalled();
  act(() => main.click());
  expect(open).toHaveBeenCalledTimes(1);
  expect(main.getAttribute("aria-current")).toBe("true");
  // the travelling tooltip shows it, never the browser's own
  expect([btn.dataset.tip, btn.dataset.key, btn.getAttribute("aria-label"), btn.hasAttribute("title")]).toEqual(["More", "M", "More", false]);
});

it("puts a page's actions beside its title and the rest under it", () => {
  render(h(PageHead, { title: "Library", actions: h(Button, null, "Create") }, h("nav", null, "tabs")));
  expect(host.querySelector(".nv-topbar-row").textContent).toBe("LibraryCreate");
  expect(host.querySelector(".nv-topbar nav")).toBeTruthy();
});
