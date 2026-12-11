-- 11/12: los documentos que se leyeron y no tienen nada adentro quedaban sin texto y sin decir por qué.
-- Desde ahora la pasada les pone este aviso; esto se lo pone a los que ya estaban así.
update public.wiki_documentos
set "textoError" = 'Está vacío: no tiene texto para buscar.'
where "textoEn" is not null
  and "textoError" is null
  and coalesce(texto, '') !~ '\S'
  and ("notionId" is null or jsonb_array_length(coalesce(contenido -> 'bloques', '[]'::jsonb)) = 0);
