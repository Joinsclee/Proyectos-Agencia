/**
 * La muestra inventada tiene que traer lo que cuesta ver en la web: los casos
 * raros. Y nada real, porque este repositorio es público.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clasificar } from '../../engine/crece.js';
import { metadatosDeCuenta } from '../account-metadata.js';
import { leerCupo } from '../cupo.js';
import { esInmuebleDestacable } from '../destacados.js';
import { tablasDeMuestra } from './muestra.js';
import { cuentasDeLaDemo } from './personas.js';

const AHORA = new Date('2026-12-27T15:00:00Z');
const { inmuebles, remates, rental_listings: arriendos, radar_payments: pagos } = tablasDeMuestra(AHORA);
const portal = inmuebles.filter((f) => f.source === 'fincaraiz');

test('trae los casos que rompen una tarjeta', () => {
  assert.ok(portal.some((f) => f.image_url === null), 'uno sin foto');
  assert.ok(portal.some((f) => f.area_m2 === null), 'uno sin área');
  assert.ok(remates.some((f) => String(f.appraisal_value).length === 11), 'una cifra de once dígitos');
  const ciudades = new Set(inmuebles.map((f) => f.city));
  for (const rara of ['santiago de cali', 'bogota d.c.', 'villa nueva', 'currumani', 'chinauta', 'florida blanca',
    'vereda vanguardia', 'palermo vereda oriente', 'pitalito (huila)\u200b', 'jamundi -']) {
    assert.ok(ciudades.has(rara), rara);
  }
});

test('trae hojas de banco solas y mezcladas entre fotos', () => {
  const esHoja = (u: unknown) => /\/inmuebles-pdf\/(bbva|aval)\//.test(String(u));
  const conHoja = inmuebles.filter((f) => esHoja(f.image_url) || f.features.images.some(esHoja));
  assert.ok(conHoja.filter((f) => f.source === 'bbva').length >= 2);
  assert.ok(conHoja.filter((f) => f.source === 'aval').length >= 2);
  assert.ok(conHoja.some((f) => f.features.images.some(esHoja) && f.features.images.some((u: string) => !esHoja(u))));
});

test('la categoría de cada inmueble es la que daría el motor', () => {
  for (const f of inmuebles) {
    if (f.crece_index === null) continue;
    assert.equal(f.crece_tier, clasificar(f.crece_index).tier, `${f.id}: ${f.crece_index}`);
  }
});

test('hay con qué llenar la portada: doce ciudades con algo entre 25% y 60%', () => {
  const ciudades = new Set(portal
    .filter((f) => esInmuebleDestacable(f as never) && f.is_high && f.discount_pct >= 25 && f.image_url)
    .map((f) => f.city));
  assert.ok(ciudades.size >= 12, `solo ${ciudades.size}`);
});

test('las fichas que gastó la cuenta sin cupo existen y son de pago', () => {
  const abiertas = leerCupo(metadatosDeCuenta(cuentasDeLaDemo(AHORA)['sin-cupo']), AHORA).desbloqueadas;
  for (const id of abiertas) {
    const ficha = inmuebles.find((f) => f.id === id);
    assert.ok(ficha, `${id} no está en la muestra`);
    assert.ok(['oportunidad_fuerte', 'oportunidad'].includes(ficha.crece_tier), `${id}: ${ficha.crece_tier}`);
  }
});

test('trae remates vigentes, arriendos y un pago de cada estado', () => {
  assert.ok(remates.every((f) => f.auction_date > '2026-12-27'));
  assert.ok(arriendos.length > 100);
  assert.deepEqual([...new Set(pagos.map((p) => p.status))].sort(), ['APPROVED', 'DECLINED', 'ERROR', 'PENDING', 'VOIDED']);
});

test('ninguna dirección de la muestra lleva a un sitio real', () => {
  const direcciones = JSON.stringify([inmuebles, remates, arriendos, pagos]).match(/https?:\/\/[^/"]+/g) ?? [];
  assert.ok(direcciones.length > 0);
  for (const d of direcciones) assert.match(d, /^https:\/\/[a-z.]+\.example$/);
});
