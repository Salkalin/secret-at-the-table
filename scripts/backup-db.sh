#!/usr/bin/env bash
set -euo pipefail

# Бэкап production-базы из docker compose.
# Запускать из корня проекта на VPS:
#   ./scripts/backup-db.sh
# Cron (каждый день в 03:15):
#   15 3 * * * cd /path/to/project && ./scripts/backup-db.sh >> /var/log/sat-backup.log 2>&1

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"

mkdir -p "$BACKUP_DIR"

docker compose exec -T db pg_dump -U mystery -d mystery -Fc \
  > "$BACKUP_DIR/mystery-$STAMP.dump"

# Удаляем старые бэкапы.
find "$BACKUP_DIR" -name 'mystery-*.dump' -type f -mtime "+$RETENTION_DAYS" -delete

echo "backup: $BACKUP_DIR/mystery-$STAMP.dump"
