#!/usr/bin/env bash
# Ежедневный дамп БД в /var/backups/azgroup, хранится 14 дней. За пределы сервера её отправляет deploy/offsite (docs/BACKUP.md).
set -euo pipefail
DIR=/var/backups/azgroup
mkdir -p "$DIR"
OUT="$DIR/azgroup-site-$(date +%F).dump"
# Сначала во временный файл: сбой на середине не должен затереть уже снятую копию.
trap 'rm -f "$OUT.tmp"' EXIT
sudo -u postgres pg_dump -Fc azgroup_site > "$OUT.tmp"
mv "$OUT.tmp" "$OUT"
find "$DIR" -name '*.dump' -mtime +14 -delete
