// Serve the landing and the app from one origin, the way the static host will:
//   /            site/index.html (the landing)
//   /dashboard/  the built app (site/dashboard), hash routes
//   /v1/*        proxied to the relayer (UNSEEN_RELAYER_URL, default http://127.0.0.1:8787)
//
//   node scripts/site/serve.mjs [port]

import { createServer, request } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../../site");
const PORT = Number(process.argv[2] ?? 4174);
const RELAYER = new URL(process.env.UNSEEN_RELAYER_URL ?? "http://127.0.0.1:8787");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".json": "application/json", ".woff2": "font/woff2", ".ttf": "font/ttf", ".png": "image/png", ".txt": "text/plain",
};

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname.startsWith("/v1/")) {
    const up = request(
      { host: RELAYER.hostname, port: RELAYER.port, path: url.pathname + url.search, method: req.method, headers: { ...req.headers, host: RELAYER.host, "x-forwarded-for": req.socket.remoteAddress ?? "" } },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      },
    );
    up.on("error", () => {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: "RELAYER_DOWN", message: "The relayer is not running." } }));
    });
    req.pipe(up);
    return;
  }
  if (url.pathname === "/dashboard" || url.pathname === "/app") {
    res.writeHead(301, { location: "/dashboard/" });
    return res.end();
  }
  let file = normalize(join(ROOT, decodeURIComponent(url.pathname)));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end();
  }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) {
    res.writeHead(404, { "content-type": "text/plain" });
    return res.end("Not found");
  }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log(`landing + app on http://127.0.0.1:${PORT}  (relayer ${RELAYER.origin})`));
