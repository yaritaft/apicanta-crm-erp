#!/usr/bin/env python3
"""Arma el SQL que guarda una herramienta entera en public.archivo_externo (supabase/archivo-externo.sql).

Para el día que se da de baja una herramienta (Airtable, 05/12/2026): se baja cada tabla COMPLETA en CSV —desde una
vista nueva, sin filtros ni campos ocultos, porque las vistas del equipo esconden filas y columnas— y esto la deja
en la app tal cual, para buscarla y bajarla desde Ajustes → Datos → Archivo.

Uso:
  python3 scripts/archivar-externo.py --fuente airtable --base "CRM Apicanta" --carpeta <dir con los CSV> \
      [--en-app enapp.json] [--quien "Juan Cruz"] --salida <dir>
  for f in <dir>/*.sql; do supabase db query --linked --project-ref <ref> -f "$f"; done

- El nombre de la tabla sale del archivo: «☎️ Booking Calls-Respaldo completo.csv» → «☎️ Booking Calls».
- enapp.json (opcional): {"<tabla>": {"<fila>": {"tipo": "alumno", "id": "alu_…", "nombre": "…"}}}, fila desde 1.
- Reemplaza lo que ya hubiera de esa fuente y esa base (se puede volver a correr). Sale en partes chicas (la API de
  Supabase rechaza un pedido de más de ~1 MB): la 000 borra lo anterior y cada una de las otras inserta un tramo; si
  una falla, se vuelven a correr todas.
- El SQL lleva datos personales: generarlo fuera del repo y no commitearlo.
"""
import argparse, csv, glob, json, os, sys

csv.field_size_limit(10**9)

def nombre_de_tabla(archivo: str) -> str:
    n = os.path.basename(archivo)[:-4]
    if "-" in n: n = n.rsplit("-", 1)[0]
    # Airtable cambia el emoji con uniones (ZWJ) por «_» en el nombre del archivo.
    return n.replace("🧑_🧑_🧒_🧒", "🧑‍🧑‍🧒‍🧒")

def literal(valor) -> str:
    if valor is None: return "null"
    texto = json.dumps(valor, ensure_ascii=False)
    marca = "$j$"
    while marca in texto: marca = marca[:-1] + "j$"
    return f"{marca}{texto}{marca}::jsonb"

def texto_sql(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fuente", required=True)
    ap.add_argument("--base", default="")
    ap.add_argument("--carpeta", required=True)
    ap.add_argument("--en-app")
    ap.add_argument("--quien", default="")
    ap.add_argument("--salida", required=True, help="carpeta donde dejar las partes .sql")
    a = ap.parse_args()
    en_app = json.load(open(a.en_app, encoding="utf-8")) if a.en_app else {}
    archivos = sorted(glob.glob(os.path.join(a.carpeta, "*.csv")))
    if not archivos: sys.exit(f"No hay CSV en {a.carpeta}")

    out = [f"delete from public.archivo_externo where fuente = {texto_sql(a.fuente)} and base = {texto_sql(a.base)};"]
    resumen = []
    for f in archivos:
        tabla = nombre_de_tabla(f)
        filas = list(csv.reader(open(f, encoding="utf-8-sig", newline="")))
        if not filas: continue
        encabezados, cuerpo = filas[0], [r for r in filas[1:] if any(c.strip() for c in r)]
        valores = []
        for i, fila in enumerate([encabezados] + cuerpo):
            fila = (fila + [""] * len(encabezados))[: len(encabezados)] if i else fila
            ident = f"{a.fuente}:{tabla}:{i}"
            donde = en_app.get(tabla, {}).get(str(i)) if i else None
            valores.append(f"({texto_sql(ident)}, {texto_sql(a.fuente)}, {texto_sql(a.base)}, {texto_sql(tabla)}, {i}, {literal(fila)}, {literal(donde)}, {texto_sql(a.quien)})")
        tramo: list = []
        for v in valores + [None]:
            if v is None or (tramo and sum(len(x) for x in tramo) + len(v) > 600_000):
                if tramo: out.append('insert into public.archivo_externo (id, fuente, base, tabla, fila, datos, "enApp", "guardadoPor") values\n' + ",\n".join(tramo) + ";")
                tramo = []
            if v is not None: tramo.append(v)
        resumen.append(f"--   {tabla}: {len(cuerpo)} filas, {len(encabezados)} columnas")
    os.makedirs(a.salida, exist_ok=True)
    for viejo in glob.glob(os.path.join(a.salida, "*.sql")): os.remove(viejo)
    for n, sentencia in enumerate(out):
        with open(os.path.join(a.salida, f"{n:03d}.sql"), "w", encoding="utf-8") as fh: fh.write(sentencia + "\n")
    print("archivo_externo: " + a.fuente + " / " + a.base + f" → {len(out)} partes en {a.salida}\n" + "\n".join(r[3:] for r in resumen))

if __name__ == "__main__":
    main()
