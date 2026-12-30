/* URL normalizes IPv4 and IPv6 literals before the range checks. */
export function localHost(host) {
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".ts.net")) return true;
  if (host.startsWith("[")) return host === "[::1]" || /^\[(?:f[cd][\da-f]{2}|fe[89ab][\da-f]):/i.test(host);
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false;
  const [a, b] = host.split(".").map(Number);
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
}

export class ProviderAddressError extends Error {}

export function checkProviderUrl(address) {
  let url;
  try { url = new URL(address); } catch {}
  if (!url || url.username || url.password || !(url.protocol === "https:" || (url.protocol === "http:" && localHost(url.hostname)))) {
    throw new ProviderAddressError("Use HTTPS for remote providers. HTTP is available for localhost and private network addresses.");
  }
}

export function nativePlugins() {
  const cap = globalThis.window?.Capacitor;
  return cap?.isNativePlatform?.() ? cap.Plugins || null : null;
}

export const abortError = () => new DOMException("Aborted", "AbortError");
export const NULL_BODY = new Set([101, 204, 205, 304]);
let streamIds = 0;

/* A real streamed Response from NovaHttpPlugin. The plugin resolves once the
   status and headers are in, then sends the body as "chunk" events (whole
   lines, newlines kept) and finishes with "end" or "error". Listeners go in
   before the request starts so no early chunk is missed; Stop disconnects
   the native connection. */
export async function nativeStream(plugin, url, init) {
  const { signal } = init;
  if (signal?.aborted) throw abortError();
  const id = `${Date.now().toString(36)}-${++streamIds}`;
  const encoder = new TextEncoder();
  const cancel = () => Promise.resolve(plugin.cancel({ id })).catch(() => {});
  let controller;
  let finished = false;
  let rejectHead;
  const headAborted = new Promise((_, reject) => { rejectHead = reject; });
  headAborted.catch(() => {});

  const finish = (last) => {
    if (finished) return;
    finished = true;
    signal?.removeEventListener("abort", onAbort);
    for (const l of listeners) Promise.resolve(l).then((h) => h?.remove?.()).catch(() => {});
    try { last?.(); } catch {}
  };
  const onAbort = () => {
    cancel();
    rejectHead(abortError());
    finish(() => controller.error(abortError()));
  };

  const body = new ReadableStream({
    start(c) { controller = c; },
    cancel() { if (!finished) { cancel(); finish(); } },
  });
  const listeners = [
    plugin.addListener("chunk", (e) => { if (e?.id === id && !finished) controller.enqueue(encoder.encode(e.text ?? "")); }),
    plugin.addListener("end", (e) => { if (e?.id === id) finish(() => controller.close()); }),
    plugin.addListener("error", (e) => {
      if (e?.id === id) finish(() => controller.error(new TypeError(e.message || "Network request failed")));
    }),
  ];
  await Promise.all(listeners);
  signal?.addEventListener("abort", onAbort, { once: true });
  if (signal?.aborted) { onAbort(); throw abortError(); }

  let head;
  try {
    head = await Promise.race([
      plugin.stream({ id, url, method: init.method || "GET", headers: Object.fromEntries(new Headers(init.headers || {})), body: init.body ?? null }),
      headAborted,
    ]);
  } catch (e) {
    finish();
    if (e?.name === "AbortError" || signal?.aborted) throw abortError();
    /* shaped like fetch's own failure, so callers word it the same way */
    throw new TypeError(e?.message || "Network request failed");
  }
  const status = Number(head?.status) || 0;
  return new Response(NULL_BODY.has(status) ? null : body, { status, headers: head?.headers || {} });
}

export async function providerFetch(url, options) {
  checkProviderUrl(url);
  const init = { ...options, redirect: "error" };
  try {
    return await fetch(url, init);
  } catch (e) {
    /* a home server without CORS headers (PolyStrata): the Android app asks natively.
       The desktop app adds the headers itself (desktop/main.cjs). */
    const plugin = String(url).startsWith("http:") && nativePlugins()?.NovaHttp;
    if (!plugin || e.name === "AbortError" || !(init.body == null || typeof init.body === "string")) throw e;
    return nativeStream(plugin, String(url), init);
  }
}
