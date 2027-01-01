#!/bin/bash
# Restores a backup of Beer Designer. Without arguments, lists the ones available.
set -eu
TOOL=${CONTAINER_TOOL:-$(command -v podman || command -v docker || true)}
[ -n "$TOOL" ] || { echo "No encuentro podman ni docker. Indica la ruta en CONTAINER_TOOL." >&2; exit 1; }
BACKUP=${BACKUP_CONTAINER:-beer-designer-backup}
BACKEND=${BACKEND_CONTAINER:-beer-designer-backend}

if [ $# -eq 0 ]; then
  echo "Copias disponibles, de la más reciente a la más antigua:"
  "$TOOL" exec "$BACKUP" sh /opt/backup.sh list
  echo "Para restaurar una: $0 NOMBRE"
  exit 0
fi

echo "Se van a sustituir TODOS los datos actuales por los de $(basename "$1")."
echo "Antes se guarda una copia de los datos actuales."
read -r -p "Escribe SI para continuar: " answer
[ "$answer" = "SI" ] || { echo "Cancelado: no se ha cambiado nada."; exit 1; }

"$TOOL" exec "$BACKUP" sh /opt/backup.sh restore "$1"
# The backend updates the tables of an older backup when it starts.
"$TOOL" restart "$BACKEND" > /dev/null
echo "Listo. La aplicación tarda unos segundos en volver a responder."
