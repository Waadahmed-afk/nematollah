import "dotenv/config";
import express, { type Express } from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { verifyAuthenticationDatabase } from "../db";
import { hasValidSessionSecret } from "../auth/config";

/** Shared API middleware used by the local server and Vercel's serverless function. */
export function createApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.get("/api/ready", async (_req, res) => {
    const configured = hasValidSessionSecret();
    const database = await verifyAuthenticationDatabase();
    res.status(configured && database ? 200 : 503).json({
      ok: configured && database,
      checks: { sessionConfiguration: configured, authenticationDatabase: database },
    });
  });
  registerStorageProxy(app);
  registerOAuthRoutes(app);
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // API requests must never fall back to Vite/SPA HTML.
  app.use("/api", (_req, res) => res.status(404).json({ error: "API endpoint not found" }));
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const malformed = err instanceof SyntaxError && "body" in err;
    if (malformed) return res.status(400).json({ error: "Invalid JSON request body" });
    console.error("[API] Unhandled request error", err);
    return res.status(500).json({ error: "Internal API error" });
  });
  return app;
}

