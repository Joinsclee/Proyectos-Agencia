/**
 * Cómo se lee una ciudad, un barrio, un tipo de inmueble y una fuente.
 *
 * Había tres listas de ciudades que no coincidían (la portada, el correo y los
 * títulos) y tres pantallas que pintaban el valor de la base tal cual: el
 * comparador decía «commercial» y «fincaraiz», y la portada «Bogota» y «Medellin».
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import {
  claveDeCiudad, nombreDeCiudad, nombreDeFuente, nombreDeInmueble, nombreDeLugar, nombreDelAmbito, nombreDeTipo,
  nombreDeTipos, opcionesDeCiudad,
} from './nombres.js';

const publico = new URL('./public/', import.meta.url);

test('una ciudad se lee con su tilde, venga como venga de la base', () => {
  const casos: Array<[string | null, string]> = [
    ['medellin', 'Medellín'], ['medellín', 'Medellín'], ['MEDELLIN', 'Medellín'], ['  medellin  ', 'Medellín'],
    ['bogota', 'Bogotá'], ['bogota d.c.', 'Bogotá'], ['Bogotá, D.C.', 'Bogotá'],
    ['santiago de cali', 'Cali'], ['villa nueva', 'Villanueva'], ['currumani', 'Curumaní'],
    ['florida blanca', 'Floridablanca'], ['itagui', 'Itagüí'], ['covenas', 'Coveñas'],
    ['santa fe de antioquia', 'Santa Fe de Antioquia'],
  ];
  for (const [crudo, leido] of casos) assert.equal(nombreDeCiudad(crudo), leido, `«${crudo}»`);
});

test('lo que rodea al nombre no se lee: signos sueltos, el departamento entre paréntesis, caracteres invisibles', () => {
  // Así llega de verdad: el último trae un espacio de ancho cero al final.
  assert.equal(nombreDeCiudad('jamundi -'), 'Jamundí');
  assert.equal(nombreDeCiudad('pitalito (huila)\u200b'), 'Pitalito');
});

test('sin ciudad no se inventa nada, y no se rompe la tarjeta', () => {
  assert.equal(nombreDeCiudad(null), '');
  assert.equal(nombreDeCiudad(undefined), '');
  assert.equal(nombreDeCiudad(''), '');
  assert.equal(nombreDeCiudad('  -  '), '');
});

test('lo que no es un municipio sale con mayúsculas y los artículos en minúscula', () => {
  assert.equal(nombreDeCiudad('chinauta'), 'Chinauta');
  assert.equal(nombreDeCiudad('vereda vanguardia'), 'Vereda Vanguardia');
  assert.equal(nombreDeCiudad('palermo vereda oriente'), 'Palermo Vereda Oriente');
});

/**
 * Todas las ciudades que la web ofrecía el 27/12/2026 en Portales y en Bancos.
 *
 * Escritas a mano y no sacadas de la lista del código: si a la lista le falta un
 * municipio o le sobra una tilde, aquí se ve.
 */
const PUBLICADAS: Record<string, string> = {
  acacias: 'Acacías', 'agua de dios': 'Agua de Dios', aipe: 'Aipe', alban: 'Albán', alvarado: 'Alvarado',
  anapoima: 'Anapoima', anserma: 'Anserma', apartado: 'Apartadó', apulo: 'Apulo', arauca: 'Arauca',
  arbelaez: 'Arbeláez', armenia: 'Armenia', barrancabermeja: 'Barrancabermeja', barranquilla: 'Barranquilla',
  bello: 'Bello', bochalema: 'Bochalema', bogota: 'Bogotá', bucaramanga: 'Bucaramanga',
  buenaventura: 'Buenaventura', buga: 'Buga', cajica: 'Cajicá', calarca: 'Calarcá', caldas: 'Caldas',
  cali: 'Cali', candelaria: 'Candelaria', carepa: 'Carepa', 'carmen de apicala': 'Carmen de Apicalá',
  cartagena: 'Cartagena', cartago: 'Cartago', 'castilla la nueva': 'Castilla la Nueva', cerete: 'Cereté',
  chia: 'Chía', chinauta: 'Chinauta', chinchina: 'Chinchiná', circasia: 'Circasia', copacabana: 'Copacabana',
  cota: 'Cota', covenas: 'Coveñas', cucuta: 'Cúcuta', cumaral: 'Cumaral', curiti: 'Curití',
  currumani: 'Curumaní', dosquebradas: 'Dosquebradas', duitama: 'Duitama',
  'el carmen de viboral': 'El Carmen de Viboral', 'el retiro': 'El Retiro', 'el rosal': 'El Rosal',
  envigado: 'Envigado', espinal: 'Espinal', facatativa: 'Facatativá', flandes: 'Flandes', florencia: 'Florencia',
  floridablanca: 'Floridablanca', funza: 'Funza', fusagasuga: 'Fusagasugá', girardot: 'Girardot',
  girardota: 'Girardota', giron: 'Girón', granada: 'Granada', guamo: 'Guamo', guarne: 'Guarne',
  guatavita: 'Guatavita', honda: 'Honda', ibague: 'Ibagué', itagui: 'Itagüí', jamundi: 'Jamundí',
  jardin: 'Jardín', jerico: 'Jericó', 'la calera': 'La Calera', 'la ceja': 'La Ceja', 'la dorada': 'La Dorada',
  'la estrella': 'La Estrella', 'la mesa': 'La Mesa', 'la vega': 'La Vega', lebrija: 'Lebrija',
  'los patios': 'Los Patios', madrid: 'Madrid', mani: 'Maní', manizales: 'Manizales', mariquita: 'Mariquita',
  medellin: 'Medellín', melgar: 'Melgar', monteria: 'Montería', mosquera: 'Mosquera', neira: 'Neira',
  neiva: 'Neiva', nilo: 'Nilo', 'nuevo colon': 'Nuevo Colón', oicata: 'Oicatá', pacho: 'Pacho',
  palermo: 'Palermo', palmira: 'Palmira', pamplona: 'Pamplona', pasto: 'Pasto', pereira: 'Pereira',
  piedecuesta: 'Piedecuesta', popayan: 'Popayán', 'puerto boyaca': 'Puerto Boyacá',
  'puerto colombia': 'Puerto Colombia', 'puerto gaitan': 'Puerto Gaitán', 'puerto tejada': 'Puerto Tejada',
  'puerto triunfo': 'Puerto Triunfo', ricaurte: 'Ricaurte', rionegro: 'Rionegro', rivera: 'Rivera',
  sabanagrande: 'Sabanagrande', sabaneta: 'Sabaneta', sahagun: 'Sahagún', sampues: 'Sampués',
  'san andres': 'San Andrés', 'san jeronimo': 'San Jerónimo', 'san luis': 'San Luis',
  'santa barbara': 'Santa Bárbara', 'santa marta': 'Santa Marta', 'santa rosa de osos': 'Santa Rosa de Osos',
  sevilla: 'Sevilla', sibate: 'Sibaté', simijaca: 'Simijaca', sincelejo: 'Sincelejo', soacha: 'Soacha',
  socorro: 'Socorro', sogamoso: 'Sogamoso', soledad: 'Soledad', sopetran: 'Sopetrán', sopo: 'Sopó',
  tabio: 'Tabio', titiribi: 'Titiribí', tocaima: 'Tocaima', tubara: 'Tubará', tulua: 'Tuluá', tunja: 'Tunja',
  turbaco: 'Turbaco', valledupar: 'Valledupar', venecia: 'Venecia', versalles: 'Versalles', victoria: 'Victoria',
  'villa del rosario': 'Villa del Rosario', villamaria: 'Villamaría', villavicencio: 'Villavicencio',
  villeta: 'Villeta', yopal: 'Yopal', yumbo: 'Yumbo', zipaquira: 'Zipaquirá',
};

test('todas las ciudades publicadas se leen bien', () => {
  const mal = Object.entries(PUBLICADAS)
    .map(([crudo, bien]) => ({ crudo, bien, sale: nombreDeCiudad(crudo) }))
    .filter(({ bien, sale }) => bien !== sale);
  assert.deepEqual(mal, []);
});

test('las formas de una misma ciudad comparten clave', () => {
  assert.equal(claveDeCiudad('santiago de cali'), claveDeCiudad('cali'));
  assert.equal(claveDeCiudad('villa nueva'), claveDeCiudad('villanueva'));
  assert.equal(claveDeCiudad('currumani'), claveDeCiudad('curumani'));
  assert.equal(claveDeCiudad('pitalito (huila)\u200b'), claveDeCiudad('pitalito'));
  assert.notEqual(claveDeCiudad('cartago'), claveDeCiudad('cartagena'));
});

test('una ciudad escrita de dos formas se ofrece una vez, y elegirla trae las dos', async () => {
  process.env.SUPABASE_URL ??= 'https://ci-placeholder.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'ci-placeholder-service-role-key-000000';
  const { ciudadesUnificadas, variantesDeCiudad } = await import('./queries.js');
  const enLaBase = ['cali', 'santiago de cali', 'pitalito', 'pitalito (huila)\u200b'];

  assert.deepEqual(ciudadesUnificadas(enLaBase), ['cali', 'pitalito']);
  assert.deepEqual(variantesDeCiudad('cali', enLaBase), ['cali', 'santiago de cali']);
  assert.deepEqual(variantesDeCiudad('pitalito', enLaBase), ['pitalito', 'pitalito (huila)\u200b']);
});

test('el correo de alerta, el reporte, el resumen de la cuenta y el título escriben la misma ciudad', async () => {
  process.env.SUPABASE_URL ??= 'https://ci-placeholder.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'ci-placeholder-service-role-key-000000';
  const { buildAlertDigestHtml, buildAlertDigestText } = await import('./correo-alerta.js');
  const { datosDeInmueble } = await import('./reporte.js');
  const { construirResumenCuenta } = await import('./resumen-cuenta.js');
  const { metaDeUrl } = await import('./seo.js');

  const alerta = {
    id: 'a', city: 'itagui', budget: '500', type: ['commercial' as const], frequency: 'weekly' as const, active: true,
    createdAt: '2026-07-01T00:00:00.000Z', updatedAt: '2026-07-01T00:00:00.000Z',
  };
  const hallazgo = {
    id: 'b', source: 'aval', type: 'commercial', city: 'itagui', zone: 'Santa Maria La Nueva', price: 300_000_000, discount_pct: 25,
  };
  const correo = buildAlertDigestHtml(alerta, [hallazgo]);
  assert.match(correo, /1 oportunidad nueva en Itagüí/);
  assert.match(correo, /Local comercial en Itagüí/, 'en un correo suelto, «Local» a secas no dice de qué');
  assert.match(correo, /Santa Maria La Nueva/, 'el barrio llega como lo escribió la fuente');
  assert.match(correo, /Grupo Aval/);
  assert.match(correo, /city=itagui/, 'el enlace sigue llevando el valor de la base');
  assert.match(buildAlertDigestText(alerta, [hallazgo]), /Local comercial en Itagüí/);

  const reporte = datosDeInmueble({
    kind: 'remate',
    fila: { id: 'r', city: 'monteria', department: 'cordoba', property_type: 'house', source: 'rematandobienes', features: {} },
    mercado: null, arriendo: null,
  });
  assert.equal(reporte.titulo, 'Casa en Montería');
  assert.equal(reporte.ciudad, 'Montería');
  assert.equal(reporte.fuente, 'Rama Judicial de Colombia');

  const resumen = construirResumenCuenta({
    email: 'alguien@radar.example', plan: 'free', subscriptionStatus: 'none',
    preferences: { city: 'zipaquira', budget: '', type: [], complete: true },
    alerts: [{ ...alerta, city: 'cucuta' }], deliveryHistory: [],
  }, 0, '2026-12-27T00:00:00.000Z');
  assert.match(resumen, />Zipaquirá</);
  assert.match(resumen, />Cúcuta</);

  assert.match(metaDeUrl(new URLSearchParams('tab=remates&type=house&city=facatativa')).title, /en Facatativá /);
});

test('un barrio o un departamento que ya trae mayúsculas no se toca', () => {
  assert.equal(nombreDeLugar('PH Torres II'), 'PH Torres II');
  assert.equal(nombreDeLugar('Los andes'), 'Los Andes');
  assert.equal(nombreDeLugar('San Antonio de prado'), 'San Antonio de prado');
  assert.equal(nombreDeLugar('Verbenal san antonio'), 'Verbenal San Antonio');
  assert.equal(nombreDeLugar('norte de santander'), 'Norte de Santander');
  assert.equal(nombreDeLugar('atlantico'), 'Atlántico');
  assert.equal(nombreDeLugar('villa nueva'), 'Villa Nueva', 'es un barrio: no se convierte en el municipio');
  assert.equal(nombreDeLugar(null), '');
});

test('el tipo y la fuente se leen en español, y uno desconocido no deja el hueco en blanco', () => {
  assert.equal(nombreDeTipo('commercial'), 'Local');
  assert.equal(nombreDeTipo('parking'), 'Parqueadero');
  assert.equal(nombreDeTipo(null), 'Inmueble');
  assert.equal(nombreDeTipo('cabaña'), 'Cabaña');
  assert.equal(nombreDeFuente('fincaraiz'), 'FincaRaíz');
  assert.equal(nombreDeFuente('BBVA'), 'BBVA');
  assert.equal(nombreDeFuente('banco popular'), 'Banco Popular');
  assert.equal(nombreDeFuente(null), '');
});

test('un valor raro escrito en la dirección se lee como texto, no como código', () => {
  // `?type=constructor` cae en lo que todo objeto de JavaScript trae de fábrica.
  for (const raro of ['constructor', 'toString', '__proto__']) {
    for (const leer of [nombreDeTipo, nombreDeFuente, nombreDeCiudad, nombreDeLugar, claveDeCiudad]) {
      assert.equal(typeof leer(raro), 'string', raro);
    }
  }
  assert.equal(nombreDeTipo('constructor'), 'Constructor');
});

test('un inmueble se nombra por su tipo y su ciudad, y sin ciudad no deja la frase a medias', () => {
  assert.equal(nombreDeInmueble('house', 'medellin'), 'Casa en Medellín');
  assert.equal(nombreDeInmueble('house', null), 'Casa');
  assert.equal(nombreDeInmueble(null, 'jamundi -'), 'Inmueble en Jamundí');
});

test('varios tipos se enumeran; ninguno es «Cualquier tipo»', () => {
  // Tu cuenta decía «Cualquier tipo» de una alerta de parqueaderos, y de una de dos tipos.
  assert.equal(nombreDeTipos(['parking']), 'Parqueadero');
  assert.equal(nombreDeTipos(['apartment', 'house']), 'Apartamento y Casa');
  assert.equal(nombreDeTipos('house'), 'Casa', 'las cuentas de antes guardaban un solo valor');
  assert.equal(nombreDeTipos([]), 'Cualquier tipo');
  assert.equal(nombreDeTipos(''), 'Cualquier tipo');
  assert.equal(nombreDeTipos(['apartment', 'house', 'lot', 'office']), '4 tipos de inmueble');
});

test('una lista de ciudades se ofrece por su nombre y en orden, con las que la cuenta ya tenía', () => {
  // El inventario cambia: si la ciudad de una alerta se queda sin inmuebles y
  // desaparece de la lista, «Tu cuenta» enseñaría otra como si fuera la suya.
  assert.deepEqual(opcionesDeCiudad(['zipaquira', 'armenia', 'pitalito (huila)\u200b', 'ibague'], ['buenaventura', 'armenia', undefined]), [
    { valor: 'armenia', nombre: 'Armenia' },
    { valor: 'buenaventura', nombre: 'Buenaventura' },
    { valor: 'ibague', nombre: 'Ibagué' },
    { valor: 'pitalito (huila)\u200b', nombre: 'Pitalito' },
    { valor: 'zipaquira', nombre: 'Zipaquirá' },
  ]);
  // Guardada con tilde y publicada sin ella: es una sola, y vale la del inventario.
  assert.deepEqual(opcionesDeCiudad(['medellin'], ['medellín']), [{ valor: 'medellin', nombre: 'Medellín' }]);
  assert.deepEqual(opcionesDeCiudad([], []), []);
});

test('el ámbito de la comparación nombra la ciudad con su tilde y escribe los decimales con coma', () => {
  // El motor lo escribe con la clave de la base: la ficha decía «bogota (toda la ciudad)».
  assert.equal(
    nombreDelAmbito({ scope: 'ciudad', city: 'bogota', scope_label: 'bogota (toda la ciudad)' }),
    'Bogotá (toda la ciudad)',
  );
  // Al comparar se dice «sector» y no «barrio» (decisión de Andrés).
  assert.equal(nombreDelAmbito({ scope: 'zona', city: 'barranquilla', scope_label: 'barrio villa carolina' }), 'sector Villa Carolina');
  assert.equal(nombreDelAmbito({ scope: 'radio', city: 'bogota', scope_label: '1.5 km a la redonda' }), '1,5 km a la redonda');
  assert.equal(nombreDelAmbito(null), '');
});

test('ninguna pantalla vuelve a tener su propia tabla de nombres', () => {
  // Tres tablas que nadie sincronizaba son la causa de todo lo de arriba.
  const repetidas = readdirSync(publico)
    .filter((archivo) => archivo.endsWith('.js') && archivo !== 'nombres.js')
    .filter((archivo) => /['"]Apartamento['"]|['"]FincaRa[ií]z['"]|['"]Medell[ií]n['"]/.test(
      readFileSync(new URL(archivo, publico), 'utf8'),
    ));
  assert.deepEqual(repetidas, []);
});

test('toda página que escribe un nombre carga la tabla antes que su propio guion', () => {
  for (const pagina of readdirSync(publico).filter((archivo) => archivo.endsWith('.html'))) {
    const guiones = [...readFileSync(new URL(pagina, publico), 'utf8').matchAll(/<script src="\/([\w-]+\.js)"/g)]
      .map((m) => m[1]!);
    const queLaUsan = guiones.filter((g) => g !== 'nombres.js'
      && /\bRadarNombres\b/.test(readFileSync(new URL(g, publico), 'utf8')));
    if (!queLaUsan.length) continue;
    assert.ok(guiones.includes('nombres.js'), `${pagina} usa la tabla y no la carga`);
    assert.ok(guiones.indexOf('nombres.js') < guiones.indexOf(queLaUsan[0]!), `${pagina} la carga tarde`);
  }
});
