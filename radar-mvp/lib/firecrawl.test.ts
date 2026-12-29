/**
 * Los bancos se cargan a la vez, pero comparten la cuenta de Firecrawl: lo que pasa del
 * límite del plan espera en su cola, y esa espera cuenta contra el plazo de cada página.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const cronologia: string[] = [];
const firecrawl = createServer((peticion, respuesta) => {
  const lote = peticion.url?.includes('/batch/');
  const contestar = (cuerpo: unknown) => { respuesta.setHeader('content-type', 'application/json'); respuesta.end(JSON.stringify(cuerpo)); };
  if (lote && peticion.method === 'GET') {
    cronologia.push('lote acaba');
    contestar({ success: true, status: 'completed', total: 1, completed: 1, data: [{ json: { a: 1 }, metadata: { sourceURL: 'https://banco.ejemplo/1' } }] });
    return;
  }
  cronologia.push(lote ? 'lote empieza' : 'página empieza');
  setTimeout(() => {
    if (!lote) cronologia.push('página acaba');
    contestar(lote ? { success: true, id: 'l1', url: 'x' } : { success: true, data: { markdown: 'hola', rawBase64: Buffer.from('%PDF-1.7').toString('base64'), metadata: { statusCode: 200 } } });
  }, 15);
});
await new Promise<void>((listo) => { firecrawl.listen(0, '127.0.0.1', listo); });
process.env.FIRECRAWL_API_URL = `http://127.0.0.1:${(firecrawl.address() as AddressInfo).port}`;
process.env.FIRECRAWL_API_KEY = 'fc-de-mentira';
const { scrapeMarkdown, batchScrapeWithSchema } = await import('./firecrawl.js');
const { downloadPdfViaFirecrawl } = await import('./pdf-pages.js');
const carpeta = mkdtempSync(join(tmpdir(), 'radar-firecrawl-'));
after(() => { rmSync(carpeta, { recursive: true, force: true }); firecrawl.closeAllConnections(); firecrawl.close(); });

test('los bancos se turnan para usar Firecrawl', async () => {
  const [pagina, fichas, pdf] = await Promise.all([
    scrapeMarkdown({ url: 'https://banco.ejemplo/' }),
    batchScrapeWithSchema({ urls: ['https://banco.ejemplo/1'], schema: {}, prompt: '' }),
    downloadPdfViaFirecrawl('https://banco.ejemplo/boletin.pdf', join(carpeta, 'a.pdf')),
  ]);

  assert.deepEqual([pagina.markdown, fichas[0]?.data, pdf.ok], ['hola', { a: 1 }, true]);
  assert.deepEqual(cronologia, ['página empieza', 'página acaba', 'lote empieza', 'lote acaba', 'página empieza', 'página acaba']);
});
