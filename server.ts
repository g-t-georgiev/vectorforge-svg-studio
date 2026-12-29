import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite-plus";
import { createApiApp } from "./src/server/apiRouter.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = createApiApp();

  const isProd =
    process.env.NODE_ENV === "production" && fs.existsSync(path.join(__dirname, "dist"));
  // The dev server (Vite middleware) stays on loopback unless HOST is set explicitly;
  // production binds all interfaces so it works inside containers.
  const host = process.env.HOST || (isProd ? "0.0.0.0" : "127.0.0.1");

  if (isProd) {
    const distPath = path.join(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, host, () => {
    console.log(`VectorForge SVG Studio server listening on http://${host}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
