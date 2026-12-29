-- Cobrar de verdad con Wompi.
--
-- La tabla solo admitía pagos de prueba. Y cada pago valía 30 días desde que se hacía, así que
-- renovar antes de tiempo, o pagar dos veces sin querer, perdía los días que quedaban.
--
-- Ahora los pagos aprobados de una persona van uno detrás de otro. Si uno se anula, los demás
-- se recolocan. No borra ni cambia pagos ya hechos. Se puede aplicar dos veces.
--
-- Una referencia puede llevar varios intentos: si el primero no pasa y el segundo sí, el que
-- vale es el que se cobró. Y borrar una cuenta ya no borra sus pagos: quedan sin nombre, que
-- hacen falta para la contabilidad y para las devoluciones.
--
-- Cambiar la llave de `user_id` bloquea un momento la tabla de cuentas, y con ella los inicios de
-- sesión. Si está ocupada se rinde a los 3 segundos y no cambia nada: se vuelve a aplicar.

begin;
set local lock_timeout = '3s';

alter table public.radar_payments add column if not exists access_days integer;

alter table public.radar_payments drop constraint if exists radar_payments_access_days_check;
alter table public.radar_payments add constraint radar_payments_access_days_check
  check (access_days is null or access_days between 1 and 366);

alter table public.radar_payments drop constraint if exists radar_payments_environment_check;
alter table public.radar_payments add constraint radar_payments_environment_check
  check (environment in ('test', 'prod'));

alter table public.radar_payments alter column user_id drop not null;
alter table public.radar_payments drop constraint if exists radar_payments_user_id_fkey;
alter table public.radar_payments add constraint radar_payments_user_id_fkey
  foreign key (user_id) references auth.users(id) on delete set null;

create or replace function public.apply_wompi_payment_event(
  p_reference text,
  p_transaction_id text,
  p_status text,
  p_payment_method_type text,
  p_amount_in_cents integer,
  p_currency text,
  p_event_timestamp bigint,
  p_checksum text,
  p_access_days integer default 30
)
returns table (
  id uuid,
  reference text,
  user_id uuid,
  status text,
  amount_in_cents integer,
  currency char(3),
  transaction_id text,
  payment_method_type text,
  event_timestamp bigint,
  created_at timestamptz,
  updated_at timestamptz,
  paid_at timestamptz,
  valid_until timestamptz,
  applied boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.radar_payments%rowtype;
  v_aprobado record;
  v_hasta timestamptz;
  v_next_status text;
  v_event_at timestamptz;
  v_applied boolean := false;
begin
  if p_status not in ('PENDING', 'APPROVED', 'DECLINED', 'ERROR', 'VOIDED') then
    raise exception 'Estado Wompi inválido';
  end if;
  if p_access_days < 1 or p_access_days > 366 then
    raise exception 'Vigencia inválida';
  end if;
  if p_event_timestamp < 0 then
    raise exception 'Timestamp inválido';
  end if;

  -- Los avisos de una misma persona, de uno en uno: dos pagos aprobados a la vez no se verían entre sí.
  perform pg_advisory_xact_lock(hashtextextended(rp.user_id::text, 0))
     from public.radar_payments rp
    where rp.reference = p_reference;

  select *
    into v_payment
    from public.radar_payments rp
   where rp.reference = p_reference
   for update;
  if not found then
    raise exception 'Referencia de pago desconocida';
  end if;
  if v_payment.amount_in_cents <> p_amount_in_cents or v_payment.currency <> p_currency then
    raise exception 'Monto o moneda no coinciden';
  end if;
  if exists (
    select 1 from public.radar_payments rp
     where rp.transaction_id = p_transaction_id
       and rp.id <> v_payment.id
  ) then
    raise exception 'Transacción ya asociada a otra referencia';
  end if;

  -- Ya cobrado, solo cuenta lo que diga después la transacción que se cobró. Sin cobrar, una
  -- aprobación vale aunque llegue tarde: hay dinero de por medio y Wompi no la repite si se le contesta bien.
  if v_payment.last_event_checksum is distinct from p_checksum
     and (case
            when v_payment.paid_at is not null then
              v_payment.transaction_id = p_transaction_id
              and p_event_timestamp >= coalesce(v_payment.event_timestamp, 0)
            when v_payment.status = 'VOIDED' and v_payment.transaction_id = p_transaction_id then false
            when p_status = 'APPROVED' then true
            else v_payment.status <> 'VOIDED' and p_event_timestamp >= coalesce(v_payment.event_timestamp, 0)
          end) then
    v_event_at := to_timestamp(p_event_timestamp::numeric / 1000);
    v_next_status := case
      when v_payment.status = 'VOIDED' and v_payment.paid_at is not null then 'VOIDED'
      when v_payment.status = 'APPROVED' and p_status <> 'VOIDED' then 'APPROVED'
      else p_status
    end;

    update public.radar_payments rp
       set status = v_next_status,
           transaction_id = p_transaction_id,
           payment_method_type = coalesce(p_payment_method_type, rp.payment_method_type),
           event_timestamp = greatest(coalesce(rp.event_timestamp, 0), p_event_timestamp),
           last_event_checksum = p_checksum,
           updated_at = now(),
           paid_at = case when v_next_status = 'APPROVED' then coalesce(rp.paid_at, v_event_at) else rp.paid_at end,
           access_days = case when v_next_status = 'APPROVED' then coalesce(rp.access_days, p_access_days) else rp.access_days end
     where rp.id = v_payment.id;
    v_applied := true;

    -- Cada pago empieza cuando se hizo o cuando acaba el anterior, lo que llegue más tarde.
    for v_aprobado in
      select rp.id, rp.paid_at, coalesce(rp.access_days, 30) as dias
        from public.radar_payments rp
       where rp.user_id = v_payment.user_id
         and rp.environment = v_payment.environment
         and rp.status = 'APPROVED'
         and rp.paid_at is not null
       order by rp.paid_at, rp.created_at, rp.id
    loop
      v_hasta := greatest(coalesce(v_hasta, v_aprobado.paid_at), v_aprobado.paid_at) + make_interval(days => v_aprobado.dias);
      update public.radar_payments rp
         set valid_until = v_hasta
       where rp.id = v_aprobado.id and rp.valid_until is distinct from v_hasta;
    end loop;

    select * into v_payment from public.radar_payments rp where rp.id = v_payment.id;
  end if;

  return query select
    v_payment.id, v_payment.reference, v_payment.user_id, v_payment.status,
    v_payment.amount_in_cents, v_payment.currency, v_payment.transaction_id,
    v_payment.payment_method_type, v_payment.event_timestamp, v_payment.created_at,
    v_payment.updated_at, v_payment.paid_at, v_payment.valid_until, v_applied;
end;
$$;

revoke all on function public.apply_wompi_payment_event(
  text, text, text, text, integer, text, bigint, text, integer
) from public, anon, authenticated;
grant execute on function public.apply_wompi_payment_event(
  text, text, text, text, integer, text, bigint, text, integer
) to service_role;

comment on table public.radar_payments is
  'Intentos y conciliación de pagos Radar Pro en Wompi, de prueba y reales; acceso exclusivo del backend.';

commit;
