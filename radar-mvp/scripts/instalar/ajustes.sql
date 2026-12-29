-- Lo que la base de producción tiene y las migraciones no ponen. Se puede aplicar dos veces.

alter table public.remates enable row level security;
alter table public.oportunidades_historial enable row level security;
alter table public.radar_cron_jobs enable row level security;

-- Sin un plazo propio, el servidor hereda los 8 s de `authenticator` y las ciudades grandes
-- se quedan sin cifras. El aviso es obligatorio: PostgREST guarda en memoria los ajustes.
alter role service_role set statement_timeout = '30s';
notify pgrst, 'reload config';
