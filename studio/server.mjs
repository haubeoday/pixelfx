#!/usr/bin/env node
import { createServer } from "node:http";
import { readFile, readdir, stat } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { join, extname, normalize, sep, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = normalize(join(HERE, ".."));
const FX_DIR = join(ROOT, "src", "fx");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".md": "text/plain; charset=utf-8",
};

async function scanEffects() {
  let categoryOrder = new Map();
  try {
    const catMod = await import(pathToFileURL(join(FX_DIR, "categories.js")).href + `?t=${Date.now()}`);
    categoryOrder = new Map((catMod.categories ?? []).map((c, i) => [c.id, i]));
  } catch {
    // Fallback to alphabetical ordering
  }

  const ids = [];
  const entries = await readdir(FX_DIR, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith("_")) continue;
    const cat = entry.name;
    const files = await readdir(join(FX_DIR, cat), { withFileTypes: true });
    for (const f of files) {
      if (f.isFile() && f.name.endsWith(".js") && !f.name.startsWith("_")) {
        ids.push(`${cat}/${f.name.slice(0, -3)}`);
      }
    }
  }

  const rank = (id) => categoryOrder.get(id.split("/")[0]) ?? 999;
  ids.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return ids;
}

function findFreePort(startPort) {
  return new Promise((resolve) => {
    const tryPort = (port) => {
      const srv = createNetServer();
      srv.unref();
      srv.once("error", () => tryPort(port + 1));
      srv.listen(port, "127.0.0.1", () => {
        const assigned = srv.address().port;
        srv.close(() => resolve(assigned));
      });
    };
    tryPort(startPort);
  });
}

const requestedPort = Number(process.env.PORT || process.argv[2] || 8765);
const port = await findFreePort(Number.isFinite(requestedPort) && requestedPort > 0 ? requestedPort : 8765);

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    let pathname = decodeURIComponent(url.pathname);

    if (pathname === "/") {
      res.writeHead(302, { Location: "/studio/" });
      res.end();
      return;
    }

    if (pathname === "/api/effects") {
      const ids = await scanEffects();
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ ids, count: ids.length }));
      return;
    }

    if (pathname.endsWith("/")) pathname += "index.html";

    const filePath = normalize(join(ROOT, pathname));
    if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }

    const st = await stat(filePath).catch(() => null);
    if (!st || !st.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const body = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(body);
  } catch (err) {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(String(err?.message || err));
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`READY http://127.0.0.1:${port}/studio/`);
});
