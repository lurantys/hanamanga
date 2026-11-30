#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu 24.04 (ARM) Oracle Cloud server.
# Run as the default `ubuntu` user:  bash setup-server.sh
set -euo pipefail

APP_DIR=/srv/hana
REPO=https://github.com/lurantys/hanamanga.git
BRANCH=${1:-main}

echo "==> System updates and automatic security patches"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
  git curl ca-certificates gnupg unattended-upgrades fail2ban \
  debian-keyring debian-archive-keyring apt-transport-https netfilter-persistent
sudo dpkg-reconfigure -f noninteractive unattended-upgrades

echo "==> SSH: keys only"
sudo sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/' /etc/ssh/sshd_config
sudo systemctl reload ssh

echo "==> Firewall: Oracle images REJECT everything but SSH in iptables; allow web"
for port in 80 443; do
  if ! sudo iptables -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null; then
    sudo iptables -I INPUT 5 -p tcp -m state --state NEW --dport "$port" -j ACCEPT
  fi
done
if ! sudo iptables -C INPUT -p udp --dport 443 -j ACCEPT 2>/dev/null; then
  sudo iptables -I INPUT 5 -p udp --dport 443 -j ACCEPT   # HTTP/3
fi
sudo netfilter-persistent save

echo "==> Node.js 22 + pm2"
if ! command -v node >/dev/null || [[ "$(node -v)" != v22* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
sudo npm install -g pm2@latest

echo "==> Caddy (automatic HTTPS reverse proxy)"
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
    | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
    | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y caddy
fi

echo "==> Cloudflare WARP (proxy mode, used only for Atsu requests)"
# Atsu blocks datacenter IPs but allows WARP. Proxy mode only opens a local
# proxy on 127.0.0.1:40000; it does not touch routes, SSH or Caddy traffic.
if ! command -v warp-cli >/dev/null; then
  curl -fsSL https://pkg.cloudflareclient.com/pubkey.gpg \
    | sudo gpg --yes --dearmor -o /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg
  echo "deb [signed-by=/usr/share/keyrings/cloudflare-warp-archive-keyring.gpg] https://pkg.cloudflareclient.com/ $(lsb_release -cs) main" \
    | sudo tee /etc/apt/sources.list.d/cloudflare-client.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y cloudflare-warp
fi
warp-cli --accept-tos registration show >/dev/null 2>&1 || warp-cli --accept-tos registration new
warp-cli --accept-tos mode proxy
warp-cli --accept-tos proxy port 40000
warp-cli --accept-tos connect

echo "==> App checkout"
sudo mkdir -p "$APP_DIR"
sudo chown "$USER:$USER" "$APP_DIR"
if [ ! -d "$APP_DIR/.git" ]; then
  git clone --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
touch "$APP_DIR/.env.production.local"
chmod 600 "$APP_DIR/.env.production.local"
grep -q "^HANA_ATSU=" "$APP_DIR/.env.production.local" \
  || printf 'HANA_ATSU=1\nHANA_ATSU_PROXY=http://127.0.0.1:40000\n' >> "$APP_DIR/.env.production.local"

echo "==> Caddy config"
sudo cp "$APP_DIR/deploy/Caddyfile" /etc/caddy/Caddyfile
sudo systemctl reload caddy || sudo systemctl restart caddy

echo "==> First build and start"
bash "$APP_DIR/deploy/deploy.sh"
pm2 startup systemd -u "$USER" --hp "$HOME" | tail -1 | sudo bash
pm2 save

echo "Done. Hana is listening on :3000 behind Caddy."
