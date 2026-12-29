/**
 * El comando de producción, entero: lee el calendario, corre lo que toca en su proceso
 * aparte y anota cómo acabó.
 *
 * La base es un servidor de este mismo archivo y no hay proveedor de correo, así que
 * nada de esto lee, escribe ni envía nada de verdad.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as esperar } from 'node:timers/promises';

const TSX = fileURLToPath(new URL('../node_modules/.bin/tsx', import.meta.url));
const PLANIFICADOR = fileURLToPath(new URL('./scheduler.ts', import.meta.url));

type Fila = Record<string, unknown>;

const haceDias = (dias: number): string => new Date(Date.now() - dias * 86_400_000).toISOString();

const trabajo = (nombre: string, cadencia: number, ultima: string): Fila => ({
  nombre,
  cadencia_dias: cadencia,
  habilitado: true,
  ultima_corrida: ultima,
  duracion_seg: 60,
  ultimo_estado: 'ok',
  ultimo_detalle: null,
  corriendo_desde: null,
  actualizado_en: ultima,
});

function cumple(valor: unknown, filtro: string): boolean {
  const punto = filtro.indexOf('.');
  const dato = filtro.slice(punto + 1);
  switch (filtro.slice(0, punto)) {
    case 'eq': return String(valor) === dato;
    case 'is': return valor === null;
    case 'lt': return valor !== null && String(valor) < dato;
    default: throw new Error(`La base de mentira no conoce el filtro ${filtro}`);
  }
}

/** Lo justo de PostgREST para una tabla: leer y cambiar filas con filtros. */
function baseDeMentira(calendario: Fila[], colgarLoDemas = () => false, fallar = () => false) {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://base');
    const partes: Buffer[] = [];
    for await (const parte of req) partes.push(parte as Buffer);

    // Una tarea que nunca termina: lo que pide fuera del calendario no se contesta.
    if (url.pathname !== '/rest/v1/radar_cron_jobs' && colgarLoDemas()) return;

    if (fallar()) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end('{"message":"sin base"}'); return; }

    const filtros = [...url.searchParams].filter(([clave]) => !['select', 'order'].includes(clave));
    const filas = url.pathname === '/rest/v1/radar_cron_jobs'
      ? calendario.filter((fila) => filtros.every(([clave, filtro]) => cumple(fila[clave], filtro)))
      : [];
    if (req.method === 'PATCH') {
      const cambios = JSON.parse(Buffer.concat(partes).toString('utf8')) as Fila;
      filas.forEach((fila) => Object.assign(fila, cambios));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(filas));
  });
}

/** Lanza `npm run cron:once` contra esa base y espera a que acabe. */
async function correrElPlanificador(puerto: number, entorno: Record<string, string> = {}): Promise<number> {
  const planificador = spawn(TSX, [PLANIFICADOR, '--once'], {
    env: {
      ...process.env,
      SUPABASE_URL: `http://127.0.0.1:${puerto}`,
      SUPABASE_SERVICE_ROLE_KEY: 'clave-de-mentira-para-la-prueba',
      // Vacía y no ausente: así tampoco la rellena el `.env` de quien pase la prueba.
      RESEND_API_KEY: '',
      ...entorno,
    },
    stdio: 'ignore',
  });
  const [codigo] = await once(planificador, 'exit');
  return codigo;
}

test('una pasada corre solo lo pendiente, y lo que no salió queda en rojo y por repetir', async () => {
  const haceOchoDias = haceDias(8);
  const calendario = [
    trabajo('fincaraiz', 7, haceDias(2)),
    trabajo('bancos', 7, haceDias(2)),
    trabajo('remates', 7, haceDias(2)),
    trabajo('motor', 1, haceDias(0.1)),
    trabajo('alertas', 7, haceOchoDias),
  ];
  const alDia = structuredClone(calendario.slice(0, 4));
  const base = baseDeMentira(calendario).listen(0, '127.0.0.1');
  after(() => base.close());
  await once(base, 'listening');

  const codigo = await correrElPlanificador((base.address() as AddressInfo).port);

  assert.equal(codigo, 1, 'la tarea falló: quien lo lanzó tiene que enterarse');
  assert.deepEqual(calendario.slice(0, 4), alDia, 'lo que estaba al día no se toca');
  const alertas = calendario[4];
  assert.match(String(alertas.ultimo_detalle), /No se mandó ningún aviso\. Faltan? RESEND_API_KEY.*no sale ningún correo/, 'debe llegar por qué falló');
  assert.equal(alertas.ultimo_estado, 'error');
  assert.equal(alertas.ultima_corrida, haceOchoDias, 'no salió ningún aviso: sigue pendiente');
  assert.equal(alertas.corriendo_desde, null, 'el cerrojo queda libre');
});

test('en modo demo no arranca: las cargas escribirían al vacío sin que nadie se enterara', async () => {
  const sinBase = 9;
  assert.equal(await correrElPlanificador(sinBase, { RADAR_DEMO_DATOS: '1' }), 1);
});

test('si el calendario no se deja leer a la primera, se vuelve a pedir', async () => {
  let fallos = 1;
  const base = baseDeMentira([trabajo('motor', 1, haceDias(0.1))], () => false, () => fallos-- > 0).listen(0, '127.0.0.1');
  after(() => base.close());
  await once(base, 'listening');

  assert.equal(await correrElPlanificador((base.address() as AddressInfo).port), 0);
});

test('un calendario vacío es un error, no «nada pendiente»', async () => {
  const base = baseDeMentira([]).listen(0, '127.0.0.1');
  after(() => base.close());
  await once(base, 'listening');

  assert.equal(await correrElPlanificador((base.address() as AddressInfo).port), 1);
});

for (const senal of ['SIGTERM', 'SIGINT'] as const) {
  test(`si lo paran a mitad con ${senal}, suelta su cerrojo y no toca el de otro`, async () => {
    const deOtro = haceDias(0.01);
    const haceOchoDias = haceDias(8);
    const calendario = [
      { ...trabajo('bancos', 7, haceDias(9)), corriendo_desde: deOtro },
      trabajo('motor', 1, haceDias(0.1)),
      trabajo('alertas', 7, haceOchoDias),
    ];
    let trabajando = false;
    const base = baseDeMentira(calendario, () => { trabajando = true; return true; }).listen(0, '127.0.0.1');
    after(() => { base.closeAllConnections(); base.close(); });
    await once(base, 'listening');
    const carpeta = mkdtempSync(join(tmpdir(), 'radar-latido-'));
    after(() => rmSync(carpeta, { recursive: true, force: true }));
    // Como en el contenedor: Node directamente, sin intermediarios que repartan la señal.
    const planificador = spawn(process.execPath, ['--import', 'tsx', PLANIFICADOR], {
      env: {
        ...process.env,
        SUPABASE_URL: `http://127.0.0.1:${(base.address() as AddressInfo).port}`,
        SUPABASE_SERVICE_ROLE_KEY: 'clave-de-mentira-para-la-prueba',
        RESEND_API_KEY: 're_de_mentira_para_la_prueba',
        ALERTS_FROM_EMAIL: 'avisos@ejemplo.test',
        TMPDIR: carpeta,
      },
      stdio: 'ignore',
    });
    after(() => planificador.kill('SIGKILL'));
    const fin = once(planificador, 'exit');
    for (const limite = Date.now() + 20_000; !trabajando; await esperar(25)) {
      assert.ok(Date.now() < limite, 'la tarea no llegó a arrancar');
    }
    assert.ok(calendario[2].corriendo_desde, 'con la tarea en marcha, el cerrojo está tomado');
    assert.ok(existsSync(join(carpeta, 'radar-cron.latido')), 'el latido que mira la comprobación de salud');

    planificador.kill(senal);
    const [codigo] = await fin;

    assert.equal(codigo, 0);
    assert.equal(calendario[2].corriendo_desde, null);
    assert.equal(calendario[2].ultima_corrida, haceOchoDias, 'no terminó: sigue pendiente');
    assert.equal(calendario[2].ultimo_estado, 'ok', 'pararlo no es un fallo: se repite al volver');
    assert.equal(calendario[0].corriendo_desde, deOtro);
  });
}
