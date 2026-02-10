import * as k8s from "@kubernetes/client-node";
import { exec } from "child_process";
import { promisify } from "util";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { v4 as uuidv4 } from "uuid";

const execAsync = promisify(exec);

const STORE_LABEL = "app=store-provisioning";
const STORE_ID_LABEL_KEY = "store-id";
const STORE_TYPE_LABEL_KEY = "store-type";

// Charts live at repo root: c:\Urumi Assignment\charts\store-woocommerce
// __dirname is backend/src/lib (ts-node) or backend/dist/lib (compiled),
// so we go up three levels to reach the repo root.
const CHARTS_PATH =
  process.env.CHARTS_PATH || path.join(__dirname, "..", "..", "..", "charts", "store-woocommerce");
const DOMAIN_BASE = process.env.DOMAIN_BASE || "127.0.0.1.nip.io";
const STORAGE_CLASS = process.env.STORAGE_CLASS || "";
const INGRESS_CLASS = process.env.INGRESS_CLASS || "nginx";

const BACKEND_PORT = parseInt(process.env.PORT || "8080", 10);

function getKubeConfig(): k8s.KubeConfig {
  const kc = new k8s.KubeConfig();
  if (process.env.KUBECONFIG) {
    kc.loadFromFile(process.env.KUBECONFIG);
  } else {
    kc.loadFromDefault();
  }
  return kc;
}

/** If kubeconfig points at this server (localhost:8080), skip K8s to avoid "orchestrator API not Kubernetes API" */
function isKubeConfigPointingAtThisServer(): boolean {
  try {
    const kc = getKubeConfig();
    const cluster = kc.getCurrentCluster();
    if (!cluster?.server) return false;
    const server = cluster.server.replace(/\/$/, "").toLowerCase();
    return (
      server === `http://localhost:${BACKEND_PORT}` ||
      server === `http://127.0.0.1:${BACKEND_PORT}` ||
      server === `https://localhost:${BACKEND_PORT}` ||
      server === `https://127.0.0.1:${BACKEND_PORT}`
    );
  } catch {
    return false;
  }
}

function getCoreV1Api(): k8s.CoreV1Api {
  return getKubeConfig().makeApiClient(k8s.CoreV1Api);
}

function getAppsV1Api(): k8s.AppsV1Api {
  return getKubeConfig().makeApiClient(k8s.AppsV1Api);
}

function getBatchV1Api(): k8s.BatchV1Api {
  return getKubeConfig().makeApiClient(k8s.BatchV1Api);
}

function shortId(): string {
  return uuidv4().replace(/-/g, "").slice(0, 8);
}

export interface StoreInfo {
  storeId: string;
  status: "Provisioning" | "Ready" | "Failed";
  storeUrl: string;
  createdAt: string;
  type: string;
}

function shouldSkipK8s(): boolean {
  if (process.env.SKIP_K8S === "1" || process.env.NO_KUBERNETES === "1") return true;
  return isKubeConfigPointingAtThisServer();
}

// Demo stores when no real Kubernetes cluster (so Create works and list shows them)
const demoStores: StoreInfo[] = [];

export async function listStores(): Promise<StoreInfo[]> {
  if (shouldSkipK8s()) {
    return [...demoStores].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  }
  const k8sApi = getCoreV1Api();
  const res = await k8sApi.listNamespace(undefined, undefined, undefined, undefined, STORE_LABEL);
  const stores: StoreInfo[] = [];
  for (const ns of res.body.items) {
    const storeId = ns.metadata?.labels?.[STORE_ID_LABEL_KEY] || ns.metadata?.name || "";
    const type = ns.metadata?.labels?.[STORE_TYPE_LABEL_KEY] || "woocommerce";
    const rawCreated = ns.metadata?.creationTimestamp;
    const createdAt = rawCreated == null ? "" : typeof rawCreated === "string" ? rawCreated : rawCreated.toISOString();
    const status = await getStatusInNamespace(storeId, ns.metadata?.name || "");
    const storeUrl = type === "woocommerce"
      ? `http://${storeId}.${DOMAIN_BASE}`
      : `http://${storeId}.${DOMAIN_BASE}`;
    stores.push({
      storeId,
      status,
      storeUrl,
      createdAt,
      type,
    });
  }
  stores.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  return stores;
}

export async function getStoreStatus(storeId: string): Promise<StoreInfo | null> {
  if (shouldSkipK8s()) {
    return demoStores.find((s) => s.storeId === storeId) ?? null;
  }
  const k8sApi = getCoreV1Api();
  try {
    const ns = await k8sApi.readNamespace(storeId);
    const type = ns.body.metadata?.labels?.[STORE_TYPE_LABEL_KEY] || "woocommerce";
    const status = await getStatusInNamespace(storeId, storeId);
    const rawCreated = ns.body.metadata?.creationTimestamp;
    const createdAt = rawCreated == null ? "" : typeof rawCreated === "string" ? rawCreated : rawCreated.toISOString();
    return {
      storeId,
      status,
      storeUrl: `http://${storeId}.${DOMAIN_BASE}`,
      createdAt,
      type,
    };
  } catch {
    return null;
  }
}

async function getStatusInNamespace(storeId: string, namespace: string): Promise<"Provisioning" | "Ready" | "Failed"> {
  const batchApi = getBatchV1Api();
  const appsApi = getAppsV1Api();

  try {
    const [jobsRes, deploymentsRes] = await Promise.all([
      batchApi.listNamespacedJob(namespace, undefined, undefined, undefined, undefined, "app=woocommerce-setup"),
      appsApi.listNamespacedDeployment(namespace, undefined, undefined, undefined, undefined, "app=wordpress"),
    ]);

    const job = jobsRes.body.items[0];
    const deployment = deploymentsRes.body.items[0];

    const deploymentReady = (deployment?.status?.readyReplicas ?? 0) > 0;
    const jobFailed =
      job?.status?.failed &&
      (job.status.failed > 0 || job.status.conditions?.some((c) => c.type === "Failed"));

    // If the app is up (WordPress ready), treat the store as Ready unless the setup job explicitly failed.
    if (deploymentReady) {
      if (jobFailed) return "Failed";
      return "Ready";
    }

    // If the job failed before the deployment became ready, mark as Failed.
    if (jobFailed) {
      return "Failed";
    }

    // Otherwise we're still provisioning (job running / pending or deployment starting).
    return "Provisioning";
  } catch {
    return "Provisioning";
  }
}

export async function createStore(params: { name: string; type: "woocommerce" }): Promise<{ storeId: string; status: string; storeUrl: string }> {
  if (shouldSkipK8s()) {
    const storeId = `store-${shortId()}`;
    const storeUrl = `http://${storeId}.${DOMAIN_BASE}`;
    const createdAt = new Date().toISOString();
    demoStores.push({
      storeId,
      status: "Provisioning",
      storeUrl,
      createdAt,
      type: params.type,
    });
    return { storeId, status: "Provisioning", storeUrl };
  }
  const storeId = `store-${shortId()}`;
  const namespace = storeId;

  const k8sApi = getCoreV1Api();
  await k8sApi.createNamespace({
    metadata: {
      name: namespace,
      labels: {
        "app": "store-provisioning",
        [STORE_ID_LABEL_KEY]: storeId,
        [STORE_TYPE_LABEL_KEY]: params.type,
      },
    },
  });

  // Run Helm in background so we can return 202 immediately
  runHelmInstall(storeId, namespace, params.type).catch((err) => {
    console.error(`Helm install failed for ${storeId}:`, err);
  });

  return {
    storeId,
    status: "Provisioning",
    storeUrl: `http://${storeId}.${DOMAIN_BASE}`,
  };
}

async function runHelmInstall(storeId: string, namespace: string, type: string): Promise<void> {
  if (type !== "woocommerce") return;

  const mysqlRoot = `mysql-${shortId()}`;
  const mysqlPass = `wp-${shortId()}`;
  const wpPass = `admin-${shortId()}`;

  const valuesObj = {
    storeId,
    domainBase: DOMAIN_BASE,
    tls: false,
    ingressClass: INGRESS_CLASS,
    storageClass: STORAGE_CLASS || undefined,
    mysqlRootPassword: mysqlRoot,
    mysqlPassword: mysqlPass,
    mysqlUser: "wpuser",
    mysqlDatabase: "wordpress",
    wordpressAdminUser: "admin",
    wordpressAdminPassword: wpPass,
    wordpressAdminEmail: "admin@example.com",
  };

  const valuesPath = path.join(os.tmpdir(), `values-${storeId}.yaml`);
  const valuesYaml = toYaml(valuesObj);
  fs.mkdirSync(path.dirname(valuesPath), { recursive: true });
  fs.writeFileSync(valuesPath, valuesYaml, "utf8");

  try {
    // Quote paths so Windows spaces (e.g. "C:\Urumi Assignment\...") don't break the command
    const helmCmd = `helm upgrade --install ${storeId} "${CHARTS_PATH}" -n ${namespace} -f "${valuesPath}" --wait --timeout 10m`;
    await execAsync(helmCmd, {
      env: { ...process.env },
      maxBuffer: 10 * 1024 * 1024,
    });
  } finally {
    try { fs.unlinkSync(valuesPath); } catch { /* ignore */ }
  }
}

function toYaml(obj: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (typeof v === "string") {
      lines.push(`${k}: "${v.replace(/"/g, '\\"')}"`);
    } else if (typeof v === "boolean") {
      lines.push(`${k}: ${v}`);
    } else if (typeof v === "object" && v !== null) {
      lines.push(`${k}:`);
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) {
        lines.push(`  ${k2}: ${v2}`);
      }
    } else {
      lines.push(`${k}: ${v}`);
    }
  }
  return lines.join("\n");
}

export async function deleteStore(storeId: string): Promise<void> {
  if (shouldSkipK8s()) {
    const idx = demoStores.findIndex((s) => s.storeId === storeId);
    if (idx === -1) throw new Error("Store not found");
    demoStores.splice(idx, 1);
    return;
  }
  const k8sApi = getCoreV1Api();
  try {
    await k8sApi.readNamespace(storeId);
  } catch {
    throw new Error("Store not found");
  }

  try {
    await execAsync(`helm uninstall ${storeId} -n ${storeId} --wait --timeout 2m`, {
      env: { ...process.env },
      maxBuffer: 2 * 1024 * 1024,
    });
  } catch (err) {
    console.warn("Helm uninstall failed (namespace may still be deleted):", err);
  }

  await k8sApi.deleteNamespace(storeId, undefined, undefined, undefined, undefined, "Background");
}
