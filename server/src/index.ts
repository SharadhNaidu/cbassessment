import path from "node:path";
import express from "express";
import { createInsights } from "./insights.ts";

const port = Number(process.env.PORT ?? 3000);
const root = path.resolve(import.meta.dirname, "../..");
const app = express();

app.disable("x-powered-by");

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use(
  "/api",
  await createInsights({
    dataDir: path.resolve(process.env.DATA_DIR ?? path.join(root, "server/data")),
    enginePath: path.resolve(process.env.ENGINE_PATH ?? path.join(root, "engine/target/wasm32-unknown-unknown/release/engine.wasm")),
    apiKey: process.env.DEEPSEEK_API_KEY,
    apiUrl: process.env.DEEPSEEK_URL ?? "https://api.deepseek.com",
    dailyLimit: Number(process.env.AI_DAILY_LIMIT ?? 0.08),
    totalLimit: Number(process.env.AI_TOTAL_LIMIT ?? 0.5),
  }),
);

app.listen(port, "127.0.0.1", (error) => {
  if (error) {
    console.error(`Could not start on port ${port}: ${error.message}`);
    process.exit(1);
  }
  console.log(`Server running at http://localhost:${port}`);
});
