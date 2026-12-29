/**
 * Reporte descargable de UN inmueble: quién lo puede pedir y qué datos lleva. Cómo se ve está en
 * `reporte-html.ts`.
 *
 * QUÉ ENTRA: lo mismo que la ficha, calculado por las mismas funciones (`public/ficha.js`). Ningún número
 * nace aquí: el reporte es justo lo que alguien le enseña a un tercero, y una cifra que no cuadre con la que
 * vio en pantalla le quita el valor a las dos.
 *
 * QUÉ NO ENTRA: lo que el plan de la persona no cubre. El muro (`server/acceso.ts`) no se puede saltar por
 * esta puerta; ver `datosDeInmueble` y `decidirReporte`.
 */
import './public/nombres.js';
import './public/regla.js';
import './public/tarjetas.js';
import './public/piezas.js';
import './public/ficha.js';
import './public/ficha-remate.js';
import type { Plan, Acceso } from './acceso.js';
import type { marketOnly, rentalOnly } from './analysis.js';
import { nombreDeCiudad, nombreDeFuente, nombreDelAmbito } from './nombres.js';
import { urlSegura } from './papel.js';
import {
  consumirCupoReportes,
  type CupoReportes,
} from './cupo-reportes.js';

type Fila = Record<string, any>;
interface Modulos { habitaciones: boolean; banos: boolean; parqueaderos: boolean; construccion: boolean; arriendo: boolean }
/** El precio frente a los parecidos, con las mismas frases de la ficha. Todo es HTML ya escapado, menos `regla`. */
export interface Comparacion { valor: string; diferencia: string; frases: string; nota: string; porM2: string; regla: Record<string, unknown> | null }
type Mercado = Awaited<ReturnType<typeof marketOnly>>;
type Arriendo = Awaited<ReturnType<typeof rentalOnly>>;

const { RadarFicha, RadarTarjetas } = globalThis as unknown as {
  RadarFicha: {
    comparacion(p: Fila, mercado: Mercado | null, opciones: { modulos: Modulos; alFallar: string }): Comparacion;
    analisisDeRemate(p: Fila, hoy: Date): { nivel: string; senales: Array<[string, string]> };
    deRemate: { cuando(p: Fila, hoy: Date): { frase: string }; posturaPct(p: Fila): number | null; laBase(pct: number): string; hayDato(v: unknown): boolean };
  };
  RadarTarjetas: { titulo(p: Fila): string; medidas(p: Fila, modulos: Modulos): string; modulosDe(tipo: unknown): Modulos };
};

// ─────────────────────────── Decisión de entrega ───────────────────────────

export type RequisitoReporte = 'registro' | 'ficha' | 'plan' | 'suscripcion';

export type DecisionReporte =
  | { ok: true; consume: boolean; cupo: CupoReportes }
  | { ok: false; requiere: RequisitoReporte; cupo: CupoReportes };

/**
 * ¿Se le entrega el reporte a este usuario?
 *
 * Tres puertas, en este orden:
 *
 * 1. Anónimo: no. Un reporte descargable es un archivo que sobrevive a la
 *    sesión; regalarlo sin cuenta sería regalar el producto.
 * 2. Ficha bloqueada para él: tampoco, y —esto es lo importante— SIN gastarle un
 *    reporte del cupo. Podríamos generar un reporte censurado, pero cobrarle una
 *    unidad de su cupo mensual por un documento con huecos es venderle el hueco.
 *    Se le dice qué le falta: abrir la ficha con su cupo de fichas (`ficha`) o
 *    pasarse al plan de pago (`suscripcion`).
 * 3. Cupo de reportes agotado: se le ofrece el plan.
 *
 * El orden 2-antes-de-3 importa: si se cobrara primero, el usuario perdería un
 * reporte para enterarse de que no podía pedirlo.
 */
export function decidirReporte(args: {
  plan: Plan;
  acceso: Pick<Acceso, 'completa' | 'requiere'>;
  cupo: CupoReportes;
  id: string;
  /**
   * ¿Esta ficha es contenido de pago para un plan gratuito?
   *
   * Es distinto de `acceso.completa`, que dice si ESTE usuario puede verla ahora.
   * Una ficha que el Radar enseña a cualquiera —incluido un anónimo— no puede
   * gastar cupo de reportes: si lo gasta, un usuario del plan gratuito quema sus
   * 20 descargas en fichas que nunca estuvieron cerradas.
   *
   * Por defecto `true` para que el descuido, si lo hay, sea cobrar de más y no
   * regalar el producto.
   */
  esDePago?: boolean;
}): DecisionReporte {
  const { plan, acceso, cupo, id, esDePago = true } = args;
  if (plan === 'anonimo') return { ok: false, requiere: 'registro', cupo };
  if (!acceso.completa) {
    // Tres motivos distintos, tres mensajes distintos. Mapearlos todos a
    // "suscripcion" hacía que a alguien con 19 reportes disponibles se le dijera
    // que los había agotado, contradiciendo al propio contador que viajaba en la
    // misma respuesta.
    if (acceso.requiere === 'cupo') return { ok: false, requiere: 'ficha', cupo };
    return { ok: false, requiere: 'plan', cupo };
  }
  // Gratis para todos: se entrega sin tocar el contador.
  if (!esDePago) return { ok: true, consume: false, cupo };
  const consumo = consumirCupoReportes(cupo, id, plan);
  if (!consumo.permitido) return { ok: false, requiere: 'suscripcion', cupo: consumo.cupo };
  return { ok: true, consume: consumo.consumido, cupo: consumo.cupo };
}

/** Mensaje para el usuario según lo que le falta. Vive aquí para que servidor y
 *  pruebas digan exactamente lo mismo. */
export const MENSAJE_RECHAZO: Record<RequisitoReporte, string> = {
  registro: 'Crea tu cuenta gratis para descargar reportes de los inmuebles.',
  ficha: 'Abre primero la ficha completa de este inmueble: el reporte incluye datos que ahí se desbloquean.',
  plan: 'Esta ficha es del plan de pago. Actívalo para abrirla y descargar su reporte.',
  suscripcion: 'Agotaste los reportes gratuitos de este mes. El plan de pago los deja sin límite.',
};

// ──────────────────────────── Datos del reporte ────────────────────────────

export type Par = readonly [rotulo: string, valor: string];

export interface ArriendoReporte {
  mensual: number; bajo: number | null; alto: number | null; porM2: number | null;
  /** Con cuántos avisos se estimó y dónde estaban. */
  n: number; donde: string;
}

export interface RemateReporte {
  avaluo: number | null;
  /** Lo que pide la subasta, en % del avalúo. No es un descuento frente al mercado. */
  posturaPct: number | null;
  base: string | null;
  /** Cuándo es la audiencia, dicho como en la ficha. Es HTML ya escapado. */
  audiencia: string;
  /** Porcentaje del bien que se remata. Distinto de 100 = alerta jurídica. */
  cuotaParte: number | null;
  analisis: { nivel: string; senales: string[] };
  /** Las cifras exactas y los datos del proceso. */
  datos: Par[];
}

export interface DatosReporte {
  kind: 'portal' | 'banco' | 'remate';
  id: string;
  ciudad: string;
  titulo: string;
  /** «72 m², 3 habitaciones, 2 baños, estrato 4». */
  detalle: string;
  fuente: string;
  /** Lo que piden, o la postura mínima si es un remate. */
  precio: number | null;
  /** `null` en un remate, que se mide contra su avalúo. */
  comparacion: Comparacion | null;
  hechos: Par[];
  caracteristicas: Par[];
  arriendo: ArriendoReporte | null;
  remate: RemateReporte | null;
  direccion: string | null;
  enlace: string | null;
  contacto: string | null;
  /** Empotrada (`data:`), o `null` si no hay. */
  foto: string | null;
  generadoEn: Date;
}

/**
 * Nombre del archivo.
 *
 * Se arma con la ciudad y el id porque el usuario acaba con varios reportes en la
 * misma carpeta y «reporte.html» tres veces no le sirve de nada. Se filtra a
 * `[a-z0-9-]`: la ciudad viene de la base y un nombre con comillas o barras
 * rompería la cabecera `Content-Disposition` o escribiría fuera de la carpeta.
 */
export function nombreArchivoReporte(datos: Pick<DatosReporte, 'kind' | 'id' | 'ciudad'>): string {
  const limpio = (texto: string) => texto
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const ciudad = limpio(datos.ciudad) || 'inmueble';
  const id = limpio(datos.id) || 'ficha';
  return `radar-reporte-${datos.kind}-${ciudad}-${id.slice(0, 12)}.html`;
}

// ────────────────────────── De fila de base a datos ──────────────────────────

const numero = (valor: unknown): number | null => {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
};
const texto = (valor: unknown): string | null => String(valor ?? '').trim() || null;
/** «1.250», «72,5». */
export const enCifras = (n: number, decimales = 0): string => n.toLocaleString('es-CO', { maximumFractionDigits: decimales });
export const enPesos = (n: number): string => `$${enCifras(Math.round(n))}`;

/** En un documento que se enseña a un tercero, la entidad va con su nombre entero. */
const ENTIDAD: Record<string, string> = { aval: 'Grupo Aval', rematandobienes: 'Rama Judicial de Colombia' };
const TOPE_AREA_CON_DECIMALES = 1_000;
const enMetros = (area: unknown): string | null => {
  const n = Number(area);
  return n > 0 ? `${enCifras(n, n < TOPE_AREA_CON_DECIMALES ? 1 : 0)} m²` : null;
};
/** Los portales rellenan con cero lo que no saben, así que un cero no se imprime. */
const cuantos = (valor: unknown): string | null => (Number(valor) > 0 ? enCifras(Number(valor)) : null);
const conDato = (lista: ReadonlyArray<readonly [string, string | null | false | undefined]>): Par[] => lista
  .filter((par): par is Par => Boolean(par[1]));

export function arriendoDelReporte(respuesta: Arriendo | null): ArriendoReporte | null {
  const r = respuesta?.rental_market;
  if (!r?.available || r.median_monthly_rent == null) return null;
  return {
    mensual: r.median_monthly_rent, bajo: r.p25_monthly_rent, alto: r.p75_monthly_rent,
    porM2: r.median_rent_per_m2, n: r.n, donde: nombreDelAmbito(r),
  };
}

/** Hoy en Colombia. El servidor va en hora universal: de siete de la noche en adelante ya sería mañana. */
function diaEnColombia(ahora: Date): Date {
  const [anio, mes, dia] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(ahora).split('-').map(Number);
  return new Date(anio!, mes! - 1, dia!);
}

function remateDelReporte(fila: Fila, generadoEn: Date): RemateReporte {
  const { cuando, posturaPct, laBase, hayDato } = RadarFicha.deRemate;
  const hoy = diaEnColombia(generadoEn);
  const pct = posturaPct(fila);
  const { nivel, senales } = RadarFicha.analisisDeRemate(fila, hoy);
  const dato = (valor: unknown) => (hayDato(valor) ? texto(valor) : null);
  return {
    avaluo: numero(fila.appraisal_value),
    posturaPct: pct,
    base: pct ? laBase(pct) : null,
    audiencia: cuando(fila, hoy).frase,
    cuotaParte: numero(fila.cuota_parte),
    analisis: { nivel, senales: senales.map(([, dice]) => dice) },
    datos: conDato([
      ['Postura mínima', Number(fila.minimum_bid) > 0 && enPesos(Number(fila.minimum_bid))],
      ['Avalúo del juzgado', Number(fila.appraisal_value) > 0 && enPesos(Number(fila.appraisal_value))],
      ['Juzgado', dato(fila.court)], ['Radicado del proceso', dato(fila.case_number)], ['Demandante', dato(fila.plaintiff)],
      ['Matrícula inmobiliaria', dato(fila.matricula_inmobiliaria)],
      ['Depósito para participar', Number(fila.deposit_pct) > 0 && `${enCifras(Number(fila.deposit_pct), 1)}%`],
    ]),
  };
}

/**
 * Traduce una fila de la base a los datos del reporte.
 *
 * RECIBE LA FILA YA REDACTADA por `server/acceso.ts`, no la cruda. Es una
 * decisión estructural, no una comodidad: si el reporte leyera la fila original,
 * bastaría un descuido futuro (una rama nueva que entregue reportes parciales)
 * para que dirección, enlace y contacto salieran por esta puerta después de que
 * el muro los quitó de la otra. Sobre una fila redactada esos campos ya vienen en
 * `null` y el reporte no tiene de dónde sacarlos.
 */
export function datosDeInmueble({ kind, fila, mercado, arriendo, foto = null, generadoEn = new Date() }: {
  kind: DatosReporte['kind'];
  fila: Fila;
  /** Lo que contesta `marketOnly`. `null`: la consulta falló, que no es lo mismo que no haber parecidos. */
  mercado: Mercado | null;
  arriendo: Arriendo | null;
  foto?: string | null;
  generadoEn?: Date;
}): DatosReporte {
  const esRemate = kind === 'remate';
  const f: Fila = fila.features ?? {};
  const modulos = RadarTarjetas.modulosDe(esRemate ? fila.property_type : fila.type);
  const precio = numero(esRemate ? fila.minimum_bid : fila.price);
  const estrato = cuantos(f.stratum);
  return {
    kind,
    id: String(fila.id ?? ''),
    ciudad: nombreDeCiudad(texto(fila.city)),
    titulo: RadarTarjetas.titulo(fila),
    detalle: [RadarTarjetas.medidas(fila, modulos), estrato && `estrato ${estrato}`].filter(Boolean).join(', '),
    fuente: ENTIDAD[fila.source] ?? nombreDeFuente(texto(fila.source)),
    precio,
    comparacion: esRemate ? null : RadarFicha.comparacion(fila, mercado, {
      modulos, alFallar: ' Descarga el reporte otra vez en unos minutos: el mismo inmueble no gasta otro.',
    }),
    hechos: conDato([
      ['Área', enMetros(fila.area_m2 ?? f.area_m2 ?? f.area)],
      ['Habitaciones', modulos.habitaciones && cuantos(f.bedrooms)],
      ['Baños', modulos.banos && cuantos(f.bathrooms)],
      ['Garajes', modulos.parqueaderos && cuantos(f.garages)],
      ['Estrato', estrato],
    ]),
    caracteristicas: conDato([
      ['Precio del aviso', !esRemate && precio !== null && enPesos(precio)],
      ['Área privada', modulos.construccion && enMetros(f.m2_private)],
      ['Piso', modulos.construccion && texto(f.floor)],
      ['Antigüedad', modulos.construccion && texto(f.antiguedad)],
      ['Administración', Number(f.administracion) > 0 && `${enPesos(Number(f.administracion))} al mes`],
    ]),
    arriendo: modulos.arriendo && !esRemate ? arriendoDelReporte(arriendo) : null,
    remate: esRemate ? remateDelReporte(fila, generadoEn) : null,
    direccion: texto(fila.address),
    enlace: urlSegura(fila.source_url),
    contacto: texto(f.contacto) ?? texto(f.phone) ?? texto(f.email) ?? texto(fila.court_email),
    foto,
    generadoEn,
  };
}
