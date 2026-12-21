# Raspberry Pi Homelab — Infrastructure as Code

Personal homelab infrastructure managed with **Ansible and K3s**, running on Raspberry Pi devices.

The goal is to build a lightweight Kubernetes cluster for learning DevOps, infrastructure automation, and self-hosting.

## Infrastructure

| Node | Hardware | Role | IP |
|---|---|---|---|
| `lab-node-01` | Raspberry Pi 5 | K3s Control Plane | `192.168.1.183` |
| `lab-node-02` | Raspberry Pi 4 | K3s Worker | `192.168.1.90` |

- **Node setup:** Raspberry Pi OS Lite (64-bit)
- **K3s install pin:** `v1.37.2+k3s1` in both install playbooks
- **Network:** Freebox Pop + NETGEAR GS308E
- **DNS:** `.home` for nodes, `.apps.home` for Traefik app routes
- **Management:** Ansible from a Linux VM
- **NAS:** Separate Raspberry Pi 5, not managed by Kubernetes

## Repository Structure

```text
homelab-iac/
├── ansible/
│   ├── inventory/
│   │   └── hosts.yml
│   ├── playbooks/
│   │   ├── bootstrap.yml
│   │   ├── preflight.yml
│   │   ├── k3s-server.yml
│   │   └── k3s-agent.yml
│   └── scripts/
│       └── check-node.sh
├── k8s/
│   ├── apps/                   # Per-app manifests and SMS PWA source
│   └── infrastructure/traefik/  # Default TLSStore
├── .github/agent/               # Agent guide
├── .gitignore
└── README.md
```

See the [agent guide](.github/agent/README.md) for source entry points and local checks.

## Deployment

Run the Ansible commands from the repository root on the management VM.
Check that SSH works as `ops` and that the VM resolves both hostnames in
[the inventory](ansible/inventory/hosts.yml). The worker also needs to reach
`https://lab-node-01.home:6443` before Pi-hole is deployed.

### 1. Configure a new Raspberry Pi

Flash Raspberry Pi OS Lite (64-bit), configure the hostname, user `ops`, SSH key, and Ethernet connection.

For initial passwordless sudo configuration:

```bash
ansible-playbook -i ansible/inventory/hosts.yml \
  ansible/playbooks/bootstrap.yml \
  --limit lab-node-02 --tags sudoers -K
```

### 2. Bootstrap and validate

```bash
ansible-playbook -i ansible/inventory/hosts.yml \
  ansible/playbooks/bootstrap.yml --limit lab-node-02

ansible-playbook -i ansible/inventory/hosts.yml \
  ansible/playbooks/preflight.yml --limit lab-node-02
```

Run bootstrap and preflight for each new node by setting `--limit` to its inventory name. Bootstrap configures sudo and may reboot the node after changing memory cgroups or swap settings.

Preflight checks passwordless sudo, memory cgroups, swap, IPv4 and DNS.
The control plane also requires `aarch64` and at least 2048 MB of reported RAM.
For a manual check, run this from the management VM, substituting the target hostname.

```bash
ssh ops@lab-node-02.home 'bash -s' < ansible/scripts/check-node.sh
```

### 3. Install K3s

Control plane:

```bash
ansible-playbook -i ansible/inventory/hosts.yml \
  ansible/playbooks/k3s-server.yml --limit lab-node-01
```

Worker:

```bash
ansible-playbook -i ansible/inventory/hosts.yml \
  ansible/playbooks/k3s-agent.yml --limit lab-node-02
```

The worker retrieves its join token from the control plane through Ansible. Both playbooks skip the installer when the corresponding systemd unit already exists. Changing the version pin alone does not upgrade an existing node.

### 4. Verify the cluster

On `lab-node-01`:

```bash
sudo k3s kubectl get nodes -o wide
sudo k3s kubectl get pods -A -o wide
```

Both nodes should report `Ready`.

### 5. Kubernetes workloads

Run these commands from the repository root with `kubectl` configured for the
homelab. Verify the context, Traefik service and `local-path` storage class first.

```sh
kubectl config current-context
kubectl -n kube-system get service traefik
kubectl get storageclass local-path
```

| App | Web hostname | Namespace | Storage or access |
|---|---|---|---|
| [Pi-hole](k8s/apps/pihole) | `pihole.apps.home` | `pihole` | 2 GiB on `lab-node-02`, DNS on TCP and UDP port 53 |
| [Headlamp](k8s/apps/headlamp) | `headlamp.apps.home` | `monitoring` | Service account with cluster-wide admin rights |
| [Stirling PDF](k8s/apps/stirling-pdf) | `stirling.apps.home` | `default` | 1 GiB for config and 5 GiB for storage |
| [SMS PWA](k8s/apps/sms-audit-lab/README.md) | `sms-audit.apps.home` | Selected at deployment | Static files in a generated ConfigMap |

#### DNS and TLS

[Pi-hole](k8s/apps/pihole/deployment.yaml) forwards queries to `192.168.1.254`
and resolves names under `apps.home` to `192.168.1.183`. Check that this address
reaches Traefik. Clients using another DNS resolver need equivalent records.

Traefik's default TLSStore points to `homelab-wildcard-tls`, a separately provisioned Secret in `kube-system` for the certificate and private key. [Traefik TLS](.github/agent/README.md#traefik-tls)

Once the Secret and Traefik CRDs exist, run
`kubectl apply -f k8s/infrastructure/traefik/tlsstore.yaml`.
The Ingress manifests omit `spec.tls`. Verify HTTPS routing and client trust
before using credentials or testing the PWA offline.

#### Pi-hole

On first setup, create the namespace and supply the admin password from a
private file outside the repository. Use a file without a trailing newline.
Skip the creation commands for resources that already exist.

```sh
kubectl create namespace pihole
kubectl -n pihole create secret generic pihole-admin --from-file=password=/path/to/password
kubectl apply -f k8s/apps/pihole/
kubectl -n pihole rollout status deployment/pihole
kubectl -n pihole get service pihole-dns
```

Test a lookup against the DNS LoadBalancer address before switching LAN clients
to Pi-hole. For example, `nslookup headlamp.apps.home <DNS-IP>` should return
`192.168.1.183`.

#### Headlamp and Stirling PDF

Review [Headlamp RBAC](k8s/apps/headlamp/rbac.yaml) before applying it.
The binding grants `cluster-admin` to the `headlamp` service account.
Create `monitoring` only if missing. Specify `default` for Stirling PDF so the
Deployment and Service share the namespace of the PVCs and Ingress.

```sh
kubectl create namespace monitoring
kubectl apply -f k8s/apps/headlamp/
kubectl -n monitoring rollout status deployment/headlamp
kubectl -n default apply -f k8s/apps/stirling-pdf/
kubectl -n default rollout status deployment/stirling-pdf
kubectl get ingress,pvc -A
```

#### SMS PWA

**The checked-in JSON files contain private message history.** Prepare fictional
data in a separate copy before deploying. Follow the [SMS deployment guide](k8s/apps/sms-audit-lab/README.md#deploy-with-kustomize).

## Roadmap

- [x] Ansible bootstrap and preflight
- [x] K3s control plane on Raspberry Pi 5
- [x] K3s worker on Raspberry Pi 4
- [x] Basic Kubernetes workload test
- [x] Traefik routes and default TLSStore manifest
- [x] Pi-hole and Stirling PDF manifests with local-path storage
- [x] Headlamp dashboard and SMS PWA manifests
- [ ] Monitoring and alerting
- [ ] NAS-backed persistent storage
- [ ] Secure remote access
- [ ] Self-hosted services (n8n, Jellyfin, Immich)
- [ ] Additional Raspberry Pi workers

## Security

Never commit SSH private keys, Kubernetes tokens, passwords, or kubeconfig credentials. Keep the NAS independent and avoid destructive operations on existing storage.

## References

- [K3s Documentation](https://docs.k3s.io/)
- [Ansible Documentation](https://docs.ansible.com/)
- [Raspberry Pi Documentation](https://www.raspberrypi.com/documentation/)
