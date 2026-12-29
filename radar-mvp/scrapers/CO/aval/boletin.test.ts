/**
 * El boletín de Aval pesa 17 MB y se bajaba dos veces: una para ver si servía y otra para leerlo.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { descargarBoletin } from './index-v2.js';

const BOLETIN = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(60_000, 1)]);
const NUEVA = 'https://www.avalvc.com.co/documents/d/guest/inmuebles-2';
const ANTIGUA = 'https://www.avalvc.com.co/documents/d/guest/inmuebles';
const PORTADA = 'https://www.avalvc.com.co/portal-inmobiliario';

const carpeta = mkdtempSync(join(tmpdir(), 'radar-aval-'));
const destino = join(carpeta, 'aval.pdf');
after(() => rmSync(carpeta, { recursive: true, force: true }));

let pedidas: string[] = [];
const fetchDeVerdad = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchDeVerdad; pedidas = []; });
const elBancoTiene = (paginas: Record<string, Buffer | string>) => {
  globalThis.fetch = async (entrada) => {
    const url = String(entrada);
    pedidas.push(url);
    const cuerpo = paginas[url];
    return cuerpo === undefined ? new Response('', { status: 404 }) : new Response(typeof cuerpo === 'string' ? cuerpo : new Uint8Array(cuerpo), { headers: { 'content-type': 'application/pdf' } });
  };
};

test('se baja una sola vez', async () => {
  elBancoTiene({ [NUEVA]: BOLETIN });

  assert.deepEqual(await descargarBoletin(destino), { url: NUEVA, size: BOLETIN.length });

  assert.deepEqual(pedidas, [NUEVA]);
  assert.ok(readFileSync(destino).equals(BOLETIN));
});

test('una dirección muerta contesta «bien» con un PDF vacío: se prueba la siguiente', async () => {
  elBancoTiene({ [NUEVA]: '', [ANTIGUA]: BOLETIN });

  assert.equal((await descargarBoletin(destino))?.url, ANTIGUA);
});

test('un PDF demasiado pequeño para ser el boletín tampoco vale', async () => {
  elBancoTiene({ [NUEVA]: '%PDF-1.7 aviso', [ANTIGUA]: BOLETIN });

  assert.equal((await descargarBoletin(destino))?.url, ANTIGUA);
});

test('si el boletín se mudó, se busca su enlace en la portada', async () => {
  const mudado = 'https://www.avalvc.com.co/documents/d/guest/inmuebles-3';
  elBancoTiene({ [PORTADA]: `<a href="${mudado}">Ver</a>`, [mudado]: BOLETIN });

  assert.equal((await descargarBoletin(destino))?.url, mudado);
});

test('sin boletín en ninguna parte lo dice', async () => {
  elBancoTiene({});

  assert.equal(await descargarBoletin(destino), null);
});
