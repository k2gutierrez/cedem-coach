  -- ============================================================================
  -- CEDEM · Búsqueda de material con semántica "alguno de los términos" (014)
  -- Pegar en Supabase → SQL Editor → Run. Idempotente.
  --
  -- Antes exigía TODAS las palabras en el fragmento (plainto_tsquery), así que
  -- "Consejo de José Carlos" fallaba cuando la tabla decía "José Carlos Esquer"
  -- pero no la palabra "Consejo". Ahora basta con que aparezca cualquiera y el
  -- ranking premia las coincidencias.
  -- ============================================================================

  create or replace function public.buscar_material(consulta text, limite int default 10)
  returns table (material_id uuid, titulo text, tipo text, fragmento text, rank real)
  language sql stable as $$
    with q as (select websearch_to_tsquery('spanish', consulta) as tsq)
    select m.id, m.titulo, m.tipo, f.texto,
          ts_rank(f.tsv, q.tsq) as rank
    from public.material_fragmentos f
    join public.material m on m.id = f.material_id
    cross join q
    where f.tsv @@ q.tsq
    order by rank desc
    limit limite;
  $$;
