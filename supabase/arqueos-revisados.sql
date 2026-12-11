-- Lo que se decidió de cada movimiento cargado después de un arqueo con fecha de antes (Aldana, 11/12: el pago a Daniel que ningún saldo
-- descontaba). Por id del gasto, cobro o devolución: {"<id>": {"decision": "en-el-conteo", "por": "...", "en": "<iso>"}}.
-- Lo usa src/lib/cargado-despues-de-contar.ts. Aditivo: sin la columna, la app no recuerda «Ya estaba en el conteo».
alter table public.arqueos add column if not exists revisados jsonb;
