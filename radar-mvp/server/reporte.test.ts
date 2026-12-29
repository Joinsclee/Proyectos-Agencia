/**
 * El reporte es lo único del Radar que sale del sistema y sigue existiendo
 * después: un archivo que el usuario archiva, imprime y le enseña a un tercero.
 * Dos cosas no pueden fallar nunca ahí.
 *
 * 1. QUE NO LLEVE LO QUE EL PLAN NO CUBRE. El muro sirve de poco si la dirección
 *    exacta se puede sacar por la puerta del reporte.
 * 2. QUE NO EJECUTE NI ROMPA NADA. Todo el contenido viene de scraping de
 *    portales y de avisos de juzgado; es texto ajeno, y llega a traer HTML
 *    pegado de la publicación original.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MENSAJE_RECHAZO,
  datosDeInmueble,
  decidirReporte,
  nombreArchivoReporte,
} from './reporte.js';
import { construirReporte } from './reporte-html.js';
import { escaparHtml, urlSegura } from './papel.js';
import { textoDe } from './demo/pagina-de-prueba.js';
import { CUPO_REPORTES_FREE, type CupoReportes } from './cupo-reportes.js';

const GENERADO = new Date('2026-07-28T15:30:00Z');
const cupo = (o: Partial<CupoReportes> = {}): CupoReportes => ({ periodo: '2026-07', generados: [], ...o });
const LIBRE = { completa: true } as const;

type Pedido = Parameters<typeof datosDeInmueble>[0];
/** Lo que contesta el motor para un apartamento un 27 % por debajo de catorce parecidos. */
const MERCADO = {
  ok: true,
  verdict: {
    crece_tier: 'oportunidad_fuerte', discount_pct: 27, cascada_nivel: 'sector', market_ppm2: 5_500_000, candidate_ppm2: 4_000_000,
    n_comparables: 14, criteria: ['mismo tipo de inmueble', 'mismo sector (1.5 km a la redonda)', '3 habitaciones (±1)', 'sin parqueadero'],
  },
  parecidos: { total: 14, ninguno_pide_menos: true, puntos: [[80, 440_000_000], [70, 400_000_000]] },
} as unknown as NonNullable<Pedido['mercado']>;
const SIN_PARECIDOS = { ok: true, verdict: { market_ppm2: null } } as unknown as NonNullable<Pedido['mercado']>;
const ARRIENDO = {
  ok: true,
  rental_market: {
    available: true, median_monthly_rent: 2_500_000, p25_monthly_rent: 2_100_000, p75_monthly_rent: 3_000_000,
    median_rent_per_m2: 31_250, n: 11, scope: 'zona', scope_label: '1.5 km a la redonda',
  },
} as unknown as NonNullable<Pedido['arriendo']>;

const APARTAMENTO = {
  id: 'abc-123', city: 'medellin', zone: 'Laureles', type: 'apartment', price: 320_000_000, area_m2: 80, source: 'bancolombia',
  address: 'Carrera 70 # 44-12', source_url: 'https://banco.example/inmueble/9',
  features: { bedrooms: 3, bathrooms: 2, garages: 0, stratum: 5, contacto: 'ventas@banco.example' },
};
const REMATE = {
  id: 'r1', city: 'bogota', property_type: 'house', source: 'rematandobienes', appraisal_value: 400_000_000, minimum_bid: 280_000_000,
  court: 'Juzgado Primero Civil del Circuito de Villeta', case_number: '25875310300120200006800', plaintiff: 'Banco Ejemplo S.A.',
  matricula_inmobiliaria: '156-108676', deposit_pct: 40, cuota_parte: 100, auction_date: '2026-08-14', auction_time: '9:00 A.M.', auction_mode: 'virtual',
  features: {},
};
const deInmueble = (fila: object = {}, resto: Partial<Pedido> = {}) => datosDeInmueble({
  kind: 'banco', fila: { ...APARTAMENTO, ...fila }, mercado: MERCADO, arriendo: null, generadoEn: GENERADO, ...resto,
});
const deRemate = (fila: object = {}) => datosDeInmueble({
  kind: 'remate', fila: { ...REMATE, ...fila }, mercado: null, arriendo: null, generadoEn: GENERADO,
});
/** Lo que se lee en el papel. */
const leer = (datos: ReturnType<typeof datosDeInmueble>): string => textoDe(construirReporte(datos));

// ───────────────────────────── Quién puede pedirlo ─────────────────────────────

test('reporte: al anónimo no se le entrega, se le invita a crear cuenta', () => {
  const d = decidirReporte({ plan: 'anonimo', acceso: LIBRE, cupo: cupo(), id: 'x' });
  assert.equal(d.ok, false);
  assert.equal(d.ok === false && d.requiere, 'registro');
  assert.match(MENSAJE_RECHAZO.registro, /cuenta gratis/i);
});

test('reporte: si la ficha está bloqueada NO se cobra el reporte', () => {
  // Generar un documento con huecos y encima descontarle una unidad del mes sería
  // venderle el hueco: se le dice qué le falta y su cupo queda intacto.
  const conCupoDeFichas = decidirReporte({
    plan: 'free', acceso: { completa: false, requiere: 'cupo' }, cupo: cupo(), id: 'x',
  });
  assert.equal(conCupoDeFichas.ok, false);
  assert.equal(conCupoDeFichas.ok === false && conCupoDeFichas.requiere, 'ficha');
  assert.deepEqual(conCupoDeFichas.cupo.generados, [], 'no se le gastó nada');

  // `plan` y no `suscripcion`: son dos rechazos distintos y decirlos igual llevó a
  // que a alguien con 19 reportes disponibles se le anunciara que los había
  // agotado, contradiciendo al contador que viajaba en la misma respuesta. Lo que
  // le falta aquí es el plan para ABRIR la ficha, no más reportes.
  const sinCupoDeFichas = decidirReporte({
    plan: 'free', acceso: { completa: false, requiere: 'suscripcion' }, cupo: cupo(), id: 'x',
  });
  assert.equal(sinCupoDeFichas.ok === false && sinCupoDeFichas.requiere, 'plan');
  assert.deepEqual(sinCupoDeFichas.cupo.generados, [], 'no se le gastó nada');
  assert.doesNotMatch(MENSAJE_RECHAZO.plan, /agotaste/i, 'no se le puede decir que agotó lo que no ha usado');
});

test('reporte: una ficha abierta para todos no gasta cupo de reportes', () => {
  // El cupo de reportes existe para el contenido de pago. Cobrarlo por una ficha
  // que el Radar le enseña hasta a un anónimo hace que el plan gratuito se quede
  // sin sus 20 descargas sin haber abierto una sola ficha cerrada.
  const gratis = decidirReporte({
    plan: 'free', acceso: LIBRE, cupo: cupo(), id: 'abierta-para-todos', esDePago: false,
  });
  assert.equal(gratis.ok, true);
  assert.equal(gratis.ok === true && gratis.consume, false, 'no debe consumir');
  assert.deepEqual(gratis.cupo.generados, [], 'el contador no se movió');

  // Y la de pago sigue cobrando.
  const dePago = decidirReporte({
    plan: 'free', acceso: LIBRE, cupo: cupo(), id: 'de-pago', esDePago: true,
  });
  assert.equal(dePago.ok === true && dePago.consume, true);
});

test('reporte: el registrado gasta uno y repetirlo no le cuesta otro', () => {
  const primera = decidirReporte({ plan: 'free', acceso: LIBRE, cupo: cupo(), id: 'ficha-1' });
  assert.equal(primera.ok, true);
  assert.equal(primera.ok === true && primera.consume, true);
  assert.deepEqual(primera.cupo.generados, ['ficha-1']);

  const segunda = decidirReporte({ plan: 'free', acceso: LIBRE, cupo: primera.cupo, id: 'ficha-1' });
  assert.equal(segunda.ok === true && segunda.consume, false);
});

test('reporte: al llegar a 20 en el mes se bloquea y se ofrece el plan', () => {
  const agotado = cupo({ generados: Array.from({ length: CUPO_REPORTES_FREE }, (_, i) => `id-${i}`) });
  const d = decidirReporte({ plan: 'free', acceso: LIBRE, cupo: agotado, id: 'nueva' });
  assert.equal(d.ok, false);
  assert.equal(d.ok === false && d.requiere, 'suscripcion');
  assert.match(MENSAJE_RECHAZO.suscripcion, /sin límite/i);
});

test('reporte: el suscrito descarga sin límite', () => {
  const agotado = cupo({ generados: Array.from({ length: CUPO_REPORTES_FREE }, (_, i) => `id-${i}`) });
  const d = decidirReporte({ plan: 'suscrito', acceso: LIBRE, cupo: agotado, id: 'nueva' });
  assert.equal(d.ok, true);
  assert.equal(d.ok === true && d.consume, false);
});

test('reporte: la puerta del contenido se revisa ANTES que la del cupo', () => {
  // Si el orden se invirtiera, el usuario perdería un reporte del mes para
  // enterarse de que no podía pedirlo.
  const d = decidirReporte({
    plan: 'free', acceso: { completa: false, requiere: 'cupo' }, cupo: cupo({ generados: ['a'] }), id: 'b',
  });
  assert.deepEqual(d.cupo.generados, ['a'], 'el cupo no se movió');
});

// ─────────────────────────────── Qué lleva dentro ───────────────────────────────

test('reporte: dice lo mismo que la ficha, en su mismo orden', () => {
  const papel = leer(deInmueble({}, { arriendo: ARRIENDO }));
  const orden = [
    'Oportunidad Fuerte', 'Apartamento en Laureles, Medellín', '$320 millones', '27% menos',
    'Al precio medio de su sector costaría unos $438 millones', 'De 14 apartamentos parecidos, ninguno pide menos por m²',
    'Se buscaron con mismo tipo de inmueble, mismo sector (1,5 km a la redonda)', 'Qué se vende', 'Área 80 m²', 'Habitaciones 3', 'Precio del aviso $320.000.000',
    'Valor de arrendamiento estimado', 'Al mes $2.500.000', 'Es el medio de 11 avisos parecidos (1,5 km a la redonda)',
    'Dónde está publicado', 'Dirección Carrera 70 # 44-12', 'Contacto ventas@banco.example', 'Información orientativa',
  ];
  let desde = 0;
  for (const parte of orden) {
    const donde = papel.indexOf(parte, desde);
    assert.ok(donde >= 0, `falta, o va en otro sitio: «${parte}»`);
    desde = donde;
  }
  assert.doesNotMatch(papel, /abc-123|Identificador|Índice CRECE|mediana|Nivel de confianza/i, 'palabras de dentro');
});

test('reporte: lleva la regla dibujada, para la hoja y para un celular', () => {
  const html = construirReporte(deInmueble());
  assert.equal(html.match(/class="papel-regla regla-grande/g)?.length, 2);
  assert.match(html, /aria-label="Pide 27% menos por metro cuadrado que el precio medio de su sector\./);
  assert.match(html, /\$4\.000\.000 por m²/, 'el precio por m² de este inmueble');
  assert.match(html, /\$5\.500\.000 por m²/, 'y el precio medio');
});

test('reporte: se abre sin conexión y no ejecuta nada', () => {
  // El archivo acaba en el disco de otra persona: ni le pide nada a nadie ni lleva guiones, tampoco nuestros.
  const html = construirReporte(deInmueble({}, { foto: 'data:image/jpeg;base64,AAAA' }));
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<[^>]*\son[a-z]+=/i);
  assert.doesNotMatch(html, /(?:src|href)="(?!data:|https:\/\/banco\.example)/);
  assert.doesNotMatch(html, /<link|@import|url\((?!data:|"\/img\/flecha)/);
  assert.match(html, /<img class="papel-foto" src="data:image\/jpeg;base64,AAAA"/);
  assert.doesNotMatch(construirReporte(deInmueble()), /<img class="papel-foto"/, 'sin foto no queda el hueco');
});

test('reporte: lleva la fecha de Colombia', () => {
  // Entre el día y la hora, cada versión de Node pone una coma o «a las».
  assert.match(leer(deInmueble()), /Reporte del inmueble 28 de julio de 2026(?:,| a las) 10:30/);
});

test('reporte: cuando no hay parecidos lo dice, no calla', () => {
  const papel = leer(deInmueble({}, { mercado: SIN_PARECIDOS }));
  assert.match(papel, /Sin comparables suficientes/);
  assert.match(papel, /Radar no encontró suficientes inmuebles parecidos cerca/);
  assert.doesNotMatch(papel, /menos/);
});

test('si la consulta de comparables falló, el reporte no dice que no los hubo', () => {
  const datos = deInmueble({}, { mercado: null });
  const papel = leer(datos);
  assert.match(papel, /No se pudo volver a comparar el precio ahora\. Descarga el reporte otra vez en unos minutos: el mismo inmueble no gasta otro\./);
  assert.doesNotMatch(papel, /no encontró suficientes/);
  assert.doesNotMatch(construirReporte(datos), /<button/, 'en el papel no hay botón de reintentar');
});

test('reporte: sin estimación de arriendo la sección no se dibuja vacía', () => {
  assert.doesNotMatch(leer(deInmueble()), /Valor de arrendamiento/);
  assert.doesNotMatch(leer(deInmueble({ type: 'lot' }, { arriendo: ARRIENDO })), /Valor de arrendamiento/, 'un lote no se arrienda por m²');
});

test('reporte de remate: postura, avalúo, audiencia, juzgado y aviso jurídico', () => {
  const papel = leer(deRemate());
  for (const dice of [
    /Reporte de la subasta/, /Casa en Bogotá/, /Postura mínima \$280 millones 70% del avalúo/, /La audiencia es el 14 de agosto de 2026 a las 9:00 A\.M\., virtual/,
    /No es un descuento/, /Datos de la subasta Postura mínima \$280\.000\.000 Avalúo del juzgado \$400\.000\.000/,
    /Juzgado Primero Civil del Circuito de Villeta/, /25875310300120200006800/, /Depósito para participar 40%/,
    /Antes de participar\./, /estudio de títulos/, /Rama Judicial de Colombia/,
  ]) assert.match(papel, dice);
  // Un remate se mide contra su avalúo: decir «menos» haría creer que está por debajo del mercado del barrio.
  assert.doesNotMatch(papel, /menos por|% menos|parecidos/);
});

test('reporte de remate: con lo que el aviso no trae no se inventa nada, y el aviso jurídico va igual', () => {
  const papel = leer(deRemate({
    appraisal_value: null, minimum_bid: null, court: 'No se menciona', case_number: null, plaintiff: null, matricula_inmobiliaria: null,
    deposit_pct: null, auction_date: null, auction_time: null, auction_mode: null,
  }));
  assert.match(papel, /Antes de participar\./);
  assert.match(papel, /La audiencia aún no tiene fecha publicada/);
  assert.match(papel, /El aviso no trae el avalúo del juzgado/);
  assert.doesNotMatch(papel, /No se menciona|\$0|NaN|null|undefined|—/);
});

test('reporte de remate: la cuota parte se advierte en grande', () => {
  const papel = leer(deRemate({ cuota_parte: 50 }));
  assert.match(papel, /Se remata solo el 50% del bien/);
  assert.match(papel, /copropietario/);
});

test('reporte de remate: por la noche en Colombia, la audiencia de mañana no es hoy', () => {
  // A las nueve de la noche del 13 en Bogotá, el servidor ya va por el 14.
  const datos = datosDeInmueble({ kind: 'remate', fila: REMATE, mercado: null, arriendo: null, generadoEn: new Date('2026-08-14T02:00:00Z') });
  assert.match(leer(datos), /La audiencia es mañana, el 14 de agosto/);
});

// ─────────────────────────────── Datos ajenos ───────────────────────────────

test('reporte: el HTML que venga de la fuente se escapa, no se ejecuta', () => {
  const malo = '"><img src=x onerror=alert(2)>';
  const html = construirReporte(deInmueble({
    zone: malo, address: '<script>alert(1)</script>', features: { ...APARTAMENTO.features, antiguedad: '<b>negrita</b> & "comillas"', contacto: malo },
  }));
  // Lo que importa no es que la palabra «onerror» desaparezca, sino que no pueda volver a formar una etiqueta.
  assert.doesNotMatch(html, /<script>alert|<img src=x|<b>negrita/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(2\)&gt;/, 'queda como texto visible');
  assert.match(html, /&amp; &quot;comillas&quot;/);
  const subasta = construirReporte(deRemate({ court: malo, auction_time: malo, auction_mode: malo, department: malo }));
  assert.doesNotMatch(subasta, /<img src=x/);
});

test('reporte: un enlace que no sea http(s) no se imprime', () => {
  assert.equal(urlSegura('javascript:alert(1)'), null);
  assert.equal(urlSegura('data:text/html,<script>'), null);
  assert.equal(urlSegura('  '), null);
  assert.equal(urlSegura('https://portal.example/x'), 'https://portal.example/x');
  assert.doesNotMatch(construirReporte(deInmueble({ source_url: 'javascript:alert(1)' })), /javascript:/);
});

test('reporte: escaparHtml cubre los cinco caracteres peligrosos', () => {
  assert.equal(escaparHtml(`<&>"'`), '&lt;&amp;&gt;&quot;&#39;');
  assert.equal(escaparHtml(null), '');
  assert.equal(escaparHtml(undefined), '');
});

test('reporte: el nombre del archivo no puede romper la cabecera ni la carpeta', () => {
  const nombre = nombreArchivoReporte({ kind: 'banco', id: '../../etc/passwd', ciudad: 'Bogotá D.C. "x"' });
  assert.match(nombre, /^radar-reporte-banco-[a-z0-9-]+\.html$/);
  assert.doesNotMatch(nombre, /["/\\.]{2}/);
  assert.match(nombreArchivoReporte({ kind: 'remate', id: 'abc', ciudad: 'Medellín' }), /medellin/);
});

// ─────────────────────── De fila de base a datos del reporte ───────────────────────

test('reporte: la fila redactada no puede aportar dirección, enlace ni contacto', () => {
  // `redactar()` deja esos campos en null; el mapeo no debe rescatarlos de otro sitio.
  const { contacto: _, ...features } = APARTAMENTO.features;
  const datos = deInmueble({ address: null, source_url: null, features });
  assert.deepEqual([datos.direccion, datos.enlace, datos.contacto], [null, null, null]);
  const papel = leer(datos);
  assert.doesNotMatch(papel, /Dirección|Contacto|Aviso original|Carrera 70|banco\.example/);
  assert.match(papel, /\$320\.000\.000/, 'lo que sí se enseña sigue estando');
});

const rotulos = (pares: ReadonlyArray<readonly [string, string]>) => pares.map(([rotulo]) => rotulo);

test('reporte: no imprime un cero ni lo que el tipo de inmueble no puede tener', () => {
  // El portal rellena con cero lo que no sabe, y a un lote le pone «1 a 8 años» de antigüedad.
  assert.deepEqual(rotulos(deInmueble().hechos), ['Área', 'Habitaciones', 'Baños', 'Estrato']);

  const lote = deInmueble({ type: 'lot', features: { bedrooms: 0, bathrooms: 0, garages: 0, floor: 1, antiguedad: '1 a 8 años', stratum: 3 } });
  assert.deepEqual(rotulos(lote.hechos), ['Área', 'Estrato']);
  assert.deepEqual(rotulos(lote.caracteristicas), ['Precio del aviso']);
  assert.doesNotMatch(lote.comparacion!.nota, /habitacion|parqueadero/, 'tampoco como criterio de comparación');

  // Un local sí tiene baños y garajes; lo que no tiene son habitaciones.
  const local = deInmueble({ type: 'commercial', features: { bedrooms: 2, bathrooms: 1, garages: 1, antiguedad: '9 a 15 años' } });
  assert.deepEqual(rotulos(local.hechos), ['Área', 'Baños', 'Garajes']);
  assert.deepEqual(rotulos(local.caracteristicas), ['Precio del aviso', 'Antigüedad']);
});

test('reporte: las cifras van con coma decimal', () => {
  const datos = deInmueble({ area_m2: 72.5, features: { ...APARTAMENTO.features, m2_private: 68.25 } });
  assert.match(leer(datos), /Área 72,5 m².*Área privada 68,3 m²/);
});
