/**
 * El marco de los correos de Radar: logotipo, colores del sistema, un botón y el pie.
 *
 * UN CORREO NO ES UNA PÁGINA WEB:
 *  · Se maqueta con tablas. Outlook usa el motor de Word y no entiende ni flex ni grid.
 *  · Los estilos van en línea: Gmail descarta buena parte de un `<style>`.
 *  · 600 px de ancho, y letra de respaldo: casi ningún programa carga las de la web.
 *  · El botón es una tabla con `bgcolor`. Outlook ignora el relleno de un enlace y lo dejaría en texto suelto.
 *  · Las imágenes suelen llegar bloqueadas, así que ninguna dice algo que no esté también en el texto.
 */
import { env, sinDireccionPublica } from '../lib/env.js';
import { fetchDeCorreo } from '../lib/fetch-con-limite.js';
import { escaparHtml } from './papel.js';

/** Los colores de `public/sistema.css`, a los que un correo no puede llegar por su nombre. */
export const COLOR = {
  noche: '#24102f', morado: '#613174', verde: '#15803d', estrella: '#a87400', tinta: '#23132b', gris: '#5f5468',
  lavanda: '#f7f4fa', linea: '#e5dbea', claro: '#d6c8de', blanco: '#ffffff',
} as const;
const LETRA = 'font-family:Arial,Helvetica,sans-serif';

/** Una dirección de esta web, completa: en un correo no hay rutas relativas. */
export const enLaWeb = (ruta: string): string => new URL(ruta, env.APP_BASE_URL).toString();

interface Texto { px?: number; color?: string; arriba?: number; fuerte?: boolean }
/** Un párrafo. `dentro` ya es HTML. */
export const parrafo = (dentro: string, { px = 16, color = COLOR.tinta, arriba = 0, fuerte = false }: Texto = {}): string => (
  `<p style="margin:${arriba}px 0 0;color:${color};${LETRA};font-size:${px}px;line-height:${px > 20 ? 1.2 : 1.5}${fuerte ? ';font-weight:bold' : ''}">${dentro}</p>`);

export const enlace = (href: string, texto: string, color: string = COLOR.morado): string => (
  `<a href="${escaparHtml(href)}" style="color:${color};text-decoration:underline">${escaparHtml(texto)}</a>`);

/** El principal va relleno. El de línea es para lo que viene después. */
export function boton(href: string, texto: string, deLinea = false): string {
  const [fondo, letra] = deLinea ? [COLOR.blanco, COLOR.morado] : [COLOR.morado, COLOR.blanco];
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0"><tr>
    <td align="center" bgcolor="${fondo}" style="border:1px solid ${COLOR.morado};border-radius:8px">
      <a href="${escaparHtml(href)}" style="display:block;padding:14px 24px;color:${letra};${LETRA};font-size:16px;font-weight:bold;line-height:1.2;text-decoration:none">${escaparHtml(texto)}</a>
    </td></tr></table>`;
}

/** Una franja del correo, de lado a lado. */
export const franja = (dentro: string, abajo = 32): string => `<tr><td class="lado" style="padding:0 32px ${abajo}px">${dentro}</td></tr>`;

/** Lo que separa un inmueble del siguiente. */
export const raya = `<div style="height:1px;margin:0 0 28px;background:${COLOR.linea};font-size:0;line-height:1px">&nbsp;</div>`;

/** El correo entero. `cuerpo` son franjas y `pie`, párrafos. */
export function correo({ titulo, avance, cuerpo, pie }: {
  titulo: string;
  /** Lo que la bandeja enseña detrás del asunto. Sin él sale la primera migaja del cuerpo. */
  avance: string;
  cuerpo: string; pie: string;
}): string {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<!-- Sin esto, Apple Mail y Gmail convierten los barrios y las fechas en enlaces a Maps y al calendario. -->
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<title>${escaparHtml(titulo)}</title>
<style>
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
@media only screen and (max-width:620px){.hoja{width:100%!important}.lado{padding-left:20px!important;padding-right:20px!important}}
</style></head>
<body style="margin:0;padding:0;background:${COLOR.lavanda}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escaparHtml(avance)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.lavanda}"><tr><td align="center" style="padding:24px 0">
<table class="hoja" role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.blanco}" style="width:600px;max-width:600px">
<tr><td class="lado" bgcolor="${COLOR.noche}" style="padding:16px 32px">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="padding-right:12px"><img src="${escaparHtml(enLaWeb('/radar/radar-crece-blanco.png'))}" width="42" height="40" alt="" style="display:block;border:0"></td>
    <td style="color:${COLOR.blanco};${LETRA};font-size:18px;font-weight:bold">Radar CRECE</td>
  </tr></table>
</td></tr>
<tr><td class="lado" style="padding:36px 32px 0">${parrafo(escaparHtml(titulo), { px: 28, fuerte: true }).replace(/^<p/, '<h1').replace(/p>$/, 'h1>')}</td></tr>
${cuerpo}
<tr><td class="lado" bgcolor="${COLOR.noche}" style="padding:24px 32px">${pie}</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

/** Un párrafo del pie, sobre la noche. */
export const alPie = (dentro: string, arriba = 0): string => parrafo(dentro, { px: 13, color: COLOR.claro, arriba });

/** Sin la llave o sin remitente no sale ninguno. Y sin saber la dirección de la web tampoco: sus botones llevarían a localhost. */
export const correoListo = (): boolean => Boolean(env.RESEND_API_KEY && env.ALERTS_FROM_EMAIL) && !sinDireccionPublica();

/** Así contesta Resend cuando en las últimas 24 horas ya mandó otro con esa clave y este dice algo distinto. */
const YA_SALIO = 'invalid_idempotent_request';

/**
 * Manda uno por Resend y devuelve su número. Con `clave`, repetirlo no lo entrega dos veces, aunque
 * el texto haya cambiado («Faltan 34 días» donde decía 35): entonces ya salió y no hay número que dar.
 */
export async function mandarCorreo({ para, asunto, html, texto, clave }: {
  para: string; asunto: string; html: string; texto: string; clave?: string;
}): Promise<string | undefined> {
  const response = await fetchDeCorreo('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      ...(clave ? { 'Idempotency-Key': clave } : {}),
    },
    body: JSON.stringify({ from: env.ALERTS_FROM_EMAIL, to: [para], subject: asunto, html, text: texto }),
  });
  if (clave && response.status === 409) {
    const { name } = await response.json().catch(() => ({})) as { name?: string };
    if (name === YA_SALIO) return undefined;
  }
  if (!response.ok) throw new Error(`Proveedor de correo respondió HTTP ${response.status}`);
  const { id } = await response.json().catch(() => ({})) as { id?: string };
  // Se repite con la misma clave, así que si el correo sí salió no llega dos veces.
  if (!id) throw new Error('El proveedor de correo no confirmó el envío');
  return id;
}
