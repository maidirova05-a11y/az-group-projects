#!/usr/bin/env bash
# Обновление сайта на сервере: bash /opt/az-group-site/deploy/deploy.sh  (от root)
set -euo pipefail
APP=/opt/az-group-site
BRANCH="${BRANCH:-main}"
cd "$APP"
sudo -u azsite git fetch origin "$BRANCH"
sudo -u azsite git checkout "$BRANCH"
sudo -u azsite git reset --hard "origin/$BRANCH"
sudo -u azsite npm ci
sudo -u azsite node scripts/csp-hashes.mjs --check >/dev/null
sudo -u azsite npm run build
sudo -u azsite npm run db:migrate:prod
systemctl restart azgroup-site
# Служба поднимается несколько секунд — ждём ответа, а не проверяем один раз.
for i in $(seq 1 30); do
  curl -fsS http://127.0.0.1:3200/api/health 2>/dev/null && { echo " — OK"; exit 0; }
  sleep 2
done
echo "Сайт не ответил за 60 секунд: journalctl -u azgroup-site -n 50" >&2
exit 1
