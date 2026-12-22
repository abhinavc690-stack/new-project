// Optional local server: static files plus the same Groq proxy as Netlify.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import groq from "./netlify/functions/groq.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.PORT || 8000);
const publicFiles = { "/": "index.html", "/index.html": "index.html", "/styles.css": "styles.css", "/app.js": "app.js", "/voice.js": "voice.js", "/avatar-check.js": "avatar-check.js", "/config.js": "config.js", "/actions.js": "actions.js", "/avatar.glb": "avatar.glb" };
const mime = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8" };

try {
  for (const line of (await readFile(join(root, ".env"), "utf8")).split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
} catch {}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost:" + port);
  if (url.pathname === "/api/groq") {
    let body = "";
    for await (const chunk of req) { body += chunk; if (body.length > 40000) break; }
    const response = await groq(new Request(url, { method: req.method, headers: req.headers, body: req.method === "POST" ? body : undefined }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    return res.end(await response.text());
  }
  const file = publicFiles[url.pathname];
  if (!file) { res.writeHead(404); return res.end("Not found"); }
  res.writeHead(200, { "Content-Type": mime[extname(file)], "X-Content-Type-Options": "nosniff" });
  res.end(await readFile(join(root, file)));
}).listen(port, "127.0.0.1", () => console.log("TalkingHead AI Workbench → http://localhost:" + port));
