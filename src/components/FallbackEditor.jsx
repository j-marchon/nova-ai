import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { presetOf } from "../lib/providers.js";
import { Button, Modal, PickRow, Segmented, ToggleRow } from "./ui.jsx";
import { Fold } from "./SettingRows.jsx";
import { ModelPicker } from "./models.jsx";
import { serviceOf } from "./serviceMarks.jsx";
import { candidateKey } from "../lib/fallback.js";

/* The fallback list: models from any saved provider, tried in order or at
   random when a reply fails, is refused or comes back empty. Used in
   Settings → Connection → Fallback and as the pop-up behind the notice. */
export function FallbackEditor({ settings, setS, bare = false }) {
  const on = settings.serviceFallback !== false;
  const mode = settings.fallbackMode === "random" ? "random" : "priority";
  const list = settings.fallbackList || [];
  const providers = (settings.providers || []).filter((p) => (p.preset === "custom" || p.preset === "nova-bridge" ? !!p.base : !!p.key));
  /* null, "provider" (choosing where from), or the provider id being browsed */
  const [adding, setAdding] = useState(null);
  const save = (fallbackList) => setS({ fallbackList });
  const move = (i, by) => {
    const next = [...list];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    save(next);
  };
  const add = (providerId, model) => {
    if (list.some((e) => candidateKey(e) === candidateKey({ providerId, model }))) return;
    save([...list, { providerId, model }]);
  };
  const nameOf = (id) => { const p = (settings.providers || []).find((x) => x.id === id); return p ? (p.name || presetOf(p.preset).name) : "Removed provider"; };

  return (
    <div className="space-y-3">
      {!bare && <ToggleRow on={on} onClick={() => setS({ serviceFallback: !on })} title="Use fallback" sub="When a model fails, refuses or sends nothing" />}
      <div className={on ? "space-y-3" : "space-y-3 opacity-50 pointer-events-none"} aria-disabled={!on}>
        <Segmented
          options={[{ id: "priority", label: "In order" }, { id: "random", label: "Random" }]}
          value={mode}
          onChange={(fallbackMode) => setS({ fallbackMode })}
        />
        {list.length === 0 ? (
          <p className="nv-set-note">No models yet. Add any from your providers or Nova Bridge.</p>
        ) : (
          <ol aria-label="Fallback models">
            {list.map((e, i) => {
              const bridge = providers.find((p) => p.id === e.providerId)?.preset === "nova-bridge";
              const mark = bridge ? serviceOf(e.model) : null;
              return (
                <li key={candidateKey(e)} className="nv-fall-row">
                  <span className="nv-meta nv-num w-4">{mode === "random" ? "•" : i + 1}</span>
                  {mark && <mark.Mark size={16} />}
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm truncate">{e.model.split("/").pop()}</span>
                    <span className="nv-meta block truncate">{nameOf(e.providerId)}</span>
                  </span>
                  {mode !== "random" && <>
                    <Button size="sm" variant="ghost" icon={ArrowUp} aria-label={`Move ${e.model} up`} disabled={i === 0} onClick={() => move(i, -1)} />
                    <Button size="sm" variant="ghost" icon={ArrowDown} aria-label={`Move ${e.model} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)} />
                  </>}
                  <Button size="sm" variant="ghost" icon={X} aria-label={`Remove ${e.model}`} onClick={() => save(list.filter((_, j) => j !== i))} />
                </li>
              );
            })}
          </ol>
        )}
        <Button icon={Plus} disabled={!providers.length} onClick={() => setAdding(providers.length === 1 ? providers[0].id : "provider")}>Add a model</Button>
      </div>

      {adding === "provider" && (
        <Modal title="From which provider?" popup onClose={() => setAdding(null)}>
          <div className="space-y-2">
            {providers.map((p) => <PickRow key={p.id} onPick={() => setAdding(p.id)} title={<span className="truncate">{p.name || presetOf(p.preset).name}</span>} />)}
          </div>
        </Modal>
      )}
      {adding && adding !== "provider" && (
        <ModelPicker
          settings={settings}
          onChange={setS}
          providerId={adding}
          current=""
          title="Add a fallback model"
          onPick={(model) => add(adding, model)}
          onClose={() => setAdding(null)}
        />
      )}
    </div>
  );
}

/* Its row in Settings: the switch and the list open under it */
export function FallbackCard({ settings, setS }) {
  const on = settings.serviceFallback !== false;
  const n = (settings.fallbackList || []).length;
  return (
    <Fold label="Fallback" sub="Another model answers when one fails"
      value={!on ? "Off" : n ? `${n} model${n === 1 ? "" : "s"}` : "No models yet"}>
      <FallbackEditor settings={settings} setS={setS} />
    </Fold>
  );
}

/* the pop-up behind the fallback notice */
export function FallbackPopup({ settings, setS, onClose }) {
  return (
    <Modal title="Fallback" popup onClose={onClose}>
      <FallbackEditor settings={settings} setS={setS} />
    </Modal>
  );
}
