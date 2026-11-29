import { createApiApp } from "../server/_core/apiApp.ts";

// Vercel Node.js serverless function entry point.
// Express handles the incoming request; do not start a persistent listener here.
const app = createApiApp();

export default app;
