/**
 * La carga de remates, con un navegador de verdad contra un portal de mentira.
 *
 * Estuvo seis semanas sin traer nada y con el tablero en verde: sin avisos que leer
 * terminaba «bien» y daba de baja los que había, hasta dejar la sección vacía. Y antes,
 * con la sesión caducada, guardó tres meses de remates sin demandante ni radicado.
 *
 * El portal y la base son servidores de este archivo: no se toca nada real.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';

interface PaginaDelListado { estado?: number; titulo?: string; avisos?: string[]; llevaALa?: number; reto?: boolean }

/** Lo que contesta el portal a cada página del listado. La que no esté es un 404. */
let listado: Record<number, PaginaDelListado>;
let sesionPublicada: 'viva' | 'caducada';
/** Fichas que el portal abre con todos sus datos antes de que caduque la sesión. */
let fichasHastaCaducar: number;
/** El aviso que no dice quién demanda, ni con la sesión viva. */
let avisoSinDemandante: string;
interface Guardado { country_code?: string; source?: string; source_id: string; plaintiff: string | null; case_number?: string | null; features?: Record<string, unknown> }
let guardados: Guardado[];
/** Lo que la base ya sabía de un aviso, de cuando el portal enseñaba sus datos. */
let yaEstaban: Guardado[];
let vecesQueDioDeBaja: number;
let cierres: Array<{ status: string; errors: Array<{ message: string }> }>;

const portal: RequestListener = (req, res) => {
  const ruta = new URL(req.url ?? '/', 'http://portal.local').pathname;
  const enListado = /^\/remates-judiciales\/(?:page\/(\d+)\/)?$/.exec(ruta);
  const html = (estado: number, titulo: string, cuerpo: string) => {
    res.writeHead(estado, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><title>${titulo}</title><body>${cuerpo}</body>`);
  };
  if (enListado) {
    const pagina = listado[Number(enListado[1] ?? 1)] ?? { estado: 404 };
    if (pagina.llevaALa === 1) { res.writeHead(301, { Location: '/remates-judiciales/' }); res.end(); return; }
    // Cloudflare contesta 403 y, resuelto el reto, el navegador recarga solo.
    if (pagina.reto) { pagina.reto = false; html(403, 'Un momento…', '<script>setTimeout(() => location.reload(), 100)</script>'); return; }
    const enlaces = (pagina.avisos ?? []).map((a) => `<a href="/remates-judiciales/${a}/">${a}</a>`);
    html(pagina.estado ?? 200, pagina.titulo ?? 'Remates', enlaces.join(' '));
    return;
  }
  // Sin sesión, el portal enseña la ficha igual y tapa solo los datos de pago.
  const conSesion = req.headers.cookie?.includes('sesion=viva') && fichasHastaCaducar-- > 0;
  const seSabe = conSesion && !ruta.includes(`/${avisoSinDemandante}/`);
  html(200, 'Aviso', `<a href="/departamento/antioquia/">Antioquia</a> <a href="/ciudad/medellin/">Medellín</a>
    <p>Demandante: ${seSabe ? 'Banco de Prueba' : 'Ver detalles del remate'}</p>`);
};

const base: RequestListener = async (req, res) => {
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://base.local');
  let crudo = '';
  for await (const trozo of req) crudo += trozo;
  const cuerpo = crudo ? JSON.parse(crudo) : null;

  let respuesta: unknown = { id: 1 };
  if (pathname.endsWith('/radar_sesiones_scraper')) {
    respuesta = [{
      actualizado_en: new Date().toISOString(),
      storage_state: {
        cookies: [{ name: 'sesion', value: sesionPublicada, domain: '127.0.0.1', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }],
        origins: [],
      },
    }];
  }
  if (pathname.endsWith('/remates') && req.method === 'GET') {
    // Como la base: lo que se pide que no esté vacío, no lo está.
    respuesta = yaEstaban.filter((aviso) => [...searchParams]
      .every(([columna, filtro]) => filtro !== 'not.is.null' || aviso[columna as keyof Guardado] != null));
  }
  if (pathname.endsWith('/remates') && req.method === 'POST') {
    guardados.push(...cuerpo);
    respuesta = cuerpo;
  }
  if (pathname.endsWith('/mark_stale_remates')) {
    vecesQueDioDeBaja += 1;
    respuesta = [{ incremented: 0, deactivated: 0 }];
  }
  if (pathname.endsWith('/scraping_logs') && req.method === 'PATCH') cierres.push(cuerpo);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(respuesta));
};

async function escuchar(atender: RequestListener): Promise<{ servidor: Server; url: string }> {
  const servidor = createServer(atender);
  await new Promise<void>((listo) => { servidor.listen(0, '127.0.0.1', listo); });
  return { servidor, url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}` };
}

const [elPortal, laBase] = await Promise.all([escuchar(portal), escuchar(base)]);
process.env.REMATES_BASE_URL = elPortal.url;
process.env.SUPABASE_URL = laBase.url;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(40);

// La sesión se guarda en `_session/`, dentro de la carpeta desde la que se corre.
const carpetaDeAntes = process.cwd();
const carpeta = mkdtempSync(join(tmpdir(), 'radar-remates-'));
process.chdir(carpeta);
const { run } = await import('../scrapers/CO/rematandobienes/index.js');

after(() => {
  process.chdir(carpetaDeAntes);
  rmSync(carpeta, { recursive: true, force: true });
  for (const { servidor } of [elPortal, laBase]) {
    servidor.closeAllConnections();
    servidor.close();
  }
});

beforeEach(() => {
  rmSync(join(carpeta, '_session'), { recursive: true, force: true });
  listado = { 1: { avisos: ['casa-1', 'casa-2'] }, 2: { avisos: ['lote-3'] } };
  sesionPublicada = 'viva';
  fichasHastaCaducar = Infinity;
  avisoSinDemandante = 'ninguno';
  guardados = [];
  yaEstaban = [];
  vecesQueDioDeBaja = 0;
  cierres = [];
});

test('con la sesión viva guarda los avisos con su demandante y da de baja los que ya no están', async () => {
  const resultado = await run({ headless: true });

  assert.equal(resultado.incompleta, false);
  assert.deepEqual(
    guardados.map((g) => [g.source_id, g.plaintiff]),
    [['casa-1', 'Banco de Prueba'], ['casa-2', 'Banco de Prueba'], ['lote-3', 'Banco de Prueba']],
  );
  assert.equal(vecesQueDioDeBaja, 1);
  assert.deepEqual(cierres.map((c) => c.status), ['success']);
});

test('con la sesión caducada no guarda avisos a medias: falla y lo dice', async () => {
  sesionPublicada = 'caducada';

  await assert.rejects(run({ headless: true }), /sesión.*caducada/i);

  assert.deepEqual(guardados, []);
  assert.equal(vecesQueDioDeBaja, 0);
  assert.deepEqual(cierres.map((c) => c.status), ['error']);
});

test('si el portal no enseña avisos es un fallo: dice qué contestó y no da de baja nada', async () => {
  listado = { 1: { estado: 403, titulo: 'Acceso denegado' } };

  await assert.rejects(run({ headless: true }), /HTTP 403.*Acceso denegado/);

  assert.equal(vecesQueDioDeBaja, 0);
  assert.deepEqual(cierres.map((c) => c.status), ['error']);
});

test('si el listado se corta a la mitad guarda lo que vio, pero no da de baja el resto', async () => {
  listado = { 1: { avisos: ['casa-1', 'casa-2'] }, 2: { estado: 503 } };

  await run({ headless: true });

  assert.equal(guardados.length, 2);
  assert.equal(vecesQueDioDeBaja, 0);
  assert.deepEqual(cierres.map((c) => c.status), ['partial']);
});

test('una página que falla con un aviso destacado dentro también corta el listado', async () => {
  listado = { 1: { avisos: ['casa-1', 'casa-2'] }, 2: { estado: 503, avisos: ['destacado'] } };

  await run({ headless: true });

  assert.equal(guardados.length, 3);
  assert.equal(vecesQueDioDeBaja, 0);
  assert.deepEqual(cierres.map((c) => c.status), ['partial']);
  assert.match(JSON.stringify(cierres[0]!.errors), /página 2.*HTTP 503/);
});

test('una página que empieza con un reto de Cloudflare y acaba abriéndose cuenta como leída', async () => {
  listado = { 1: { avisos: ['casa-1', 'casa-2'] }, 2: { avisos: ['lote-3'], reto: true } };

  await run({ headless: true });

  assert.equal(guardados.length, 3);
  assert.equal(vecesQueDioDeBaja, 1);
  assert.deepEqual(cierres.map((c) => c.status), ['success']);
});

const ESTE_PORTAL = { country_code: 'CO', source: 'rematandobienes' };

test('si el portal tapa hoy los datos de un aviso que ya conocíamos, no se pierden', async () => {
  avisoSinDemandante = 'casa-2';
  const features = { copia_publicacion: 'Texto oficial del aviso', is_bank_plaintiff: true, bank_name: 'Banco Anterior' };
  yaEstaban = [
    { ...ESTE_PORTAL, source_id: 'casa-2', plaintiff: 'Banco Anterior S.A.', case_number: '050013103-2024-00491-00', features },
    // Otro portal puede usar el mismo identificador para otro remate.
    { ...ESTE_PORTAL, source: 'otro-portal', source_id: 'casa-2', plaintiff: 'Banco Ajeno', case_number: '999', features: {} },
  ];

  await run({ headless: true });

  const casa2 = guardados.find((g) => g.source_id === 'casa-2')!;
  assert.equal(casa2.plaintiff, 'Banco Anterior S.A.');
  assert.equal(casa2.case_number, '050013103-2024-00491-00');
  assert.deepEqual({ ...casa2.features, ...features }, casa2.features);
  assert.equal(guardados.find((g) => g.source_id === 'casa-1')!.plaintiff, 'Banco de Prueba');
});

test('el radicado se conserva aunque nunca se supiera quién demanda', async () => {
  avisoSinDemandante = 'casa-2';
  yaEstaban = [{ ...ESTE_PORTAL, source_id: 'casa-2', plaintiff: null, case_number: '050013103-2024-00491-00', features: {} }];

  await run({ headless: true });

  const casa2 = guardados.find((g) => g.source_id === 'casa-2')!;
  assert.equal(casa2.case_number, '050013103-2024-00491-00');
  assert.equal(casa2.plaintiff, null);
});

test('si la sesión caduca a mitad, guarda lo que leyó con sus datos y no borra los de nadie', async () => {
  // Una ficha para comprobar la sesión y otra ya de la carga; las dos que quedan llegan tapadas.
  fichasHastaCaducar = 2;

  const resultado = await run({ headless: true });

  assert.equal(resultado.incompleta, true, 'el planificador no puede darla por buena');
  assert.deepEqual(guardados.map((g) => [g.source_id, g.plaintiff]), [['casa-1', 'Banco de Prueba']]);
  assert.equal(vecesQueDioDeBaja, 0);
  assert.deepEqual(cierres.map((c) => c.status), ['partial']);
  assert.match(JSON.stringify(cierres[0]!.errors), /sesión.*caduc.*remates:login/i);
});

test('un aviso que de verdad no dice quién demanda se guarda igual', async () => {
  avisoSinDemandante = 'casa-2';

  await run({ headless: true });

  assert.deepEqual(guardados.map((g) => [g.source_id, g.plaintiff]),
    [['casa-1', 'Banco de Prueba'], ['casa-2', null], ['lote-3', 'Banco de Prueba']]);
  assert.equal(vecesQueDioDeBaja, 1);
  assert.deepEqual(cierres.map((c) => c.status), ['success']);
});

test('un aviso destacado, repetido en cada página, no esconde a los demás', async () => {
  listado = { 1: { avisos: ['destacado', 'casa-1'] }, 2: { avisos: ['destacado', 'casa-2'] }, 3: { avisos: ['destacado', 'lote-3'] } };

  await run({ headless: true });

  assert.deepEqual(guardados.map((g) => g.source_id), ['destacado', 'casa-1', 'casa-2', 'lote-3']);
  assert.equal(vecesQueDioDeBaja, 1);
});

test('como el portal de hoy: todo en una página y las demás llevan a ella, que es el final', async () => {
  listado = { 1: { avisos: ['casa-1', 'casa-2', 'lote-3'] }, 2: { llevaALa: 1 } };

  await run({ headless: true });

  assert.equal(guardados.length, 3);
  assert.equal(vecesQueDioDeBaja, 1);
  assert.deepEqual(cierres.map((c) => c.status), ['success']);
});

test('una página que repite lo ya visto no es el final: guarda lo que hay y no da de baja a nadie', async () => {
  listado = { 1: { avisos: ['casa-1', 'casa-2'] }, 2: { avisos: ['casa-1', 'casa-2'] }, 3: { avisos: ['lote-3'] } };

  await run({ headless: true });

  assert.equal(guardados.length, 2);
  assert.equal(vecesQueDioDeBaja, 0);
  assert.deepEqual(cierres.map((c) => c.status), ['partial']);
});
