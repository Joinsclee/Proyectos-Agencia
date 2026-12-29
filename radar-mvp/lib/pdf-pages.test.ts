/**
 * Descargar y abrir los boletines de los bancos.
 *
 * BBVA estuvo dos meses sin cargar porque Firecrawl retiró el parámetro con el que
 * se le pedía el PDF: contestaba «Unrecognized key: parsePDF» y nadie lo miraba.
 * El Firecrawl de estas pruebas es igual de estricto que el de verdad.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, test } from 'node:test';

import { downloadPdfDirect, downloadPdfViaFirecrawl, extractPageText } from './pdf-pages.js';

const PDF = Buffer.from('%PDF-1.7\nun boletín de mentira\n%%EOF');
/** Lo que admite hoy POST /v2/scrape, de lo que aquí podría hacer falta. */
const CLAVES_ADMITIDAS = new Set(['url', 'formats', 'parsers', 'timeout', 'maxAge', 'proxy', 'onlyMainContent']);

const fetchDeVerdad = globalThis.fetch;
let carpeta = '';

before(() => { carpeta = mkdtempSync(join(tmpdir(), 'radar-pdf-prueba-')); });
afterEach(() => { globalThis.fetch = fetchDeVerdad; });
after(() => { rmSync(carpeta, { recursive: true, force: true }); });

function firecrawlDeMentira(): typeof fetch {
  const json = (estado: number, cuerpo: unknown) =>
    new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } });
  return async (_entrada, opciones) => {
    const pedido = JSON.parse(String(opciones?.body)) as Record<string, unknown>;
    const desconocida = Object.keys(pedido).find((clave) => !CLAVES_ADMITIDAS.has(clave));
    if (desconocida) return json(400, { success: false, error: `Unrecognized key: "${desconocida}"` });
    const enCrudo = JSON.stringify(pedido.formats) === '["rawBase64"]' && JSON.stringify(pedido.parsers) === '[]';
    return json(200, { success: true, data: enCrudo ? { rawBase64: PDF.toString('base64') } : { rawHtml: '<html></html>' } });
  };
}

test('el boletín llega entero por Firecrawl con los parámetros vigentes', async () => {
  process.env.FIRECRAWL_API_KEY = 'fc-de-mentira';
  globalThis.fetch = firecrawlDeMentira();
  const destino = join(carpeta, 'firecrawl.pdf');

  const resultado = await downloadPdfViaFirecrawl('https://banco.ejemplo/boletin.pdf', destino);

  assert.deepEqual(resultado, { ok: true, size: PDF.length });
  assert.deepEqual(readFileSync(destino), PDF);
});

test('una descarga que no contesta se corta y se cuenta como fallo', { timeout: 5_000 }, async () => {
  const mudo = createServer(() => { /* nunca responde */ });
  await new Promise<void>((listo) => { mudo.listen(0, '127.0.0.1', listo); });
  try {
    const url = `http://127.0.0.1:${(mudo.address() as AddressInfo).port}/boletin.pdf`;

    const resultado = await downloadPdfDirect(url, join(carpeta, 'mudo.pdf'), undefined, 300);

    assert.equal(resultado.ok, false);
  } finally {
    mudo.closeAllConnections();
    mudo.close();
  }
});

test('el nombre del archivo nunca se ejecuta como una orden', () => {
  const marca = join(carpeta, 'se-ejecuto');

  assert.throws(() => extractPageText(`${carpeta}/a.pdf"; touch "${marca}"; "`, 1));

  assert.equal(existsSync(marca), false);
});
