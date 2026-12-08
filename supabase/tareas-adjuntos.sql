-- ============================================================================
-- Archivos y notas de voz en las tareas (Juan, 08/12: «adjuntos y notas de voz dentro de las tareas»).
--
-- Las columnas ya existían: tareas.adjuntos y tarea_comentarios.adjuntos (jsonb, lista de Adjunto: id, tipo, nombre,
-- mime, bytes, ruta, duracion, picos, notaDeVoz, bucket, transcripcion…). Esto suma el bucket PRIVADO `tareas`:
-- cada archivo va en la carpeta de su tarea (<tareaId>/aaaa-mm/<id>-<nombre>) y sólo lo ve, sube o borra quien
-- puede ver esa tarea (las mismas reglas de tareas_ver: una privada sólo la ven los suyos). Se ve con URL firmada.
-- Martina sube con service_role (el audio de donde sacó la tarea) y transcribe las notas de voz.
--
-- Aditivo e idempotente.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tareas', 'tareas', false, 52428800, null)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ¿La tarea de esta carpeta es visible para quien pregunta? La consulta corre con su sesión: el RLS de tareas decide.
drop policy if exists tareas_archivos_ver    on storage.objects;
drop policy if exists tareas_archivos_subir  on storage.objects;
drop policy if exists tareas_archivos_borrar on storage.objects;

create policy tareas_archivos_ver on storage.objects
  for select to authenticated
  using (bucket_id = 'tareas' and public.puede_entrar()
         and exists (select 1 from public.tareas t where t.id = (storage.foldername(name))[1]));

create policy tareas_archivos_subir on storage.objects
  for insert to authenticated
  with check (bucket_id = 'tareas' and public.puede_entrar()
              and exists (select 1 from public.tareas t where t.id = (storage.foldername(name))[1]));

create policy tareas_archivos_borrar on storage.objects
  for delete to authenticated
  using (bucket_id = 'tareas' and public.puede_entrar()
         and exists (select 1 from public.tareas t where t.id = (storage.foldername(name))[1]));
