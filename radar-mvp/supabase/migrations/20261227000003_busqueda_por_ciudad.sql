-- Que buscar no obligue a la base a releer la ciudad entera.
--
-- POR QUÉ. Es lo que cuelga el Radar. Los índices de Portales ordenan el país entero, pero
-- no saben de ciudades, tipos ni barrios: para enseñar 24 fichas hay que abrir fichas de
-- una en una hasta juntar 24 que cumplan, y están repartidas por toda la tabla. Cada una es
-- un viaje al disco. Medido en producción el 2026-12-27, con la base tranquila:
--
--     Medellín, con el orden de siempre     9.135 bloques de disco, 10,8 s
--     «Precio mayor», sin ningún filtro     12,2 s de media y 17,3 s la peor
--     edificios, «Precio menor»             44.482 fichas abiertas para encontrar 24
--     la primera ficha de Cartagena         la ciudad entera 6 veces, 6,2 s cada una
--
-- El navegador se rinde a los 25 s, y mientras tanto lo demás espera detrás.
--
-- QUÉ HACE.
--   1. Un índice por cada orden de la web que lleva dentro todo lo que se puede filtrar:
--      la base descarta sin abrir la ficha. Lo que se filtra va como clave y no en INCLUDE
--      porque así puede usarse para descartar.
--   2. Un índice por ciudad, para contar y para los comparables, que van de mil en mil.
--      Otro igual para los arriendos.
--   3. Quita los tres índices que estos sustituyen y nueve que no usa nadie: ocho sin un
--      solo uso en 68 días y uno con tres. Lo nuevo ocupa casi lo mismo que lo que se va.
--   4. Apunta cuántas fichas son de preventa. La base no lo sabe y calcula 1.472 donde hay
--      146.410; con esa cuenta prefiere leerlas todas y ordenarlas.
--
-- Medido en una copia local de la tabla (148.249 fichas, el mismo Postgres con los mismos
-- ajustes) con la web de verdad y 152 visitas, la memoria de la base vacía antes de cada una:
--
--                                                   antes      después
--     visitas que leen más de 3.000 bloques            92            4
--     bloques leídos del disco entre todas      1.472.457       85.914
--
-- Las cuatro que quedan son la primera ficha de una ciudad que aún no está en memoria.
-- LO QUE CUESTA. Guardar una ficha lee unos dos bloques más del disco (de 1,5 a 3,8 en la
-- copia, escribiendo como el motor): 2 o 3 ms sobre los 96 que ya tarda cada una.
--
-- ORDEN. Primero se publica la web que viene con esta migración, y después se aplica. La
-- web anterior pide «Precio mayor» de una forma que con las cuentas del punto 4 empeora.
--
-- CÓMO. Con `psql` y el puerto 5432, no en el editor web, que corta a los dos minutos. Lejos
-- del motor (de 9:50 a 10:35 UTC) y de las cargas: mientras se crea cada índice nadie puede
-- escribir en la tabla; leer sí. Son segundos en la copia y minutos allí, porque cada índice
-- lee la tabla entera. Si algo se corta, se vuelve a pasar entera.
--
-- No cambia ningún dato. Se deshace borrando los siete índices y la estadística de aquí, y
-- volviendo a crear los que quita con `scripts/restaurar-base/03-esquema-post.sql`.

set statement_timeout = '20min';

create index if not exists inmuebles_portal_precio_idx on public.inmuebles
  (source, price, id, city, type, zone, crece_tier, area_m2, is_opportunity, is_high,
   (features -> 'bedrooms'), (features -> 'stratum'))
  include (discount_pct)
  where is_active and (features->>'is_project' is null or features->>'is_project' = 'false');

create index if not exists inmuebles_portal_m2_idx on public.inmuebles
  (source, price_per_m2, id, city, type, zone, crece_tier, price, area_m2, is_opportunity, is_high)
  where is_active and (features->>'is_project' is null or features->>'is_project' = 'false');

-- Sin las rebajas de más del 70 %, que son errores de carga (`MAX_OPP_DISCOUNT`): la web no
-- las enseña, y al ir las primeras había que abrir las 1.268 antes de llegar a la buena.
create index if not exists inmuebles_portal_descuento_idx on public.inmuebles
  (source, discount_pct desc nulls last, id, city, type, zone, crece_tier, price, area_m2, is_opportunity, is_high)
  where is_active and (features->>'is_project' is null or features->>'is_project' = 'false')
    and (discount_pct is null or discount_pct <= 70);

create index if not exists inmuebles_portal_fecha_idx on public.inmuebles
  (source, scraped_at desc, id, city, type, zone, crece_tier, price, area_m2, is_opportunity, is_high)
  where is_active and (features->>'is_project' is null or features->>'is_project' = 'false');

create index if not exists inmuebles_portal_ciudad_idx on public.inmuebles
  (city, source_id)
  include (id, price, type, zone, crece_tier, area_m2, discount_pct, is_opportunity, is_high)
  where is_active and source = 'fincaraiz'
    and (features->>'is_project' is null or features->>'is_project' = 'false');

-- Son unas 2.200 y tienen filtro propio («muy rebajadas») y cifra en la portada.
create index if not exists inmuebles_portal_altas_idx on public.inmuebles
  (source, price, id)
  include (city, type, zone, crece_tier, area_m2, discount_pct, is_high, is_active)
  where is_active and is_high
    and (features->>'is_project' is null or features->>'is_project' = 'false');

create index if not exists rental_listings_ciudad_idx on public.rental_listings
  (city, source_id)
  where is_active and source = 'fincaraiz';

-- Quitar un índice pide la tabla para él solo un instante. Si alguien la está leyendo, se
-- desiste a los 3 segundos en vez de dejar a toda la web haciendo cola: basta con repetir.
set lock_timeout = '3s';

drop index if exists
  -- Los sustituyen los de arriba.
  public.idx_inmuebles_portal_price, public.idx_inmuebles_portal_ppm2, public.idx_inmuebles_portal_disc,
  -- Sin un solo uso en 68 días; el último, con tres.
  public.inmuebles_features_bedrooms_idx, public.inmuebles_features_stratum_idx,
  public.idx_inmuebles_bedrooms, public.idx_inmuebles_stratum, public.idx_inmuebles_area,
  public.idx_inmuebles_is_active, public.idx_inmuebles_opportunity, public.inmuebles_price_per_m2_idx;
drop index if exists public.rental_listings_market_idx;

reset lock_timeout;

create statistics if not exists public.inmuebles_preventa on (features ->> 'is_project') from public.inmuebles;
analyze public.inmuebles;
analyze public.rental_listings;

reset statement_timeout;
