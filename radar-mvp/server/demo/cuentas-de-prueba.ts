/**
 * Cuentas inventadas con el servidor de verdad delante. La página pide, el Radar contesta como en
 * producción, y detrás hay una base en memoria que mezcla como Supabase Auth 2.200.0: la clave que llega
 * sustituye a la suya, `null` la borra y la que no llega se queda.
 */
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { RadarAlert, Simulation } from '../commercial.js';
import { turno, type Contestar, type MiRadar } from './navegador-de-prueba.js';

type Bolsa = Record<string, unknown>;

/** Lo que una persona tiene guardado, con los nombres de la base. */
export interface Guardado {
  radar_preferences?: MiRadar;
  radar_simulations?: Simulation[];
  radar_alerts?: RadarAlert[];
  favorites?: Array<{ kind: string; id: string; at: string }>;
  /** El plan. En la base lo guarda aparte, donde esa persona no puede escribir. */
  plan?: 'pro';
}
/** Lo mismo, como lo enseña la página. */
export interface ALaVista { ciudad: string | undefined; simulaciones: string; alerta: string | null; corazones: string }

interface Fila { guardado: Bolsa; escrituras: number }
const filas = new Map<string, Fila>();

const mezclar = (antes: Bolsa, cambios: Bolsa = {}): Bolsa => (
  Object.fromEntries(Object.entries({ ...antes, ...cambios }).filter(([, valor]) => valor !== null))
);
const personaDe = (autorizacion = ''): string => (
  JSON.parse(Buffer.from(autorizacion.split('.')[1] ?? 'e30', 'base64url').toString()).sub ?? ''
);

const supabase = createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://base.local');
  let cuerpo = '';
  for await (const trozo of req) cuerpo += trozo;
  const id = pathname === '/auth/v1/user' ? personaDe(req.headers.authorization) : pathname.replace('/auth/v1/admin/users/', '');
  if (req.method === 'PUT') {
    const { guardado, escrituras } = filas.get(id)!;
    filas.set(id, { guardado: mezclar(guardado, JSON.parse(cuerpo).user_metadata), escrituras: escrituras + 1 });
  }
  const fila = filas.get(id);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(fila ? {
    id, email: 'persona@ejemplo.test', user_metadata: fila.guardado, app_metadata: { plan: fila.guardado.plan },
    updated_at: new Date(Date.parse('2026-12-28T10:00:00.000Z') + fila.escrituras * 1_000).toISOString(),
  } : []));
});

async function abrirAqui(servidor: Server): Promise<string> {
  await new Promise<void>((listo) => { servidor.listen(0, '127.0.0.1', listo); });
  return `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
}

process.env.VERCEL = '1';
process.env.SUPABASE_URL = await abrirAqui(supabase);
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);
const { manejarPeticion } = await import('../index.js');
const radar = createServer(manejarPeticion);
const direccion = await abrirAqui(radar);

export function cerrar(): void {
  [radar, supabase].forEach((servidor) => { servidor.closeAllConnections(); servidor.close(); });
}

let enMarcha = 0;
/** Lo que pide la página, contestado por el Radar. */
export const alRadar: Contestar = async (url, { method, headers, body } = {}) => {
  enMarcha += 1;
  try {
    const respuesta = await fetch(direccion + url, { method, headers, body });
    return new Response(await respuesta.arrayBuffer(), { status: respuesta.status });
  } finally {
    enMarcha -= 1;
  }
};

/** Deja que termine todo lo que está en marcha, menos lo que la prueba tenga retenido. */
export async function asentar(): Promise<void> {
  for (let quietos = 0; quietos < 25; quietos = enMarcha ? 0 : quietos + 1) await turno();
}

export const simulacion = (id: string, base = 500): Simulation => ({ key: `banco:${id}`, kind: 'banco', id, base });

/** Una persona nueva con esto guardado en su cuenta. */
export function crearCuenta(guardado: Guardado = {}) {
  const id = randomUUID();
  filas.set(id, { guardado: { onboarding_hitos: ['bienvenida'], ...guardado }, escrituras: 0 });
  const tiene = (): Guardado => filas.get(id)!.guardado;
  return {
    id,
    /** Lo que hay ahora mismo en la cuenta. */
    tiene(): ALaVista {
      const { radar_preferences, radar_simulations = [], radar_alerts: [alerta] = [], favorites = [] } = tiene();
      return {
        ciudad: radar_preferences?.city,
        simulaciones: radar_simulations.map(({ key, base }) => `${key} ${base}`).sort().join(),
        alerta: alerta ? `${alerta.city} ${alerta.active ? 'activa' : 'en pausa'}` : null,
        corazones: favorites.map(({ kind, id: ficha }) => `${kind}:${ficha}`).sort().join(),
      };
    },
    /** Lo que busca cada una de sus alertas. */
    alertas: () => (tiene().radar_alerts ?? []).map(({ city, budget }) => `${city} ${budget}`).sort().join(),
    escrituras: () => filas.get(id)!.escrituras,
    /** Lo que esa persona cambia entre tanto desde otro aparato. */
    cambiarDesdeElTelefono(cambiar: (guardado: Guardado) => Guardado): void {
      const { escrituras } = filas.get(id)!;
      filas.set(id, { guardado: { ...tiene(), ...cambiar(tiene()) }, escrituras: escrituras + 1 });
    },
  };
}
export type Cuenta = ReturnType<typeof crearCuenta>;
