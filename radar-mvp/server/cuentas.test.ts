import assert from 'node:assert/strict';
import test from 'node:test';
import { supabase } from '../lib/supabase.js';
import { todasLasCuentas } from './cuentas.js';

const conCuentas = (total: number) => async ({ page = 1, perPage = 50 } = {}) => {
  const desde = (page - 1) * perPage;
  const cuantas = Math.max(0, Math.min(perPage, total - desde));
  return { data: { users: Array.from({ length: cuantas }, (_, i) => ({ id: `cuenta-${desde + i}` })) }, error: null };
};

test('se leen todas las cuentas, también pasadas las diez mil', async (t) => {
  for (const total of [0, 1, 1_000, 12_345]) {
    t.mock.method(supabase.auth.admin, 'listUsers', conCuentas(total) as never);
    const ids = new Set<string>();
    for await (const { id } of todasLasCuentas()) ids.add(id);
    assert.equal(ids.size, total);
  }
});

test('si una página falla, se dice: una lista a medias parecería entera', async (t) => {
  t.mock.method(supabase.auth.admin, 'listUsers', async () => ({ data: { users: [] }, error: { message: 'sin base' } }) as never);
  await assert.rejects(async () => { for await (const _ of todasLasCuentas()); }, /sin base/);
});
