#!/bin/sh
# Backups of the database and the uploaded images. Runs inside the "backup" service.
#   backup.sh run           makes a backup every BACKUP_EVERY_HOURS (default command)
#   backup.sh now           makes one right away
#   backup.sh prune         deletes the backups that are too old to keep
#   backup.sh list          lists the backups, newest first
#   backup.sh restore FILE  replaces the current data; use scripts/restore-backup.sh, which also restarts the backend
set -eu
umask 077

PREFIX=beer-designer
KEEP=${BACKUP_KEEP:-14}
KEEP_MONTHS=${BACKUP_KEEP_MONTHS:-12}
EVERY_HOURS=${BACKUP_EVERY_HOURS:-24}
DB=${PGDATABASE:?}
export PGOPTIONS='-c client_min_messages=warning'

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
backups() { ls -1 /backups | grep -E "^$PREFIX-[0-9]{8}-[0-9]{6}\.tar\.gz$" | sort -r || true; }

# Lists what is not kept: the newest KEEP backups stay and, from older ones, the last of each month for KEEP_MONTHS months.
expired() {
  backups | awk -v keep="$KEEP" -v months="$KEEP_MONTHS" -v start="$((${#PREFIX} + 2))" '
    { month = substr($0, start, 6); first = !(month in seen); if (first) { seen[month] = 1; count++ } }
    NR > keep && !(first && count <= months)'
}

prune() {
  expired | while read -r old; do
    rm -f "/backups/${old:?}"
    log "Copia antigua borrada: $old"
  done
}

create() (
  work=$(mktemp -d /tmp/backup.XXXXXX) || exit 1
  name=$PREFIX-$(date +%Y%m%d-%H%M%S).tar.gz
  trap 'rm -rf "/tmp/${work##*/}"; rm -f "/backups/.$name.part"' EXIT
  mkdir "$work/recipe-images" "$work/check" || exit 1
  # The database goes first: an image uploaded meanwhile is then an extra file, never a missing one.
  pg_dump --format=custom --file="$work/database.dump" "$DB" || exit 1
  cp -a /data/recipe-images/. "$work/recipe-images/" || exit 1
  tar -czf "/backups/.$name.part" -C "$work" database.dump recipe-images || exit 1
  # A backup only gets its final name after it has been read back in full.
  tar -xzf "/backups/.$name.part" -C "$work/check" || exit 1
  pg_restore --file=/dev/null "$work/check/database.dump" || exit 1
  mv "/backups/.$name.part" "/backups/$name" || exit 1
  log "Copia hecha y comprobada: $name ($(du -h "/backups/$name" | cut -f1))"
)

restore() (
  file=/backups/$(basename "$1")
  [ -f "$file" ] || { log "No existe la copia $file"; exit 1; }
  work=$(mktemp -d /tmp/restore.XXXXXX) || exit 1
  trap 'rm -rf "/tmp/${work##*/}"; dropdb --if-exists "${DB}_restore" 2>/dev/null || true' EXIT
  tar -xzf "$file" -C "$work" || exit 1
  [ -d "$work/recipe-images" ] || { log "La copia no contiene las imágenes"; exit 1; }

  # The backup is loaded next to the current database, which stays untouched if anything fails.
  dropdb --if-exists "${DB}_restore" || exit 1
  createdb "${DB}_restore" || exit 1
  pg_restore --exit-on-error --no-owner --dbname="${DB}_restore" "$work/database.dump" || exit 1

  log "Guardando antes los datos actuales"
  create || exit 1

  dropdb --if-exists "${DB}_old" || exit 1
  if ! psql -q -d postgres -v ON_ERROR_STOP=1 -o /dev/null <<SQL
ALTER DATABASE "$DB" ALLOW_CONNECTIONS false;
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB';
BEGIN;
ALTER DATABASE "$DB" RENAME TO "${DB}_old";
ALTER DATABASE "${DB}_restore" RENAME TO "$DB";
COMMIT;
SQL
  then
    psql -q -d postgres -c "ALTER DATABASE \"$DB\" ALLOW_CONNECTIONS true"
    log "ERROR: no se ha podido restaurar; los datos actuales siguen como estaban"
    exit 1
  fi
  find /data/recipe-images -mindepth 1 -delete || exit 1
  cp -a "$work/recipe-images/." /data/recipe-images/ || exit 1
  dropdb "${DB}_old" || log "Aviso: queda sin borrar la base de datos anterior, ${DB}_old"
  log "Restaurada la copia $(basename "$file")"
)

run() {
  trap 'exit 0' TERM INT
  log "Una copia cada $EVERY_HOURS h; se guardan las $KEEP últimas y una al mes durante $KEEP_MONTHS meses"
  # Looks at the age of the last backup instead of a fixed time, so a computer that slept catches up.
  while :; do
    if [ -z "$(find /backups -maxdepth 1 -name "$PREFIX-*.tar.gz" -mmin "-$((EVERY_HOURS * 60))")" ]; then
      if create; then prune; else log "ERROR: la copia ha fallado; se reintenta en 10 minutos"; fi
    fi
    sleep 600 &
    wait $!
  done
}

case ${1:-run} in
  run) run ;;
  now) create ;;
  prune) prune ;;
  list) backups ;;
  restore) restore "${2:?Falta el nombre de la copia}" ;;
  *) echo "Uso: backup.sh run|now|prune|list|restore FICHERO" >&2; exit 2 ;;
esac
