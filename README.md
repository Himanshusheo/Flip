# Store Provisioning Platform — Urumi Round 1

A Kubernetes-native store provisioning platform that runs on local Kubernetes (Kind / k3d / Minikube) and deploys to production (e.g. k3s on a VPS) using the same Helm charts with configuration-only changes.

## Features

- **React Dashboard**: List stores, create new store (WooCommerce), delete store
- **Per-store isolation**: One Kubernetes namespace per store; each store gets its own WordPress + MySQL (WooCommerce) or stubbed Medusa
- **Helm-based**: Platform chart (dashboard + orchestrator) and store chart (WooCommerce); local vs prod via `values-local.yaml` / `values-prod.yaml`
- **End-to-end**: Create store → wait for Ready → open store URL → add to cart → checkout (COD) → confirm order in WooCommerce admin

## Prerequisites

- **Docker** (for building images and running Kind)
- **kubectl**
- **Helm 3**
- **Kind** (or k3d / Minikube) for local cluster
- **Node.js 18+** (for building dashboard and backend locally)

## Local setup (Kind)

### 1. Create cluster and install ingress

```bash
# Create Kind cluster
kind create cluster --name store-platform

# Install NGINX Ingress (required for store and dashboard URLs)
kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/main/deploy/static/provider/kind/deploy.yaml
# Wait until ingress controller is ready
kubectl wait -n ingress-nginx --for=condition=ready pod -l app.kubernetes.io/component=controller --timeout=120s
```

### 2. Build and load images (from repo root)

Images must be available in the cluster. With Kind, load local images:

```bash
# Build images (from repo root)
docker build -t store-dashboard:latest -f dashboard/Dockerfile .
docker build -t store-orchestrator:latest -f backend/Dockerfile .

# Load into Kind
kind load docker-image store-dashboard:latest --name store-platform
kind load docker-image store-orchestrator:latest --name store-platform
```

### 3. Install platform with Helm

```bash
# Create namespace and install platform
helm install platform ./charts/platform -f values-local.yaml -n platform --create-namespace
```

### 4. Access the dashboard

**Local domain approach**: We use **nip.io** so that `*.127.0.0.1.nip.io` resolves to `127.0.0.1`. The Kind Ingress controller typically exposes port 80 on localhost.

- **Dashboard**: http://dashboard.127.0.0.1.nip.io  
  (If that doesn’t resolve, try port-forward: `kubectl port-forward -n ingress-nginx svc/ingress-nginx-controller 8080:80` and use http://dashboard.127.0.0.1.nip.io:8080 or map 80 in your Kind config.)

If you use **Minikube**, run `minikube tunnel` and use the Minikube IP with nip.io (e.g. `dashboard.<minikube-ip>.nip.io`). For **k3d**, ensure the ingress port is bound (e.g. `k3d cluster create --port 80:80@loadbalancer`) and use http://dashboard.127.0.0.1.nip.io.

## How to create a store and place an order

1. Open the **Dashboard** (e.g. http://dashboard.127.0.0.1.nip.io).
2. Click **Create New Store**, choose **WooCommerce**, then **Create**.
3. Wait until the store status is **Ready** (list auto-refreshes every 5s; provisioning usually takes 3–5 minutes).
4. Click **Open Store** or the store URL (e.g. http://store-xxxxxxxx.127.0.0.1.nip.io).
5. On the storefront: add the default “Demo Product” to cart, go to checkout, select **Cash on Delivery**, place order.
6. To confirm the order in WooCommerce admin: open `http://<store-url>/wp-admin` and log in with `admin` / password shown in store chart values (or the one your orchestrator set). Orders are under **WooCommerce → Orders**.

## VPS / production-like setup (k3s)

- Use the **same** Helm chart with **values-prod.yaml**.
- On the VPS: install k3s, install NGINX Ingress (or Traefik, and set `global.ingressClass` accordingly), push `store-dashboard` and `store-orchestrator` images to a registry and set `dashboard.image.repository` / `orchestrator.image.repository` (and tags) in `values-prod.yaml`.
- Set `global.domainBase` to your domain (e.g. `stores.yourdomain.com`) and ensure DNS has a wildcard `*.stores.yourdomain.com` (or per-store A/CNAME) pointing to the VPS. Set `ingress.dashboardHost` to e.g. `dashboard.yourdomain.com`.
- Enable TLS in `values-prod.yaml` (`global.tlsEnabled: true`) and, if using cert-manager, add the usual TLS annotations on the Ingress.
- Install:  
  `helm install platform ./charts/platform -f values-prod.yaml -n platform --create-namespace`

See **SYSTEM_DESIGN.md** for what changes between local and prod (DNS, ingress, storage class, secrets).

## Repository layout

```
├── README.md
├── SYSTEM_DESIGN.md
├── values-local.yaml
├── values-prod.yaml
├── charts/
│   ├── platform/          # Dashboard + Orchestrator
│   └── store-woocommerce/ # One store (WordPress + MySQL + WooCommerce)
├── dashboard/             # React app (Vite)
└── backend/               # Node.js orchestrator (Express + K8s API + Helm)
```

## Cleanup

- Delete a store from the dashboard (**Delete** on the store card); the orchestrator runs `helm uninstall` and deletes the store namespace so all resources (PVCs, pods, etc.) are removed.
- Uninstall platform:  
  `helm uninstall platform -n platform`

## Secrets

- No secrets are hardcoded in source. Per-store MySQL and WordPress passwords are generated by the orchestrator and passed to the store Helm chart via a generated values file. For production, replace with a secret store (e.g. Vault) or sealed secrets and inject via Helm values.

## Optional: run dashboard and backend locally (no Docker)

- **Backend**: `cd backend && npm ci && npm run build && KUBECONFIG=~/.kube/config npm start` (ensure `kubectl` context points to your Kind cluster).
- **Dashboard**: `cd dashboard && npm ci && npm run dev` — Vite proxies `/api` to `localhost:8080`. Open http://localhost:3000.

---

For architecture choices, idempotency, failure handling, cleanup, and local-vs-prod, see **SYSTEM_DESIGN.md**.
