# How to Get a Working Store Link (Real Kubernetes)

Right now you're in **demo mode**: stores are fake and the store URL doesn't open a real site. To get a **real** store that opens at `http://store-xxx.127.0.0.1.nip.io/`, you need a local Kubernetes cluster and Helm. This guide walks you through the **easiest path on Windows**.

---

## Option 1: Docker Desktop (Recommended on Windows)

Docker Desktop can run a small Kubernetes cluster and is the simplest way to get everything in one install.

### Step 1: Install Docker Desktop

1. Download: **https://www.docker.com/products/docker-desktop/**
2. Run the installer. If asked, enable **WSL 2** (recommended).
3. Restart your PC if prompted.
4. Open **Docker Desktop** and wait until it says "Docker Desktop is running".

### Step 2: Enable Kubernetes in Docker Desktop

1. In Docker Desktop, go to **Settings** (gear icon) → **Kubernetes**.
2. Check **Enable Kubernetes**.
3. Click **Apply & Restart** and wait until Kubernetes shows as "Running" (green).

### Step 3: Install kubectl (if not already there)

Docker Desktop often adds `kubectl` for you. Check in PowerShell:

```powershell
kubectl version --client
```

If you get "command not found", install kubectl:

- **Option A – Chocolatey:** `choco install kubernetes-cli`
- **Option B – Manual:** Download from https://kubernetes.io/docs/tasks/tools/install-kubectl-windows/ and add the folder to your PATH.

### Step 4: Install Helm

1. Download Helm for Windows: https://github.com/helm/helm/releases (e.g. `helm-v3.x.x-windows-amd64.zip`).
2. Unzip and copy `helm.exe` (or `helm`) to a folder that’s in your PATH (e.g. `C:\Program Files\Helm\`), or add the folder to PATH.
3. In a **new** PowerShell window, run:

```powershell
helm version
```

You should see Helm client version (e.g. v3.x.x).

### Step 5: Install NGINX Ingress (so store URLs work)

In PowerShell, from any folder:

```powershell
kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/controller-v1.8.2/deploy/static/provider/cloud/deploy.yaml
```

Wait until the ingress controller is ready (can take 1–2 minutes):

```powershell
kubectl wait -n ingress-nginx --for=condition=ready pod -l app.kubernetes.io/component=controller --timeout=180s
```

### Step 6: Point your backend at this cluster

1. Make sure **no** `KUBECONFIG` points at port 8080. In PowerShell:

```powershell
$env:KUBECONFIG = ""
```

2. Docker Desktop’s Kubernetes writes config to a path like `%USERPROFILE%\.kube\config`. With `KUBECONFIG` empty, `kubectl` and your backend will use that. Check:

```powershell
kubectl config view
```

You should see a cluster with a server URL that is **not** `http://localhost:8080` (e.g. something like `https://kubernetes.docker.internal:6443`).

### Step 7: Start backend and dashboard (no demo mode)

1. **Backend** (new terminal):

```powershell
cd "c:\Urumi Assignment\backend"
# Do NOT set SKIP_K8S=1
npm run dev
```

Wait for: `Orchestrator listening on port 8080`.

2. **Dashboard** (another terminal):

```powershell
cd "c:\Urumi Assignment\dashboard"
npm run dev
```

3. Open the dashboard in the browser (e.g. http://localhost:3000 or http://localhost:3001).
4. Click **Create New Store** → choose WooCommerce → **Create**.
5. Wait until the store status becomes **Ready** (can take several minutes; the backend runs Helm to deploy WordPress + WooCommerce).
6. Click **Open Store** or the store URL. It should open the real WooCommerce store at `http://store-xxx.127.0.0.1.nip.io/`.

---

## Option 2: Minikube (if you prefer not to use Docker Desktop)

### Step 1: Install a hypervisor

- **Windows 10/11 Pro:** Hyper-V is often available (Turn Windows features on → Hyper-V).
- **Otherwise:** Install VirtualBox: https://www.virtualbox.org/wiki/Downloads

### Step 2: Install Minikube

1. Download the Windows binary: https://minikube.sigs.k8s.io/docs/start/
2. Put `minikube.exe` in a folder in your PATH (e.g. `C:\minikube` and add to PATH).

### Step 3: Install kubectl and Helm

- kubectl: https://kubernetes.io/docs/tasks/tools/install-kubectl-windows/
- Helm: https://helm.sh/docs/intro/install/ (Windows section)

### Step 4: Start Minikube

```powershell
minikube start
```

When it’s ready:

```powershell
kubectl config use-context minikube
kubectl config view
```

The cluster server should **not** be `http://localhost:8080`.

### Step 5: Install NGINX Ingress

```powershell
minikube addons enable ingress
```

Or install manually as in Option 1, Step 5 (use the Kind/VM provider YAML if required; check Minikube docs).

### Step 6: Run backend and dashboard

Same as Option 1, Step 7: start backend (no `SKIP_K8S=1`), start dashboard, create a store, wait for Ready, then open the store URL.

---

## Troubleshooting

- **"orchestrator API not Kubernetes API"**  
  Your kubeconfig is pointing at this app (port 8080). Unset `KUBECONFIG` and use the cluster from Docker Desktop or Minikube (see Step 6 in Option 1).

- **Store stays "Provisioning" or goes "Failed"**  
  Check that Helm is installed (`helm version`) and that the backend can run `helm` (e.g. run `helm list` in the same environment). Check backend logs for Helm errors.

- **Store URL still doesn’t open**  
  Ensure the NGINX Ingress controller is running (`kubectl get pods -n ingress-nginx`) and that you waited for the store to become **Ready** before opening the link.

- **kubectl / helm not found**  
  Install them (see steps above) and **restart PowerShell** so the updated PATH is picked up.

---

## Quick reference

| Step              | Command / action |
|-------------------|------------------|
| Use default K8s   | `$env:KUBECONFIG = ""` (PowerShell) |
| Start backend     | `cd backend` → `npm run dev` (no SKIP_K8S) |
| Start dashboard   | `cd dashboard` → `npm run dev` |
| Check cluster     | `kubectl config view` |
| Check ingress     | `kubectl get pods -n ingress-nginx` |

Once Docker Desktop (or Minikube), kubectl, and Helm are installed and the ingress is running, the backend and dashboard will use the real cluster and the store link will work.
