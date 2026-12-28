/**
 * Lo que valen los pagos aprobados, contado por la base, en un Postgres de verdad.
 *
 * Un error aquí no da ningún aviso: a alguien se le acaba antes lo que pagó, o le dura de más.
 */
import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import { arrancarPostgres, type PostgresTemporal } from './pruebas/postgres-temporal.js';

const COBRAR = '20261228000001_cobrar_con_wompi.sql';
const ANA = '11111111-1111-4111-8111-111111111111';
const LUIS = '22222222-2222-4222-8222-222222222222';

const posible = arrancarPostgres(COBRAR);
const base = posible as PostgresTemporal;
after(() => posible?.parar());

const referencia = (letra: string) => `RADAR-${letra.repeat(24)}`;
const dia = (n: number) => Date.UTC(2027, 0, n);
const crear = (letra: string, quien = ANA, entorno = 'prod') => base.sql(
  `insert into public.radar_payments (reference, user_id, environment, amount_in_cents)
   values ('${referencia(letra)}', '${quien}', '${entorno}', 4990000);`, 'service_role',
);
let avisos = 0;
const orden = (letra: string, estado: string, cuando: number, firma?: string) => {
  avisos += 1;
  return `select applied from public.apply_wompi_payment_event('${referencia(letra)}', 'tx-${letra}', '${estado}', 'CARD',
    4990000, 'COP', ${cuando}, '${firma ?? avisos.toString(16).padStart(64, '0')}', 30);`;
};
const avisar = (...args: Parameters<typeof orden>) => base.sql(orden(...args), 'service_role');
const hasta = (letra: string) => base.sql(
  `select to_char(valid_until at time zone 'UTC', 'YYYY-MM-DD') from public.radar_payments where reference = '${referencia(letra)}';`,
);

describe('pagos', { skip: posible ? false : 'sin Postgres en este equipo' }, () => {
  test('antes no se podía guardar un pago con dinero real; después sí, y aplicarla dos veces no rompe nada', () => {
    base.sql(`insert into auth.users (id, email) values ('${ANA}', 'ana@ejemplo.test'), ('${LUIS}', 'luis@ejemplo.test');`, 'supabase_admin');
    assert.throws(() => crear('A'), /radar_payments_environment_check/);

    base.aplicar(COBRAR);
    base.aplicar(COBRAR);

    crear('A');
    assert.throws(() => crear('B', ANA, 'otro'), /radar_payments_environment_check/);
  });

  describe('cuánto dura', () => {
    beforeEach(() => { base.sql('delete from public.radar_payments;'); });

    test('un pago vale 30 días desde que se hace', () => {
      crear('A');
      avisar('A', 'APPROVED', dia(1));

      assert.equal(hasta('A'), '2027-01-31');
    });

    test('renovar antes de tiempo suma los días que quedaban', () => {
      for (const letra of ['A', 'B']) crear(letra);
      avisar('A', 'APPROVED', dia(1));
      avisar('B', 'APPROVED', dia(26));

      assert.equal(hasta('B'), '2027-03-02', '30 días a partir del 31 de enero');
    });

    test('renovar cuando ya venció empieza a contar ese día', () => {
      for (const letra of ['A', 'B']) crear(letra);
      avisar('A', 'APPROVED', dia(1));
      avisar('B', 'APPROVED', dia(60));

      assert.equal(hasta('B'), '2027-03-31');
    });

    test('si se anula uno, el otro se queda con sus 30 días', () => {
      for (const letra of ['A', 'B']) crear(letra);
      avisar('A', 'APPROVED', dia(1));
      avisar('B', 'APPROVED', dia(2));
      avisar('A', 'VOIDED', dia(3));

      assert.equal(hasta('B'), '2027-02-01');
    });

    test('dos pagos aprobados a la vez también se suman', async () => {
      for (const letra of ['A', 'B']) crear(letra);
      await Promise.all([
        base.aLaVez(orden('A', 'APPROVED', dia(1)), 'service_role'),
        base.aLaVez(orden('B', 'APPROVED', dia(1)), 'service_role'),
      ]);

      assert.deepEqual([hasta('A'), hasta('B')].sort(), ['2027-01-31', '2027-03-02']);
    });

    test('el pago de otra persona, o uno de prueba, no cuentan', () => {
      crear('A', LUIS);
      crear('B', ANA, 'test');
      crear('C');
      for (const letra of ['A', 'B', 'C']) avisar(letra, 'APPROVED', dia(1));

      assert.equal(hasta('C'), '2027-01-31');
    });

    test('un aviso repetido o que llega tarde no cambia nada', () => {
      crear('A');
      assert.equal(avisar('A', 'APPROVED', dia(5), 'a'.repeat(64)), 't');
      assert.equal(avisar('A', 'APPROVED', dia(5), 'a'.repeat(64)), 'f');
      assert.equal(avisar('A', 'PENDING', dia(4)), 'f');

      assert.equal(hasta('A'), '2027-02-04');
    });
  });

  test('un visitante no puede aprobar pagos', () => {
    for (const papel of ['anon', 'authenticated']) {
      assert.throws(() => base.sql(orden('A', 'APPROVED', dia(1)), papel), /permission denied/);
    }
  });
});
