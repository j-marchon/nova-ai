import { useRef, useState } from "react";
import { FallbackCard } from "../../components/FallbackEditor.jsx";
import { LocalServerCard } from "../../components/LocalServer.jsx";
import { ModelRoles } from "../../components/ModelRoles.jsx";
import { ModelPicker, useEndpointLabel } from "../../components/models.jsx";
import { NovaBridgeCard, ProvidersPanel } from "../../components/ProvidersPanel.jsx";
import { Fold } from "../../components/SettingRows.jsx";
import { Block, Row } from "../../components/ui.jsx";
import { UsageTab } from "../../components/UsageTab.jsx";
import { hasKey } from "../../lib/api.js";
import { activeProvider, isLocalProvider, patchProvider } from "../../lib/providers.js";

/* the model in use and everything it is reached through */
export function Connection({ data, s, setS }) {
  const [picking, setPicking] = useState(false);
  const row = useRef(null);
  const endpoint = useEndpointLabel(s);
  const active = activeProvider(s);
  /* the subscriptions entry is always in the list, connected or not */
  const some = hasKey(s) || (s.providers || []).some((p) => p.preset !== "nova-bridge");
  return (
    <>
      <ProvidersPanel settings={s} onChange={setS} bridgeCard={false} />
      {some && (
        <Block>
          <div ref={row} className="nv-fold">
            <Row className="nv-set-model" label="Model" sub={hasKey(s) ? endpoint.provider : `Add your ${endpoint.provider} key first`} value={endpoint.status === "fail" ? "Not answering" : endpoint.label} onClick={() => setPicking(true)} />
          </div>
          {isLocalProvider(active) && <LocalServerCard provider={active} bridgeLan={s.bridgeLan} onChange={(patch) => setS(patchProvider(s, active.id, patch))} />}
          <FallbackCard settings={s} setS={setS} />
        </Block>
      )}
      <Block title="Your subscriptions"><NovaBridgeCard settings={s} onChange={setS} alwaysOpen /></Block>
      {some && <ModelRoles settings={s} onChange={setS} />}
      <Block><Fold label="Usage" sub="Tokens and what is left of each plan"><UsageTab data={data} /></Fold></Block>
      {picking && <ModelPicker settings={s} onChange={setS} anchor={row.current} onClose={() => setPicking(false)} />}
    </>
  );
}
