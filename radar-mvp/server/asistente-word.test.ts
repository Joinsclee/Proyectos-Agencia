/**
 * Leer un Word no puede tumbar la web.
 *
 * Un `.docx` es un zip: uno de 400 KB puede ocupar 100 MB por dentro. Se leía en el
 * propio servidor, así que con uno de 100 KB nadie era atendido durante tres segundos
 * y con uno de 400 KB se agotaba la memoria y caía el proceso entero.
 */
import assert from 'node:assert/strict';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { test } from 'node:test';
import JSZip from 'jszip';

process.env.SUPABASE_URL ??= 'https://base-de-mentira.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'clave-de-mentira-para-las-pruebas';
const { textoDeWord } = await import('./asistente-word.js');

const MB = 1024 * 1024;
const PARRAFO = '<w:p><w:pPr><w:spacing w:before="120" w:after="120" w:line="276" w:lineRule="auto"/><w:jc w:val="both"/>'
  + '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:pPr>'
  + '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/></w:rPr>'
  + '<w:t>Cláusula</w:t></w:r></w:p>';

async function wordCon(cuerpo: string, relleno = 0): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    + `<w:body>${cuerpo}</w:body></w:document>`);
  if (relleno) zip.file('word/media/plano.bmp', Buffer.alloc(relleno));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 1 } });
}

const leer = (word: Buffer, limites?: Parameters<typeof textoDeWord>[2]) =>
  textoDeWord(word.toString('base64'), 'promesa.docx', limites);

test('un documento largo se lee entero, y mientras tanto la web sigue atendiendo', async () => {
  const parrafos = Math.ceil((5 * MB) / PARRAFO.length);
  const word = await wordCon(PARRAFO.repeat(parrafos));
  const esperas = monitorEventLoopDelay({ resolution: 10 });

  esperas.enable();
  const desde = performance.now();
  const r = await leer(word);
  const total = performance.now() - desde;
  esperas.disable();

  assert.equal(r.ok && r.texto.match(/Cláusula/g)?.length, parrafos);
  const parada = esperas.max / 1e6;
  assert.ok(parada < total / 4, `${Math.round(parada)} ms sin atender a nadie, de ${Math.round(total)}`);
});

test('uno que ocupa cien veces más por dentro se rechaza, aunque diga que es pequeño', async () => {
  const word = await wordCon(PARRAFO, 110 * MB);
  // El tamaño sin comprimir que declara el índice del zip: lo escribe quien hace el archivo.
  const enElIndice = word.indexOf(Buffer.from('word/media/plano.bmp'), word.indexOf(Buffer.from('PK\x01\x02'))) - 46;
  const mentiroso = Buffer.from(word);
  mentiroso.writeUInt32LE(1_000, enElIndice + 24);

  for (const archivo of [word, mentiroso]) {
    assert.ok(archivo.length < MB, 'por fuera pesa menos de 1 MB');
    const r = await leer(archivo);
    assert.match(r.ok ? 'lo leyó' : r.error, /demasiado grande/);
  }
});

test('si se queda sin memoria o sin tiempo cae la lectura, no la web', async () => {
  const word = await wordCon(PARRAFO.repeat(Math.ceil((8 * MB) / PARRAFO.length)));

  for (const limites of [{ memoriaMb: 24 }, { plazoMs: 200 }]) {
    const r = await leer(word, limites);
    assert.match(r.ok ? 'lo leyó' : r.error, /demasiado grande/);
  }
});

test('más texto del que cabe en una pregunta se dice, no se manda', async () => {
  const pagina = `<w:p><w:r><w:t>${'El arrendatario pagará el canon mensual. '.repeat(75)}</w:t></w:r></w:p>`;

  const cabe = await leer(await wordCon(pagina.repeat(100)));
  const noCabe = await leer(await wordCon(pagina.repeat(200)));

  assert.equal(cabe.ok, true);
  assert.match(noCabe.ok ? 'lo leyó' : noCabe.error, /demasiado grande/);
});

test('quien se va mientras espera su turno suelta el archivo en el acto, y el siguiente entra', async () => {
  const largo = await wordCon(PARRAFO.repeat(Math.ceil((5 * MB) / PARRAFO.length)));
  const corto = await wordCon(PARRAFO);
  const seVa = new AbortController();
  const terminados: string[] = [];
  const anotar = (quien: string) => (r: Awaited<ReturnType<typeof leer>>) => { terminados.push(`${quien} ${r.ok}`); };

  const lecturas = [
    leer(largo).then(anotar('el primero')),
    leer(corto, { abandono: seVa.signal }).then(anotar('quien se va')),
    leer(corto).then(anotar('el siguiente')),
  ];
  seVa.abort();
  await Promise.all(lecturas);

  assert.deepEqual(terminados, ['quien se va false', 'el primero true', 'el siguiente true']);
});

test('si quien lo mandó se va a media lectura, se deja de leer', async () => {
  const largo = await wordCon(PARRAFO.repeat(Math.ceil((5 * MB) / PARRAFO.length)));
  const seVa = new AbortController();
  const leyendo = () => process.getActiveResourcesInfo().filter((r) => r === 'ProcessWrap').length;

  const lectura = leer(largo, { abandono: seVa.signal });
  while (!leyendo()) await new Promise((seguir) => { setTimeout(seguir, 5); });
  seVa.abort();

  assert.equal((await lectura).ok, false);
  await new Promise((seguir) => { setTimeout(seguir, 50); });
  assert.equal(leyendo(), 0);
});

test('se leen de uno en uno', async () => {
  const word = await wordCon(PARRAFO);
  let aLaVez = 0;
  const vigia = setInterval(() => {
    aLaVez = Math.max(aLaVez, process.getActiveResourcesInfo().filter((r) => r === 'ProcessWrap').length);
  }, 5);

  const leidos = await Promise.all([leer(word), leer(word), leer(word)]);
  clearInterval(vigia);

  assert.deepEqual(leidos.map((r) => r.ok), [true, true, true]);
  assert.equal(aLaVez, 1);
});
