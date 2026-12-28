/**
 * Arranca el Radar en otro proceso, con datos inventados, para las pruebas que
 * necesitan el servidor de verdad y no una pieza suelta.
 *
 * El entorno se arma de cero y `.env` no se lee: en el computador de quien
 * programa ese archivo apunta a la base real, y una prueba no puede tocarla.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

export interface ServidorDePrueba {
  url: string;
  parar(): Promise<void>;
}

const ESPERA_MAXIMA_MS = 30_000;

function puertoLibre(): Promise<number> {
  return new Promise((resolver, rechazar) => {
    const sonda = createServer();
    sonda.once('error', rechazar);
    sonda.listen(0, '127.0.0.1', () => {
      const direccion = sonda.address();
      const puerto = typeof direccion === 'object' && direccion ? direccion.port : 0;
      sonda.close(() => resolver(puerto));
    });
  });
}

export async function arrancarServidor(
  quien: 'pro' | 'elegir',
  extra: Record<string, string> = {},
): Promise<ServidorDePrueba> {
  const puerto = await puertoLibre();
  const proceso = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      DOTENV_CONFIG_PATH: '/dev/null',
      PORT: String(puerto),
      SUPABASE_URL: 'https://base.radar.example',
      SUPABASE_SERVICE_ROLE_KEY: 'clave-de-mentira-para-pruebas',
      RADAR_DEMO_DATOS: '1',
      RADAR_DEMO_QUIEN: quien,
      ...extra,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let salida = '';
  const guardar = (trozo: Buffer) => { salida = (salida + trozo.toString()).slice(-4_000); };
  proceso.stdout.on('data', guardar);
  proceso.stderr.on('data', guardar);

  const url = `http://127.0.0.1:${puerto}`;
  const parar = () => new Promise<void>((resolver) => {
    if (proceso.exitCode !== null || proceso.signalCode !== null) { resolver(); return; }
    proceso.once('exit', () => resolver());
    proceso.kill('SIGTERM');
  });

  const limite = Date.now() + ESPERA_MAXIMA_MS;
  while (Date.now() < limite) {
    if (proceso.exitCode !== null) break;
    try {
      if ((await fetch(`${url}/health`)).ok) return { url, parar };
    } catch { /* todavía no escucha */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  await parar();
  throw new Error(`el servidor de prueba no arrancó:\n${salida}`);
}
