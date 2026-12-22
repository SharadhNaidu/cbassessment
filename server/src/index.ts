import express from "express";

const port = Number(process.env.PORT ?? 3000);
const app = express();

app.disable("x-powered-by");

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.listen(port, "127.0.0.1", (error) => {
  if (error) {
    console.error(`Could not start on port ${port}: ${error.message}`);
    process.exit(1);
  }
  console.log(`Server running at http://localhost:${port}`);
});
