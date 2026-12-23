#!/usr/bin/env bash
# Ставит ежедневную копию вне сервера (от root): bash /opt/az-group-site/deploy/offsite/install.sh
# Сайты, базы, nginx и другие проекты не трогает. Повторный запуск безопасен.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "запускайте от root"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
missing=()
for p in rclone gnupg curl openssl; do dpkg -s "$p" >/dev/null 2>&1 || missing+=("$p"); done
if [ ${#missing[@]} -gt 0 ]; then apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${missing[@]}"; fi
install -m 755 "$HERE/azgroup-offsite" /usr/local/bin/azgroup-offsite
install -m 755 "$HERE/../backup.sh" /usr/local/bin/azgroup-site-backup
echo "Установлено. Дальше: azgroup-offsite setup"
