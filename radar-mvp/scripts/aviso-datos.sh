#!/usr/bin/env bash
# Abre, pone al día o cierra en GitHub el aviso de que faltan datos, según lo que haya
# dejado escrito el monitor (`npm run monitor:production -- --datos`).
#
# Lo llama cada día `.github/workflows/radar-mvp-ci.yml`. Necesita `GH_TOKEN`, y
# `EJECUCION` con el enlace a esa ejecución.
set -euo pipefail

TITULO='[Radar CRECE] Datos sin actualizar'
INFORME=${MONITOR_OUTPUT:-artifacts/production-monitor.json}

[ -s "$INFORME" ] || { echo 'El monitor no dejó informe: falló antes de mirar la web.'; exit 1; }
sonda() { jq -r --arg nombre "$1" ".results[] | select(.name == \$nombre).$2" "$INFORME"; }

if [ "$(sonda liveness ok)" != true ]; then
  echo 'La web no contestó: de eso avisa el smoke de producción.'
  exit 0
fi

numero=$(gh issue list --state open --limit 100 --json number,title \
  --jq "map(select(.title == \"$TITULO\"))[0].number // empty")
if [ "$(sonda datos ok)" = true ]; then
  [ -z "$numero" ] || gh issue close "$numero" --comment 'Los datos vuelven a estar al día. Cierre automático.'
  exit 0
fi

motivo=$(sonda datos error)
if [ "$(sonda datos status)" != 200 ]; then
  motivo="La web abre, pero la ruta de las cifras (\`/api/stats\`) no contesta bien: $motivo"
fi
cuerpo="$motivo

Qué hacer en cada caso: \`radar-mvp/docs/PRODUCTION_RUNBOOK.md\`, sección 8.
Última comprobación: $EJECUCION"
if [ -n "$numero" ]; then
  gh issue edit "$numero" --body "$cuerpo"
else
  gh issue create --title "$TITULO" --body "$cuerpo"
fi
