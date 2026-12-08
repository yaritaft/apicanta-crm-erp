-- El Google de la empresa (08/12): de qué cliente OAuth salió el permiso del Drive y qué permisos dio.
-- Aditivo. Los permisos de antes no dicen nada y se renuevan con el cliente de YouTube, como hasta ahora.
-- Para deshacer: alter table public.drive_conexion drop column cliente, drop column permisos;
alter table public.drive_conexion add column if not exists cliente text;
alter table public.drive_conexion add column if not exists permisos text;
