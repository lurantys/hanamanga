#!/usr/bin/env bash
# Pull, build and restart Hana with no downtime on a failed build.
# Run on the server:  bash /srv/hana/deploy/deploy.sh
set -euo pipefail
cd /srv/hana

stage_start=$SECONDS
report_stage() {
  printf '[deploy] %s: %ds (total %ds)\n' "$1" "$((SECONDS - stage_start))" "$SECONDS"
  stage_start=$SECONDS
}

BRANCH=$(git rev-parse --abbrev-ref HEAD)
git fetch --quiet origin "$BRANCH"
git reset --hard "origin/$BRANCH"

report_stage "Fetch"

# npm ci recreates node_modules, including this marker. Only trust completed installs.
marker=node_modules/.hana-install
fingerprint=$( { sha256sum package.json package-lock.json; node --version; npm --version; } | sha256sum)
if [[ -x node_modules/.bin/next && -f "$marker" && $(cat "$marker") == "$fingerprint" ]]; then
  echo "Reusing installed dependencies"
else
  npm ci --no-audit --no-fund
  printf '%s\n' "$fingerprint" > "$marker"
fi
report_stage "Dependencies"
# Build into a separate directory, then swap, so a failed build never takes
# the running site down.
rm -rf .next-build
NEXT_DIST_DIR=.next-build npm run build
test -s .next-build/BUILD_ID
report_stage "Next.js build"

# Discard the fresh cache before touching the live tree. All directories are
# siblings on one filesystem, so moving the old cache costs one rename.
rm -rf .next-prev
if [ -d .next/cache ]; then rm -rf .next-build/cache; fi
report_stage "Prepare swap"

if [ -d .next ]; then mv .next .next-prev; fi
restore_previous() {
  if [ -d .next-prev ] && [ ! -e .next ]; then
    if [ -d .next-build/cache ] && [ ! -e .next-prev/cache ]; then
      mv .next-build/cache .next-prev/cache
    fi
    mv .next-prev .next
  fi
}
trap restore_previous EXIT
if [ -d .next-prev/cache ]; then mv .next-prev/cache .next-build/cache; fi
mv .next-build .next
trap - EXIT
report_stage "Cache and release swap"

if pm2 describe hana >/dev/null 2>&1; then
  pm2 reload deploy/ecosystem.config.cjs --update-env
else
  pm2 start deploy/ecosystem.config.cjs
fi
pm2 save
report_stage "PM2 reload"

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
report_stage "Caddy"
rm -rf .next-prev
report_stage "Cleanup"
echo "Deployed $(git rev-parse --short HEAD)"
