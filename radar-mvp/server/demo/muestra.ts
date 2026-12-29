/**
 * El inventario inventado de la demo «elegir».
 *
 * Trae a propósito lo que en la web cuesta encontrar y es donde se rompen las
 * pantallas: ciudades mal escritas, avisos sin foto o sin área, cifras de once
 * dígitos, hojas de banco mezcladas entre fotos, remates de cada clase y un pago
 * en cada estado.
 *
 * NADA ES REAL. Los nombres de barrios y las coordenadas de las ciudades sí lo
 * son —hacen falta para que los comparables se calculen como en la web—, pero los
 * precios, las direcciones y los avisos salen de una fórmula. Todas las URL
 * terminan en `.example`: el repositorio es público.
 *
 * La misma fecha da siempre la misma muestra, para poder comparar capturas.
 */
import { clasificar, creceIndex, descuentoPct, esOportunidad } from '../../engine/crece.js';
import { VERSION_ANALISIS } from '../analysis.js';
import { DE_PAGO_POR_CIUDAD, ID_DE_PERSONA, PASO_DE_CIUDAD, idDeMuestra } from './personas.js';

type Fila = Record<string, any>;

const DIA_MS = 86_400_000;
const HORA_MS = 3_600_000;
const FOTOS = 'https://fotos.radar.example';
const FUENTE = 'https://avisos.radar.example';
/** Donde «están» las hojas de los bancos de la demo. Las dibuja `hojas-de-muestra.ts`. */
export const HOJAS = 'https://base.radar.example/storage/v1/object/public/inmuebles-pdf';

interface Ciudad { nombre: string; departamento: string; lat: number; lng: number; ppm2: number; barrios: string[] }

const CIUDADES: Ciudad[] = [
  { nombre: 'medellin', departamento: 'antioquia', lat: 6.2442, lng: -75.5812, ppm2: 5_600_000, barrios: ['laureles', 'belen', 'el poblado'] },
  { nombre: 'bogota', departamento: 'cundinamarca', lat: 4.6533, lng: -74.0836, ppm2: 6_200_000, barrios: ['chapinero', 'cedritos', 'teusaquillo'] },
  { nombre: 'cali', departamento: 'valle del cauca', lat: 3.4372, lng: -76.5225, ppm2: 3_700_000, barrios: ['ciudad jardin', 'san fernando', 'el ingenio'] },
  { nombre: 'envigado', departamento: 'antioquia', lat: 6.1719, lng: -75.5906, ppm2: 5_900_000, barrios: ['zuniga', 'loma del escobero', 'la magnolia'] },
  { nombre: 'cucuta', departamento: 'norte de santander', lat: 7.8939, lng: -72.5078, ppm2: 2_500_000, barrios: ['caobos', 'la riviera', 'san luis'] },
  { nombre: 'ibague', departamento: 'tolima', lat: 4.4389, lng: -75.2322, ppm2: 3_100_000, barrios: ['el vergel', 'ambala', 'cadiz'] },
  { nombre: 'popayan', departamento: 'cauca', lat: 2.4448, lng: -76.6147, ppm2: 2_900_000, barrios: ['la esmeralda', 'campanario', 'el recuerdo'] },
  { nombre: 'monteria', departamento: 'cordoba', lat: 8.7479, lng: -75.8814, ppm2: 3_000_000, barrios: ['la castellana', 'el recreo', 'los alpes'] },
  { nombre: 'jamundi', departamento: 'valle del cauca', lat: 3.2612, lng: -76.5394, ppm2: 2_800_000, barrios: ['alfaguara', 'el rosario', 'terranova'] },
  { nombre: 'chia', departamento: 'cundinamarca', lat: 4.8588, lng: -74.0588, ppm2: 5_100_000, barrios: ['cerca de piedra', 'la balsa', 'fagua'] },
  { nombre: 'santa marta', departamento: 'magdalena', lat: 11.2408, lng: -74.199, ppm2: 4_300_000, barrios: ['el rodadero', 'bavaria', 'mamatoco'] },
  { nombre: 'barranquilla', departamento: 'atlantico', lat: 10.9878, lng: -74.7889, ppm2: 3_900_000, barrios: ['el prado', 'villa carolina', 'alto prado'] },
  { nombre: 'el carmen de viboral', departamento: 'antioquia', lat: 6.0831, lng: -75.3345, ppm2: 3_400_000, barrios: ['campo alegre', 'el progreso', 'aguas claras'] },
  { nombre: 'zipaquira', departamento: 'cundinamarca', lat: 5.0221, lng: -74.0048, ppm2: 3_300_000, barrios: ['san pablo', 'algarra', 'julio caro'] },
];

/** Tal como llegan de los avisos: variantes de una ciudad y lugares que no son municipio. */
const CIUDADES_RARAS = ['santiago de cali', 'bogota d.c.', 'villa nueva', 'currumani', 'chinauta', 'florida blanca',
  'vereda vanguardia', 'palermo vereda oriente', 'pitalito (huila)\u200b', 'jamundi -'];

const AVISOS_POR_CIUDAD = 40;
const AVISOS_DEL_BARRIO_GRANDE = 44;

/** Índice de precio de las diez primeras de cada ciudad: de −58% a −22%. */
const INDICES_DE_PAGO = [0.42, 0.46, 0.5, 0.54, 0.58, 0.62, 0.66, 0.7, 0.73, 0.78];
/** Y el del resto: de «Interesante» a «Fuera de Mercado», con el grueso en el precio medio. */
const INDICES_RESTO = [0.86, 0.95, 0.98, 1, 1.01, 1.02, 0.99, 1.05, 1.08, 1.15, 1.25, 1.42, 1, 0.97, 1.03];

const TIPOS = ['apartment', 'apartment', 'house', 'apartment', 'house', 'commercial', 'apartment', 'office', 'lot', 'house'];
const AREA_BASE: Record<string, number> = { apartment: 62, house: 128, commercial: 48, office: 40, lot: 320, farm: 9_000 };
const NOMBRE_TIPO: Record<string, string> = {
  apartment: 'Apartamento', house: 'Casa', commercial: 'Local', office: 'Oficina', lot: 'Lote', farm: 'Finca',
};
/** Un lote no vale por metro lo que un apartamento. */
const PESO_PPM2: Record<string, number> = { apartment: 1, house: 0.82, commercial: 1.25, office: 1.05, lot: 0.3, farm: 0.02 };

const foto = (tipo: string, n: number) => `${FOTOS}/${tipo}-${String(n % 12).padStart(2, '0')}.jpg`;
const redondearPrecio = (precio: number) => Math.round(precio / 1_000_000) * 1_000_000;

interface Semilla {
  n: number; ciudad: string; tipo: string; ppm2Base: number; indice: number | null; fuente: string;
  lat: number; lng: number; barrio: string;
}

function inmueble(s: Semilla, ahora: Date): Fila {
  const area = AREA_BASE[s.tipo] + (s.n % 9) * Math.round(AREA_BASE[s.tipo] / 12);
  const mediana = s.ppm2Base * PESO_PPM2[s.tipo];
  const precio = redondearPrecio(mediana * (s.indice ?? 1) * area);
  const ppm2 = precio / area;
  // La categoría sale del motor, nunca escrita a mano: si la tabla cambia, la
  // muestra cambia con ella.
  const indice = s.indice === null ? null : creceIndex(ppm2, mediana);
  const clase = indice === null ? null : clasificar(indice);
  const vivienda = s.tipo === 'apartment' || s.tipo === 'house';
  const fotos = [0, 1, 2, 3, 4].map((k) => foto(s.tipo, s.n + k));
  return {
    id: idDeMuestra(s.n),
    country_code: 'CO',
    city: s.ciudad,
    zone: s.barrio,
    address: `Dirección de ejemplo ${s.n}`,
    type: s.tipo,
    price: precio,
    currency: 'COP',
    area_m2: area,
    price_per_m2: Math.round(ppm2),
    source: s.fuente,
    // Solo cifras, como los del portal: el motor pagina comparándolos.
    source_id: String(900_000_000 + s.n),
    source_url: `${FUENTE}/${s.fuente}/${s.n}`,
    image_url: fotos[0],
    is_opportunity: clase ? esOportunidad(clase.tier) : false,
    is_high: clase?.requiereSuscripcion ?? false,
    discount_pct: indice === null ? null : descuentoPct(indice),
    crece_index: indice,
    crece_tier: clase?.tier ?? null,
    cascada_nivel: 'barrio',
    estado: 'activo',
    is_active: true,
    scraped_at: new Date(ahora.getTime() - 6 * HORA_MS).toISOString(),
    first_seen_at: new Date(ahora.getTime() - (s.n % 25) * DIA_MS).toISOString(),
    last_seen_at: new Date(ahora.getTime() - 6 * HORA_MS).toISOString(),
    created_at: new Date(ahora.getTime() - (s.n % 25) * DIA_MS).toISOString(),
    features: {
      lat: s.lat, lng: s.lng,
      stratum: vivienda ? 3 + (s.n % 4) : null,
      bedrooms: vivienda ? 2 + (s.n % 3) : 0,
      bathrooms: 1 + (s.n % 3),
      garages: s.n % 2,
      neighborhood: s.barrio,
      is_project: false,
      m2_private: Math.round(area * 0.92),
      antiguedad: ['Entre 0 y 5 años', 'Entre 5 y 10 años', 'Entre 10 y 20 años'][s.n % 3],
      administracion: vivienda ? 180_000 + (s.n % 7) * 40_000 : null,
      amenities: ['Balcón', 'Ascensor', 'Zona verde', 'Portería'].slice(0, 1 + (s.n % 4)),
      description: `${NOMBRE_TIPO[s.tipo]} de ejemplo en ${s.barrio}. Este aviso es inventado y sirve para probar Radar.`,
      images: fotos,
    },
  };
}

const enCiudad = (c: Ciudad, i: number) => ({
  lat: c.lat + ((i % 7) - 3) * 0.0011,
  lng: c.lng + ((i % 5) - 2) * 0.0013,
  barrio: c.barrios[i % c.barrios.length],
});

function avisosDePortal(ahora: Date): Fila[] {
  const deCiudad = CIUDADES.flatMap((c, k) => Array.from({ length: AVISOS_POR_CIUDAD }, (_, i) => {
    const dePago = i < DE_PAGO_POR_CIUDAD;
    // El desfase por ciudad reparte los porcentajes: sin él, las catorce tendrían
    // las mismas diez cifras y no se vería si la portada las repite.
    const indice = dePago
      ? Math.min(0.79, INDICES_DE_PAGO[i] + (k % 5) * 0.01)
      : INDICES_RESTO[(i + k) % INDICES_RESTO.length];
    return inmueble({
      n: k * PASO_DE_CIUDAD + i + 1, ciudad: c.nombre, tipo: TIPOS[(i + k) % TIPOS.length],
      ppm2Base: c.ppm2, indice, fuente: 'fincaraiz', ...enCiudad(c, i),
    }, ahora);
  }));

  const raras = CIUDADES_RARAS.flatMap((ciudad, k) => [0.63, 1.02].map((indice, i) => inmueble({
    n: 5_000 + k * 10 + i, ciudad, tipo: i ? 'house' : 'apartment', ppm2Base: 3_000_000, indice,
    fuente: 'fincaraiz', lat: 4.5 + k * 0.3, lng: -74.5 - k * 0.1, barrio: 'centro',
  }, ahora)));

  const suelto = (n: number, cambios: (base: Fila) => Fila): Fila => {
    const base = inmueble({
      n, ciudad: 'medellin', tipo: 'apartment', ppm2Base: CIUDADES[0].ppm2, indice: 1,
      fuente: 'fincaraiz', ...enCiudad(CIUDADES[0], n),
    }, ahora);
    return { ...base, ...cambios(base) };
  };
  // Un barrio con muchos avisos: la portada solo abre con una oportunidad de veinte parecidos o más.
  // De cuatro en cuatro para que compartan estrato y parqueadero con la primera de Medellín.
  const [conMuchos] = CIUDADES;
  const deUnBarrio = Array.from({ length: AVISOS_DEL_BARRIO_GRANDE }, (_, i) => inmueble({
    n: 6_101 + i * 4, ciudad: conMuchos.nombre, tipo: 'apartment', ppm2Base: conMuchos.ppm2,
    indice: INDICES_RESTO[(i * 7) % INDICES_RESTO.length] + (i % 5) * 0.02, fuente: 'fincaraiz',
    ...enCiudad(conMuchos, i), barrio: conMuchos.barrios[0],
  }, ahora));
  const sinVeredicto = {
    is_opportunity: false, is_high: false, discount_pct: null, crece_index: null, crece_tier: null, cascada_nivel: null,
  };
  return [
    ...deCiudad,
    ...raras,
    ...deUnBarrio,
    suelto(6_001, (b) => ({ image_url: null, features: { ...b.features, images: [] } })),
    suelto(6_002, () => ({ area_m2: null, price_per_m2: null, ...sinVeredicto })),
    suelto(6_003, () => ({ price: 2_985_000_000, area_m2: 412, price_per_m2: 7_245_146, ...sinVeredicto })),
    suelto(6_004, () => ({ city: null, zone: null, ...sinVeredicto })),
  ];
}

function inmueblesDeBanco(ahora: Date): Fila[] {
  const bancos = ['davivienda', 'bbva', 'bancolombia', 'aval'];
  return Array.from({ length: 36 }, (_, i) => {
    const c = CIUDADES[i % CIUDADES.length];
    const fuente = bancos[i % bancos.length];
    const indice = i % 3 === 2 ? INDICES_RESTO[i % INDICES_RESTO.length] : 0.42 + (i % 12) * 0.03;
    const entero = inmueble({
      n: 7_001 + i, ciudad: c.nombre, tipo: TIPOS[i % TIPOS.length], ppm2Base: c.ppm2, indice, fuente, ...enCiudad(c, i),
    }, ahora);
    // Ningún banco publica el punto en el mapa: solo la dirección y, a veces, el sector.
    const base = { ...entero, features: { ...entero.features, lat: null, lng: null } };
    const mercado = { confidence: 'high', n_comparables: 14 + (i % 9) };
    if (fuente !== 'bbva' && fuente !== 'aval') return { ...base, features: { ...base.features, market: mercado } };
    // BBVA y Aval publican una hoja por inmueble: es a la vez la portada y la
    // única imagen. Una de cada tres la trae además revuelta entre fotos.
    const hoja = `${HOJAS}/${fuente}/DEMO-${String(i).padStart(4, '0')}.jpg`;
    const fotos = base.features.images as string[];
    const images = i % 3 === 0 ? [fotos[0], hoja, ...fotos.slice(1)] : [hoja];
    return { ...base, image_url: hoja, features: { ...base.features, images, market: mercado } };
  });
}

/** Lo del proceso. Uno trae el secuestre en un párrafo, como pasa en los avisos de verdad. */
function expediente(i: number): Fila {
  const largo = 'Quien custodia el bien muestra el inmueble con cita previa y entrega copia del acta de secuestro. '.repeat(4).trim();
  return {
    court: `Juzgado ${i + 1} de ejemplo`,
    case_number: `EJEMPLO-${2026000 + i}`,
    plaintiff: i % 2 ? 'Persona de ejemplo' : 'Entidad de ejemplo',
    defendant: 'Persona de ejemplo',
    trustee: i === 3 ? largo : 'Persona de ejemplo',
    matricula_inmobiliaria: i % 3 ? `EJ-${100200 + i}` : 'No se menciona en el texto',
    deposit_pct: 40,
    description: 'Bien de ejemplo. Este aviso es inventado y sirve para probar Radar.',
  };
}

function remates(ahora: Date): Fila[] {
  const tipos = ['house', 'apartment', 'lot', 'commercial', 'apartment', 'farm', 'house', 'vehicle', 'rights', 'apartment', 'house', 'office'];
  return tipos.map((tipo, i) => {
    const c = CIUDADES[(i * 3) % CIUDADES.length];
    const deBanco = i % 2 === 0;
    // Once cifras: el avalúo más largo que una tarjeta tiene que aguantar.
    const avaluo = i === 5 ? 12_480_000_000 : 96_000_000 + i * 47_000_000;
    const porcentaje = [70, 70, 100, 70, 40, 70][i % 6];
    const conExpediente = i !== 8; // Hay avisos que no traen ni el juzgado.
    const dia = new Date(ahora.getTime() + (3 + i * 5) * DIA_MS).toISOString().slice(0, 10);
    return {
      id: `00000000-0000-4000-a000-${String(i + 1).padStart(12, '0')}`,
      country_code: 'CO',
      city: c.nombre,
      department: c.departamento,
      zone: null,
      address: `Dirección de ejemplo ${800 + i}`,
      property_type: tipo,
      appraisal_value: avaluo,
      minimum_bid: Math.round((avaluo * porcentaje) / 100),
      minimum_bid_pct: porcentaje,
      auction_date: dia,
      auction_time: '09:00',
      auction_mode: i % 3 ? 'virtual' : 'presencial',
      cuota_parte: i === 3 ? 50 : 100,
      origen_demandante: deBanco ? 'bancario' : 'particular_otro',
      source: 'rematandobienes',
      source_id: `remate-de-ejemplo-${i + 1}`,
      source_url: `${FUENTE}/remates/${i + 1}`,
      image_url: null,
      ...(conExpediente ? expediente(i) : {}),
      is_active: true,
      first_seen_at: new Date(ahora.getTime() - (i % 9) * DIA_MS).toISOString(),
      last_seen_at: new Date(ahora.getTime() - 6 * HORA_MS).toISOString(),
      features: {
        bank_name: deBanco ? ['Banco de ejemplo', 'Financiera de ejemplo'][(i / 2) % 2] : null,
        is_bank_plaintiff: deBanco,
        copia_publicacion: conExpediente && i % 4 !== 3 ? `Aviso de remate de ejemplo número ${i + 1}. Se remata el 100% del bien. ${'Texto inventado para probar Radar. '.repeat(12)}` : null,
        images: [],
      },
    };
  });
}

function arriendos(ahora: Date): Fila[] {
  return CIUDADES.flatMap((c, k) => Array.from({ length: 16 }, (_, i) => {
    const tipo = i % 3 === 2 ? 'house' : 'apartment';
    const area = AREA_BASE[tipo] + (i % 6) * 7;
    const canon = Math.round((c.ppm2 * PESO_PPM2[tipo] * area * (0.0046 + (i % 5) * 0.0002)) / 10_000) * 10_000;
    const { lat, lng, barrio } = enCiudad(c, i);
    const n = 8_000 + k * PASO_DE_CIUDAD + i;
    return {
      id: idDeMuestra(n), country_code: 'CO', city: c.nombre, zone: barrio, type: tipo,
      monthly_rent: canon, monthly_rent_per_m2: Math.round(canon / area), area_m2: area, currency: 'COP',
      source: 'fincaraiz', source_id: String(800_000_000 + n), source_url: `${FUENTE}/arriendo/${n}`,
      is_active: true, last_seen_at: new Date(ahora.getTime() - 6 * HORA_MS).toISOString(),
      features: { lat, lng, bedrooms: 2 + (i % 2), garages: i % 2, neighborhood: barrio, is_project: false },
    };
  }));
}

/** Referencia de pago de ejemplo de un estado: `RADAR-DEMOAPPROVED000…`. */
export const referenciaDePago = (estado: string): string => `RADAR-${`DEMO${estado}`.padEnd(24, '0')}`;

/** Un pago en cada estado, y los cinco para cada cuenta: así vale entrar con cualquiera. */
function pagos(ahora: Date): Fila[] {
  const hace = (minutos: number) => new Date(ahora.getTime() - minutos * 60_000).toISOString();
  return Object.values(ID_DE_PERSONA).flatMap((usuario) =>
    ['PENDING', 'APPROVED', 'DECLINED', 'ERROR', 'VOIDED'].map((estado) => ({
      id: `pago-${usuario.slice(-2)}-${estado.toLowerCase()}`,
      user_id: usuario,
      reference: referenciaDePago(estado),
      status: estado,
      amount_in_cents: 4_990_000,
      currency: 'COP',
      transaction_id: estado === 'PENDING' ? null : `transaccion-de-ejemplo-${estado.toLowerCase()}`,
      payment_method_type: estado === 'PENDING' ? null : 'CARD',
      created_at: hace(4),
      updated_at: hace(2),
      paid_at: estado === 'APPROVED' ? hace(2) : null,
      valid_until: estado === 'APPROVED' ? new Date(ahora.getTime() + 30 * DIA_MS).toISOString() : null,
    })));
}

/**
 * Un análisis guardado, como los que deja la IA en la fila. La demo no lleva clave de
 * OpenAI: sin esto, «Analizar con IA» solo podría enseñar el aviso de que falta.
 */
function conAnalisis(fila: Fila, precio: number, descuento: number | null, ahora: Date): Fila {
  if (descuento === null) return fila;
  const cuanto = Math.abs(Math.round(descuento));
  const posicion = cuanto < 7 ? 'cerca del precio medio' : `${cuanto}% por ${descuento > 0 ? 'debajo' : 'encima'} del precio medio`;
  const ai_analysis = {
    veredicto: cuanto < 7 ? 'neutral' : descuento > 0 ? 'atractiva' : 'riesgosa',
    puntaje: Math.max(5, Math.min(95, 50 + Math.round(descuento))),
    estimado_mercado_cop: redondearPrecio(precio / (1 - descuento / 100)),
    descuento_estimado_pct: descuento,
    resumen: `Análisis de ejemplo. El precio está ${posicion} de ofertas similares.`,
    a_favor: ['Zona con ofertas comparables suficientes', 'Área habitual para el sector'],
    en_contra: ['Falta conocer el estado real del inmueble'],
    riesgos_due_diligence: ['Pedir el certificado de tradición y libertad', 'Confirmar deudas de administración y predial'],
    recomendacion: 'Visítalo y confirma los documentos antes de ofrecer.',
    _meta: {
      model: 'ejemplo', generated_at: new Date(ahora.getTime() - DIA_MS).toISOString(),
      comparables_n: 18, confidence: 'high', version: VERSION_ANALISIS,
    },
  };
  return { ...fila, features: { ...fila.features, ai_analysis } };
}

/** Los procesos automáticos, al día y con el envío de alertas encendido, como en la web. */
function trabajos(ahora: Date): Fila[] {
  return ['fincaraiz', 'bancos', 'remates', 'alertas'].map((nombre) => ({
    nombre, cadencia_dias: 1, habilitado: true, ultimo_estado: 'ok',
    ultima_corrida: new Date(ahora.getTime() - 6 * HORA_MS).toISOString(),
  }));
}

export function tablasDeMuestra(ahora: Date = new Date()): Record<string, Fila[]> {
  return {
    inmuebles: [...avisosDePortal(ahora), ...inmueblesDeBanco(ahora)]
      .map((f) => conAnalisis(f, f.price, f.discount_pct, ahora)),
    remates: remates(ahora).map((f) => conAnalisis(f, f.minimum_bid, 100 - f.minimum_bid_pct, ahora)),
    rental_listings: arriendos(ahora),
    radar_payments: pagos(ahora),
    radar_cron_jobs: trabajos(ahora),
  };
}
