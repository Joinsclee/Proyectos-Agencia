/**
 * El muro visto desde fuera: se piden al servidor de verdad las mismas direcciones
 * que pide el navegador y se busca en la respuesta lo que no puede ir en ella.
 *
 * Las pruebas de `redactar()` comprueban la puerta; estas comprueban que todo pase
 * por ella. La hoja del banco y el enlace a la fuente salían por tres caminos que
 * nadie miraba: la imagen de la ficha cerrada, las sugerencias de «Otras
 * oportunidades cercanas» y el análisis con IA, que contestaba a cualquiera.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { accesoRemateFicha } from '../acceso.js';
import { tablasDeMuestra } from './muestra.js';
import { idDeMuestra, tokenDePersona, type Persona } from './personas.js';
import { arrancarServidor, type ServidorDePrueba } from './servidor-de-prueba.js';

const { inmuebles, remates } = tablasDeMuestra();
const esHoja = (u: unknown) => /\/inmuebles-pdf\/(bbva|aval)\//.test(String(u));
const esDePago = (f: Record<string, any>) => ['oportunidad', 'oportunidad_fuerte'].includes(f.crece_tier);

const cerradas = [
  ...inmuebles.filter(esDePago),
  ...remates.filter((f) => !accesoRemateFicha(f, 'anonimo').completa),
];
/** Con las comillas puestas: `…/fincaraiz/1` es también el principio de `…/fincaraiz/10`. */
const prohibido = cerradas
  .flatMap((f) => [f.source_url, f.image_url, ...(f.features.images ?? [])]
    .filter((u) => u === f.source_url || esHoja(u)))
  .map((u) => JSON.stringify(u));
const fugasEn = (texto: string) => prohibido.filter((p) => texto.includes(p));

/** La que mejor resume el caso: de banco, de pago y con la hoja como única imagen. */
const conHoja = inmuebles.find((f) => f.source === 'bbva' && esDePago(f) && f.features.images.length === 1)!;
const normal = inmuebles.find((f) => f.source === 'fincaraiz' && f.crece_tier === 'mercado')!;

let servidor: ServidorDePrueba;
before(async () => { servidor = await arrancarServidor('elegir'); });
after(() => servidor.parar());

async function pedir(ruta: string, { cuenta, cuerpo }: { cuenta?: Persona; cuerpo?: unknown } = {}) {
  const res = await fetch(servidor.url + ruta, {
    method: cuerpo ? 'POST' : 'GET',
    headers: {
      ...(cuenta ? { Authorization: `Bearer ${tokenDePersona(cuenta)}` } : {}),
      ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
  });
  const texto = await res.text();
  return { estado: res.status, texto, json: JSON.parse(texto) as any };
}
const analizar = (id: string, cuenta?: Persona) => pedir('/api/analyze', { cuenta, cuerpo: { kind: 'banco', id } });
const abiertasDe = async (cuenta: Persona) => (await pedir('/api/me', { cuenta })).json.user.cupo.desbloqueadas;

test('sin cuenta, ninguna lista deja salir la hoja ni la fuente de una ficha cerrada', async () => {
  for (const ruta of ['/api/home', '/api/portal', '/api/bancos?pageSize=48', '/api/todas', '/api/remates']) {
    const { estado, texto } = await pedir(ruta);
    assert.equal(estado, 200, ruta);
    assert.ok(texto.includes('"_bloqueada":true'), `${ruta} no trajo ninguna ficha cerrada: así no prueba nada`);
    assert.deepEqual(fugasEn(texto), [], ruta);
  }
  assert.ok((await pedir('/api/bancos?pageSize=48')).texto.includes('"_hoja_reservada":true'),
    'la lista de bancos tiene que incluir alguna a la que se le quitó la hoja');
});

test('el mapa de «Crea tu cuenta» no enseña el punto exacto ni de qué ficha es', async () => {
  const { estado, json, texto } = await pedir('/api/mapa/luces');
  assert.equal(estado, 200);
  assert.ok(json.luces.length > 5, 'sin luces no se prueba nada');
  assert.equal((await pedir('/api/mapa')).json.luces, undefined, 'el dibujo no espera por las luces');
  const conPunto = inmuebles.filter((f) => f.features.lat !== null);
  const exactos = new Set(conPunto.map((f) => `${f.features.lng},${f.features.lat}`));
  assert.deepEqual([...json.luces, ...json.recorrido.map((p: any) => [p.lng, p.lat])].filter((l) => exactos.has(l.join(','))), []);
  assert.deepEqual(conPunto.filter((f) => texto.includes(f.id)).map((f) => f.id), []);
});

/** Las fichas cerradas que haya en una respuesta, estén donde estén. */
function cerradasEn(valor: any): unknown[] {
  if (!valor || typeof valor !== 'object') return [];
  return valor._bloqueada ? [valor] : Object.values(valor).flatMap(cerradasEn);
}

test('una ficha cerrada no trae el punto exacto: ni en las listas ni al abrirla', async () => {
  const cerrada = inmuebles.find((f) => f.source === 'fincaraiz' && esDePago(f))!;
  for (const ruta of ['/api/home', '/api/portal', '/api/bancos?pageSize=48', '/api/todas']) {
    const filas = JSON.stringify(cerradasEn((await pedir(ruta)).json));
    assert.notEqual(filas, '[]', `${ruta} no trajo ninguna cerrada: así no prueba nada`);
    assert.doesNotMatch(filas, /"(lat|lng)":-?\d/, ruta);
  }
  const { json } = await pedir(`/api/property?kind=portal&id=${cerrada.id}`);
  const ficha = json.property ?? json.data ?? json;
  assert.equal(ficha._ubicacion.nivel, 'kilometro');
  assert.notEqual(ficha._ubicacion.lat, cerrada.features.lat);
  assert.notEqual(ficha._ubicacion.lng, cerrada.features.lng);
  assert.ok(!JSON.stringify(json).includes(String(cerrada.features.lat)));
});

test('sin cuenta no sale el expediente de ningún remate, tampoco de los que se ven gratis', async () => {
  const gratis = remates.filter((f) => accesoRemateFicha(f, 'anonimo').completa && f.defendant);
  assert.ok(gratis.length, 'sin remates gratis con expediente no se prueba nada');
  const suyos = gratis.flatMap((f) => [f.defendant, f.trustee, f.case_number, f.matricula_inmobiliaria, f.address, f.source_url, f.description, f.features.copia_publicacion])
    .filter(Boolean).map((dato) => JSON.stringify(dato));
  const uno = gratis[0]!;
  for (const ruta of ['/api/home', '/api/todas?pageSize=100', '/api/remates?pageSize=100', `/api/property?kind=remate&id=${uno.id}`]) {
    const { texto } = await pedir(ruta);
    assert.deepEqual(suyos.filter((dato) => texto.includes(dato)), [], ruta);
  }
  const { json } = await pedir(`/api/property?kind=remate&id=${uno.id}`);
  assert.deepEqual([json.data._bloqueada, json.data._acceso.sinExpediente], [undefined, true], 'no se cobra: solo pide cuenta');
  assert.equal(json.data.minimum_bid, uno.minimum_bid);

  const analisis = await pedir('/api/analyze', { cuerpo: { kind: 'remate', id: uno.id } });
  assert.deepEqual([analisis.estado, analisis.json.requiere], [401, 'registro'], 'el análisis cita el aviso');

  const conCuenta = await pedir(`/api/property?kind=remate&id=${uno.id}`, { cuenta: 'gratis' });
  assert.equal(conCuenta.json.data.defendant, uno.defendant);
});

test('sin cuenta, la ficha de banco cerrada llega sin su hoja y avisa de que existe', async () => {
  const { json, texto } = await pedir(`/api/property?kind=banco&id=${conHoja.id}`);
  assert.equal(json.data._bloqueada, true);
  assert.equal(json.data._hoja_reservada, true);
  assert.equal(json.data.image_url, null);
  assert.deepEqual(fugasEn(texto), []);
});

test('la foto recortada se puede enseñar en un correo, que la pide desde otro sitio', async () => {
  const res = await fetch(`${servidor.url}/img/banco/${conHoja.id}`);
  assert.deepEqual([res.status, res.headers.get('content-type')], [200, 'image/webp']);
  assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin');
});

test('las sugerencias cercanas no llevan la fuente de nadie ni la hoja de una cerrada', async () => {
  const idsCerradas = new Set(cerradas.map((f) => f.id));
  let sugeridasCerradas = 0;
  const unaPorCiudad = [...new Map(inmuebles.filter((f) => !esDePago(f)).map((f) => [f.city, f])).values()];
  for (const f of unaPorCiudad) {
    const { texto, json } = await pedir(`/api/market?kind=${f.source === 'fincaraiz' ? 'portal' : 'banco'}&id=${f.id}`);
    sugeridasCerradas += (json.recommendations ?? []).filter((r: any) => idsCerradas.has(r.id)).length;
    assert.doesNotMatch(texto, /"source_url"/, f.city);
    assert.deepEqual(fugasEn(texto), [], f.city);
  }
  assert.ok(sugeridasCerradas > 0, 'ninguna sugerencia era de pago: así no prueba nada');
});

test('con cuenta gratis, lo guardado y lo pedido por referencia siguen cerrados', async () => {
  const guardados = await pedir('/api/favorites?full=1', { cuenta: 'gratis' });
  assert.ok(guardados.json.properties.length > 0);
  // Uno de sus dos guardados es de pago y ya lo abrió: ese sí conserva su fuente.
  const suya = inmuebles.find((f) => f.id === idDeMuestra(1))!;
  assert.deepEqual(fugasEn(guardados.texto), [JSON.stringify(suya.source_url)]);

  const refs = [{ kind: 'banco', id: conHoja.id }];
  const porReferencia = await pedir('/api/propiedades', { cuenta: 'gratis', cuerpo: { refs } });
  assert.equal(porReferencia.json.properties[0]._hoja_reservada, true);
  assert.deepEqual(fugasEn(porReferencia.texto), []);
});

test('el análisis de una ficha cerrada dice qué falta, y preguntar no gasta', async () => {
  const sinCuenta = await analizar(conHoja.id);
  // 401 y no 403: así el navegador sabe que puede ser una sesión caducada y la renueva.
  assert.equal(sinCuenta.estado, 401);
  assert.equal(sinCuenta.json.requiere, 'registro');
  assert.deepEqual(Object.keys(sinCuenta.json).sort(), ['error', 'ok', 'requiere'], 'ni análisis ni mercado');

  const antes = await abiertasDe('gratis');
  const conFichas = await analizar(conHoja.id, 'gratis');
  assert.equal(conFichas.estado, 403);
  assert.equal(conFichas.json.requiere, 'cupo');
  assert.deepEqual(await abiertasDe('gratis'), antes);

  const sinFichas = await analizar(conHoja.id, 'sin-cupo');
  assert.equal(sinFichas.estado, 403);
  assert.equal(sinFichas.json.requiere, 'suscripcion');
});

test('el análisis sigue libre en las normales y en las que ya abrió', async () => {
  const deUnaNormal = await analizar(normal.id);
  assert.equal(deUnaNormal.estado, 200);
  assert.ok(deUnaNormal.json.ai.resumen);

  // La primera de Medellín: de pago, y de las tres que esta cuenta ya abrió.
  const deUnaAbierta = await analizar(idDeMuestra(1), 'gratis');
  assert.equal(deUnaAbierta.estado, 200);
  assert.ok(deUnaAbierta.json.ai.resumen);
});

test('con Pro, la misma ficha trae la hoja, la fuente y el análisis', async () => {
  const { json } = await pedir(`/api/property?kind=banco&id=${conHoja.id}`, { cuenta: 'pro' });
  assert.equal(json.data.image_url, conHoja.image_url);
  assert.equal(json.data.source_url, conHoja.source_url);
  assert.equal('_hoja_reservada' in json.data, false);

  const analisis = await analizar(conHoja.id, 'pro');
  assert.equal(analisis.estado, 200);
  assert.ok(analisis.json.ai.resumen);
});

test('si la base falla al leer la ficha, el análisis guardado no sale', async (t) => {
  // El control lee la fila y el análisis la vuelve a leer. Si falla solo la primera, no se
  // sabe si la ficha está cerrada: contestar sería entregar lo que se está guardando.
  const base = createServer((peticion, respuesta) => {
    const { pathname, searchParams } = new URL(peticion.url ?? '/', 'http://base');
    const esLaFicha = pathname === '/rest/v1/inmuebles' && searchParams.get('id') === `eq.${conHoja.id}`;
    const falla = esLaFicha && searchParams.get('select') === '*';
    respuesta.writeHead(falla ? 500 : 200, { 'Content-Type': 'application/json', 'Content-Range': '*/0' });
    respuesta.end(JSON.stringify(falla ? { message: 'la base no contesta' } : esLaFicha ? conHoja : []));
  });
  await new Promise<void>((lista) => { base.listen(0, '127.0.0.1', lista); });
  t.after(() => { base.closeAllConnections(); base.close(); });
  const conFallos = await arrancarServidor('elegir', {
    RADAR_DEMO_DATOS: '0', SUPABASE_URL: `http://127.0.0.1:${(base.address() as AddressInfo).port}`,
  });
  t.after(() => conFallos.parar());

  const res = await fetch(`${conFallos.url}/api/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'banco', id: conHoja.id }),
  });
  assert.equal(res.status, 404);
  assert.deepEqual(Object.keys(await res.json() as object).sort(), ['error', 'ok']);
});
