/**
 * La página de un inmueble y la de un remate (`ficha.js`, `ficha-remate.js`, `compra.js`), escritas por los
 * guiones de verdad.
 *
 * Una entrega anterior dejó una llamada a algo que ya no existía y ningún remate con fecha se podía abrir.
 * Ninguna prueba abría uno. Aquí se abren todos los tipos, con lo que trae cada cuenta.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leerLaFicha, textoDe } from './demo/pagina-de-prueba.js';

const { RadarFicha, RadarCompra } = await leerLaFicha();
const HOY = new Date('2026-12-27T15:00:00Z');
const TARIFAS = { notaria: 0.0027, impuesto: 0.01, derechos: 0.005 };
const MODULOS = { habitaciones: true, banos: true, parqueaderos: true, construccion: true, arriendo: true };
const MODULOS_DE_UN_LOTE = { habitaciones: false, banos: false, parqueaderos: false, construccion: false, arriendo: false };
const FOTOS = [1, 2, 3].map((n) => ({ url: `https://fotos.radar.example/${n}.jpg`, hoja: false }));

const dice = (html: string): string => textoDe(html).replace(/\u00a0/g, ' ').replace(/\s+([.,])/g, '$1');
const contexto = (mas: object = {}) => ({
  kind: 'portal', cupo: null, titulo: 'Apartamento en Laureles, Medellín', modulos: MODULOS, conCuenta: true, propia: '/?kind=portal&id=7',
  limite: 20, aviso: 'https://portal.example/7', fotos: FOTOS, ahora: HOY.getTime(), hoy: HOY, tarifas: TARIFAS, limiteReportes: 20,
  reportes: { ilimitado: false, restantes: 12 }, ...mas,
});

const ABIERTA = {
  id: '7', type: 'apartment', source: 'fincaraiz', city: 'medellin', zone: 'laureles', price: 158_000_000, area_m2: 67, price_per_m2: 2_358_209,
  discount_pct: 59.9, crece_tier: 'oportunidad_fuerte', cascada_nivel: 'barrio', address: 'Calle de Ejemplo 1', last_seen_at: '2026-12-26T00:00:00Z',
  features: { bedrooms: 3, bathrooms: 2, garages: 1, stratum: 4, administracion: 220_000, description: 'Apartamento con vista al parque.', amenities: ['Balcón', 'Ascensor'], lat: 6.24, lng: -75.59 },
  _acceso: { completa: true }, _ubicacion: { lat: 6.24, lng: -75.59, nivel: 'punto' },
};
/** Como la manda el servidor a quien no tiene cuenta: sin dirección ni descripción, y con el kilómetro donde está. */
const PROTEGIDA = {
  ...ABIERTA, address: null, features: { ...ABIERTA.features, description: undefined, lat: undefined, lng: undefined },
  _bloqueada: true, _acceso: { completa: false, requiere: 'registro' }, _ubicacion: { lat: 6.245, lng: -75.595, nivel: 'kilometro' },
};
const MERCADO = {
  ok: true,
  market: { n: 31, median_total: 394_000_000 },
  verdict: { market_ppm2: 5_883_117, candidate_ppm2: 2_358_209, discount_pct: 59.9, crece_tier: 'oportunidad_fuerte', cascada_nivel: 'barrio', n_comparables: 31, criteria: ['mismo sector (1.5 km a la redonda)', '3 habitaciones (±1)'] },
  parecidos: { total: 31, ninguno_pide_menos: true, puntos: [[60, 5_000_000], [70, 6_000_000]] },
};

test('una ficha abierta trae lo que se vende, el mapa, los costos, el arriendo y, al final, el aviso', () => {
  const html = RadarFicha.inmueble(ABIERTA, contexto());
  const texto = dice(html);
  for (const parte of [
    'Oportunidad Fuerte', 'Apartamento en Laureles, Medellín', '67 m², 3 habitaciones, 2 baños, 1 garaje, estrato 4', 'Publicado en FincaRaíz', '$158 millones',
    '60% menos', 'Ver el aviso en FincaRaíz', 'En el aviso están el contacto y las condiciones de quien vende.', 'Qué se vende', '$220.000 al mes', 'Balcón, Ascensor',
    'Calle de Ejemplo 1', 'Apartamento con vista al parque.', 'Ubicación aproximada', 'Reporte para guardar o imprimir', 'Análisis con IA',
    'Lo que cuesta comprarlo', 'Con ese precio, la compra completa rondaría $160,8 millones', 'Si lo arriendas',
  ]) assert.ok(texto.includes(parte), `falta «${parte}» en: ${texto}`);
  assert.ok(texto.indexOf('Oportunidad Fuerte') < texto.indexOf('$158 millones'), 'la valoración va antes que el precio');
  assert.match(html, /href="https:\/\/portal\.example\/7" target="_blank" rel="noopener noreferrer"/);
  const orden = ['Qué se vende', 'Ubicación aproximada', 'Análisis con IA', 'Lo que cuesta comprarlo', 'Si lo arriendas', 'Ver el aviso en FincaRaíz'].map((parte) => texto.indexOf(parte));
  assert.deepEqual(orden, [...orden].sort((a, b) => a - b), 'el aviso se ofrece después de todo lo que Radar sabe');
  assert.equal(html.split('https://portal.example/7').length, 2, 'una sola salida: tampoco en la barra de abajo');
  assert.doesNotMatch(html, /fic-fija|<iframe/);
  assert.match(html, /data-mapa data-lat="6.24" data-lng="-75.59" data-nivel="punto"/);
  assert.match(html, /maps\/search\/\?api=1&amp;query=Calle%20de%20Ejemplo%201%2C%20medellin%2C%20Colombia/);
  assert.doesNotMatch(html, /undefined|NaN|\[object/);
});

test('cada ficha dice qué marca su mapa, y sin municipio no hay mapa', () => {
  const con = (_ubicacion: object | null, mas: object = {}) => RadarFicha.inmueble({ ...ABIERTA, _ubicacion, ...mas }, contexto());
  assert.match(dice(con({ lat: 1, lng: -75, nivel: 'sector' })), /El aviso no publica el punto\. El círculo marca su sector/);
  assert.match(dice(con({ lat: 1, lng: -75, nivel: 'municipio' })), /Este es su municipio/);
  assert.match(dice(con({ lat: 1, lng: -75, nivel: 'municipio-probable' })), /no dice el departamento.*confírmalo/);
  assert.match(dice(con(null)), /no se puede situar en el mapa/);
  assert.doesNotMatch(con(null), /data-mapa/);
  assert.doesNotMatch(con({ lat: 1, lng: -75, nivel: 'municipio' }, { address: null }), /maps\/search/, 'sin dirección no hay qué buscar');
});

test('una ficha protegida dice qué se gana y no deja huecos donde falta el dato', () => {
  const html = RadarFicha.inmueble(PROTEGIDA, contexto({ conCuenta: false, aviso: null, reportes: undefined }));
  const texto = dice(html);
  assert.match(html, /<a class="boton boton-dorado" href="\/login">Crear cuenta gratis<\/a>/);
  assert.match(texto, /Con ella ves la dirección, el contacto, las demás fotos y el aviso original/);
  assert.match(html, /class="fic-cerrado muro-sus"/);
  assert.match(html, /data-nivel="kilometro"/);
  assert.match(texto, /El inmueble está dentro del círculo/);
  assert.doesNotMatch(html, /reporte-box|ai-btn|fic-salida|maps\/search|undefined|NaN/);
  assert.match(texto, /Lo que cuesta comprarlo.*Si lo arriendas/, 'las cuentas sí se pueden hacer');
});

test('lo que falta para abrirla depende de la cuenta', () => {
  const con = (requiere: string) => RadarFicha.inmueble({ ...PROTEGIDA, _acceso: { completa: false, requiere } }, contexto({ aviso: null }));
  assert.match(con('cupo'), /href="\/\?kind=portal&amp;id=7">Abrirla con mi cupo/);
  assert.match(con('suscripcion'), /href="\/planes">Ver Radar Pro/);
  const abierta = { ...ABIERTA, _acceso: { completa: true, desbloqueada: true } };
  assert.match(dice(RadarFicha.inmueble(abierta, contexto({ cupo: { ilimitado: false, restantes: 14 } }))), /La abriste con tu cupo\. Te quedan 14 de 20 este mes/);
  assert.doesNotMatch(dice(RadarFicha.inmueble(abierta, contexto({ cupo: { ilimitado: true } }))), /con tu cupo/);
});

test('un aviso que hace más de un mes que no se ve lo dice', () => {
  const visto = (cuando: string) => dice(RadarFicha.inmueble({ ...ABIERTA, last_seen_at: cuando }, contexto()));
  assert.match(visto('2026-11-02T15:00:00Z'), /No lo hemos vuelto a ver ahí desde el 2 de noviembre\. Confirma que siga disponible/);
  assert.doesNotMatch(visto('2026-12-20T15:00:00Z'), /vuelto a ver/);
});

test('de un lote no se habla de habitaciones ni de arriendo', () => {
  const lote = { ...ABIERTA, type: 'lot', features: { ...ABIERTA.features, bedrooms: 0, antiguedad: 'Nuevo' } };
  const texto = dice(RadarFicha.inmueble(lote, contexto({ modulos: MODULOS_DE_UN_LOTE })));
  assert.doesNotMatch(texto, /habitacion|Baños|Garajes|Antigüedad|Si lo arriendas/i);
  const { nota } = RadarFicha.comparacion(lote, MERCADO, { modulos: MODULOS_DE_UN_LOTE });
  assert.match(dice(nota), /mismo sector \(1,5 km a la redonda\)/);
  assert.doesNotMatch(dice(nota), /habitaciones/);
});

test('la comparación sale entera de una respuesta: precio medio, parecidos y regla', () => {
  const { valor, diferencia, frases, regla, enCorto, porM2 } = RadarFicha.comparacion(ABIERTA, MERCADO, { modulos: MODULOS });
  assert.match(dice(valor), /Oportunidad Fuerte/);
  assert.equal(dice(diferencia), '60% menos');
  assert.match(dice(frases), /Al precio medio de su sector costaría unos \$394 millones\. De 31 apartamentos parecidos, ninguno pide menos/);
  assert.deepEqual([regla.propio, regla.medio, regla.total], [2_358_209, 5_883_117, 31]);
  assert.equal(enCorto, '60% menos que el medio de su sector');
  assert.equal(dice(porM2), 'Precio por m² de este inmueble $2.358.209 Precio medio de comparables en el sector $5.883.117');
});

test('sin parecidos no hay regla ni diferencia, y se dice por qué', () => {
  const sinArea = RadarFicha.comparacion({ ...ABIERTA, area_m2: null }, { ok: true, market: { n: 12, median_total: 300_000_000 }, verdict: null }, { modulos: MODULOS });
  assert.deepEqual([sinArea.regla, sinArea.diferencia], [null, '']);
  assert.match(dice(sinArea.frases), /no publica el área.*precio medio de 12 avisos.*es de \$300 millones/);
  const parte = { ...ABIERTA, area_m2: null, features: { ...ABIERTA.features, solo_una_parte: true, area_entera: 1_152, observaciones: 'El banco cuenta con el 40% <b>.' } };
  assert.match(dice(RadarFicha.comparacion(parte, { ok: true, market: {}, verdict: null }, { modulos: MODULOS }).frases), /tiene solo una parte.*Pregúntalo antes de hacer cuentas/);
  assert.match(dice(RadarFicha.inmueble(parte, contexto())), /Área del inmueble entero 1\.152 m².*El banco cuenta con el 40%/);
  assert.match(RadarFicha.inmueble(parte, contexto()), /40% &lt;b&gt;/, 'lo que escribe el banco no es HTML');
  const raro = RadarFicha.comparacion(ABIERTA, { ok: true, market: {}, verdict: { datos_implausibles: 'ppm2_bajo' } }, { modulos: MODULOS });
  assert.match(dice(raro.frases), /fuera de lo razonable.*verifícalo en el aviso original/);
});

const REMATE = {
  id: '9', property_type: 'house', city: 'medellin', department: 'antioquia', appraisal_value: 96_000_000, minimum_bid: 67_200_000, minimum_bid_pct: 70,
  auction_date: '2027-01-16', auction_time: '09:00', auction_mode: 'presencial', cuota_parte: 100, court: 'Juzgado 1 de ejemplo', case_number: 'EJEMPLO-1',
  plaintiff: 'Entidad de ejemplo', defendant: 'No se menciona en el texto', trustee: `Secuestre: ${'custodia el bien y '.repeat(40)}`, deposit_pct: 40, description: 'Casa de ejemplo.',
  features: { is_bank_plaintiff: true, bank_name: 'Banco de ejemplo', copia_publicacion: 'Aviso de ejemplo. Remate del 100% del bien.' },
};
const deRemate = (mas: object = {}) => contexto({ kind: 'remate', titulo: 'Casa en Medellín', fotos: [], ...mas });

test('un remate dice cuánto falta, la postura sobre el avalúo y los datos del proceso', () => {
  const html = RadarFicha.remate(REMATE, deRemate());
  const texto = dice(html);
  for (const parte of [
    '20 días para la audiencia', 'Casa en Medellín', 'Antioquia', 'Remate judicial', 'Postura mínima $67,2 millones 70% del avalúo',
    'La audiencia es el 16 de enero de 2027 a las 09:00, presencial.', 'La publicación oficial', 'Ver copia exacta de la publicación', 'Avalúo del juzgado, $96 millones', 'Juzgado 1 de ejemplo',
    'EJEMPLO-1', 'Se remata el 100% del inmueble', 'Lo que cuesta registrarlo', 'Con la postura mínima, la compra completa rondaría $68,2 millones',
  ]) assert.ok(texto.includes(parte), `falta «${parte}» en: ${texto}`);
  assert.doesNotMatch(texto, /No se menciona|Demandado|notaría|Si lo arriendas/);
  assert.match(html, /<details class="fic-largo">/, 'un dato de media pantalla se pliega');
  assert.ok(html.indexOf('fic-publicacion') > html.indexOf('data-mapa'), 'la publicación va después del análisis, los costos y el mapa');
  assert.doesNotMatch(html, /fic-fija|<a class="boton boton-dorado"/, 'nada invita a saltárselos');
  assert.doesNotMatch(html, /undefined|NaN|\[object/);
});

test('la audiencia de hoy, de mañana, pasada o sin fecha se lee como es', () => {
  const cuando = (auction_date: string | null) => dice(RadarFicha.remate({ ...REMATE, auction_date }, deRemate()));
  assert.match(cuando('2026-12-27'), /^Hoy es la audiencia/);
  assert.match(cuando('2026-12-28'), /^Mañana es la audiencia/);
  assert.match(cuando('2026-12-01'), /^Realizada La audiencia fue el 1 de diciembre de 2026/);
  assert.match(cuando(null), /^Sin fecha El aviso no dice cuándo es la audiencia/);
});

test('cuando se remata solo una parte, es lo primero que se lee', () => {
  const texto = dice(RadarFicha.remate({ ...REMATE, cuota_parte: 50 }, deRemate()));
  assert.ok(texto.indexOf('Se remata solo el 50% del bien') < texto.indexOf('Casa en Medellín'));
  assert.doesNotMatch(dice(RadarFicha.remate(REMATE, deRemate())), /Se remata solo/);
});

test('sin cuenta, un remate no enseña nada del expediente aunque el servidor lo mandara', () => {
  const html = RadarFicha.remate(REMATE, deRemate({ conCuenta: false, reportes: undefined }));
  assert.doesNotMatch(html, /Juzgado 1|EJEMPLO-1|Entidad de ejemplo|Aviso de ejemplo/);
  assert.match(html, /Crear cuenta gratis/);
  assert.match(html, /muro-sus/);
});

test('las fotos: una, varias, la hoja del banco o ninguna', () => {
  const con = (fotos: object[], mas: object = {}) => RadarFicha.galeria({ ...ABIERTA, ...mas }, { kind: 'portal', fotos, conCuenta: false });
  assert.doesNotMatch(con(FOTOS.slice(0, 1)), /fic-todas/);
  assert.match(dice(con(FOTOS)), /Ver las 3 fotos 1 de 3/);
  assert.match(con([{ url: '/img/banco/1', hoja: true }]), /class="es-hoja"/);
  assert.match(con(FOTOS, { _bloqueada: true }), /href="\/login">Las demás fotos se abren con tu/);
  assert.match(dice(con([], { _hoja_reservada: true })), /La hoja del banco se ve al abrir la ficha/);
  assert.doesNotMatch(con([]), /<img|<button/);
});

test('lo que viene de una fuente externa no se ejecuta', () => {
  const malo = '"><img src=x onerror=alert(1)>';
  const ficha = {
    ...ABIERTA, id: malo, zone: malo, address: malo, source: malo,
    features: { ...ABIERTA.features, description: malo, amenities: [malo], antiguedad: malo, floor: malo },
  };
  const remate = {
    ...REMATE, id: malo, department: malo, auction_time: malo, auction_mode: malo, court: malo, case_number: malo, plaintiff: malo, defendant: malo, trustee: malo.repeat(12),
    matricula_inmobiliaria: malo, description: malo, features: { copia_publicacion: malo, bank_name: malo },
  };
  const ia = { ok: true, ai: { veredicto: malo, puntaje: malo, resumen: malo, a_favor: [malo], en_contra: [malo], riesgos_due_diligence: [malo], recomendacion: malo } };
  const paginas = {
    inmueble: RadarFicha.inmueble(ficha, contexto({ titulo: malo, aviso: malo, propia: malo, fotos: [{ url: malo }] })),
    comparacion: Object.values(RadarFicha.comparacion(ficha, { ...MERCADO, verdict: { ...MERCADO.verdict, criteria: [malo] } }, { modulos: MODULOS, auditoria: true })).join(''),
    remate: RadarFicha.remate(remate, deRemate({ titulo: malo })),
    ia: RadarFicha.dictamen(ia, { kind: 'portal', precio: 1 }),
    tabla: RadarFicha.tabla({ comparables: [{ type: malo, zone: malo, area_m2: 1, price: 1, ppm2: 1 }], omitidos: 0 }),
  };
  for (const [cual, html] of Object.entries(paginas)) assert.doesNotMatch(html, /<img src=x/, cual);
});

test('la rentabilidad descuenta los meses vacíos, el mantenimiento y la administración', () => {
  const { bruta, neta, neto } = RadarCompra.rentabilidad(200_000_000, 1_000_000, 100_000);
  assert.equal(bruta, 6);
  assert.equal(neto, 12_000_000 * 0.87 - 1_200_000);
  assert.ok(Math.abs(neta - 4.62) < 0.001);
  assert.equal(RadarCompra.rentabilidad(200_000_000, 100_000, 500_000).neto, 0, 'nunca deja menos de cero');
  assert.deepEqual([RadarCompra.esHabitual(5), RadarCompra.esHabitual(8), RadarCompra.esHabitual(11.8)], [true, true, false]);
});

test('el arriendo que estima Radar no se pone en duda, y el que escribe la persona sí', () => {
  // 15% bruto: una compra muy barata frente a lo que se cobra cerca.
  const [compra, arriendo] = [160_000_000, 2_000_000];
  assert.match(RadarCompra.explicacion(compra, arriendo, 0), /Revisa este número/);
  const deRadar = RadarCompra.explicacion(compra, arriendo, 0, arriendo);
  assert.doesNotMatch(deRadar, /Revisa este número|rent-atipico/);
  assert.match(dice(deRadar), /Deja más de lo habitual .* Confirma ese arriendo antes de contar con él/);
});

test('el mando del arriendo llega hasta el estimado, sin pasar de un tope', () => {
  assert.deepEqual([0, 7, 12, 12.1, 15, 80].map(RadarCompra.topeDelMando), [12, 12, 12, 16, 16, 24]);
});

test('lo que ajustó la persona vuelve con su fecha, y manda sobre lo del aviso', () => {
  const simulacion = { base: 150_000_000, monthlyRent: 1_200_000, monthlyAdmin: 0, savedAt: '2026-12-20T15:00:00Z' };
  const html = RadarFicha.inmueble(ABIERTA, contexto({ simulacion }));
  assert.match(html, /class="calc-input"[^>]*value="\$150\.000\.000"/);
  assert.match(html, /data-rent type="text"[^>]*value="\$1\.200\.000"/);
  assert.match(html, /data-admin[^>]*value="\$0"/);
  assert.match(dice(html), /Actualizar simulación Recuperada tu simulación del 20 de diciembre/);
});
