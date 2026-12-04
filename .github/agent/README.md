# Homelab agent guide

This repository provisions a two-node Raspberry Pi K3s cluster and defines its workloads. The root README covers topology and deployment prerequisites. [Project README](../../README.md)

- **Ansible** uses the `raspberry_pis` inventory group and the `node_role` variable.
  Provisioning runs `bootstrap.yml` and `preflight.yml` per node, then
  `k3s-server.yml` before `k3s-agent.yml`. Bootstrap can reboot nodes.
  [Inventory](../../ansible/inventory/hosts.yml) · [Playbooks](../../ansible/playbooks)

## Kubernetes apps

Each app has its own manifests under `k8s/apps/` and uses Traefik for its web route.

| App | Ingress hostname | Namespace | Deployment details |
| --- | --- | --- | --- |
| [Pi-hole](../../k8s/apps/pihole) | `pihole.apps.home` | `pihole` | DNS LoadBalancer on TCP and UDP port 53, `local-path` PVC, `pihole-admin` Secret with key `password`. Pinned to `lab-node-02`. |
| [Headlamp](../../k8s/apps/headlamp) | `headlamp.apps.home` | `monitoring` | Kubernetes UI. `rbac.yaml` binds its service account to `cluster-admin`. |
| [Stirling PDF](../../k8s/apps/stirling-pdf) | `stirling.apps.home` | `default` | PDF tools with separate `local-path` PVCs for config and storage. |
| [SMS PWA](../../k8s/apps/sms-audit-lab) | `sms-audit.apps.home` | Selected at deployment | Kustomize bundles the frontend and generated history into a ConfigMap that Nginx serves. |

Pi-hole configures a DNS override for `*.apps.home`. The `pihole` and
`monitoring` namespaces and the `pihole-admin` Secret are deployment prerequisites.

The SMS PWA uses `index.html`, `style.css`, and `app.js` with no build step.
`import_backup.py` regenerates both JSON files. Keep them in sync and bump
`CACHE_NAME` in `sw.js` when cached content changes. Use fictional data for
deployments. [SMS app guide](../../k8s/apps/sms-audit-lab/README.md)

## Traefik TLS

`k8s/infrastructure/traefik/tlsstore.yaml` defines Traefik's `default` TLSStore.
It expects the certificate and private key in the Kubernetes Secret
`homelab-wildcard-tls` in `kube-system`. Provision and rotate that Secret
separately from the repository. [TLSStore manifest](../../k8s/infrastructure/traefik/tlsstore.yaml)

## Local checks

Run these from the repository root. Kustomize output is discarded because it contains private message history.

```sh
for playbook in ansible/playbooks/*.yml; do
  ansible-playbook -i ansible/inventory/hosts.yml --syntax-check "$playbook" || exit 1
done
bash -n ansible/scripts/check-node.sh
kubectl kustomize k8s/apps/sms-audit-lab >/dev/null
(cd k8s/apps/sms-audit-lab && python3 -B -m unittest test_import_backup.py)
```
