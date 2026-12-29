/**
 * La puerta del asistente en n8n.
 *
 * Su webhook contestaba a cualquiera que conociera la dirección, y cada respuesta
 * gasta OpenAI. El tope de 30 consultas al mes vive en el Radar: llamando a n8n sin
 * pasar por él no había tope ninguno.
 *
 * El n8n de estas pruebas es un servidor local que se porta como el de verdad en lo
 * que importa aquí, comprobado en su código: si el nodo pide una cabecera, contesta
 * 403 a quien no la trae y 500 cuando le falta la credencial; si no la pide, entra
 * cualquiera. Lo que se crea por su API nace inactivo y no contesta a nadie; actualizar
 * ni lo activa ni lo desactiva.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

interface Nodo {
  name: string;
  webhookId?: string;
  parameters: Record<string, unknown>;
  credentials?: { httpHeaderAuth?: { id: string; name: string } };
}
interface Flujo { id: string; name: string; active: boolean; nodes: Nodo[] }

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const SECRETO = 'secreto-inventado-para-las-pruebas-0001';
const RESPUESTA = 'Hay tres apartamentos en Envigado.';

let publicado: Flujo | null;
let credenciales: Map<string, { name: string; value: string }>;
let escrituras: string[];

/** El flujo como está hoy en producción (sin nada), o ya cerrado con esa credencial. */
const flujo = (idCredencial?: string): Flujo => ({
  id: 'flujo-1',
  name: 'Asistente Radar CRECE',
  active: true,
  nodes: [{
    name: 'Webhook',
    parameters: { path: 'radar-asistente', ...(idCredencial && { authentication: 'headerAuth' }) },
    ...(idCredencial && { credentials: { httpHeaderAuth: { id: idCredencial, name: 'La de siempre' } } }),
  }],
});

function webhookDe(origen: { nodes: Nodo[] } | null): Nodo {
  const nodo = origen?.nodes.find((n) => n.name === 'Webhook');
  if (!nodo) throw new Error('el flujo no tiene nodo Webhook');
  return nodo;
}

async function cuerpoDe(req: IncomingMessage): Promise<string> {
  let crudo = '';
  for await (const trozo of req) crudo += trozo;
  return crudo;
}

const n8n = createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://n8n.local');
  const crudo = await cuerpoDe(req);
  const contestar = (estado: number, datos: unknown): void => {
    res.writeHead(estado, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(datos));
  };

  if (pathname === '/webhook/radar-asistente') {
    if (!publicado?.active) return contestar(404, { message: 'The requested webhook is not registered.' });
    const { parameters, credentials } = webhookDe(publicado);
    if (parameters.authentication !== 'headerAuth') return contestar(200, { output: RESPUESTA });
    const esperada = credenciales.get(credentials?.httpHeaderAuth?.id ?? '');
    if (!esperada) return contestar(500, { message: 'No authentication data defined on node!' });
    const esElRadar = req.headers[esperada.name.toLowerCase()] === esperada.value;
    return contestar(esElRadar ? 200 : 403, esElRadar ? { output: RESPUESTA } : 'Authorization data is wrong!');
  }

  if (req.method !== 'GET') escrituras.push(`${req.method} ${pathname}`);
  if (pathname === '/api/v1/credentials') {
    const { name, type, data } = JSON.parse(crudo);
    if (type !== 'httpHeaderAuth') return contestar(400, { message: `tipo inesperado: ${type}` });
    const id = `credencial-${credenciales.size + 1}`;
    credenciales.set(id, data);
    return contestar(200, { id, name, type });
  }
  if (pathname === '/api/v1/workflows' && req.method === 'GET') {
    return contestar(200, { data: publicado ? [publicado] : [] });
  }
  if (req.method !== 'GET') {
    publicado = { ...JSON.parse(crudo), id: 'flujo-1', active: req.method === 'PUT' && publicado?.active === true };
  }
  return contestar(200, publicado);
});
await new Promise<void>((listo) => { n8n.listen(0, '127.0.0.1', listo); });
const direccion = `http://127.0.0.1:${(n8n.address() as AddressInfo).port}`;
const WEBHOOK = `${direccion}/webhook/radar-asistente`;

process.env.SUPABASE_URL = 'https://ejemplo.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'clave-inventada-para-las-pruebas';
process.env.RADAR_ASISTENTE_WEBHOOK = WEBHOOK;
process.env.RADAR_ASISTENTE_SECRETO = SECRETO;
process.env.RADAR_PUBLIC_URL = 'https://radar.ejemplo.co';
process.env.N8N_CREDENCIAL_OPENAI_ID = 'credencial-openai-inventada';
const { preguntarAlAsistente } = await import('./asistente-n8n.js');
const { construirWorkflow } = await import('../scripts/n8n-asistente.js');

/** Lanza el guion contra el n8n de aquí arriba, con ese secreto en el entorno. */
function guion(orden: string, secreto = SECRETO): Promise<{ codigo: number; salida: string }> {
  return new Promise((resolver) => {
    execFile(process.execPath, ['--import', 'tsx', 'scripts/n8n-asistente.ts', orden], {
      cwd: RAIZ,
      env: {
        ...process.env,
        // Que no lea el `.env` de quien corre las pruebas: ahí está el n8n de verdad.
        DOTENV_CONFIG_PATH: '/dev/null',
        N8N_API_URL: direccion,
        N8N_API_KEY: 'clave-inventada',
        RADAR_ASISTENTE_SECRETO: secreto,
      },
    }, (error, stdout, stderr) => {
      resolver({ codigo: error ? Number(error.code) || 1 : 0, salida: stdout + stderr });
    });
  });
}

const preguntaElRadar = () => preguntarAlAsistente({ pregunta: '¿Qué hay en Envigado?', sessionId: 'cuenta-1' });

/** Lo que hace una persona con el interruptor de n8n. */
function activarDesdeLaInterfaz(): void {
  assert.ok(publicado, 'no hay flujo que activar');
  publicado = { ...publicado, active: true };
}

beforeEach(() => {
  publicado = flujo();
  credenciales = new Map();
  escrituras = [];
});
after(() => { n8n.close(); });

for (const orden of ['--crear', '--actualizar']) {
  test(`asistente: tras ${orden}, el Radar entra y quien solo conoce la dirección no`, async () => {
    if (orden === '--crear') publicado = null;

    const { codigo, salida } = await guion(orden);
    assert.equal(codigo, 0, salida);
    if (orden === '--crear') {
      assert.equal((await preguntaElRadar()).ok, false, 'n8n no publica lo que se acaba de crear');
      assert.match(salida, /INACTIVO/, 'quien lo crea tiene que saber que falta activarlo');
      activarDesdeLaInterfaz();
    }

    const desconocido = await fetch(WEBHOOK, { method: 'POST', body: '{"pregunta":"hola"}' });
    assert.equal(desconocido.status, 403, 'le contestó a quien no se identificó');
    assert.deepEqual(await preguntaElRadar(), { ok: true, respuesta: RESPUESTA });
    assert.equal(JSON.stringify(publicado).includes(SECRETO), false, 'el secreto quedó escrito en el flujo');
  });
}

test('asistente: si el webhook ya tiene su credencial, actualizar la conserva y no crea otra', async () => {
  credenciales.set('la-de-siempre', { name: 'x-radar-asistente', value: SECRETO });
  publicado = flujo('la-de-siempre');

  const { codigo, salida } = await guion('--actualizar', '');

  assert.equal(codigo, 0, salida);
  assert.equal(webhookDe(publicado).credentials?.httpHeaderAuth?.id, 'la-de-siempre');
  assert.deepEqual([...credenciales.keys()], ['la-de-siempre']);
});

test('asistente: sin el secreto no se sube un webhook abierto', async () => {
  const { codigo, salida } = await guion('--actualizar', '');

  assert.notEqual(codigo, 0, 'dio por bueno un webhook que no se pudo cerrar');
  assert.match(salida, /RADAR_ASISTENTE_SECRETO/);
  assert.deepEqual(escrituras, []);
});

test('asistente: el flujo generado pide la cabecera y fija su dirección', async () => {
  const webhook = webhookDe(await construirWorkflow('https://radar.ejemplo.co'));

  assert.equal(webhook.parameters.authentication, 'headerAuth');
  // Sin identificador, hay versiones de n8n que lo publican en otra dirección
  // (`<flujo>/webhook/radar-asistente`) y el Radar se queda llamando a la de antes.
  assert.equal(typeof webhook.webhookId, 'string', 'el webhook cambiaría de dirección');
});
