#!/usr/bin/env bash
set -euo pipefail

# Восстановление из бэкапа:
#   ./scripts/restore-db.sh backups/mystery-20261214-031500.dump
# ВНИМАНИЕ: перезаписывает текущую БД.

if [ "$#" -ne 1 ]; then
  echo "usage: $0 <path-to-dump>" >&2
  exit 1
fi

DUMP="$1"
if [ ! -f "$DUMP" ]; then
  echo "dump not found: $DUMP" >&2
  exit 1
fi

docker compose exec -T db pg_restore -U mystery -d mystery --clean --if-exists \
  < "$DUMP"

echo "restored: $DUMP"
