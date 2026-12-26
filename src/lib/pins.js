/* ---------- a character's own model and instructions ----------

   A character or universe can hold `use: { model, style }`: its chats are
   answered by that model, or under that reply style, whatever Settings says.
   The rest of the app reads settings as always; a chat reads them through
   withPin, and what is picked inside a pinned chat is written back to the
   pin (writeSettings), so another chat never changes with it.

     model  { providerId, model }
     style  { stylePreset, customStyleId } */

import { customStyleList } from "./styles.js";
import { settingsFor } from "./api.js";

const holder = (chat) => (chat?.kind === "universe" ? ["universes", chat.universeId] : ["characters", chat?.characterId]);
export function pinOf(data, chat) {
  const [list, id] = holder(chat);
  return data[list]?.find((x) => x.id === id)?.use || null;
}

/* A pin whose provider or prompt has since been deleted counts for nothing. */
const modelPin = (settings, pin) => (pin?.model?.model && (settings.providers || []).some((p) => p.id === pin.model.providerId) ? pin.model : null);
const stylePin = (settings, pin) => (pin?.style && (pin.style.stylePreset !== "custom" || customStyleList(settings).some((s) => s.id === pin.style.customStyleId)) ? pin.style : null);

export function pinnedSettings(settings, pin) {
  const model = modelPin(settings, pin);
  const style = stylePin(settings, pin);
  const s = style ? { ...settings, stylePreset: style.stylePreset, customStyleId: style.customStyleId } : settings;
  return model ? settingsFor(s, model) : s;
}

/* The app's data as this chat reads it; the same object when nothing is pinned. */
export function withPin(data, chatId) {
  const settings = pinnedSettings(data.settings, pinOf(data, data.chats.find((c) => c.id === chatId)));
  return settings === data.settings ? data : { ...data, settings };
}

const modelOf = (s) => ({ providerId: s.activeProvider, model: (s.providers || []).find((p) => p.id === s.activeProvider)?.model || "" });
const styleOf = (s) => ({ stylePreset: s.stylePreset, customStyleId: s.customStyleId });

export function setPin(data, chat, patch) {
  const [list, id] = holder(chat);
  return { ...data, [list]: data[list].map((x) => {
    if (x.id !== id) return x;
    const { use, ...rest } = x;
    const next = Object.fromEntries(Object.entries({ ...use, ...patch }).filter(([, v]) => v));
    return Object.keys(next).length ? { ...rest, use: next } : rest;
  }) };
}

/* "Only with this character" switched on or off: on, it holds what the chat uses now. */
export const togglePin = (data, chat, key) => {
  const pin = pinOf(data, chat);
  const on = key === "model" ? modelPin(data.settings, pin) : stylePin(data.settings, pin);
  return setPin(data, chat, { [key]: on ? null : key === "model" ? modelOf(data.settings) : styleOf(data.settings) });
};
export const pinned = (settings, pin) => ({ model: !!modelPin(settings, pin), style: !!stylePin(settings, pin) });

/* Settings changed from inside a chat. `next` is the whole of them as the chat
   sees them: the pinned choices go to the pin, the rest to the app. */
export function writeSettings(data, chat, next) {
  const pin = pinOf(data, chat);
  const was = data.settings;
  const on = pinned(was, pin);
  let settings = next;
  const patch = {};
  if (on.style) {
    patch.style = styleOf(next);
    settings = { ...settings, ...styleOf(was) };
  }
  if (on.model) {
    patch.model = modelOf(next);
    settings = { ...settings, activeProvider: was.activeProvider, providers: (next.providers || []).map((p) => {
      const old = (was.providers || []).find((x) => x.id === p.id);
      return old ? { ...p, model: old.model } : p;
    }) };
  }
  const out = { ...data, settings };
  return on.style || on.model ? setPin(out, chat, patch) : out;
}
