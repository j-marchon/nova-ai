/* Model servers on this computer or the home network often send no CORS headers
   (PolyStrata only for origins listed in its config), so the page could not read
   them. Add the headers to their answers; a server that sends its own is left alone. */
function homeHost(host) {
  if (host === "localhost" || host === "[::1]" || host.endsWith(".local") || host.endsWith(".ts.net")) return true;
  if (/^\[(f[cd][\da-f]{2}|fe[89ab][\da-f]):/i.test(host)) return true;
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)[\d.]+$/.test(host);
}

function allowLocalServers(session, origin) {
  session.webRequest.onHeadersReceived({ urls: ["http://*/*"] }, (d, done) => {
    const url = new URL(d.url);
    const headers = { ...d.responseHeaders };
    if (url.origin === origin || !homeHost(url.hostname) || Object.keys(headers).some((k) => k.toLowerCase() === "access-control-allow-origin")) return done({});
    headers["Access-Control-Allow-Origin"] = [origin];
    headers["Access-Control-Allow-Methods"] = ["GET, POST, DELETE, OPTIONS"];
    headers["Access-Control-Allow-Headers"] = ["authorization, content-type, x-api-key, anthropic-version, anthropic-beta"];
    done({ responseHeaders: headers, ...(d.method === "OPTIONS" ? { statusLine: "HTTP/1.1 204 No Content" } : {}) });
  });
}

module.exports = { allowLocalServers, homeHost };
