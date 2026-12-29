import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase.js';

const POR_PAGINA = 1_000;

/** Todas las cuentas, de mil en mil. Si una página falla, lanza: una lista a medias parecería entera. */
export async function* todasLasCuentas(): AsyncGenerator<User> {
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: POR_PAGINA });
    if (error) throw new Error(error.message);
    yield* data.users;
    if (data.users.length < POR_PAGINA) return;
  }
}
