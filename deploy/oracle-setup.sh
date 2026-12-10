#!/usr/bin/env bash
# One-time setup of an Oracle Cloud "Always Free" Ubuntu VM (22.04 / 24.04, x86 or Ampere ARM)
# for this bot. Run on the VM as the default "ubuntu" user:
#   bash deploy/oracle-setup.sh
# Afterwards (from the project folder on the VM):
#   docker compose --profile proxy up -d --build
set -euo pipefail

if [ "$(id -u)" -eq 0 ]; then
  echo "Run as the normal 'ubuntu' user (the script uses sudo where needed)." >&2
  exit 1
fi

echo "==> Installing Docker and the compose plugin from Ubuntu's repositories"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io docker-compose-v2 iptables-persistent
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"

# Oracle's Ubuntu images ship an iptables REJECT rule that blocks everything except SSH,
# even when the cloud Security List allows the port. Open 80 (Let's Encrypt) and 443 (HTTPS)
# above that rule, once.
echo "==> Opening ports 80 and 443 in the VM firewall"
for port in 80 443; do
  if ! sudo iptables -C INPUT -p tcp -m state --state NEW --dport "$port" -j ACCEPT 2>/dev/null; then
    sudo iptables -I INPUT 6 -p tcp -m state --state NEW --dport "$port" -j ACCEPT
  fi
done
sudo netfilter-persistent save

# 1 GB of swap keeps `docker build` from running out of memory on the 1 GB micro shape.
if ! swapon --show | grep -q '/swapfile'; then
  echo "==> Adding 1 GB swap"
  sudo fallocate -l 1G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

PUBLIC_IP="$(curl -fsS https://ifconfig.me || true)"
echo
echo "Done. Log out and back in once so 'docker' works without sudo."
if [ -n "$PUBLIC_IP" ]; then
  echo "Public IP: $PUBLIC_IP"
  echo "Free HTTPS host name for .env:  ${PUBLIC_IP//./-}.sslip.io"
  echo "Add $PUBLIC_IP to MongoDB Atlas > Security > IP Access List."
fi
