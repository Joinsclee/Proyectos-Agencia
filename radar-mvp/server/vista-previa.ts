/**
 * Lo que enseña un chat al pegar el enlace de una ficha: qué es, cuánto piden y cuánto se aparta de su sector.
 *
 * Lo lee cualquiera, tenga cuenta o no, así que solo sale lo mismo que ya dice su tarjeta en el listado. La
 * dirección, el expediente y la hoja del banco se quedan dentro.
 */
import './public/nombres.js';
import './public/regla.js';
import './public/tarjetas.js';
import { createLogger } from '../lib/logger.js';
import { corteTras } from '../lib/fetch-con-limite.js';
import { porQueNoSeCompara } from './parecidos.js';
import { getProperty } from './queries.js';
import { metaDeUrl, type MetaPagina } from './seo.js';

type Clase = 'portal' | 'banco' | 'remate';
type Fila = Record<string, unknown>;
type LeerFicha = (kind: Clase, id: string) => Promise<Fila | null>;

const { RadarTarjetas, RadarRegla } = globalThis as unknown as {
  RadarTarjetas: { titulo(p: Fila): string };
  RadarRegla: { millones(n: unknown): string; diferencia(porcentaje: unknown): { texto: string; clase: 'igual' | 'menos' | 'mas' } | null };
};

const log = createLogger('vista-previa');
const CLASES: ReadonlySet<string> = new Set(['portal', 'banco', 'remate']);
/** La persona que abre el enlace también espera esto: pasado el plazo, la página sale con el título de siempre. */
const PLAZO_MS = 1_500;

const fechaLarga = (dia: string): string => new Date(`${dia}T12:00:00Z`)
  .toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function frasesDeRemate(p: Fila): string[] {
  const parte = Number(p.cuota_parte);
  const base = Number(p.minimum_bid_pct);
  return [
    parte > 0 && parte < 100 ? `Se remata solo el ${parte}% del bien.` : '',
    base > 0 ? `La postura mínima es el ${base}% del avalúo del juzgado.` : '',
    /^\d{4}-\d{2}-\d{2}$/.test(String(p.auction_date)) ? `Audiencia el ${fechaLarga(String(p.auction_date))}.` : '',
  ];
}

function frasesDeInmueble(p: Fila): string[] {
  const dif = porQueNoSeCompara(p) ? null : RadarRegla.diferencia(p.discount_pct);
  const area = Number(p.area_m2);
  return [
    area > 0 ? `${area.toLocaleString('es-CO')} m².` : '',
    dif?.clase === 'igual' ? 'Precio casi igual al medio de su sector.' : '',
    dif && dif.clase !== 'igual' ? `${dif.texto} que el precio medio de su sector.` : '',
  ];
}

export function metaDeFicha(kind: Clase, p: Fila): Pick<MetaPagina, 'title' | 'description'> {
  const esRemate = kind === 'remate';
  const precio = Number(esRemate ? p.minimum_bid : p.price);
  const cifra = precio > 0 ? `, ${esRemate ? 'remate desde ' : ''}${RadarRegla.millones(precio)}` : '';
  return {
    title: `${RadarTarjetas.titulo(p)}${cifra} | Radar CRECE`,
    description: [
      ...(esRemate ? frasesDeRemate(p) : frasesDeInmueble(p)),
      `Mira ${esRemate ? 'los datos del proceso' : 'la comparación'} y los costos en Radar CRECE.`,
    ].filter(Boolean).join(' '),
  };
}

/** Los metadatos de una dirección. Si es la de una ficha y no se puede leer a tiempo, los del listado. */
export async function metaDeEnlace(params: URLSearchParams, leer: LeerFicha = getProperty): Promise<MetaPagina> {
  const deSiempre = metaDeUrl(params);
  const kind = params.get('kind') ?? '';
  const id = params.get('id') ?? '';
  if (!CLASES.has(kind) || !id) return deSiempre;
  const corte = corteTras(PLAZO_MS, 'La vista previa');
  try {
    const ficha = await Promise.race([
      leer(kind as Clase, id),
      new Promise<never>((_, fallar) => { corte.addEventListener('abort', () => fallar(corte.reason), { once: true }); }),
    ]);
    if (!ficha) return deSiempre;
    // `og:url` lleva la dirección de la ficha: con la del listado, el chat enseñaría la portada.
    return { ...deSiempre, ...metaDeFicha(kind as Clase, ficha), enlace: `/?${new URLSearchParams({ kind, id })}` };
  } catch (error) {
    log.warn(`${kind} ${id}: ${error instanceof Error ? error.message : String(error)}`);
    return deSiempre;
  }
}
