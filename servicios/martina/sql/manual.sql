-- El manual de Julieta (Juan, 10/12: «que Manu la vaya moldeando: que le enseñe nuevas responsabilidades y tareas
-- y que ella las aprenda y se las programe sola»).
--
-- Dos tipos de cosas que le enseñan y que no se olvidan:
-- · contexto: lo que tiene que saber siempre (su objetivo, cómo trabaja Yari, cómo se organiza el equipo, cómo es alguien).
--   Va en su prompt. visibilidad 'direccion' = sólo cuando habla con Yari, Manu o Juan; 'todos' = con cualquiera.
--   sobre = el mail de la persona de la que habla (vacío si es general).
-- · habilidad: algo que hace, con sus instrucciones en palabras de quien se lo enseñó. Se dispara:
--     'pedido'  cuando se lo piden («hacé el reporte de Yari»),
--     'horario' sola, los días y a la hora que le dijeron (dias: todos | habiles | lun,mar,mie…),
--     'canal'   cuando alguien escribe en un canal (canal = el nombre, sin #).
--   para = el slack id de quien recibe el resultado. modo 'revision' = primero se lo manda a quien se la enseñó como
--   borrador para aprobar; 'directo' = se lo manda a 'para'. Corre con los permisos de quien se la enseñó (duenio).
--   correcciones = lo que le fueron corrigiendo, en orden.
--
-- Sólo la usa el servicio de Julieta (clave de servicio): nadie más la lee ni la escribe. Idempotente.
create table if not exists public.martina_manual (
  id             bigserial primary key,
  tipo           text not null check (tipo in ('contexto', 'habilidad')),
  nombre         text not null,
  texto          text not null,                       -- el contexto, o las instrucciones de la habilidad
  visibilidad    text not null default 'direccion' check (visibilidad in ('direccion', 'todos')),
  sobre          text not null default '',
  disparador     text check (disparador in ('pedido', 'horario', 'canal')),
  dias           text,
  hora           text check (hora is null or hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  canal          text,
  para           text,
  "paraNombre"   text,
  modo           text not null default 'revision' check (modo in ('revision', 'directo')),
  duenio         text,                                -- mail de quien se la enseñó
  "duenioSlack"  text,
  correcciones   jsonb not null default '[]',
  activo         boolean not null default true,
  "ultimaVez"    timestamptz,
  veces          int not null default 0,
  "creadoPor"    text,
  "creadoEn"     timestamptz not null default now(),
  "editadoEn"    timestamptz not null default now(),
  constraint martina_manual_habilidad check (tipo = 'contexto' or disparador is not null)
);
create index if not exists martina_manual_activo on public.martina_manual (tipo) where activo;
alter table public.martina_manual enable row level security;
revoke all on public.martina_manual from anon, authenticated;
