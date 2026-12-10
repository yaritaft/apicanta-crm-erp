-- Julieta aprende a escribir como Manu (Juan, 10/12). En Nivel 1 le pasa a Manu «avisale a X:» con los mensajes tal
-- cual los mandaría; Manu los manda (editados o no) y le devuelve la versión final.
--
-- martina_borradores  cada borrador: para quién, lo que escribió Julieta, lo que mandó Manu y si lo mandó igual.
-- martina_estilo      la guía de cómo escribe Manu que Julieta reescribe con cada versión cambiada.
--
-- Privado: lo escribe y lo lee sólo el servidor de Julieta (service_role). Aditivo.

create table if not exists public.martina_borradores (
  id             bigserial primary key,
  para           text not null,
  borrador       text not null,
  version        text,
  igual          boolean,
  origen         text,
  "creadoEn"     timestamptz not null default now(),
  "respondidoEn" timestamptz
);
create index if not exists martina_borradores_fecha on public.martina_borradores ("creadoEn" desc);

create table if not exists public.martina_estilo (
  quien           text primary key,
  guia            text not null,
  pares           int,
  "actualizadoEn" timestamptz not null default now()
);

alter table public.martina_borradores enable row level security;
alter table public.martina_estilo enable row level security;
revoke all on public.martina_borradores, public.martina_estilo from anon, authenticated;
revoke all on sequence public.martina_borradores_id_seq from anon, authenticated;
