/** El correo de una alerta: qué dice de cada inmueble, qué no enseña nunca y a dónde llevan sus botones. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RadarAlert } from './commercial.js';
import {
  ALERT_EMAIL_TEMPLATE_VERSION, CABEN_EN_EL_CORREO, asuntoDeAlerta, buildAlertDigestHtml, buildAlertDigestText, sinHojasVacias, type AlertMatch,
} from './correo-alerta.js';
import { textoDe } from './demo/pagina-de-prueba.js';

const ALERTA: RadarAlert = {
  id: 'alert-1', city: 'bogota', budget: '500', type: ['apartment'], frequency: 'weekly', active: true,
  createdAt: '2026-07-01T00:00:00.000Z', updatedAt: '2026-07-01T00:00:00.000Z',
};
const PORTAL: AlertMatch = {
  id: 'p-1', source: 'fincaraiz', type: 'apartment', city: 'bogota', zone: 'Chapinero Alto', address: 'Calle 1 # 2-3', price: 315_000_000,
  discount_pct: 26.8, crece_tier: 'oportunidad_fuerte', area_m2: 72, image_url: 'https://fotos.example.com/1.jpg',
};
const HOJA = 'https://base.radar.example/storage/v1/object/public/inmuebles-pdf/aval/1.jpg';
const BANCO: AlertMatch = { ...PORTAL, id: 'b-1', source: 'aval', image_url: HOJA };
const varios = (n: number): AlertMatch[] => Array.from({ length: n }, (_, i) => ({ ...PORTAL, id: `p-${i}` }));
const enlaces = (html: string): string[] => [...html.matchAll(/<a href="([^"]+)"/g)].map(([, href]) => href!.replaceAll('&amp;', '&'));

test('dice de cada inmueble lo mismo que su tarjeta', () => {
  const leido = textoDe(buildAlertDigestHtml(ALERTA, [PORTAL]));
  for (const dice of [
    '1 oportunidad nueva en Bogotá', 'De tu alerta: Bogotá, hasta $500 millones', '★★★ Oportunidad Fuerte', 'Apartamento en Bogotá',
    'Chapinero Alto, 72 m², FincaRaíz', '$315 millones', '27% menos', 'Abrir una ficha usa una de tus 20 del mes si tu cuenta es gratis.',
  ]) assert.ok(leido.includes(dice), `falta «${dice}»`);
  assert.match(asuntoDeAlerta(ALERTA, varios(3)), /^Radar CRECE: 3 oportunidades nuevas en Bogotá$/);
  // La dirección se ve en la ficha, con cuenta. Y nadie comprueba que siga publicado.
  assert.doesNotMatch(leido, /Calle 1|siguen publicadas|Índice CRECE|comparables/);
});

test('cada botón abre su ficha, no la lista de la ciudad', () => {
  const hrefs = enlaces(buildAlertDigestHtml(ALERTA, [PORTAL, BANCO]));
  assert.ok(hrefs.some((h) => h.endsWith('/?kind=portal&id=p-1')), hrefs.join('\n'));
  assert.ok(hrefs.some((h) => h.endsWith('/?kind=banco&id=b-1')));
  assert.ok(hrefs.some((h) => h.endsWith('/?tab=todas&city=bogota&type=apartment&priceMax=500')), 'y al final, la búsqueda entera');
  assert.ok(hrefs.some((h) => h.endsWith('/cuenta')), 'dejar de recibirlo no es opcional');
  assert.match(buildAlertDigestText(ALERTA, [PORTAL]), /\/\?kind=portal&id=p-1/);
});

test('de un banco va la foto recortada, y nunca la hoja, que trae la dirección y el teléfono', () => {
  assert.match(buildAlertDigestHtml(ALERTA, [BANCO]), /src="https?:\/\/[^"]+\/img\/banco\/b-1"/);
  for (const image_url of [HOJA, HOJA.replace('aval', 'davivienda'), 'https://base.radar.example/placeholders/ai/house.jpg']) {
    assert.doesNotMatch(buildAlertDigestHtml(ALERTA, [{ ...BANCO, image_url }]), /inmuebles-pdf|placeholders/);
  }
});

test('sin foto no queda el hueco', async () => {
  const [sinFoto, conFoto, portal] = await sinHojasVacias(
    [BANCO, { ...BANCO, id: 'b-2' }, PORTAL], async (id) => (id === 'b-2' ? Buffer.from('foto') : null));
  assert.equal(sinFoto!.image_url, null);
  assert.deepEqual([conFoto!.image_url, portal!.image_url], [HOJA, PORTAL.image_url]);
  assert.doesNotMatch(buildAlertDigestHtml(ALERTA, [sinFoto!]), /<img(?![^>]*radar-crece-blanco)/);
});

test('si una foto no se puede mirar, el correo sale igual', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const [uno] = await sinHojasVacias([BANCO], async () => { throw new Error('la base no contesta'); });
  assert.equal(uno!.image_url, null);
});

test('lo que llega de fuera se escapa', () => {
  const malo = '"><img src=x onerror=alert(1)>';
  const html = buildAlertDigestHtml(ALERTA, [{ ...PORTAL, source: malo, zone: malo, city: malo, image_url: 'javascript:alert(1)' }]);
  assert.doesNotMatch(html, /<img src=x|javascript:/i);
  assert.match(html, /&lt;img src=x/i, 'queda como texto; el nombre del barrio se pone en mayúsculas');
});

test('cabe en Gmail, que esconde lo que pasa de 102 KB, y dice cuántos faltan', () => {
  const html = buildAlertDigestHtml(ALERTA, varios(12));
  assert.ok(Buffer.byteLength(html) < 60_000, `pesa ${Buffer.byteLength(html)} bytes`);
  assert.equal(html.match(/Ver este inmueble/g)?.length, CABEN_EN_EL_CORREO);
  assert.match(html, /Ver las 12 en Radar/);
  assert.match(textoDe(html), /12 oportunidades nuevas en Bogotá/);
});

test('aguanta los programas de correo: tablas, estilos en línea y sin enlaces automáticos', () => {
  const html = buildAlertDigestHtml(ALERTA, [PORTAL]);
  assert.doesNotMatch(html, /display:\s*(?:flex|grid)|var\(--|<script/);
  assert.match(html, /<td align="center" bgcolor="#613174"/, 'el botón es una tabla: Outlook ignora el relleno de un enlace');
  assert.match(html, /format-detection/);
  assert.match(html, /La primera pide 27% menos por m² que el precio medio de su sector\./, 'lo que se lee en la bandeja');
  assert.match(ALERT_EMAIL_TEMPLATE_VERSION, /^v\d/);
});

test('un inmueble sin categoría, sin área o sin precio no enseña huecos', () => {
  const pelado = { id: 'x', source: 'davivienda', type: null, city: null, price: null, discount_pct: null };
  for (const correo of [textoDe(buildAlertDigestHtml(ALERTA, [pelado])), buildAlertDigestText(ALERTA, [pelado])]) {
    assert.match(correo, /Sin precio/);
    assert.doesNotMatch(correo, /null|undefined|NaN|, ,|Sin comparables/);
  }
});
