#!/usr/bin/env bash
# Pull, build and restart Hana with no downtime on a failed build.
# Run on the server:  bash /srv/hana/deploy/deploy.sh
set -euo pipefail
cd /srv/hana

BRANCH=$(git rev-parse --abbrev-ref HEAD)
git fetch --quiet origin "$BRANCH"
git reset --hard "origin/$BRANCH"

npm ci --no-audit --no-fund
# Build into a separate directory, then swap, so a failed build never takes
# the running site down.
rm -rf .next-build
NEXT_DIST_DIR=.next-build npm run build
# Keep the provider data cache between deploys.
if [ -d .next/cache ]; then rm -rf .next-build/cache && cp -a .next/cache .next-build/cache; fi
rm -rf .next-prev
if [ -d .next ]; then mv .next .next-prev; fi
mv .next-build .next

if pm2 describe hana >/dev/null 2>&1; then
  pm2 reload deploy/ecosystem.config.cjs --update-env
else
  pm2 start deploy/ecosystem.config.cjs
fi
pm2 save

# Install Caddyfile changes, but never over edits made on the server itself.
LIVE=/etc/caddy/Caddyfile
from_repo() {
  local c
  for c in $(git log --format=%H -- deploy/Caddyfile); do
    if git show "$c:deploy/Caddyfile" | cmp -s - "$LIVE"; then return 0; fi
  done
  return 1
}
if ! cmp -s deploy/Caddyfile "$LIVE"; then
  if ! from_repo; then
    echo "WARNING: the server's Caddyfile was edited there; left as is"
  elif sudo -n caddy validate --adapter caddyfile --config deploy/Caddyfile >/dev/null 2>&1 \
    && sudo -n cp "$LIVE" "$LIVE.bak" && sudo -n cp deploy/Caddyfile "$LIVE" && sudo -n systemctl reload caddy; then
    echo "Caddyfile updated"
  else
    echo "WARNING: the Caddyfile could not be updated"
  fi
fi
rm -rf .next-prev
echo "Deployed $(git rev-parse --short HEAD)"
