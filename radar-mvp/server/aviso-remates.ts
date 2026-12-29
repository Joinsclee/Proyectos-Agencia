/**
 * El aviso de remates: un correo con los que entraron desde el anterior, de todo el país.
 *
 * Es uno por cuenta, con cualquier plan, y no gasta alertas. Va en su propia clave y no con las alertas:
 * un planificador más viejo descarta las alertas que no entiende, y se perdería al anotar las otras.
 *
 * Lo manda `radar-cron` con las alertas. La web solo lo ofrece con `RADAR_AVISO_REMATES=1`, que se pone
 * cuando ese servicio ya está publicado: antes prometería un correo que no llega.
 */
import './public/nombres.js';
import './public/regla.js';
import './public/tarjetas.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { env } from '../lib/env.js';
import { createLogger } from '../lib/logger.js';
import { supabase } from '../lib/supabase.js';
import { alPie, boton, COLOR, correo, correoListo, enlace, enLaWeb, franja, mandarCorreo, parrafo, raya } from './correo.js';
import { tipoSuelto } from './correo-alerta.js';
import { todasLasCuentas } from './cuentas.js';
import { enFilaInsistiendo } from './fila-por-cuenta.js';
import { diaBogota } from './metricas.js';
import { nombreDeCiudad, nombreDeLugar } from './nombres.js';
import { diaLegible, escaparHtml } from './papel.js';

const AvisoSchema = z.object({
  active: z.boolean(),
  /** Lo que haya entrado hasta aquí no se avisa: o ya se avisó, o estaba cuando lo pidió. */
  hasta: z.string().datetime(),
  enviado: z.string().datetime().optional(),
});
type Aviso = z.infer<typeof AvisoSchema>;
type Metadatos = Record<string, unknown>;

export const CambioDeAvisoSchema = z.object({ active: z.boolean() }).strict();

const leerAviso = (metadatos: Metadatos | null | undefined): Aviso | null => (
  AvisoSchema.safeParse(metadatos?.radar_aviso_remates).data ?? null);
export const quiereRemates = (metadatos: Metadatos | null | undefined): boolean => leerAviso(metadatos)?.active === true;

/** Encenderlo otra vez empieza de cero: lo que entró mientras estuvo apagado no se manda de golpe. */
export function conAvisoDeRemates(metadatos: Metadatos, active: boolean, ahora = new Date()): Metadatos {
  if (quiereRemates(metadatos) === active) return metadatos;
  return { ...metadatos, radar_aviso_remates: { ...leerAviso(metadatos), active, hasta: ahora.toISOString() } };
}

export interface RemateNuevo {
  id: string; city: string | null; department: string | null; property_type: string | null;
  minimum_bid: number | null; appraisal_value: number | null; auction_date: string; auction_time: string | null;
  auction_mode: string | null; cuota_parte: number | null; first_seen_at: string;
}
const COLUMNAS = 'id,city,department,property_type,minimum_bid,appraisal_value,auction_date,auction_time,auction_mode,cuota_parte,first_seen_at';

const log = createLogger('aviso-remates');
const CABEN = 6;
/** Más de los que ha habido nunca a la vez. Si algún día se pasa, se avisan los que entraron más tarde. */
const TOPE = 1_000;
/** El trabajo corre cada siete días. Uno que se repite por un fallo de otra cuenta no escribe dos veces a esta. */
const ENTRE_CORREOS_MS = 6 * 24 * 60 * 60 * 1_000;

const { RadarRegla, RadarTarjetas } = globalThis as unknown as {
  RadarRegla: { millones(n: number | null): string };
  RadarTarjetas: { diasHasta(fecha: string, hoy: Date): number | null };
};

const faltan = (dias: number | null): string => {
  if (!dias || dias < 0) return 'La audiencia es hoy';
  return dias === 1 ? 'La audiencia es mañana' : `Faltan ${dias} días`;
};

function loQueSeDice(p: RemateNuevo, hoy: string) {
  const parte = p.cuota_parte != null && Number(p.cuota_parte) !== 100 ? Number(p.cuota_parte) : null;
  const base = p.minimum_bid && p.appraisal_value ? Math.round((p.minimum_bid / p.appraisal_value) * 100) : null;
  return {
    faltan: faltan(RadarTarjetas.diasHasta(p.auction_date, new Date(`${hoy}T12:00:00`))),
    titulo: [`${tipoSuelto(p.property_type)} en ${nombreDeCiudad(p.city) || 'Colombia'}`, nombreDeLugar(p.department)].filter(Boolean).join(', '),
    audiencia: `Audiencia el ${diaLegible(`${p.auction_date.slice(0, 10)}T12:00:00-05:00`)}${p.auction_time ? ` a las ${p.auction_time}` : ''}${p.auction_mode ? `, ${p.auction_mode.toLowerCase()}` : ''}`,
    postura: p.minimum_bid ? RadarRegla.millones(p.minimum_bid) : 'Postura por confirmar',
    base: p.minimum_bid ? `postura mínima${base ? `, ${base}% del avalúo` : ''}` : '',
    parte: parte ? `Se remata solo el ${parte}% del bien.` : '',
    ficha: enLaWeb(`/?kind=remate&id=${encodeURIComponent(p.id)}`),
  };
}

function remate(p: RemateNuevo, hoy: string): string {
  const { faltan: plazo, titulo, audiencia, postura, base, parte, ficha } = loQueSeDice(p, hoy);
  return franja(`${raya}
    ${parrafo(escaparHtml(plazo), { px: 15, fuerte: true, color: COLOR.morado })}
    ${parrafo(escaparHtml(titulo), { px: 20, arriba: 4, fuerte: true })}
    ${parrafo(escaparHtml(audiencia), { px: 15, color: COLOR.gris, arriba: 4 })}
    ${parrafo(`${escaparHtml(postura)}${base ? ` <span style="font-size:17px;font-weight:normal">&nbsp;${base}</span>` : ''}`, { px: 26, arriba: 12, fuerte: true })}
    ${parte ? parrafo(parte, { px: 15, arriba: 6, fuerte: true }) : ''}
    ${boton(ficha, 'Ver este remate')}`, 28);
}

const cuantos = (n: number): string => (n === 1 ? '1 remate nuevo' : `${n} remates nuevos`);
const ANTES = 'La postura mínima es desde donde se puede ofrecer, no el precio final. Antes de participar, revisa el expediente y consulta a un abogado.';

/** El correo, en sus dos versiones. Los remates llegan ya en orden: primero la audiencia más próxima. */
export function correoDeRemates(remates: RemateNuevo[], hoy: string): { asunto: string; html: string; texto: string } {
  const visibles = remates.slice(0, CABEN);
  const todos = enLaWeb('/?tab=remates');
  const verTodos = remates.length > CABEN ? `Ver los ${remates.length} en Radar` : 'Ver todos los remates';
  const asunto = `Radar CRECE: ${cuantos(remates.length)}`;
  return {
    asunto,
    html: correo({
      titulo: cuantos(remates.length),
      avance: `${loQueSeDice(visibles[0]!, hoy).titulo}. ${loQueSeDice(visibles[0]!, hoy).faltan}.`,
      cuerpo: franja(parrafo('Entraron desde el último aviso. Primero, la audiencia más próxima.', { arriba: 10 }), 28)
        + visibles.map((p) => remate(p, hoy)).join('')
        + franja(boton(todos, verTodos, true), 40),
      pie: alPie(ANTES)
        + alPie(`Recibes este correo porque pediste que te avisáramos de los remates. ${enlace(enLaWeb('/cuenta#correos'), 'Dejar de recibirlo', COLOR.blanco)}`, 12),
    }),
    texto: [
      asunto,
      ...visibles.map((p) => {
        const d = loQueSeDice(p, hoy);
        return [d.titulo, `${d.faltan}. ${d.audiencia}`, [d.postura, d.base].filter(Boolean).join(', '), d.parte, d.ficha].filter(Boolean).join('\n   ');
      }),
      `${verTodos}:\n${todos}`,
      ANTES,
      `Dejar de recibir este aviso:\n${enLaWeb('/cuenta#correos')}`,
    ].join('\n\n'),
  };
}

/** Los que tienen la audiencia por delante, primero la más próxima. */
async function vigentes(hoy: string): Promise<RemateNuevo[]> {
  const { data, error } = await supabase.from('remates').select(COLUMNAS)
    .eq('is_active', true).gte('auction_date', hoy)
    .order('first_seen_at', { ascending: false }).limit(TOPE);
  if (error) throw new Error(`No se pudieron leer los remates: ${error.message}`);
  return ((data ?? []) as unknown as RemateNuevo[]).sort((a, b) => a.auction_date.localeCompare(b.auction_date));
}

/** Se vuelve a leer la cuenta: quien lo apagó mientras salían los correos lo tiene que encontrar apagado. */
async function anotar(userId: string, cambio: Partial<Aviso>): Promise<void> {
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error) throw error;
  const actual = leerAviso(data.user.user_metadata);
  if (!actual?.active) return;
  const { error: alEscribir } = await supabase.auth.admin.updateUserById(userId, {
    user_metadata: { radar_aviso_remates: { ...actual, ...cambio } },
  });
  if (alEscribir) throw alEscribir;
}

export interface ResultadoDeRemates { ok: boolean; configured: boolean; sent: number; noMatches: number; errors: string[] }

export async function enviarAvisosDeRemates(ahora = new Date()): Promise<ResultadoDeRemates> {
  const nada = { sent: 0, noMatches: 0, errors: [] };
  if (!correoListo()) return { ok: false, configured: false, ...nada };
  const hoy = diaBogota(ahora);
  const abiertos = await vigentes(hoy);
  let [sent, noMatches] = [0, 0];
  const errors: string[] = [];
  for await (const { id, email, user_metadata: metadatos } of todasLasCuentas()) {
    const aviso = leerAviso(metadatos);
    if (!aviso?.active || !email) continue;
    if (aviso.enviado && ahora.getTime() - Date.parse(aviso.enviado) < ENTRE_CORREOS_MS) continue;
    const nuevos = abiertos.filter((p) => Date.parse(p.first_seen_at) > Date.parse(aviso.hasta));
    if (!nuevos.length) { noMatches += 1; continue; }
    try {
      const { asunto, html, texto } = correoDeRemates(nuevos, hoy);
      const huella = createHash('sha256').update(`${id}:${nuevos.map((p) => p.id).sort().join(',')}`).digest('hex').slice(0, 40);
      await mandarCorreo({ para: email, asunto, html, texto, clave: `radar-remates/${huella}` });
      sent += 1;
      // Hasta el último que se leyó, y no hasta ahora: uno que entre mientras tanto queda para el siguiente.
      const hasta = nuevos.map((p) => p.first_seen_at).sort((a, b) => Date.parse(b) - Date.parse(a))[0]!;
      await enFilaInsistiendo(id, () => anotar(id, { hasta: new Date(hasta).toISOString(), enviado: ahora.toISOString() }));
    } catch (causa) {
      errors.push(`${id.slice(0, 8)} ${causa instanceof Error ? causa.message : String(causa)}`);
    }
  }
  if (errors.length) log.warn(`${errors.length} avisos de remates con fallo`);
  return { ok: errors.length === 0, configured: true, sent, noMatches, errors };
}

/** ¿Puede ofrecerlo la web? El planificador que lo manda tiene que estar publicado, y eso lo dice quien lo publica. */
export const avisoDeRematesListo = (): boolean => env.RADAR_AVISO_REMATES === '1' && correoListo();
