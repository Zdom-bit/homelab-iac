# Raspberry Pi homelab IaC starter

This repository is a safe, incremental starting point for bootstrapping a Raspberry Pi 5 as the first K3s control-plane node, and later adding workers. It does **not** touch the Freebox, change IP addressing, configure a firewall, format disks, or touch the existing NAS.

## Architecture

- **Stage 0:** Flash Raspberry Pi OS Lite 64-bit with Raspberry Pi Imager 2.x. Configure only the hostname (`k3s-cp01`), an admin user (`homelab`), an SSH public key, and Ethernet/DHCP. The latest Raspberry Pi OS Trixie images use cloud-init-based first boot customisation.
- **Stage 1:** Run `playbooks/bootstrap.yml` from a separate Linux or WSL2 machine, using Ansible over SSH.
- **Stage 2:** Reserve a DHCP address in Freebox OS after verifying the node's MAC and IP. A stable Kubernetes API address is important before enrolling workers.
- **Stage 3:** Deploy K3s using the upstream-maintained `k3s-io/k3s-ansible` collection (not automatically installed by this starter). Add workers to the inventory when ready.
- **Stage 4:** Add VPN/NAS/storage and services once the network boundaries and backups are designed.

## Safety

- This does not install K3s automatically: deployment is a separate deliberate command.
- Raspberry Pi Imager **erases the selected boot drive**. Never select your Pi 5 NAS disk or one of the 3 HDDs holding data.
- This Ansible playbook configures the hostname, a few packages, and Raspberry Pi cgroup boot flags only. It will reboot the target if those flags change.
- Check the device you intend to target: this repo defaults to `k3s-cp01.local`. If `.local` doesn't resolve from Windows/WSL2, replace `ansible_host` with the verified Pi IP.
- The user configured with Imager must have SSH key authentication and sudo rights. This example uses `-K` to prompt for the sudo password. Do **not** put passwords or Kubernetes tokens into Git.
- Keep `host_key_checking` enabled and verify the SSH host fingerprint on first connection.

## On the flashing screen (Imager 2.0.12)

Select Raspberry Pi OS Lite (64-bit) and a dedicated boot medium:

1. Hostname: `k3s-cp01`
2. Locale/timezone: Europe/Paris
3. User: `homelab`; set a strong admin password
4. Wi-Fi: skip; use wired Ethernet
5. Remote access: enable SSH with your SSH public key
6. Raspberry Pi Connect: disable/skip

After writing, boot the new Pi 5 with Ethernet plugged into your Freebox. Do not modify the Freebox.

## On your control computer

Use Linux or WSL2; Ansible is not a native Windows controller. Ensure Python 3 and Ansible Core are installed. For a Debian/Ubuntu/WSL2 environment, Ansible can be installed using your distro package or an isolated Python environment.

```bash
cd homelab-iac-starter
# Check SSH first (substitute verified IP if .local does not work):
ssh homelab@k3s-cp01.local
# Confirm you're on the right Pi, then exit

# Check Ansible reachability:
ansible -i inventory/hosts.yml k3s_cluster -m ping
# Apply ONLY the OS baseline and cgroup flags (will prompt for sudo password):
ansible-playbook -i inventory/hosts.yml playbooks/bootstrap.yml -K
```

If SSH requires an explicit key, pass `--private-key ~/.ssh/<your-key>` to Ansible and `-i` to SSH (different flags).

## K3s (later, after IP/storage verification)

Upstream project: https://github.com/k3s-io/k3s-ansible

The official maintained `k3s-io/k3s-ansible` collection provides control-plane and worker roles. It works with Raspberry Pi OS and can be run with:

```bash
# For later, not part of the first-boot step
ansible-galaxy collection install git+https://github.com/k3s-io/k3s-ansible.git
# Fill in a stable control-plane IP and inspect/pin the intended K3s release first.
ansible-playbook k3s.orchestration.site -i inventory/hosts.yml
```

For fully deterministic rebuilds, pin both the Ansible collection commit and the K3s release version once selected, and keep the OS image version/checksum in Git. Do not deploy K3s before confirming that the hostname, SSH, boot medium, memory cgroups, and intended IP are correct.

## Adding workers

After preparing each node with its own hostname and SSH key, add it to `inventory/hosts.yml` in the `agent` group. Run the baseline on the new node only (`--limit k3s-wk01`), then rerun the upstream K3s playbook to enroll the worker.

Pi 2 should remain outside this cluster unless architecture and support are separately confirmed. The existing Pi 5 NAS is **excluded** until storage backup and migration are complete.

## Verify the Pi manually

On the Pi:

```bash
hostnamectl
uname -m
free -h
lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINTS,MODEL
ip -4 route
cat /proc/cmdline
```

Sources:
- https://www.raspberrypi.com/documentation/computers/getting-started.html
- https://www.raspberrypi.com/news/cloud-init-on-raspberry-pi-os/
- https://docs.k3s.io/installation/requirements
- https://github.com/k3s-io/k3s-ansible
