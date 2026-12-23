import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/* Supabase carga `safeupdate` en las conexiones de la app: un UPDATE o un DELETE sin WHERE se rechaza con «UPDATE requires a WHERE
   clause» (21000), también adentro de una función security definer. Desde la consola de SQL (y en PGlite) no se carga, así que ahí
   anda y parece probado. Por eso guardar_listas_de_servicio() se publicó el 21/12 sin funcionarle nunca a nadie y Liliana no podía
   agregar opciones del Follow Up (23/12). Acá se mira el texto: ninguna función de supabase/ puede tener uno.

   Los cambios sueltos de un archivo (rellenos, correcciones) corren desde la consola: no se miran. */

const DIR = new URL("../supabase/", import.meta.url);

/** Los UPDATE y DELETE sin WHERE que hay adentro de las funciones de un SQL. */
export function sinWhere(sql: string): string[] {
  const limpio = sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
  const malas: string[] = [];
  for (const f of limpio.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([\w."]+)[\s\S]*?\bas\s+(\$\w*\$)([\s\S]*?)\2/gi)) {
    /* Los textos entre comillas pueden traer un «;» o un «where» que no son del SQL. */
    const cuerpo = f[3].replace(/'(?:[^']|'')*'/g, "''");
    for (const sentencia of cuerpo.split(";")) {
      for (const m of sentencia.matchAll(/\bupdate\s+(?:only\s+)?[\w."]+(?:\s+(?:as\s+)?\w+)?\s+set\b|\bdelete\s+from\s+[\w."]+/gi)) {
        if (!/\bwhere\b/i.test(sentencia.slice(m.index))) malas.push(`${f[1]}: ${sentencia.slice(m.index).replace(/\s+/g, " ").trim().slice(0, 110)}`);
      }
    }
  }
  return malas;
}

test("la guardia encuentra el error del 21/12 y no se confunde con lo que está bien", () => {
  const fn = (cuerpo: string) => `create or replace function public.f() returns void language plpgsql as $$ begin ${cuerpo} end $$;`;
  assert.equal(sinWhere(fn("update public.ajustes set seguimiento = jsonb_set(seguimiento, '{listas}', p, true);")).length, 1);
  assert.equal(sinWhere(fn("update public.ajustes set a = 1; -- where id = 1\n")).length, 1, "un where en un comentario no cuenta");
  assert.equal(sinWhere(fn("update public.ajustes a set b = 'where; x';")).length, 1, "ni adentro de un texto");
  assert.equal(sinWhere(fn("delete from public.avisos;")).length, 1);
  assert.deepEqual(sinWhere(fn("update public.ajustes set a = 1 where id = 1; delete from only_x where true;")), []);
  assert.deepEqual(sinWhere(fn("insert into t (id) values (1) on conflict (id) do update set a = 1;")), [], "el do update no lleva where");
  assert.deepEqual(sinWhere("update public.ajustes set a = 1;"), [], "suelto en el archivo corre desde la consola");
});

test("ninguna función de supabase/ hace un UPDATE o un DELETE sin WHERE: desde la app la base lo rechaza", () => {
  const archivos = readdirSync(DIR).filter((a) => a.endsWith(".sql"));
  assert.ok(archivos.length > 100);
  const malas = archivos.flatMap((a) => sinWhere(readFileSync(new URL(a, DIR), "utf8")).map((m) => `${a} → ${m}`));
  assert.deepEqual(malas, []);
});
