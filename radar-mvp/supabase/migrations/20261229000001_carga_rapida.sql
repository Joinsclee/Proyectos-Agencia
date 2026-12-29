-- Que la carga del portal no reescriba lo que no cambió.
--
-- POR QUÉ. El 2026-12-29 la carga de FincaRaíz tardó 110 minutos, y dos tercios fueron
-- guardar. Nueve de cada diez avisos llegaban idénticos a los de la semana anterior y se
-- reescribían enteros, con los 23 índices de la tabla: de 1.812.042 cambios, solo 39 se
-- hicieron sin tocarlos.
--
-- QUÉ CAMBIA.
--   · `huella`: el resumen de lo que trajo el lector. Si llega igual, solo se apunta que el
--     aviso sigue publicado (`guardarLoQueCambio` en `lib/supabase.ts`).
--   · Se van los índices de `last_seen_at`. Postgres solo deja en paz los demás índices si no
--     cambia ninguna columna indexada, y esa cambia siempre. Solo los usaba la limpieza.
--   · `fillfactor` 70: sitio en cada página para la versión nueva de la fila, que es la otra
--     condición. Medido con 50.400 avisos de la copia del 2026-12-29: sin hueco ni este
--     cambio, 6,2 s y 307 MB de diario; con 85, 1,6 s y 41 MB; con 70, 0,9 s y 16 MB. La
--     tabla ocupa un 28 % más. En una base ya cargada el hueco se va haciendo en las dos
--     primeras cargas.
--   · `guardar_veredictos`: el motor guarda sus valoraciones por grupos, no de una en una.
--   · La limpieza no vuelve a buscar desde el principio en cada tanda.
--
-- OJO. Quien corrija a mano una fila del portal tiene que poner su `huella` a null. Si no, el
-- lector la dará por igual y no volverá a escribirla.
--
-- ORDEN. Aplicar ANTES de publicar el cron que la usa: sin la columna no guardaría nada.

-- Los cambios de tabla esperan a que acabe lo que se esté leyendo, y mientras tanto la web
-- hace cola detrás. Si no entran en 3 s, falla: se repite en otro momento, que no deja nada a medias.
set lock_timeout = '3s';

alter table public.inmuebles add column if not exists huella text;
alter table public.rental_listings add column if not exists huella text;
comment on column public.inmuebles.huella is
  'Resumen de lo que trajo el lector del portal. A null si se corrige la fila a mano. Los bancos no la usan.';
comment on column public.rental_listings.huella is
  'Resumen de lo que trajo el lector del portal. A null si se corrige la fila a mano.';

drop index if exists public.idx_inmuebles_last_seen;
drop index if exists public.rental_listings_last_seen_idx;
alter table public.inmuebles set (fillfactor = 70);
alter table public.rental_listings set (fillfactor = 70);
reset lock_timeout;

create or replace function public.guardar_veredictos(p_veredictos jsonb)
returns integer
language sql
set search_path = ''
as $$
  with guardados as (
    update public.inmuebles i
       set is_opportunity = v.is_opportunity,
           is_high = v.is_high,
           discount_pct = v.discount_pct,
           crece_index = v.crece_index,
           crece_tier = v.crece_tier,
           cascada_nivel = v.cascada_nivel
      from jsonb_to_recordset(p_veredictos) as v(
             id uuid, is_opportunity boolean, is_high boolean, discount_pct numeric,
             crece_index numeric, crece_tier text, cascada_nivel text)
     where i.id = v.id
    returning 1
  )
  select count(*)::integer from guardados
$$;
comment on function public.guardar_veredictos(jsonb) is
  'Guarda de una vez las valoraciones de un grupo de avisos. Devuelve cuántas filas tocó.';
revoke all on function public.guardar_veredictos(jsonb) from public, anon, authenticated;
grant execute on function public.guardar_veredictos(jsonb) to service_role;

-- La limpieza, sin recorrer las dos tablas en cada tanda.
--
-- Buscaba lo caducado de mil en mil, y cada búsqueda leía las tablas enteras: el 2026-12-29
-- borró 4.000 fichas a 27 s la tanda y la quinta pasó de los 30 s que da la base. Ahora
-- busca una vez y borra de 500 en 500 mientras le quede tiempo, y cada llamada limpia una
-- tabla, que buscar en las dos podía gastar el tiempo de la segunda. Qué se puede borrar no
-- cambia: la regla está explicada en `20261227000002_limpieza_por_fuente.sql`.
--
-- Devuelve cuántas borró; se repite hasta que devuelva cero.
drop function if exists public.purgar_no_vistos(integer, integer);
create or replace function public.purgar_no_vistos(
  p_days integer default 45, p_max integer default 20000, p_tabla text default 'inmuebles')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Lejos de los 30 s, que la búsqueda ya ha gastado unos cuantos.
  hasta constant timestamptz := statement_timestamp() + interval '15 seconds';
  por_vez constant integer := 500;
  plazo timestamptz;
  ids uuid[];
  tocadas integer;
  borradas integer := 0;
begin
  if p_days is null or p_days < 15 then
    raise exception 'plazo demasiado corto (% días): el mínimo es 15', p_days;
  end if;
  if p_tabla is null or p_tabla not in ('inmuebles', 'rental_listings') then
    raise exception 'no se limpia «%»', p_tabla;
  end if;
  plazo := now() - make_interval(days => p_days);

  if p_tabla = 'inmuebles' then
    with guardadas as materialized (
      select ficha ->> 'id' as id
        from auth.users u
       cross join lateral (values (u.raw_user_meta_data -> 'favorites'), (u.raw_user_meta_data -> 'radar_simulations')) lista(fichas)
       cross join lateral jsonb_array_elements(case when jsonb_typeof(fichas) = 'array' then fichas else '[]' end) ficha
      union
      select desbloqueada.id
        from auth.users u
       cross join lateral (values (u.raw_app_meta_data -> 'unlock_quota' -> 'desbloqueadas')) lista(fichas)
       cross join lateral jsonb_array_elements_text(case when jsonb_typeof(fichas) = 'array' then fichas else '[]' end) desbloqueada(id)
    ), leidas as materialized (
      select f.source, c.ciudad, c.desde
        from (select distinct source from public.scraping_logs) f
       cross join lateral public.ciudades_comprobadas(f.source) c
    ), caducadas as (
      select i.id, i.last_seen_at
        from public.inmuebles i
        left join leidas l on l.source = i.source and l.ciudad = i.city
       where i.last_seen_at < plazo
         and (not i.is_active or i.last_seen_at < l.desde)
         and not exists (select 1 from guardadas g where g.id = i.id::text)
       order by i.last_seen_at
       limit p_max
    )
    select coalesce(array_agg(c.id order by c.last_seen_at), '{}') into ids from caducadas c;
  else
    with leidas as materialized (
      select f.source, c.ciudad, c.desde
        from (select distinct source from public.scraping_logs) f
       cross join lateral public.ciudades_comprobadas(f.source) c
    ), caducados as (
      select r.id, r.last_seen_at
        from public.rental_listings r
        left join leidas l on l.source = r.source || '-arriendo' and l.ciudad = r.city
       where r.last_seen_at < plazo
         and (not r.is_active or r.last_seen_at < l.desde)
       order by r.last_seen_at
       limit p_max
    )
    select coalesce(array_agg(c.id order by c.last_seen_at), '{}') into ids from caducados c;
  end if;

  for i in 1 .. cardinality(ids) by por_vez loop
    exit when borradas > 0 and clock_timestamp() > hasta;
    -- La fecha se vuelve a mirar al borrar: si una carga renueva la ficha mientras tanto, se queda.
    if p_tabla = 'inmuebles' then
      delete from public.inmuebles where id = any (ids[i:i + por_vez - 1]) and last_seen_at < plazo;
    else
      delete from public.rental_listings where id = any (ids[i:i + por_vez - 1]) and last_seen_at < plazo;
    end if;
    get diagnostics tocadas = row_count;
    borradas := borradas + tocadas;
  end loop;

  return borradas;
end $$;
comment on function public.purgar_no_vistos(integer, integer, text) is
  'Borra de una tabla lo que su fuente ya no enseña, hasta p_max o hasta que se acaba el tiempo. Devuelve cuántos: repetir hasta que dé cero.';
revoke all on function public.purgar_no_vistos(integer, integer, text) from public, anon, authenticated;
grant execute on function public.purgar_no_vistos(integer, integer, text) to service_role;
