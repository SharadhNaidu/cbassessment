import { createReadStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import preact from "@preact/preset-vite";
import { createServer, defineConfig, type Connect, type Plugin, type ViteDevServer } from "vite";

const root = import.meta.dirname;
const dataDir = path.resolve(process.env.PUBLIC_DATA_DIR ?? path.join(root, "../server/data/public"));

const apiUrl = process.env.API_URL ?? "http://127.0.0.1:3000";

const serveData: Connect.NextHandleFunction = (request, response, next) => {
  const name = request.url?.match(/^\/data\/([\w.-]+)$/)?.[1];
  const file = name && path.join(dataDir, name);
  if (!file || !existsSync(file)) return next();
  response.setHeader("Content-Type", name.endsWith(".json") ? "application/json" : "application/octet-stream");
  createReadStream(file).pipe(response);
};

async function readFirstView() {
  const manifestPath = path.join(dataDir, "manifest.json");
  if (!existsSync(manifestPath)) throw new Error(`No packed data in ${dataDir}. Run the import and pack steps first.`);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const summary = JSON.parse(await readFile(path.join(dataDir, manifest.summary.file), "utf8"));
  return { manifest, summary };
}

function firstView(): Plugin {
  let devServer: ViteDevServer | undefined;
  return {
    name: "first-view",
    configureServer(server) {
      devServer = server;
      server.middlewares.use(serveData);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveData);
    },
    async transformIndexHtml(html) {
      const view = await readFirstView();
      const renderer = devServer ?? (await createServer({ root, configFile: false, appType: "custom", server: { middlewareMode: true, ws: false }, plugins: [preact()], logLevel: "error" }));
      try {
        const { renderPage } = await renderer.ssrLoadModule("/src/prerender.tsx");
        const json = JSON.stringify(view).replaceAll("<", "\\u003c");
        return html
          .replace("<!--page-->", () => renderPage(view))
          .replace("<!--first-view-->", () => `<script id="first-view" type="application/json">${json}</script>`);
      } finally {
        if (renderer !== devServer) await renderer.close();
      }
    },
  };
}

export default defineConfig({
  plugins: [preact(), firstView()],
  server: { fs: { allow: [path.resolve(root, "..")] }, proxy: { "/api": apiUrl } },
  preview: { proxy: { "/api": apiUrl } },
  build: { target: "es2022", assetsInlineLimit: 0 },
});
