-- Notas del cobro de una cuota vencida (Aldana, 15/12: «una opción para dejar notas en la lista de cuotas vencidas, así voy dejando
-- asentado en qué estado está cada uno»). Una bitácora que se suma, no se pisa: [{"id","texto","por","en"}]. La escriben Finanzas y
-- el closer de la cuota con los permisos que ya tienen sobre cuotas. Una sola columna nueva, vacía. Aditivo: no toca datos.
alter table public.cuotas add column if not exists "notasCobro" jsonb;
comment on column public.cuotas."notasCobro" is 'Bitácora del cobro de la cuota: notas con quién y cuándo (la app: components/finanzas/NotasDeCobro.tsx).';
