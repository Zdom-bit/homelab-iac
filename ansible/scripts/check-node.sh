#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' '=== SYSTEM ==='
hostnamectl
printf '%s\n' '=== ARCHITECTURE ==='
uname -m
printf '%s\n' '=== RAM ==='
free -h
printf '%s\n' '=== STORAGE ==='
lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINTS,MODEL
printf '%s\n' '=== NETWORK ==='
ip -br addr
ip -4 route
printf '%s\n' '=== CGROUPS ==='
cat /proc/cmdline
