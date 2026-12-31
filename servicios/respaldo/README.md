# Copias de seguridad semanales

Lo pidió Yari el 09/12, con tres reglas:

1. **La copia es una base separada del original.** La de la base vive en el servidor de Martina, no en Supabase ni en Google. La de los archivos del Drive vive en el Storage de Supabase desde el 30/12 (pedido de Juan Cruz: en el servidor ocupaba demasiado), en el bucket privado `copia-drive`.
2. **La copia tiene menos permisos que el sistema.**
   - En Supabase usa la cuenta `respaldo_lector`. Puede leer todo, pero no puede cambiar ni borrar nada; lo único que puede escribir es su resultado en `public.respaldos`.
   - En Google usa un permiso propio que solo puede leer el Drive (`drive.readonly`). Si el permiso guardado puede escribir, la copia no corre.
   - En el servidor, todo es del usuario `respaldo` (carpeta 700). PostgreSQL escucha solo adentro del servidor, y Martina no puede leer la copia.
3. **Cada semana se prueba recuperar el sistema con la copia.**

## Qué corre y cuándo

| Qué | Cuándo (Argentina) | Archivo |
|---|---|---|
| Base | Domingos 04:00 | `respaldo-base.sh`, `apicanta-respaldo-base.{service,timer}` |
| Drive | Domingos 05:00 | `respaldo-drive.mjs`, `apicanta-respaldo-drive.{service,timer}` |

**La base**
1. Copia todo el esquema `public` de Supabase con `pg_dump`.
2. La restaura en una base nueva del servidor, armada desde la plantilla `plantilla_supabase` (ver `plantilla.sql`).
3. Cuenta las filas de cada tabla en los dos lados, y tienen que coincidir. Si una tabla cambió mientras se copiaba, su cantidad tiene que quedar entre la de antes y la de después.
4. Si todo coincide, la base restaurada pasa a ser `apicanta_respaldo`, la copia viva. Si no coincide, queda la de la semana anterior y se avisa.
5. Guarda los archivos de las últimas 8 semanas en `/opt/apicanta-respaldo/base/`.

**El Drive**
1. Baja los Docs, Planillas y Presentaciones como Word, Excel y PowerPoint, y los archivos subidos tal cual.
2. Los videos, los audios y lo que pesa más de 300 MB no se bajan, pero quedan anotados en el inventario.
3. Es incremental: solo baja lo que cambió.
4. Lo que se borra del Drive no se borra de la copia: queda marcado como borrado.
5. Sube todo al bucket `copia-drive`; en el disco del servidor queda solo `inventario.json`. Antes de pisar un archivo que cambió, guarda la versión vieja en `anteriores/<fecha>/` y la conserva 8 semanas.
6. Revisa que cada archivo esté entero (los de Office se validan como zip y los PDF por su encabezado) y que en Supabase tenga el mismo tamaño y la misma firma.
7. El límite de tamaño por archivo del Storage (Storage → Settings) tiene que ser de al menos 300 MB; lo que lo pase queda anotado como salteado.

Cada resultado queda en `public.respaldos`. Martina lo avisa en #martina-cambios, y también avisa si pasan más de 8 días sin una copia buena. En el ERP se ve en Documentación → Drive → «Copia de seguridad semanal».

## Recuperar

**La base completa o una tabla**
- La copia viva ya está restaurada y se consulta directo:
  ```bash
  sudo -u respaldo psql -d apicanta_respaldo
  ```
- Para devolver una tabla a Supabase, se exporta desde ahí:
  ```bash
  sudo -u respaldo pg_dump -d apicanta_respaldo -t public.<tabla> --data-only
  ```
  Ese archivo se carga en Supabase con una cuenta de administrador.
- Para una semana anterior, se usa el `.dump` de esa fecha con `pg_restore`.

**Un archivo del Drive**
- Está en Supabase → Storage → `copia-drive`, en la misma carpeta que en el Drive. Los nombres van sin tildes ni signos raros, porque Supabase no los acepta.
- Las versiones de semanas anteriores están en `anteriores/<fecha>/…`.
- `_inventario/inventario.json` dice el nombre real de cada archivo, qué clave tiene y si se borró del Drive.

## Instalar de cero

1. Instalar PostgreSQL 17 con pgvector (repositorio de PGDG).
2. Crear el usuario `respaldo`.
3. Correr `plantilla.sql` como `postgres`.
4. Correr `supabase/respaldo-lector.sql` en Supabase.
5. Poner la clave de `respaldo_lector` en `/etc/apicanta-respaldo/base.env`. La clave se genera y se guarda en el servidor sin mostrarse. El archivo es root:respaldo con permisos 640.
6. Poner `ERP_URL` y `RESPALDO_SECRETO` en `/etc/apicanta-respaldo/drive.env`. La misma `RESPALDO_SECRETO` va como variable de entorno en Vercel. El servidor no guarda nada de Google: le pide al ERP (`/api/respaldo/acceso`) un acceso de una hora, que sale del permiso de solo lectura guardado en `drive_conexion` con id `respaldo`.
7. Copiar los scripts a `/opt/apicanta-respaldo/bin/` (incluido `supabase-s3.mjs`) y el binario de node a `/opt/apicanta-respaldo/node`. Poner la clave S3 del Storage en `/etc/apicanta-respaldo/supabase-s3.env` (`S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`; root:respaldo, 640). Esa clave abre todos los buckets del proyecto.
8. Instalar los `.service` y `.timer` en `/etc/systemd/system/` y activar los timers.

## Lector de archivos grandes de la wiki

`wiki-grandes.mjs` (timer `apicanta-wiki-grandes`, cada 10 minutos) lee el texto de los PDF y Word de más de 30 MB, que la app no baja, para que se encuentren al buscar en la wiki. Toma las filas que la app dejó con «El archivo es muy grande para traer su texto.», baja cada archivo acá (hasta 300 MB) y guarda el texto. Usa el mismo acceso al Drive de solo lectura que la copia. En la base entra como `wiki_lector_grandes` (`supabase/wiki-grandes.sql`), que solo puede llamar a `wiki_grandes_pendientes()` y `wiki_grandes_guardar()`. Su clave está en `/etc/apicanta-respaldo/wiki.env`. Las librerías (`unpdf` y `mammoth`) van en `/opt/apicanta-respaldo/bin/wiki-grandes-modulos/node_modules`. Los tomos de manga «DBS Volume … Colored» quedan afuera a propósito.

Si un PDF grande no trae texto, porque es escaneado, lo lee Claude Code con la suscripción, no con una clave de la API. El lector lo parte en pedazos de hasta 10 páginas y 18 MB (como mucho 150 páginas por archivo) y los deja en `/var/lib/apicanta-wiki-ocr/entrada`. El servicio `apicanta-wiki-ocr` (`wiki-ocr.sh`, timer cada 5 minutos) corre como el usuario `claude`, que tiene la sesión iniciada. Lee cada pedazo con `claude -p`, con permiso solo para Read, y deja el texto en `salida/`. En la pasada siguiente el lector lo junta y lo guarda. Ninguno de los dos ve las claves del otro: solo comparten la carpeta, a través del grupo `wikiocr`, con permisos 2770. Si se llega al límite de uso de la suscripción, el pedazo se reintenta en la pasada siguiente.

## Lo que todavía no cubre

- **Los archivos subidos a Supabase Storage**, como los comprobantes y las fotos. Viven fuera de la base y no se copian.
- **Una segunda copia de la base fuera del servidor.** La copia de la base y Martina comparten servidor. Si se pierde el servidor entero, se pierde esa copia, aunque el original sigue en Supabase.
