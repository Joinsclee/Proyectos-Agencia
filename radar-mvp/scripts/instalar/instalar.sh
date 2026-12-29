#!/usr/bin/env bash
# Instala la base del Radar en un proyecto de Supabase vacío.
#
# La conexión se pasa por entorno y nunca se escribe en un archivo:
#   export RADAR_DATABASE_URL='postgresql://postgres.PROYECTO:CLAVE@aws-0-REGION.pooler.supabase.com:5432/postgres'
#   bash scripts/instalar/instalar.sh
#
# Puerto 5432 (session pooler), no el 6543. La @ de la contraseña va como %40.
set -euo pipefail

[ -n "${RADAR_DATABASE_URL:-}" ] || { echo "Falta RADAR_DATABASE_URL"; exit 1; }
DIR="$(cd "$(dirname "$0")" && pwd)"
MIGRACIONES="$DIR/../../supabase/migrations"
PSQL=(psql "$RADAR_DATABASE_URL" -v ON_ERROR_STOP=1 -q --no-psqlrc)

CIERRE="$MIGRACIONES/20261227000001_cerrar_permisos_publicos.sql"
consultar() { "${PSQL[@]}" -tAc "$1"; }
aplicar() {
  echo "── $(basename "$1")"
  "${PSQL[@]}" -f "$1" >/dev/null && return
  echo "FALLÓ $(basename "$1"): la instalación queda a medias."
  # Algunas migraciones abren sus vistas a la clave pública y el cierre llega mucho después.
  "${PSQL[@]}" -f "$CIERRE" >/dev/null || echo "Tampoco se pudo cerrar la base a la clave pública."
  exit 1
}

consultar "select 1" >/dev/null || { echo "No se pudo conectar con la base."; exit 1; }
# Cada respuesta va a una variable: dentro de un «if», una consulta que falla pasaría por un «no».
hay_radar=$(consultar "select to_regclass('public.inmuebles') is not null")
if [ "$hay_radar" = t ]; then
  hay_fichas=$(consultar "select exists (select 1 from public.inmuebles)")
  if [ "$hay_fichas" = t ]; then
    echo "Esta base ya tiene fichas: instalar encima desharía su configuración. No se toca nada."
    exit 1
  fi
else
  # Lo primero que se hace es cerrar «public» entero, y eso rompería lo que ya viviera ahí.
  ajenas=$(consultar "select coalesce(string_agg(c.relname, ', ' order by c.relname), '') from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
      and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')")
  if [ -n "$ajenas" ]; then
    echo "Este proyecto de Supabase ya lo usa otra aplicación ($ajenas). El Radar necesita uno para él solo. No se toca nada."
    exit 1
  fi
fi

# El cierre va primero: en Supabase una tabla nueva nace abierta a la clave pública.
aplicar "$CIERRE"
for archivo in "$MIGRACIONES"/*.sql; do aplicar "$archivo"; done
aplicar "$DIR/ajustes.sql"
aplicar "$DIR/configuracion.sql"

zonas() { consultar "select count(*) from public.radar_zonas_monitoreadas where is_active and $1"; }
trabajos=$(consultar "select string_agg(nombre || case when habilitado then ' encendido' else ' apagado' end, ', ' order by nombre) from public.radar_cron_jobs")
abiertas=$(consultar "select count(*) from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
    and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select')
         or (c.relkind = 'r' and not c.relrowsecurity))")

echo ""
echo "Quedó instalado:"
echo "  Tablas: $(consultar "select count(*) from pg_tables where schemaname = 'public'")"
echo "  Ciudades en venta: $(zonas "operation = 'venta'") ($(zonas "operation = 'venta' and nivel = 1") de nivel 1)"
echo "  Ciudades en arriendo: $(zonas "operation = 'arriendo'")"
echo "  Trabajos: $trabajos"
echo "  Gastos: $(consultar "select 'notaría ' || notaria || ', impuesto ' || impuesto_registro || ', derechos ' || derechos_registro from public.radar_parametros_gastos")"
echo "  Tablas o vistas abiertas a la clave pública: $abiertas"
[ "$abiertas" = 0 ] || { echo "ERROR: hay tablas o vistas sin cerrar."; exit 1; }
echo ""
echo "Falta el almacén de imágenes: npx tsx scripts/setup-storage.ts"
