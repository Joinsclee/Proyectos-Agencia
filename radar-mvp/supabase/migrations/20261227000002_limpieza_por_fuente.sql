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
--   · si la ficha sigue activa, su CIUDAD tiene que haberse leído ENTERA cuatro veces desde
--     entonces: hasta la última página, sin que fallara ninguna, con al menos la mitad de
--     avisos que en su mejor lectura de los últimos 180 días y dentro de una carga que
--     también guardó la mitad que la mejor. Así, ni una fuente parada, ni una ciudad que
--     dejó de leerse borran nada.
--     Se pide por ciudad y no por carga porque de julio a diciembre de 2026 FincaRaíz no
--     llegó al final de todas sus ciudades ni una vez.
--
--     OJO con las ciudades grandes. De cada una solo se leen las 120 primeras páginas: en
--     Bogotá, 2.520 avisos de 42.363. Que una ficha suya lleve 45 días sin verse no dice
--     nada: el 2026-12-27, 18 de 30 seguían publicadas. De esas ciudades no se borra nada
--     activo; para limpiarlas hay que leerlas enteras o mirar cada ficha una a una.
--   · de un banco, nada que siga activo: no apunta qué leyó, y retirar lo que ya no
--     publica le toca a su propia carga.
--   · nunca una ficha que alguien tenga en favoritos, en una simulación guardada o
--     desbloqueada con su cupo.
--
-- Cada llamada borra como mucho `p_max` y devuelve cuántas; el cron repite hasta que no
-- queda nada (`purgarNoVistos` en `lib/supabase.ts`).
--
-- ORDEN. Aplicar ANTES de publicar el cron que la usa: hasta entonces no se limpia nada.
-- Borrar no encoge el archivo de la base, solo deja sitio para reutilizar. Para recuperar
-- el espacio hace falta `vacuum full` una vez, con la carga parada.

-- Las ciudades que esta fuente ha leído enteras al menos cuatro veces, y la fecha de la
-- cuarta más reciente: lo que no se ha visto desde entonces ya no está publicado.
create or replace function public.ciudades_comprobadas(p_fuente text)
returns table (ciudad text, desde timestamptz)
language sql
stable
set search_path = ''
as $$
  with cargas as (
    select id, started_at, meta, records_inserted, max(records_inserted) over () as mejor
      from public.scraping_logs
     where source = p_fuente
       and records_inserted > 0
       and started_at > now() - interval '180 days'
  ), lecturas as (
    select z.zona ->> 'zona' as ciudad, c.id, c.started_at, max((z.zona ->> 'seen')::integer) as avisos,
           bool_and(coalesce((z.zona ->> 'completed')::boolean, false)) as entera
      from cargas c
     cross join lateral jsonb_array_elements(case when jsonb_typeof(c.meta -> 'zonas') = 'array' then c.meta -> 'zonas' else '[]' end) z(zona)
     where c.records_inserted * 2 >= c.mejor
     group by 1, 2, 3
  ), buenas as (
    select l.ciudad, l.started_at, row_number() over (partition by l.ciudad order by l.started_at desc) as n
      from (select *, max(avisos) over (partition by lecturas.ciudad) as mejor from lecturas) l
     where l.entera and l.avisos > 0 and l.avisos * 2 >= l.mejor
  )
  select b.ciudad, b.started_at from buenas b where b.n = 4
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
  ), leidas as materialized (
    select f.source, c.ciudad, c.desde
      from (select distinct source from public.scraping_logs) f
     cross join lateral public.ciudades_comprobadas(f.source) c
  ), caducadas as (
    select i.id
      from public.inmuebles i
      left join leidas l on l.source = i.source and l.ciudad = i.city
     where i.last_seen_at < plazo
       and (not i.is_active or i.last_seen_at < l.desde)
       and not exists (select 1 from guardadas g where g.id = i.id::text)
     order by i.last_seen_at
     limit p_max
  )
  -- La fecha se vuelve a mirar al borrar: si una carga renueva la ficha mientras tanto, se queda.
  delete from public.inmuebles i using caducadas c where i.id = c.id and i.last_seen_at < plazo;
  get diagnostics en_venta = row_count;

  if en_venta < p_max then
    with leidas as materialized (
      select f.source, c.ciudad, c.desde
        from (select distinct source from public.scraping_logs) f
       cross join lateral public.ciudades_comprobadas(f.source) c
    ), caducados as (
      select r.id
        from public.rental_listings r
        left join leidas l on l.source = r.source || '-arriendo' and l.ciudad = r.city
       where r.last_seen_at < plazo
         and (not r.is_active or r.last_seen_at < l.desde)
       order by r.last_seen_at
       limit p_max - en_venta
    )
    delete from public.rental_listings r using caducados c where r.id = c.id and r.last_seen_at < plazo;
    get diagnostics en_arriendo = row_count;
  end if;

  return en_venta + en_arriendo;
end $$;

comment on function public.purgar_no_vistos(integer, integer) is
  'Borra hasta p_max fichas y arriendos que su fuente ya no enseña. Devuelve cuántos.';

revoke all on function public.purgar_no_vistos(integer, integer) from public, anon, authenticated;
revoke all on function public.ciudades_comprobadas(text) from public, anon, authenticated;
grant execute on function public.purgar_no_vistos(integer, integer) to service_role;

drop function if exists public.purgar_inmuebles_caducados(integer);
