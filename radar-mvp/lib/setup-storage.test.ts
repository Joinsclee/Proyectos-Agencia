/**
 * El almacén de imágenes es un paso de la instalación: si no quedó, el guion tiene que
 * decirlo con un error, o quien instala sigue adelante y las fotos fallan semanas después.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));

/** Un almacén de mentira: con `guarda` en falso contesta que creó el bucket y no lo crea. */
async function correrContra(guarda: boolean, publico = true): Promise<{ codigo: number; salida: string }> {
  let bucket: { id: string; name: string; public: boolean } | null = null;
  const almacen = createServer((req, res) => {
    const contestar = (estado: number, datos: unknown): void => {
      res.writeHead(estado, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(datos));
    };
    req.resume();
    if (req.method === 'POST') {
      if (guarda) bucket = { id: 'inmuebles-pdf', name: 'inmuebles-pdf', public: publico };
      return contestar(200, { name: 'inmuebles-pdf' });
    }
    if (req.url === '/storage/v1/bucket') return contestar(200, bucket ? [bucket] : []);
    return bucket ? contestar(200, bucket) : contestar(400, { message: 'Bucket not found' });
  }).listen(0, '127.0.0.1');
  await once(almacen, 'listening');

  try {
    return await new Promise((resolver) => {
      execFile(process.execPath, ['--import', 'tsx', 'scripts/setup-storage.ts'], {
        cwd: RAIZ,
        env: {
          PATH: process.env.PATH,
          DOTENV_CONFIG_PATH: '/dev/null',
          SUPABASE_URL: `http://127.0.0.1:${(almacen.address() as AddressInfo).port}`,
          SUPABASE_SERVICE_ROLE_KEY: 'clave-inventada-para-las-pruebas',
        },
      }, (error, stdout, stderr) => resolver({ codigo: error ? Number(error.code) || 1 : 0, salida: stdout + stderr }));
    });
  } finally {
    almacen.close();
  }
}

test('si el almacén queda creado y público, termina bien', async () => {
  const { codigo, salida } = await correrContra(true);

  assert.equal(codigo, 0, salida);
});

test('si el almacén no quedó creado, termina con error', async () => {
  const { codigo, salida } = await correrContra(false);

  assert.equal(codigo, 1, salida);
});

test('si quedó privado, termina con error: las imágenes no se verían', async () => {
  const { codigo, salida } = await correrContra(true, false);

  assert.equal(codigo, 1, salida);
});
