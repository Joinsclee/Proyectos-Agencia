-- Todas las ciudades y todos los barrios en los filtros.
--
-- La web los sacaba de una muestra de fichas: ofrecía 82 de las 139 ciudades con avisos y 111
-- de los 395 barrios de Bogotá. Aquí los da la base entera, con los índices de
-- `20261227000003_busqueda_por_ciudad.sql`; medido el 2026-12-28, menos de medio segundo.
--
-- Solo lee. Se puede aplicar dos veces, y antes o después de publicar la web: mientras falte,
-- la web sigue con la muestra.

-- Salta de ciudad en ciudad por el índice en vez de recorrer los 150.000 avisos.
create or replace function public.ciudades_con_avisos(
  p_bancos text[], p_precio_max numeric, p_descuento_max numeric
)
returns jsonb
language sql stable
set search_path = public, pg_temp
as $$
  with recursive portal as (
    (select i.city
       from public.inmuebles i
      where i.is_active and i.source = 'fincaraiz'
        and (i.features->>'is_project' is null or i.features->>'is_project' = 'false')
        and i.price <= p_precio_max and (i.discount_pct is null or i.discount_pct <= p_descuento_max)
      order by i.city limit 1)
    union all
    select (select i.city
              from public.inmuebles i
             where i.is_active and i.source = 'fincaraiz'
               and (i.features->>'is_project' is null or i.features->>'is_project' = 'false')
               and i.price <= p_precio_max and (i.discount_pct is null or i.discount_pct <= p_descuento_max)
               and i.city > portal.city
             order by i.city limit 1)
      from portal
     where portal.city is not null
  ),
  bancos as (
    select distinct i.city
      from public.inmuebles i
     where i.is_active and i.source = any (p_bancos)
       and i.price <= p_precio_max and (i.discount_pct is null or i.discount_pct <= p_descuento_max)
  ),
  remates as (
    select distinct r.city
      from public.remates r
     where r.is_active and r.auction_date >= (now() at time zone 'America/Bogota')::date
  )
  select jsonb_build_object(
    'portal', (select coalesce(jsonb_agg(city order by city), '[]') from portal where city is not null),
    'bancos', (select coalesce(jsonb_agg(city order by city), '[]') from bancos where city is not null),
    'remates', (select coalesce(jsonb_agg(city order by city), '[]') from remates where city is not null)
  );
$$;

-- Los barrios de una ciudad con sus avisos, del que más tiene al que menos.
create or replace function public.barrios_de_portales(
  p_ciudades text[], p_precio_max numeric, p_descuento_max numeric
)
returns jsonb
language sql stable
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_array(zone, avisos) order by avisos desc, zone), '[]')
    from (
      select i.zone, count(*) as avisos
        from public.inmuebles i
       where i.is_active and i.source = 'fincaraiz'
         and (i.features->>'is_project' is null or i.features->>'is_project' = 'false')
         and i.price <= p_precio_max and (i.discount_pct is null or i.discount_pct <= p_descuento_max)
         and i.city = any (p_ciudades) and i.zone is not null
       group by i.zone
    ) barrios;
$$;

revoke all on function public.ciudades_con_avisos(text[], numeric, numeric) from public, anon, authenticated;
revoke all on function public.barrios_de_portales(text[], numeric, numeric) from public, anon, authenticated;
grant execute on function public.ciudades_con_avisos(text[], numeric, numeric) to service_role;
grant execute on function public.barrios_de_portales(text[], numeric, numeric) to service_role;
