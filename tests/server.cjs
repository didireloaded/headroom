// Serve the real PWA with Firebase emulators, including service-worker cache requests.
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs/promises");
const esbuild = require("esbuild");
(async () => {
  const bundle = await esbuild.build({
    entryPoints: ["src/cloud.js"], bundle: true,
    define: { EMULATORS: "true" }, write: false,
  });
  const root = path.resolve("dist");
  const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".wasm": "application/wasm" };
  http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      if (pathname === "/cloud.js") {
        res.setHeader("Content-Type", "text/javascript");
        return res.end(bundle.outputFiles[0].contents);
      }
      const file = path.resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));
      if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
      const bytes = await fs.readFile(file);
      res.setHeader("Content-Type", types[path.extname(file)] || "application/octet-stream");
      res.end(bytes);
    } catch { res.writeHead(404); res.end(); }
  }).listen(8194, "127.0.0.1", () => console.log("Emulator PWA at http://127.0.0.1:8194"));
})();
