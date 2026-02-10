import { Router, Request, Response } from "express";
import { listStores, createStore, deleteStore, getStoreStatus } from "../lib/k8s-store";

export const storesRouter = Router();

const MAX_STORES = parseInt(process.env.MAX_STORES || "50", 10);

storesRouter.get("/", async (_req: Request, res: Response) => {
  try {
    const stores = await listStores();
    res.json(stores);
  } catch (err) {
    console.error("List stores error:", err);
    // Return empty list on any error so dashboard always loads (e.g. no K8s cluster locally)
    res.json([]);
  }
});

storesRouter.get("/:id", async (req: Request, res: Response) => {
  try {
    const status = await getStoreStatus(req.params.id);
    if (!status) return res.status(404).json({ error: "Store not found" });
    res.json(status);
  } catch (err) {
    console.error("Get store error:", err);
    res.status(500).json({ error: "Failed to get store" });
  }
});

storesRouter.post("/", async (req: Request, res: Response) => {
  const { name, type = "woocommerce" } = req.body || {};
  if (type !== "woocommerce" && type !== "medusa") {
    return res.status(400).json({ error: "type must be woocommerce or medusa" });
  }
  if (type === "medusa") {
    return res.status(501).json({
      error: "Medusa is not implemented in Round 1. Use woocommerce.",
      storeId: null,
      status: "Failed",
    });
  }

  try {
    const stores = await listStores();
    if (stores.length >= MAX_STORES) {
      return res.status(429).json({
        error: `Maximum stores (${MAX_STORES}) reached`,
        storeId: null,
        status: "Failed",
      });
    }

    const result = await createStore({ name: name || "Store", type: "woocommerce" });
    res.status(202).json(result);
  } catch (err) {
    console.error("Create store error:", err);
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to create store",
      storeId: null,
      status: "Failed",
    });
  }
});

storesRouter.delete("/:id", async (req: Request, res: Response) => {
  try {
    await deleteStore(req.params.id);
    res.status(200).json({ message: "Store deleted", storeId: req.params.id });
  } catch (err) {
    console.error("Delete store error:", err);
    if (err instanceof Error && err.message.includes("not found")) {
      return res.status(404).json({ error: "Store not found" });
    }
    res.status(500).json({ error: "Failed to delete store" });
  }
});
