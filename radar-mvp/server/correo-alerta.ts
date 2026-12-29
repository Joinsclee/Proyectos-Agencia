/**
 * El correo de una alerta: los inmuebles nuevos que encajan, dichos como en sus tarjetas.
 *
 * Quien lo abre viene a ver inmuebles, así que empieza por ellos: ni portada ni eslogan. Cada botón abre
 * la ficha de ese inmueble.
 */
import './public/nombres.js';
import './public/regla.js';
import { createLogger } from '../lib/logger.js';
import { fotoDeLaHoja } from './acceso.js';
import { tiposDeAlerta, type RadarAlert } from './commercial.js';
import { alPie, boton, COLOR, correo, enLaWeb, enlace, franja, parrafo, raya } from './correo.js';
import { CUPO_MENSUAL_FREE } from './cupo.js';
import { fotoRecortada } from './fotos-de-banco.js';
import { nombreDeCiudad, nombreDeFuente, nombreDeLugar, nombreDeTipo } from './nombres.js';
import { escaparHtml, urlSegura } from './papel.js';

export interface AlertMatch {
  id: string;
  source: string;
  type: string | null;
  city: string | null;
  zone?: string | null;
  address?: string | null;
  price: number | null;
  discount_pct: number | null;
  crece_tier?: string | null;
  area_m2?: number | null;
  image_url?: string | null;
  source_url?: string | null;
}

/** Va en la clave que evita repetir un envío: cambia cuando cambia el correo. */
export const ALERT_EMAIL_TEMPLATE_VERSION = 'v3-sistema';
/** Gmail corta a partir de unos 102 KB y esconde el resto. Seis inmuebles con foto caben de sobra. */
export const CABEN_EN_EL_CORREO = 6;

const { RadarRegla } = globalThis as unknown as {
  RadarRegla: {
    millones(n: number | null): string;
    diferencia(pct: number | null): { texto: string; clase: 'menos' | 'mas' | 'igual' } | null;
    valoracion(p: AlertMatch): { nombre: string; estrellas: number };
  };
};
const log = createLogger('correo-alerta');

const ciudadDe = (ciudad: string | null | undefined): string => nombreDeCiudad(ciudad) || 'Colombia';
/** Fuera de la web, sin la ficha al lado, «Local» a secas no dice de qué. */
export const tipoSuelto = (tipo: string | null): string => (tipo?.trim().toLowerCase() === 'commercial' ? 'Local comercial' : nombreDeTipo(tipo));
const fuenteDe = (fuente: string): string => (fuente.toLowerCase() === 'aval' ? 'Grupo Aval' : nombreDeFuente(fuente));

/** La búsqueda de la alerta, en la web. */
function busquedaDe(alerta: RadarAlert): string {
  const direccion = new URL(enLaWeb('/'));
  // Una alerta mira portales y bancos: sin decirlo, el enlace abriría solo los portales.
  direccion.searchParams.set('tab', 'todas');
  direccion.searchParams.set('city', alerta.city);
  // El buscador filtra por un tipo. Con varios va sin él: mejor enseñar de más que dejar fuera lo que pidió.
  const tipos = tiposDeAlerta(alerta);
  if (tipos.length === 1) direccion.searchParams.set('type', tipos[0]!);
  if (alerta.budget) direccion.searchParams.set('priceMax', alerta.budget);
  return direccion.toString();
}

const fichaDe = (p: AlertMatch): string => (
  enLaWeb(`/?kind=${p.source === 'fincaraiz' ? 'portal' : 'banco'}&id=${encodeURIComponent(p.id)}`));

/** Lo que hay en nuestro almacén no son fotos: hojas con la dirección y el teléfono, y dibujos. */
const ES_DEL_ALMACEN = /\/(?:inmuebles-pdf|placeholders)\//;
function fotoDe(p: AlertMatch): string | null {
  const recorte = fotoDeLaHoja(p);
  if (recorte) return enLaWeb(recorte);
  return ES_DEL_ALMACEN.test(p.image_url ?? '') ? null : urlSegura(p.image_url);
}

/** Quita las hojas de las que no sale ninguna foto. En un correo no hay quien esconda el hueco. */
export function sinHojasVacias(hallazgos: AlertMatch[], recortar = fotoRecortada): Promise<AlertMatch[]> {
  return Promise.all(hallazgos.map(async (p, i) => {
    if (i >= CABEN_EN_EL_CORREO || !fotoDeLaHoja(p)) return p;
    const foto = await recortar(p.id).catch((causa: unknown) => {
      log.warn(`el inmueble ${p.id} va sin foto: ${String(causa)}`);
      return null;
    });
    return foto ? p : { ...p, image_url: null };
  }));
}

/** Lo que se dice de un inmueble. Lo usan las dos versiones del correo. */
function loQueSeDice(p: AlertMatch, alerta: RadarAlert) {
  const ciudad = ciudadDe(p.city || alerta.city);
  const { nombre, estrellas } = RadarRegla.valoracion(p);
  return {
    // Sin categoría no hay nada que anunciar: «Sin comparables» en un correo de oportunidades confunde.
    valoracion: p.crece_tier ? `${'★'.repeat(estrellas)} ${nombre}`.trim() : '',
    titulo: `${tipoSuelto(p.type)} en ${ciudad}`,
    // Va el barrio y no la dirección: la dirección se ve en la ficha, con cuenta.
    detalle: [nombreDeLugar(p.zone), p.area_m2 ? `${Math.round(p.area_m2)} m²` : '', fuenteDe(p.source)].filter(Boolean).join(', '),
    precio: RadarRegla.millones(p.price),
    diferencia: RadarRegla.diferencia(p.discount_pct)?.texto ?? '',
  };
}

function inmueble(p: AlertMatch, alerta: RadarAlert): string {
  const { valoracion, titulo, detalle, precio, diferencia } = loQueSeDice(p, alerta);
  const [ficha, foto] = [fichaDe(p), fotoDe(p)];
  const imagen = foto ? `<a href="${escaparHtml(ficha)}" style="text-decoration:none"><img src="${escaparHtml(foto)}" width="536" alt="${escaparHtml(titulo)}" style="display:block;width:100%;max-width:536px;height:auto;margin:0 0 16px;border:0;border-radius:8px"></a>` : '';
  const menos = diferencia ? ` <span style="color:${COLOR.verde};font-size:17px">&nbsp;${escaparHtml(diferencia)}</span>` : '';
  return franja(`${raya}${imagen}
    ${valoracion ? parrafo(escaparHtml(valoracion).replace(/^★+/, (e) => `<span style="color:${COLOR.estrella}">${e}</span>`), { px: 15, fuerte: true }) : ''}
    ${parrafo(escaparHtml(titulo), { px: 20, arriba: 4, fuerte: true })}
    ${parrafo(escaparHtml(detalle), { px: 15, color: COLOR.gris, arriba: 4 })}
    ${parrafo(escaparHtml(precio) + menos, { px: 26, arriba: 12, fuerte: true })}
    ${boton(ficha, 'Ver este inmueble')}`, 28);
}

const cuantas = (n: number): string => `${n} oportunidad${n === 1 ? '' : 'es'} nueva${n === 1 ? '' : 's'}`;
const queBusca = (a: RadarAlert): string => `${ciudadDe(a.city)}, ${a.budget ? `hasta $${Number(a.budget).toLocaleString('es-CO')} millones` : 'sin límite de precio'}`;

const COMO_SE_COMPARA = 'Los porcentajes comparan el precio por m² que pide cada aviso con el de inmuebles parecidos de su sector. '
  + 'Son precios de oferta, no de venta. Antes de decidir, verifica los documentos, el estado jurídico y los costos.';
const USA_UNA = `Abrir una ficha usa una de tus ${CUPO_MENSUAL_FREE} del mes si tu cuenta es gratis.`;

export const asuntoDeAlerta = (alerta: RadarAlert, hallazgos: AlertMatch[]): string => (
  `Radar CRECE: ${cuantas(hallazgos.length)} en ${ciudadDe(alerta.city)}`);

export function buildAlertDigestHtml(alerta: RadarAlert, hallazgos: AlertMatch[]): string {
  const [ciudad, total] = [ciudadDe(alerta.city), hallazgos.length];
  const mejor = RadarRegla.diferencia(hallazgos[0]?.discount_pct ?? null);
  const hayMas = total > CABEN_EN_EL_CORREO;
  return correo({
    titulo: `${cuantas(total)} en ${ciudad}`,
    avance: `${mejor?.clase === 'menos' ? `La primera pide ${mejor.texto} por m² que el precio medio de su sector. ` : ''}Tu alerta: ${queBusca(alerta)}.`,
    cuerpo: franja(parrafo(`De tu alerta: <strong>${escaparHtml(queBusca(alerta))}</strong>.`, { arriba: 10 })
        + parrafo(USA_UNA, { px: 15, color: COLOR.gris, arriba: 8 }), 28)
      + hallazgos.slice(0, CABEN_EN_EL_CORREO).map((p) => inmueble(p, alerta)).join('')
      + franja(boton(busquedaDe(alerta), hayMas ? `Ver las ${total} en Radar` : `Buscar más en ${ciudad}`, true), 40),
    pie: alPie(COMO_SE_COMPARA)
      + alPie(`Recibes este correo porque creaste una alerta en Radar. ${enlace(enLaWeb('/cuenta'), 'Cambiarla o dejar de recibirla', COLOR.blanco)}`, 12),
  });
}

/** Lo mismo, para quien lee el correo sin HTML. */
export function buildAlertDigestText(alerta: RadarAlert, hallazgos: AlertMatch[]): string {
  const lista = hallazgos.slice(0, CABEN_EN_EL_CORREO).map((p, i) => {
    const { valoracion, titulo, detalle, precio, diferencia } = loQueSeDice(p, alerta);
    return [`${i + 1}. ${titulo}`, detalle, [precio, diferencia, valoracion.replace(/^★+ /, '')].filter(Boolean).join(', '), fichaDe(p)].join('\n   ');
  });
  return [
    `Radar CRECE: ${cuantas(hallazgos.length)} en ${ciudadDe(alerta.city)}`,
    `De tu alerta: ${queBusca(alerta)}. ${USA_UNA}`,
    ...lista,
    `Buscar en Radar:\n${busquedaDe(alerta)}`,
    COMO_SE_COMPARA,
    `Cambiar esta alerta o dejar de recibirla:\n${enLaWeb('/cuenta')}`,
  ].join('\n\n');
}
