import path from "node:path";
import express from "express";
import { createInsights, listServices } from "./insights.ts";

const port = Number(process.env.PORT ?? 3000);
const root = path.resolve(import.meta.dirname, "../..");
const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(root, "server/data"));
const siteDir = path.resolve(process.env.SITE_DIR ?? path.join(root, "site/dist"));
const publicDir = path.join(dataDir, "public");
const forever = { immutable: true, maxAge: "1y" } as const;
const app = express();

app.disable("x-powered-by");

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use(
  "/api",
  await createInsights({
    dataDir,
    enginePath: path.resolve(process.env.ENGINE_PATH ?? path.join(root, "engine/target/wasm32-unknown-unknown/release/engine.wasm")),
    services: listServices(process.env.DEEPSEEK_API_KEY, process.env.SARVAM_API_KEY, process.env.DEEPSEEK_URL, process.env.SARVAM_URL),
    dailyLimit: Number(process.env.AI_DAILY_LIMIT ?? 0.08),
    totalLimit: Number(process.env.AI_TOTAL_LIMIT ?? 0.5),
  }),
);

app.get("/data/:file", (req, res, next) => {
  const { file } = req.params;
  if (!/^(core|details)\.[0-9a-f]{12}\.bin$/.test(file)) return next();
  res.type("application/octet-stream").vary("Accept-Encoding");
  const packed = req.acceptsEncodings("br") === "br";
  if (packed) res.set("Content-Encoding", "br");
  res.sendFile(packed ? `${file}.br` : file, { root: publicDir, ...forever }, (error) => {
    if (!error || res.headersSent) return;
    res.removeHeader("Content-Encoding");
    next();
  });
});

app.use("/assets", express.static(path.join(siteDir, "assets"), { ...forever, index: false }));
app.use(express.static(siteDir, { setHeaders: (res) => res.set("Cache-Control", "no-cache") }));

app.listen(port, "127.0.0.1", (error) => {
  if (error) {
    console.error(`Could not start on port ${port}: ${error.message}`);
    process.exit(1);
  }
  console.log(`Server running at http://localhost:${port}`);
});
