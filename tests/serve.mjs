import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png" };

export function createStaticServer(prefix = "/", override) {
  return createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      if (!pathname.startsWith(prefix)) throw new Error("Outside mount");
      const relative = pathname.slice(prefix.length) || "index.html";
      if (await override?.(relative, response)) return;
      const path = resolve(root, relative);
      const type = types[extname(path)];
      if (!path.startsWith(resolve(root) + sep) || !type || !(await stat(path)).isFile()) {
        throw new Error("Not a static asset");
      }
      response.writeHead(200, { "Content-Type": type + (type.startsWith("text/") ? "; charset=utf-8" : ""),
        "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
      createReadStream(path).pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? 8080);
  createStaticServer(process.argv[3] ?? "/").listen(port, "127.0.0.1", () => {
    console.log("Serving on http://127.0.0.1:" + port + (process.argv[3] ?? "/"));
  });
}
