import express from "express";
import { storesRouter } from "./routes/stores";
import { healthRouter } from "./routes/health";

const app = express();
app.use(express.json());

// CORS for dashboard (including preflight for POST)
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

app.get("/", (_req, res) => {
  res.json({
    message: "Store Orchestrator API",
    endpoints: { health: "/health", stores: "/api/stores" },
  });
});

app.use("/health", healthRouter);
app.use("/api/stores", storesRouter);

// If something (e.g. misconfigured KUBECONFIG) hits this server as if it were the Kubernetes API, respond clearly
app.all("/api/v1/*", (_req, res) => {
  res.status(404).json({
    error: "This is the Store Orchestrator API, not the Kubernetes API.",
    hint: "Use /health and /api/stores. If you see this from the backend, your KUBECONFIG may point at this server (port 8080). Unset KUBECONFIG for local dev.",
    endpoints: { health: "/health", stores: "/api/stores" },
  });
});

const PORT = parseInt(process.env.PORT || "8080", 10);
app.listen(PORT, () => {
  console.log(`Orchestrator listening on port ${PORT}`);
});
