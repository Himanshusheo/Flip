# System Design & Tradeoffs

## Architecture overview

- **Dashboard (React)**: SPA that talks to the orchestrator API (`/api/stores`). Lists stores, creates (POST), deletes (DELETE). No direct Kubernetes access.
- **Orchestrator (Node.js)**: Single service that uses the Kubernetes API (in-cluster or KUBECONFIG) and runs Helm to provision stores. It creates a namespace per store, then runs `helm upgrade --install` for the store chart in that namespace. Store status is derived from namespace + Job/Deployment status.
- **Store chart (WooCommerce)**: One chart per store type. Implemented: WordPress + MySQL + a post-install Job that installs WooCommerce, runs `wp core install`, enables COD, and creates a demo product. Each store gets its own PVCs (MySQL data, WordPress data), Services, Ingress, and Secrets.

**Isolation**: One namespace per store (`store-<id>`). All store resources (Pods, PVCs, Secrets, Ingress) live in that namespace. Deleting the namespace removes everything; we also run `helm uninstall` first so Helm release metadata is cleaned up.

## Idempotency and failure handling

- **Create store**: We create the namespace first, then run Helm in the background. If the orchestrator pod is restarted mid-helm-install, the namespace already exists; the Helm process is killed. The store will remain in "Provisioning" with no or partial resources. **Current behavior**: no automatic retry; user can delete the store and create again. A future improvement is a reconciler that finds namespaces with label `app=store-provisioning` and no Helm release, and re-runs `helm install`.
- **Delete store**: We run `helm uninstall` then delete the namespace. If uninstall fails (e.g. release not found), we still delete the namespace so resources are gone. Namespace deletion is asynchronous; we return 200 after issuing the delete.
- **Idempotency of store chart**: WordPress/WooCommerce setup Job is guarded by `wp core is-installed` and "create product if none"; re-running the Job is safe.

## Cleanup guarantees

- Deleting a store triggers `helm uninstall <storeId> -n <storeId>` and then `deleteNamespace(storeId)`. All resources in the namespace (Deployments, StatefulSets, Jobs, PVCs, Secrets, Ingress) are deleted. PVCs may stay in "Terminating" until the PV is released (depends on storage class and reclaim policy). We do not leave orphaned Helm releases or namespaces by design.

## What changes for production (VPS)

| Aspect | Local | Production (e.g. k3s on VPS) |
|--------|--------|-------------------------------|
| **Domain** | `127.0.0.1.nip.io` (nip.io resolves to 127.0.0.1) | Real domain, e.g. `stores.yourdomain.com`; wildcard `*.stores.yourdomain.com` → VPS IP |
| **Ingress** | Same chart; `values-local.yaml` uses `dashboard.127.0.0.1.nip.io` and `global.domainBase: 127.0.0.1.nip.io` | `values-prod.yaml`: set `ingress.dashboardHost`, `global.domainBase` to your domain |
| **TLS** | `global.tlsEnabled: false` | `global.tlsEnabled: true`; use cert-manager or manual TLS secret; Ingress annotations as needed |
| **Storage class** | `storageClass: ""` (default) | Set `storageClass` to a persistent class (e.g. `standard`, `longhorn`, cloud block) |
| **Secrets** | Orchestrator generates random passwords and passes via Helm values file | Prefer external secret store (Vault, sealed-secrets); inject into chart or orchestrator |
| **Images** | Local build + Kind load | Push to registry; set `dashboard.image.repository` and `orchestrator.image.repository` (and tags) in values-prod |

Same Helm chart and same flow; only values and environment (DNS, TLS, storage, secrets) differ.

## Security posture

- **Secrets**: Not hardcoded; per-store passwords generated at create time and passed to Helm. In prod, use a secret manager.
- **RBAC**: Orchestrator runs with a dedicated ServiceAccount and a ClusterRole that allows: create/delete/list namespaces; create/delete/get/list resources (pods, services, PVCs, secrets, configmaps, events, deployments, statefulsets, jobs, ingresses, resourcequotas, limitranges) cluster-wide. This is broad but necessary so one orchestrator can manage all store namespaces; we rely on the orchestrator not creating resources outside store namespaces.
- **Exposure**: Dashboard and API are exposed via Ingress (same host, `/api` → orchestrator). Store frontends are exposed per store hostname. No internal K8s APIs are exposed.
- **Containers**: Dashboard (nginx) and orchestrator (Node) run as non-root where applicable (runAsUser set in deployments). WordPress and MySQL use standard images with runAsUser in the store chart.

## Horizontal scaling plan

- **Dashboard**: Stateless; scale replicas in platform chart. Ingress balances across pods.
- **Orchestrator**: Currently one replica; multiple replicas would need coordination so the same store isn’t created twice (e.g. leader election or a queue). For Round 1 we keep replicaCount 1; scaling plan: introduce a job queue (e.g. Redis + worker pool) and have orchestrator only enqueue "create store"; workers claim and run Helm. That way multiple workers can handle different stores.
- **Stores**: Each store is independent; no cross-store state. Scaling is by adding more stores (more namespaces). Stateful parts (MySQL, WordPress) are per-store and stay single-replica in this design; scaling WordPress replicas would require shared storage and session handling (out of scope for Round 1).

## Abuse prevention (implemented / documented)

- **Max stores**: `orchestrator.maxStores` in values; orchestrator returns 429 when current store count >= max.
- **Provisioning timeout**: Helm `--timeout 10m` and Job `activeDeadlineSeconds: 600` so long-running or stuck runs don’t run forever.
- **Rate limiting**: Not implemented in code; recommended for prod: rate limit per IP or per user on the API (e.g. nginx or API gateway in front of the orchestrator).
- **Audit**: Not implemented; recommended: log store create/delete with timestamp and identity (e.g. user or API key) in the orchestrator and ship logs to a central log store.

## Upgrade and rollback (Helm)

- **Platform**: `helm upgrade platform ./charts/platform -f values-local.yaml -n platform`. Rollback: `helm rollback platform -n platform` (optionally to a revision number).
- **Stores**: Each store is a separate Helm release in its own namespace. To upgrade the store template (e.g. new WordPress or WooCommerce version), update the store chart and image tags; then either re-run `helm upgrade` for each store (orchestrator could support "upgrade all" or "upgrade store X") or document a one-off script that loops over store namespaces and runs `helm upgrade`.

All of the above is achievable with the same charts and values files; only configuration and operational procedures differ between local and production.
