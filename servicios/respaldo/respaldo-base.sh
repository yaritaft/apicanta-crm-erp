#!/usr/bin/env bash
# Copia semanal de la base (pedido de Yari, 09/12). Corre en el servidor de la copia como el usuario `respaldo`.
#
# 1. Copia todo lo de public de Supabase con una cuenta que sólo puede LEER (respaldo_lector).
# 2. La restaura en una base nueva de este servidor (separada de Supabase): ése es el ensayo de recuperación.
# 3. Cuenta las filas de cada tabla en Supabase y en la copia restaurada: tienen que coincidir.
# 4. Si coincide, esa base pasa a ser `apicanta_respaldo` (la copia viva) y se guarda el archivo; si no, queda la de
#    la semana anterior y se avisa.
# 5. Anota el resultado en public.respaldos (Martina lo avisa en #martina-cambios).
set -uo pipefail
umask 077

DIR=/opt/apicanta-respaldo/base
SEMANAS=8
mkdir -p "$DIR"
set -a; . /etc/apicanta-respaldo/base.env; set +a
EMPEZO=$(date -u +%Y-%m-%dT%H:%M:%SZ)
FECHA=$(date -u +%Y%m%d-%H%M)
ARCHIVO="$DIR/apicanta-$FECHA.dump"
LOG="$DIR/apicanta-$FECHA.log"
PRUEBA="prueba_$FECHA"
PRUEBA=${PRUEBA//-/_}

# Supabase: con la cuenta de sólo lectura. Local: la base de este servidor, por socket (sólo el usuario respaldo).
remoto() { psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }
local_() { env -u PGHOST -u PGPORT -u PGUSER -u PGPASSWORD -u PGSSLMODE -u PGDATABASE psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }

CONTAR="select string_agg(format('%s=%s', table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) c from public.%I', table_name), false, true, '')))[1]::text), E'\n' order by table_name) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'"

anotar() { # ok resumen detalle_json
  local ok="$1" resumen="$2" detalle="$3"
  # Las variables de psql (:'x') sólo se reemplazan leyendo de la entrada, no con -c.
  echo "insert into public.respaldos (tipo, \"empezoEn\", ok, resumen, detalle) values ('base', :'empezo', :'ok', :'resumen', :'detalle'::jsonb);" \
    | remoto -v ok="$ok" -v resumen="$resumen" -v detalle="$detalle" -v empezo="$EMPEZO" >>"$LOG" 2>&1 \
    || echo "no pude anotar el resultado en Supabase" >>"$LOG"
}

fallo() { echo "FALLÓ: $1" >>"$LOG"; anotar false "La copia de la base falló: $1" "{\"archivo\": \"$(basename "$ARCHIVO")\"}"; exit 1; }

echo "== $EMPEZO copia de la base" >"$LOG"
# Bases de prueba que hayan quedado de una semana que falló.
for b in $(local_ -d postgres -c "select datname from pg_database where datname like 'prueba\_%'"); do
  local_ -d postgres -c "drop database if exists $b" 2>>"$LOG"
done
ANTES=$(remoto -c "$CONTAR") || fallo "no pude contar las filas en Supabase"

pg_dump -Fc -n public --no-owner --no-privileges -f "$ARCHIVO" 2>>"$LOG" || fallo "pg_dump no terminó"
DESPUES=$(remoto -c "$CONTAR") || fallo "no pude contar las filas en Supabase (después)"

# Ensayo de recuperación: base nueva desde la plantilla que imita a Supabase.
env -u PGHOST -u PGPORT -u PGUSER -u PGPASSWORD -u PGSSLMODE -u PGDATABASE createdb -T plantilla_supabase "$PRUEBA" 2>>"$LOG" || fallo "no pude crear la base de prueba"
env -u PGHOST -u PGPORT -u PGUSER -u PGPASSWORD -u PGSSLMODE -u PGDATABASE pg_restore --no-owner --no-privileges -j 2 -d "$PRUEBA" "$ARCHIVO" 2>>"$LOG.restore"
ERRORES=$(grep -c "^pg_restore: error" "$LOG.restore" 2>/dev/null || true)
RESTAURADA=$(local_ -d "$PRUEBA" -c "$CONTAR") || fallo "no pude contar las filas de la copia restaurada"

# Comparar tabla por tabla. Una tabla que cambió mientras se copiaba (antes ≠ después) tiene que quedar entre los dos.
RESULTADO=$(python3 - "$ANTES" "$DESPUES" "$RESTAURADA" <<'PY'
import json, sys
def leer(t): return dict(l.split("=", 1) for l in t.splitlines() if "=" in l)
antes, despues, rest = (leer(x) for x in sys.argv[1:4])
mal, movidas, filas = [], [], 0
for tabla, a in antes.items():
    a, d = int(a), int(despues.get(tabla, a))
    r = rest.get(tabla)
    if r is None: mal.append({"tabla": tabla, "supabase": a, "copia": None}); continue
    r = int(r); filas += r
    lo, hi = min(a, d), max(a, d)
    if a != d: movidas.append(tabla)
    if not (lo <= r <= hi): mal.append({"tabla": tabla, "supabase": d, "copia": r})
print(json.dumps({"tablas": len(antes), "filas": filas, "distintas": mal, "cambiaronMientras": movidas}))
PY
) || fallo "no pude comparar las filas"

TABLAS=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["tablas"])' "$RESULTADO")
FILAS=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["filas"])' "$RESULTADO")
DISTINTAS=$(python3 -c 'import json,sys; print(len(json.loads(sys.argv[1])["distintas"]))' "$RESULTADO")
TAMANO=$(du -h "$ARCHIVO" | cut -f1)
DETALLE=$(python3 -c 'import json,sys; d=json.loads(sys.argv[1]); d.update(archivo=sys.argv[2], tamano=sys.argv[3], erroresRestore=int(sys.argv[4]), base=sys.argv[5]); print(json.dumps(d))' "$RESULTADO" "$(basename "$ARCHIVO")" "$TAMANO" "$ERRORES" "$PRUEBA")
echo "$DETALLE" >>"$LOG"

if [ "$DISTINTAS" != "0" ]; then
  anotar false "La copia de la base se hizo pero al restaurarla no coinciden $DISTINTAS de $TABLAS tablas: queda la copia anterior." "$DETALLE"
  exit 1
fi

# Coincide: la restaurada pasa a ser la copia viva; la anterior se borra.
local_ -d postgres -c "drop database if exists apicanta_respaldo_anterior" 2>>"$LOG"
local_ -d postgres -c "select 1 from pg_database where datname = 'apicanta_respaldo'" | grep -q 1 \
  && local_ -d postgres -c "alter database apicanta_respaldo rename to apicanta_respaldo_anterior" 2>>"$LOG"
local_ -d postgres -c "alter database $PRUEBA rename to apicanta_respaldo" 2>>"$LOG" || fallo "no pude dejar la copia como apicanta_respaldo"
local_ -d postgres -c "drop database if exists apicanta_respaldo_anterior" 2>>"$LOG"
# Borra bases de prueba que hayan quedado de semanas que fallaron.
for b in $(local_ -d postgres -c "select datname from pg_database where datname like 'prueba\_%'"); do
  local_ -d postgres -c "drop database if exists $b" 2>>"$LOG"
done

# Se guardan los archivos de las últimas $SEMANAS semanas.
ls -1t "$DIR"/apicanta-*.dump 2>/dev/null | tail -n +$((SEMANAS + 1)) | while read -r viejo; do rm -f "$viejo" "${viejo%.dump}.log" "${viejo%.dump}.log.restore"; done

anotar true "Copia de la base lista y restaurada de prueba: $TABLAS tablas y $FILAS filas, todas iguales a Supabase ($TAMANO)." "$DETALLE"
echo "OK" >>"$LOG"
