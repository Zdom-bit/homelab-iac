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

Run the Ansible commands from the repository root.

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

Apply workloads individually. The app inventory lists each hostname, namespace, and deployment dependency. [Kubernetes apps](.github/agent/README.md#kubernetes-apps)

Traefik's default TLSStore points to `homelab-wildcard-tls`, a separately provisioned Secret in `kube-system` for the certificate and private key. [Traefik TLS](.github/agent/README.md#traefik-tls)

The SMS PWA uses Kustomize to bundle the frontend and message history into a ConfigMap that Nginx serves. Use fictional message data for deployments. [SMS app guide](k8s/apps/sms-audit-lab/README.md)

## Roadmap

- [x] Ansible bootstrap and preflight
- [x] K3s control plane on Raspberry Pi 5
- [x] K3s worker on Raspberry Pi 4
- [x] Basic Kubernetes workload test
- [ ] Monitoring and alerting
- [ ] NAS and persistent storage integration
- [ ] Secure remote access
- [ ] Self-hosted services (n8n, Jellyfin, Immich)
- [ ] Additional Raspberry Pi workers

## Security

Never commit SSH private keys, Kubernetes tokens, passwords, or kubeconfig credentials. Keep the NAS independent and avoid destructive operations on existing storage.

## References

- [K3s Documentation](https://docs.k3s.io/)
- [Ansible Documentation](https://docs.ansible.com/)
- [Raspberry Pi Documentation](https://www.raspberrypi.com/documentation/)
