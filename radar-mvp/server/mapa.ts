/**
 * Lo que enseña el mapa de «Crea tu cuenta».
 *
 * Lleva dos cosas. Un dibujo de Colombia con un punto por municipio, que sale al instante y se queda si el mapa
 * de verdad no carga. Y para el mapa de verdad, dónde hay oportunidades y por cuáles pasa el recorrido.
 *
 * Las cifras van redondeadas hacia abajo: quien entra puede contar de menos y llevarse una sorpresa buena,
 * nunca al revés.
 */
import { claveDeCiudad, nombreDeInmueble, nombreDeLugar } from './nombres.js';
import { aLaRedonda, enMunicipio, MUNICIPIOS_POR_NOMBRE, puntoPropio, type Coordenadas } from './ubicacion.js';

/* ── El dibujo ── */

const ANCHO = 470;
const ALTO = 642;
/** Píxeles por grado, y dónde cae el cero. */
const ESCALA = 38.21;
const ORIGEN = { x: 3022.4, y: 477.6 };
/** San Andrés y Providencia quedan a 700 km de la costa: en el dibujo van en un recuadro. */
const EN_RECUADRO: ReadonlyMap<string, string> = new Map([['12.578,-81.707', '21,47'], ['13.373,-81.368', '31,23']]);

const enElDibujo = ({ lat, lng }: Coordenadas): string => EN_RECUADRO.get(`${lat},${lng}`)
  ?? `${Math.round(lng * ESCALA + ORIGEN.x)},${Math.round(ORIGEN.y - lat * ESCALA)}`;

/** Una línea sin largo por punto: con las puntas redondas se dibuja un círculo, y todo el mapa es un solo trazo. */
const trazo = (puntos: Iterable<string>): string => [...puntos].map((punto) => `M${punto.replace(',', ' ')}h0`).join('');

const CON_NOMBRE = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Bucaramanga'];

/** 137.482 → 137.000, 4.180 → 4.100, 141 → 140. Por debajo de veinte se cuenta entero. */
export function haciaAbajo(n: number): number {
  const paso = n >= 10_000 ? 1_000 : n >= 1_000 ? 100 : n >= 20 ? 10 : 1;
  return Math.floor(n / paso) * paso;
}

export interface MapaDeAvisos {
  ancho: number; alto: number;
  /** Los municipios sin avisos y los que los tienen, cada grupo en un trazo. */
  apagados: string; encendidos: string;
  nombres: Array<{ nombre: string; x: number; y: number }>;
  municipios: number;
  /** Nada mientras no se hayan contado. */
  avisos: number | null;
}

export function mapaDeAvisos(ciudades: readonly string[], avisos: number | null): MapaDeAvisos {
  const encendidos = new Set(ciudades.map((ciudad) => enMunicipio(ciudad)).filter((punto) => punto !== null).map(enElDibujo));
  const apagados = new Set([...MUNICIPIOS_POR_NOMBRE.values()].flat().map(enElDibujo).filter((punto) => !encendidos.has(punto)));
  return {
    ancho: ANCHO, alto: ALTO, apagados: trazo(apagados), encendidos: trazo(encendidos),
    nombres: CON_NOMBRE.map((nombre) => { const [x, y] = enElDibujo(enMunicipio(nombre)!).split(',').map(Number); return { nombre, x: x!, y: y! }; }),
    municipios: haciaAbajo(encendidos.size),
    avisos: avisos === null ? null : haciaAbajo(avisos),
  };
}

/* ── El mapa de verdad ── */

/** Lo que se lee de una oportunidad de la portada para ponerla en el mapa. */
export interface OportunidadConPunto {
  id: string; city: string | null; zone: string | null; type: string | null;
  price: number | null; discount_pct: number | null;
  lat?: unknown; lng?: unknown;
}
/** Cada oportunidad, en algún punto del kilómetro donde está: `[longitud, latitud]`. */
export type Luz = readonly [lng: number, lat: number];
export interface Parada extends Coordenadas { titulo: string; precio: number; rebaja: number }
export interface OportunidadesEnElMapa { luces: Luz[]; recorrido: Parada[] }

export const SIN_OPORTUNIDADES: OportunidadesEnElMapa = { luces: [], recorrido: [] };

const PARADAS = 5;
/** Las que casi todo el mundo reconoce van primero. */
const CIUDADES_DEL_RECORRIDO = ['Medellín', 'Cartagena', 'Bogotá', 'Santa Marta', 'Cali', 'Barranquilla', 'Bucaramanga', 'Pereira'].map(claveDeCiudad);
/** Lo que se reconoce de un vistazo: un lote o una bodega pide más explicación. */
const SE_ENTIENDEN_SOLOS = new Set(['apartment', 'house']);

/** Entre 0 y 1, siempre lo mismo para el mismo texto. */
function alAzar(semilla: string): number {
  let n = 2166136261;
  for (const letra of semilla) n = Math.imul(n ^ letra.codePointAt(0)!, 16777619);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  return ((n ^ (n >>> 13)) >>> 0) / 2 ** 32;
}
/** Nunca el punto del aviso. Puestas todas en el centro de su kilómetro, las luces saldrían en cuadrícula. */
function enSuKilometro(id: string, punto: Coordenadas): Coordenadas {
  const { lat, lng } = aLaRedonda(punto);
  const corrido = (grados: number, eje: string) => Math.round((grados + (alAzar(`${eje}${id}`) - 0.5) / 100) * 1000) / 1000;
  return { lat: corrido(lat, 'n'), lng: corrido(lng, 'e') };
}

/** Entre 700 m y 2 km, en grados: más cerca, el sitio de la vecina casi sería el suyo; más lejos, otro sector. */
const [CERCA, LEJOS] = [0.0065, 0.018];
/**
 * Dónde se enciende la luz de cada una: a medio camino de otra oportunidad de su sector. En la costa, un punto al
 * azar de su kilómetro caía en el mar; entre dos inmuebles casi siempre hay tierra.
 */
function encendidas(oportunidades: readonly OportunidadConPunto[]): (o: OportunidadConPunto, punto: Coordenadas) => Coordenadas {
  const cuadro = (grados: number) => Math.floor(grados / LEJOS);
  const porCuadro = new Map<string, Coordenadas[]>();
  for (const punto of oportunidades.flatMap((o) => puntoPropio(o) ?? [])) {
    const clave = `${cuadro(punto.lat)},${cuadro(punto.lng)}`;
    porCuadro.set(clave, [...(porCuadro.get(clave) ?? []), punto]);
  }
  const alrededor = [-1, 0, 1];
  return (o, punto) => {
    const candidatas = alrededor.flatMap((n) => alrededor.flatMap((e) => porCuadro.get(`${cuadro(punto.lat) + n},${cuadro(punto.lng) + e}`) ?? []))
      .filter((otra) => { const lejos = Math.hypot(otra.lat - punto.lat, otra.lng - punto.lng); return lejos >= CERCA && lejos <= LEJOS; });
    if (!candidatas.length) return enSuKilometro(o.id, punto);
    const otra = candidatas[Math.floor(alAzar(`c${o.id}`) * candidatas.length)]!;
    const parte = 0.35 + alAzar(`p${o.id}`) * 0.3;
    const entre = (de: number, a: number) => Math.round((de + (a - de) * parte) * 1000) / 1000;
    return { lat: entre(punto.lat, otra.lat), lng: entre(punto.lng, otra.lng) };
  };
}

/** Lo que hay entre una ciudad y un municipio pegado a ella, en grados: unos 15 km. */
const PEGADO = 0.14;
/** Una parada en las afueras enseña un mapa casi vacío: hasta aquí llegan las calles de una ciudad, unos 11 km. */
const EN_LA_CIUDAD = 0.1;
/** Hay avisos de Envigado puestos como un sector de Medellín, y Envigado es otro municipio. */
function esOtroMunicipio(zona: string, ciudad: string, punto: Coordenadas): boolean {
  const clave = claveDeCiudad(zona);
  return clave !== claveDeCiudad(ciudad)
    && (MUNICIPIOS_POR_NOMBRE.get(clave) ?? []).some((m) => Math.hypot(m.lat - punto.lat, m.lng - punto.lng) < PEGADO);
}
const lugarDe = (zona: string | null, ciudad: string, punto: Coordenadas): string => {
  if (!zona) return nombreDeLugar(ciudad);
  return esOtroMunicipio(zona, ciudad, punto) ? nombreDeLugar(zona) : `${nombreDeLugar(zona)}, ${nombreDeLugar(ciudad)}`;
};

/** Dos centésimas de grado: unos dos kilómetros. */
const VECINDAD = 50;
/** Cuántas oportunidades tiene cerca cada una. Donde hay más, el mapa tiene más que enseñar. */
function vecinas(oportunidades: readonly OportunidadConPunto[]): (o: Coordenadas) => number {
  const cuantas = new Map<string, number>();
  const clave = ({ lat, lng }: Coordenadas) => `${Math.floor(lat * VECINDAD)},${Math.floor(lng * VECINDAD)}`;
  for (const o of oportunidades) {
    const punto = puntoPropio(o);
    if (punto) cuantas.set(clave(punto), (cuantas.get(clave(punto)) ?? 0) + 1);
  }
  return (punto) => cuantas.get(clave(punto)) ?? 0;
}

/** Una por ciudad: la de mayor rebaja donde más oportunidades hay. */
function recorrido(oportunidades: readonly OportunidadConPunto[], enciende: ReturnType<typeof encendidas>): Parada[] {
  const cerca = vecinas(oportunidades);
  const mejores = new Map<string, { parada: Parada; cuantas: number }>();
  for (const o of oportunidades) {
    const punto = puntoPropio(o);
    if (!punto || !o.city || !SE_ENTIENDEN_SOLOS.has(o.type ?? '') || !(Number(o.price) > 0) || !(Number(o.discount_pct) > 0)) continue;
    const centro = enMunicipio(o.city);
    if (centro && Math.hypot(centro.lat - punto.lat, centro.lng - punto.lng) > EN_LA_CIUDAD) continue;
    const clave = claveDeCiudad(o.city);
    const rebaja = Math.round(Number(o.discount_pct));
    const cuantas = cerca(punto);
    const puesta = mejores.get(clave);
    if (puesta && (puesta.cuantas > cuantas || (puesta.cuantas === cuantas && puesta.parada.rebaja >= rebaja))) continue;
    const [que] = nombreDeInmueble(o.type, o.city).split(' en ');
    const parada = { ...enciende(o, punto), titulo: `${que} en ${lugarDe(o.zone, o.city, punto)}`, precio: Number(o.price), rebaja };
    mejores.set(clave, { parada, cuantas });
  }
  const orden = (clave: string) => { const i = CIUDADES_DEL_RECORRIDO.indexOf(clave); return i < 0 ? CIUDADES_DEL_RECORRIDO.length : i; };
  return [...mejores].sort(([a, x], [b, y]) => orden(a) - orden(b) || y.cuantas - x.cuantas).slice(0, PARADAS).map(([, { parada }]) => parada);
}

export function oportunidadesEnElMapa(oportunidades: readonly OportunidadConPunto[]): OportunidadesEnElMapa {
  const enciende = encendidas(oportunidades);
  const luces = oportunidades.flatMap((o): Luz[] => {
    const punto = puntoPropio(o);
    if (!punto) return [];
    const { lat, lng } = enciende(o, punto);
    return [[lng, lat]];
  });
  return { luces, recorrido: recorrido(oportunidades, enciende) };
}
