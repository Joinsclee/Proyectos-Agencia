/**
 * Resumen imprimible de la cuenta: lo que la persona ya ve en Tu cuenta, en una hoja para guardar.
 *
 * Sustituye al botón de «Descargar JSON», un formato para máquinas. Esa ruta sigue viva para llevarse los
 * datos a otro sitio; solo deja de ser lo primero que se ofrece.
 */
import type { RadarAlert, RadarDeliveryRecord, RadarPreferences, SubscriptionStatus } from './commercial.js';
import { nombreDeCiudad, nombreDeTipos } from './nombres.js';
import { diaLegible, escaparHtml, hojaDePapel, pares, seccion } from './papel.js';

/** Lo que se lee de la cuenta, con los nombres y los tipos que tiene en `account.ts`. */
export interface CuentaResumible {
  email: string;
  name?: string;
  plan: 'free' | 'pro';
  subscriptionStatus: SubscriptionStatus;
  preferences: RadarPreferences | null;
  alerts: RadarAlert[];
  deliveryHistory: RadarDeliveryRecord[];
}

// Las mismas palabras de Tu cuenta (`public/cuenta.js`).
const PLANES: Record<CuentaResumible['plan'], string> = { free: 'Explorador', pro: 'Radar Pro' };
const SUSCRIPCIONES: Record<SubscriptionStatus, string> = {
  none: 'Sin suscripción',
  interested: 'Solicitud recibida',
  trialing: 'En prueba',
  active: 'Activa',
  past_due: 'Pago pendiente',
  canceled: 'Cancelada',
};
const REVISIONES: Record<RadarDeliveryRecord['status'], string> = {
  sent: 'Enviado',
  no_matches: 'Sin coincidencias',
  failed: 'Reintento pendiente',
};

/** Nombre del archivo que descarga el navegador. */
export const nombreArchivoResumen = (id: string): string =>
  `radar-cuenta-${String(id).slice(0, 8)}.html`;

const nota = (texto: string): string => `<p class="papel-nota">${texto}</p>`;

function tabla(columnas: string[], filas: string[][]): string {
  const cabeza = columnas.map((c) => `<th scope="col">${c}</th>`).join('');
  const cuerpo = filas.map((fila) => `<tr>${fila.map((celda) => `<td>${escaparHtml(celda)}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${cabeza}</tr></thead><tbody>${cuerpo}</tbody></table>`;
}

const loQueBusca = (prefs: RadarPreferences | null): string => (prefs ? pares('papel-datos', [
  ['Ciudad', escaparHtml(nombreDeCiudad(prefs.city) || '—')],
  ['Presupuesto', prefs.budget ? `Hasta $${Number(prefs.budget).toLocaleString('es-CO')} millones` : 'Sin límite'],
  ['Tipo de inmueble', escaparHtml(nombreDeTipos(prefs.type))],
]) : '');

const alertas = (lista: RadarAlert[]): string => (lista.length
  ? tabla(['Ciudad', 'Creada', 'Estado'], lista.map((a) => [
    nombreDeCiudad(a.city) || '—', diaLegible(a.createdAt), a.active === false ? 'En pausa' : 'Activa',
  ]))
  : nota('Todavía no has creado ninguna alerta.'));

const revisiones = (lista: RadarDeliveryRecord[]): string => (lista.length
  ? tabla(['Fecha', 'Coincidencias', 'Estado'], lista.map((r) => [diaLegible(r.attemptedAt), String(r.matchCount), REVISIONES[r.status]]))
  : nota('Todavía no se ha revisado ninguna alerta.'));

const losGuardados = (cuantos: number): string => (cuantos
  ? `<p>${cuantos} inmueble${cuantos === 1 ? '' : 's'} guardado${cuantos === 1 ? '' : 's'} en tu cuenta.</p>`
  : nota('Todavía no has guardado ningún inmueble.'));

const PIE = `<p>Para guardarlo como PDF, usa Imprimir y elige «Guardar como PDF».</p>
  <p>Son los datos de tu cuenta en el momento de descargarlo. Radar se actualiza cada semana, así que los inmuebles pueden cambiar después.</p>`;

export function construirResumenCuenta(cuenta: CuentaResumible, guardados: number, generadoEn: string): string {
  const plan = pares('papel-datos', [
    ['Correo', escaparHtml(cuenta.email)],
    ['Nombre', cuenta.name && escaparHtml(cuenta.name)],
    ['Plan', PLANES[cuenta.plan]],
    ['Estado de la suscripción', SUSCRIPCIONES[cuenta.subscriptionStatus]],
  ]);
  return hojaDePapel({
    que: 'Resumen de la cuenta',
    titulo: 'Resumen de tu cuenta',
    generadoEn: new Date(generadoEn),
    pie: PIE,
    cuerpo: [
      '<h1>Resumen de tu cuenta</h1>',
      seccion('Tu plan', plan),
      seccion('Lo que buscas', loQueBusca(cuenta.preferences)),
      seccion('Alertas', alertas(cuenta.alerts)),
      seccion('Historial de revisiones', revisiones(cuenta.deliveryHistory)),
      seccion('Inmuebles guardados', losGuardados(guardados)),
    ].join('\n'),
  });
}
