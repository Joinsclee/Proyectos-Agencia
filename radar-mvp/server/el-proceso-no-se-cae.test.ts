/**
 * Ninguna petición, ni ninguna tarea de fondo, puede dejar el Radar sin servicio.
 *
 * Node cierra el proceso cuando una promesa se rechaza y nadie la atrapa. En esta
 * web eso significaba que UNA petición rara (`GET //[`, que Node acepta y `URL`
 * no) dejaba sin Radar a todo el mundo hasta que la plataforma lo levantaba otra
 * vez, y que lo mismo pasaba con cualquier precalentamiento que fallara.
 *
 * Se prueba con el servidor de verdad en su propio proceso, porque lo que hay que
 * comprobar es justo eso: que el proceso sigue vivo.
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { connect, createServer as crearServidorTcp, type AddressInfo, type Socket } from 'node:net';
import { after, describe, test } from 'node:test';

const CREDENCIALES_DE_RELLENO = {
  SUPABASE_URL: 'https://ejemplo.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'x'.repeat(40),
};

interface Radar {
  proceso: ChildProcess;
  puerto: number;
  salida: () => string;
}

const abiertos: ChildProcess[] = [];
after(() => { for (const p of abiertos) p.kill('SIGKILL'); });

async function puertoLibre(): Promise<number> {
  const s = crearServidorTcp();
  await new Promise<void>((listo) => { s.listen(0, '127.0.0.1', listo); });
  const { port } = s.address() as AddressInfo;
  await new Promise((listo) => { s.close(listo); });
  return port;
}

async function hasta(condicion: () => boolean | Promise<boolean>, que: string, ms = 30_000): Promise<void> {
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    if (await condicion()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Se agotó la espera: ${que}`);
}

const salud = (puerto: number): Promise<number> =>
  fetch(`http://127.0.0.1:${puerto}/health`).then((r) => r.status).catch(() => 0);

/**
 * Arranca el servidor de verdad. `averia` es código que corre dentro de ese
 * proceso al recibir SIGUSR2: deja provocar el fallo en el momento exacto sin
 * meter en el producto ningún botón de pruebas.
 */
async function arrancar(averia = ''): Promise<Radar> {
  const puerto = await puertoLibre();
  const { VERCEL: _sinVercel, ...entorno } = process.env;
  const precarga = averia
    ? ['--import', `data:text/javascript,${encodeURIComponent(`process.on('SIGUSR2', () => { ${averia} })`)}`]
    : [];
  const proceso = spawn(process.execPath, ['--import', 'tsx', ...precarga, 'server/index.ts'], {
    env: { ...entorno, ...CREDENCIALES_DE_RELLENO, PORT: String(puerto) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  abiertos.push(proceso);
  let texto = '';
  proceso.stdout?.on('data', (c) => { texto += String(c); });
  proceso.stderr?.on('data', (c) => { texto += String(c); });
  await hasta(async () => (await salud(puerto)) === 200, 'que el servidor arranque');
  return { proceso, puerto, salida: () => texto };
}

/** Lo que contesta el servidor a bytes escritos a mano, o '' si corta sin contestar. */
function enCrudo(puerto: number, bytes: string): Promise<string> {
  return new Promise((resuelve) => {
    let recibido = '';
    const s = connect(puerto, '127.0.0.1', () => s.write(bytes));
    s.on('data', (c) => { recibido += c.toString('utf8'); });
    s.on('error', () => resuelve(recibido));
    s.on('close', () => resuelve(recibido));
  });
}

describe('el proceso del Radar no se cae', { concurrency: true }, () => {
  test('una dirección que Node acepta y URL no recibe un 400 y el servidor sigue atendiendo', async () => {
    const radar = await arrancar();

    const respuesta = await enCrudo(radar.puerto, 'GET //[ HTTP/1.1\r\nHost: radar\r\nConnection: close\r\n\r\n');

    assert.match(respuesta, /^HTTP\/1\.1 400 /);
    assert.equal(await salud(radar.puerto), 200, `el servidor murió:\n${radar.salida().slice(-1_500)}`);
  });

  test('una tarea de fondo que falla queda en el registro y no deja sin servicio a nadie', async () => {
    const radar = await arrancar(`Promise.reject(new Error('fallo de fondo provocado'))`);

    radar.proceso.kill('SIGUSR2');
    await hasta(() => radar.salida().includes('fallo de fondo provocado'), 'que el fallo quede en el registro');

    assert.equal(await salud(radar.puerto), 200, `el servidor murió:\n${radar.salida().slice(-1_500)}`);
  });

  test('una excepción suelta deja terminar lo que estaba en curso y sale con error para que la plataforma reinicie', async () => {
    const radar = await arrancar(`throw new Error('excepcion suelta provocada')`);
    const salio = new Promise<number | null>((r) => { radar.proceso.once('exit', (codigo) => r(codigo)); });

    // Una petición a medias: han llegado las cabeceras y la mitad del cuerpo.
    const cuerpo = '{"event":"prueba"}';
    let recibido = '';
    const enCurso: Socket = connect(radar.puerto, '127.0.0.1');
    enCurso.on('data', (c) => { recibido += c.toString('utf8'); });
    enCurso.on('error', () => { /* el corte se mira en `recibido` */ });
    await new Promise<void>((r) => { enCurso.once('connect', () => r()); });
    enCurso.write(`POST /api/payments/wompi/events HTTP/1.1\r\nHost: radar\r\nContent-Length: ${cuerpo.length}\r\nConnection: close\r\n\r\n${cuerpo.slice(0, 8)}`);
    await new Promise((r) => setTimeout(r, 200));

    radar.proceso.kill('SIGUSR2');
    await hasta(() => radar.salida().includes('excepcion suelta provocada'), 'que la excepción quede en el registro');
    enCurso.write(cuerpo.slice(8));

    assert.equal(await salio, 1, 'sin código de error la plataforma no sabe que algo falló');
    assert.match(recibido, /^HTTP\/1\.1 \d{3} /, 'la petición en curso se quedó sin respuesta');
  });
});

describe('una respuesta que se rompe a la mitad', () => {
  test('corta esa conexión y no deja ningún error suelto', async () => {
    process.env.VERCEL = '1'; // importa el manejador sin abrir puerto ni precalentar
    Object.assign(process.env, CREDENCIALES_DE_RELLENO);
    const { manejarPeticion } = await import('./index.js');

    let fallo: unknown = null;
    let atendida: Promise<void> = Promise.resolve();
    const servidor = createServer((req: IncomingMessage, res: ServerResponse) => {
      // Las cabeceras salen y el cuerpo no: lo que pasa si algo falla con la
      // respuesta ya empezada.
      const terminar = res.end.bind(res);
      res.end = (() => {
        res.end = terminar;
        res.flushHeaders();
        throw new Error('fallo con la respuesta empezada');
      }) as typeof res.end;
      atendida = manejarPeticion(req, res).catch((e: unknown) => { fallo = e; });
    });
    await new Promise<void>((listo) => { servidor.listen(0, '127.0.0.1', listo); });
    const { port } = servidor.address() as AddressInfo;

    try {
      const lectura = fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3_000) })
        .then((r) => r.text());
      await assert.rejects(lectura, (e: Error) => e.name !== 'TimeoutError', 'quien llama se queda colgado');
      await atendida;
      assert.equal(fallo, null, 'el manejador rechazó: en producción eso tumba el proceso');
    } finally {
      servidor.closeAllConnections();
      await new Promise((listo) => { servidor.close(listo); });
    }
  });
});
