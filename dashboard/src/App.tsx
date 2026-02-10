import { useState, useEffect, useCallback } from "react";

// Use relative /api so Vite proxies to backend — avoids CORS and "HTTP request failed"
const isLocalDev =
  typeof window !== "undefined" &&
  (window.location?.hostname === "localhost" || window.location?.hostname === "127.0.0.1");
const API_BASE =
  (typeof window !== "undefined" && (window as unknown as { __API_BASE__?: string }).__API_BASE__) || "/api";

interface Store {
  storeId: string;
  status: "Provisioning" | "Ready" | "Failed";
  storeUrl: string;
  createdAt: string;
  type: string;
}

function formatDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString();
}

function statusClass(s: string): string {
  const v = s.toLowerCase();
  if (v === "ready") return "status--ready";
  if (v === "failed") return "status--failed";
  return "status--provisioning";
}

// URL pattern for local dev (nip.io). Only treat as "demo only" when store is not Ready.
const isDemoStoreUrl = (url: string) => /127\.0\.0\.1\.nip\.io|localhost.*nip\.io/i.test(url);
const isDemoOnlyLink = (s: Store) => isDemoStoreUrl(s.storeUrl) && s.status !== "Ready";

export default function App() {
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createType, setCreateType] = useState<"woocommerce" | "medusa">("woocommerce");
  const [demoStoreNotice, setDemoStoreNotice] = useState<string | null>(null);

  const fetchStores = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/stores`);
      if (!res.ok) throw new Error("Failed to fetch stores");
      const data = await res.json();
      setStores(Array.isArray(data) ? data : []);
      setError(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Network error";
      setError(
        isLocalDev && (msg === "Failed to fetch" || msg === "Network error")
          ? "Can't reach backend. Start it: cd backend && npm run dev"
          : msg
      );
      setStores([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStores();
    const t = setInterval(fetchStores, 5000);
    return () => clearInterval(t);
  }, [fetchStores]);

  async function createStore() {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/stores`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: createType, name: "My Store" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Create failed");
        return;
      }
      setModalOpen(false);
      await fetchStores();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Request failed";
      setError(
        isLocalDev && (msg === "Failed to fetch" || msg === "Request failed")
          ? "Can't reach backend. Start it: cd backend && npm run dev"
          : msg
      );
    } finally {
      setCreating(false);
    }
  }

  async function deleteStore(storeId: string) {
    if (!confirm(`Delete store ${storeId}? All resources will be removed.`)) return;
    try {
      const res = await fetch(`${API_BASE}/stores/${storeId}`, { method: "DELETE" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d?.error || "Delete failed");
        return;
      }
      await fetchStores();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    }
  }

  return (
    <div className="app">
      <header className="header">
        <h1>Store Provisioning Dashboard</h1>
        <button type="button" className="btn-primary" onClick={() => setModalOpen(true)}>
          Create New Store
        </button>
      </header>

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <p className="empty">Loading stores…</p>
      ) : stores.length === 0 ? (
        <div className="empty">
          <p>No stores yet. Click “Create New Store” to provision a WooCommerce store.</p>
          <p className="refresh-hint">Stores are created in isolated Kubernetes namespaces.</p>
        </div>
      ) : (
        <div className="stores-list">
          {stores.map((s) => (
            <div key={s.storeId} className="store-card">
              <div>
                <div className="store-id">{s.storeId}</div>
                <div className="store-meta">
                  {s.storeUrl && (
                    isDemoOnlyLink(s) ? (
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setDemoStoreNotice(s.storeId)}
                        style={{ background: "none", border: "none", padding: 0, color: "var(--accent)", cursor: "pointer", textDecoration: "underline", font: "inherit" }}
                      >
                        {s.storeUrl}
                      </button>
                    ) : (
                      <a href={s.storeUrl} target="_blank" rel="noopener noreferrer">
                        {s.storeUrl}
                      </a>
                    )
                  )}
                  {" · "}
                  Created {formatDate(s.createdAt)} · {s.type}
                </div>
              </div>
                <span className={`status ${statusClass(s.status)}`}>{s.status}</span>
              <div className="actions">
                {s.status === "Ready" && (
                  isDemoOnlyLink(s) ? (
                    <button type="button" className="btn-primary" style={{ padding: "0.35rem 0.75rem", fontSize: "0.8rem" }} onClick={() => setDemoStoreNotice(s.storeId)}>
                      Open Store
                    </button>
                  ) : (
                    <a href={s.storeUrl} target="_blank" rel="noopener noreferrer" className="btn-primary" style={{ padding: "0.35rem 0.75rem", fontSize: "0.8rem" }}>
                      Open Store
                    </a>
                  )
                )}
                <button type="button" className="btn-danger" onClick={() => deleteStore(s.storeId)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="refresh-hint" style={{ marginTop: "1rem" }}>
        List auto-refreshes every 5s. After creating a store, wait until status is “Ready” then open the store URL to place an order.
      </p>

      {demoStoreNotice && (
        <div className="modal-overlay" onClick={() => setDemoStoreNotice(null)} role="dialog" aria-modal="true">
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Store link (demo only)</h2>
            <p>Store <strong>{demoStoreNotice}</strong> was created in <strong>demo mode</strong>. No WordPress or WooCommerce is running, so the store URL does not open a real site.</p>
            <p className="refresh-hint">To get a working store link, run the backend with a real Kubernetes cluster (e.g. Minikube) and create a store there. The Helm chart will deploy WordPress and an ingress so <code>store-xxx.127.0.0.1.nip.io</code> opens the store.</p>
            <div className="modal-actions">
              <button type="button" className="btn-primary" onClick={() => setDemoStoreNotice(null)}>OK</button>
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="modal-overlay" onClick={() => !creating && setModalOpen(false)} role="dialog" aria-modal="true">
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Create New Store</h2>
            <div className="form-group">
              <label>Store type</label>
              <select value={createType} onChange={(e) => setCreateType(e.target.value as "woocommerce" | "medusa")}>
                <option value="woocommerce">WooCommerce (WordPress + WooCommerce)</option>
                <option value="medusa">Medusa (stubbed in Round 1)</option>
              </select>
            </div>
            {createType === "medusa" && (
              <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                Medusa is not implemented in Round 1. You can still submit; the API will return 501.
              </p>
            )}
            <div className="modal-actions">
              <button type="button" onClick={() => !creating && setModalOpen(false)} disabled={creating}>
                Cancel
              </button>
              <button type="button" className="btn-primary" onClick={createStore} disabled={creating}>
                {creating ? "Creating…" : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
