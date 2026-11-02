#!/bin/sh
# Ежедневная резервная копия PostgreSQL (pg_dump, формат custom) и удаление старых копий.
# Восстановление: см. README, раздел «Резервные копии».
set -eu
: "${PGHOST:?}" "${PGUSER:?}" "${PGPASSWORD:?}" "${PGDATABASE:?}"
: "${BACKUP_HOUR:=3}" "${BACKUP_KEEP_DAYS:=14}"
umask 077

dump() {
  ts=$(date -u +%Y%m%d-%H%M%S)
  f="/backups/${PGDATABASE}-${ts}.dump"
  if pg_dump --format=custom --no-owner --file="$f.part"; then
    mv "$f.part" "$f"
    echo "{\"level\":\"info\",\"msg\":\"backup done\",\"file\":\"$f\",\"bytes\":$(wc -c < "$f")}"
  else
    rm -f "$f.part"
    echo "{\"level\":\"error\",\"msg\":\"backup failed\"}" >&2
  fi
  find /backups -name "${PGDATABASE}-*.dump" -type f -mtime +"$BACKUP_KEEP_DAYS" -delete
}

if [ "${1:-}" = "now" ]; then dump; exit 0; fi

# первая копия сразу после старта, затем ежедневно в BACKUP_HOUR (UTC)
until pg_isready -q; do sleep 2; done
dump
while true; do
  now=$(date -u +%s)
  next=$(date -u -d "$(date -u +%Y-%m-%d) ${BACKUP_HOUR}:00:00" +%s 2>/dev/null || echo $((now + 86400)))
  [ "$next" -le "$now" ] && next=$((next + 86400))
  sleep $((next - now))
  dump
done
