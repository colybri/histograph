#!/bin/bash
# Prepares an Ubuntu server, as root. The workflow runs it before each deployment:
# what is already done stays as it is.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

if ! docker compose version > /dev/null 2>&1; then
  apt-get update -q
  apt-get install -qy docker.io docker-compose-v2 ufw unattended-upgrades
fi

# Security updates, with a restart at night when one needs it.
cat > /etc/apt/apt.conf.d/60histograph <<'APT'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
APT

# SSH only with keys. The name sorts first because sshd keeps the first value it reads.
cat > /etc/ssh/sshd_config.d/00-histograph.conf <<'SSH'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
SSH
sshd -t
systemctl reload-or-restart ssh

ufw default deny incoming > /dev/null
ufw allow OpenSSH > /dev/null
ufw --force enable > /dev/null
echo "ok: server ready"
