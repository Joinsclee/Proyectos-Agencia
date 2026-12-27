-- Limpiar las fichas que ya no existen: por fuente, por tandas y sin tocar lo guardado.
--
-- POR QUÉ. La limpieza anterior (20261111000001) tenía dos fallos:
--
--   1. No limpiaba. Lo borraba todo en una sola orden, que a mano tardó 40 s, y al
--      servidor la base le corta a los 30. El 2026-12-27 había 30.208 fichas y 76.174
--      arriendos caducados, los más antiguos de junio.
--   2. Si hubiera limpiado, habría sido peligroso: en cuanto un banco cargaba algo,
--      borraba lo no visto en 45 días de TODAS las fuentes. Con FincaRaíz parada ese
--      tiempo se llevaba su catálogo entero.
--
-- QUÉ BORRA AHORA. Lo que lleva `p_days` días sin verse, y además:
--
--   · si la ficha sigue activa, su fuente tiene que haber hecho cuatro cargas buenas
--     desde entonces. Buena es la que guardó al menos la mitad que la mejor de los
--     últimos 180 días, así que ni una fuente parada, ni una a medio gas, ni la primera
--     carga tras una caída borran nada.
--   · nunca una ficha que alguien tenga en favoritos, en una simulación guardada o
--     desbloqueada con su cupo.
--
-- Cada llamada borra como mucho `p_max` y devuelve cuántas; el cron repite hasta que no
-- queda nada (`purgarNoVistos` en `lib/supabase.ts`).
--
-- ORDEN. Aplicar ANTES de publicar el cron que la usa: hasta entonces no se limpia nada.
-- Borrar no encoge el archivo de la base, solo deja sitio para reutilizar. Para recuperar
-- el espacio hace falta `vacuum full` una vez, con la carga parada.

-- Desde cuándo se da por desaparecida una ficha activa de esta fuente. NULL si no ha
-- cargado lo bastante como para saberlo, y entonces no se borra ninguna.
create or replace function public.limite_de_caducidad(p_fuente text, p_days integer)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  with cargas as (
    select started_at, records_inserted, max(records_inserted) over () as mejor
      from public.scraping_logs
     where source = p_fuente
       and records_inserted > 0
       and started_at > now() - interval '180 days'
  )
  select least(now() - make_interval(days => p_days), started_at)
    from cargas
   where records_inserted * 2 >= mejor
   order by started_at desc
  offset 3 limit 1
$$;

create or replace function public.purgar_no_vistos(p_days integer default 45, p_max integer default 1000)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  plazo timestamptz;
  en_venta integer;
  en_arriendo integer := 0;
begin
  if p_days is null or p_days < 15 then
    raise exception 'plazo demasiado corto (% días): el mínimo es 15', p_days;
  end if;
  plazo := now() - make_interval(days => p_days);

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
  ), fuentes as materialized (
    select source, public.limite_de_caducidad(source, p_days) as limite
      from (select distinct source from public.scraping_logs) f
  ), caducadas as (
    select i.id
      from public.inmuebles i
      left join fuentes f on f.source = i.source
     where i.last_seen_at < plazo
       and (not i.is_active or i.last_seen_at < f.limite)
       and not exists (select 1 from guardadas g where g.id = i.id::text)
     order by i.last_seen_at
     limit p_max
  )
  delete from public.inmuebles i using caducadas c where i.id = c.id;
  get diagnostics en_venta = row_count;

  if en_venta < p_max then
    with fuentes as materialized (
      select source, public.limite_de_caducidad(source, p_days) as limite
        from (select distinct source from public.scraping_logs) f
    ), caducados as (
      select r.id
        from public.rental_listings r
        left join fuentes f on f.source = r.source || '-arriendo'
       where r.last_seen_at < plazo
         and (not r.is_active or r.last_seen_at < f.limite)
       order by r.last_seen_at
       limit p_max - en_venta
    )
    delete from public.rental_listings r using caducados c where r.id = c.id;
    get diagnostics en_arriendo = row_count;
  end if;

  return en_venta + en_arriendo;
end $$;

comment on function public.purgar_no_vistos(integer, integer) is
  'Borra hasta p_max fichas y arriendos que su fuente ya no enseña. Devuelve cuántos.';

revoke all on function public.purgar_no_vistos(integer, integer) from public, anon, authenticated;
revoke all on function public.limite_de_caducidad(text, integer) from public, anon, authenticated;
grant execute on function public.purgar_no_vistos(integer, integer) to service_role;

drop function if exists public.purgar_inmuebles_caducados(integer);
