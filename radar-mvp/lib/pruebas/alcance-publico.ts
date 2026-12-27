/** Consultas que dicen qué podría hacer alguien con la clave pública. Vacío es que nada. */

/** Tablas y vistas en las que un visitante o un registrado puede hacer algo por su cuenta. */
export const ALCANCE_PUBLICO = `
  select coalesce(string_agg(distinct c.relname, ',' order by c.relname), '')
    from pg_class c
   cross join (values ('anon'), ('authenticated')) quien(papel)
   cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) que(permiso)
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
     and has_table_privilege(quien.papel, c.oid, que.permiso);`;

export const FUNCIONES_PUBLICAS = `
  select coalesce(string_agg(distinct p.proname, ',' order by p.proname), '')
    from pg_proc p cross join (values ('anon'), ('authenticated')) quien(papel)
   where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype
     and has_function_privilege(quien.papel, p.oid, 'execute');`;
