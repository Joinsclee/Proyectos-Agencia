-- Cerrar la base: solo el servidor del Radar entra en sus tablas, vistas y funciones.
--
-- POR QUÉ. El Radar lee y escribe con la clave del servidor; el navegador nunca habla
-- con la base. Aun así, la clave pública (`anon` y `authenticated`) tenía todos los
-- permisos. Las tablas estaban a salvo, porque tienen seguridad por fila sin ninguna
-- regla que abra, pero quedaban tres puertas:
--
--     oportunidades_publicas      una vista se salta esa seguridad: dejaba leer y BORRAR
--     apply_wompi_payment_event   corre con los permisos de su dueño: aprobaba un pago
--                                 pendiente a quien supiera su referencia
--     purgar_inmuebles_caducados  igual: borraba lo que llevara 15 días sin verse
--
-- La migración de pagos sí cerraba la suya, pero al restaurar la base en octubre
-- `scripts/restaurar-base/03-esquema-post.sql` lo volvió a conceder todo. Ya no lo hace, y
-- el restaurador aplica ahora esta migración antes de cargar ningún dato.
--
-- QUÉ HACE. Se lo quita todo a la clave pública, se lo deja todo al servidor y hace que
-- lo que se cree después nazca igual de cerrado. No cambia ningún dato y se puede repetir.
--
-- OJO: si algo de fuera del Radar lee estas vistas con la clave pública, dejará de poder.

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

do $$
declare
  funcion regprocedure;
  vista regclass;
begin
  -- Las de pgvector se dejan como están: son operaciones que usa la búsqueda en `documents`.
  for funcion in
    select p.oid from pg_catalog.pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and not exists (select 1 from pg_catalog.pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on routine %s from public, anon, authenticated', funcion);
    execute format('grant execute on routine %s to service_role', funcion);
  end loop;

  -- Las vistas pasan a mirar con los permisos de quien pregunta, no con los de su dueño.
  if current_setting('server_version_num')::int >= 150000 then
    for vista in
      select c.oid from pg_catalog.pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
         and not exists (select 1 from pg_catalog.pg_depend d where d.objid = c.oid and d.deptype = 'e')
    loop
      execute format('alter view %s set (security_invoker = true)', vista);
    end loop;
  end if;
end $$;

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
-- Postgres deja que cualquiera ejecute una función nueva, y eso solo se quita sin indicar
-- el esquema. Vale para las que cree `postgres` en cualquier otro.
alter default privileges for role postgres revoke execute on functions from public;
