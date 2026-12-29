/**
 * Planificador de las corridas automáticas del Radar.
 *
 * Cadencias (decisión del cliente, 2026-07-20):
 *   · fincaraiz → cada  7 días   · remates → cada  7 días
 *   · bancos    → cada  7 días   · motor   → cada  1 día
 *   · alertas   → cada  7 días (se habilita después del canary de correo)
 *
 * Los bancos se verifican semanalmente para cumplir la cadencia acordada con el
 * cliente y mantener alineadas todas las fuentes del Radar.
 *
 * DISEÑO: el calendario está en la base (`radar_cron_jobs`), no en la memoria del
 * proceso. Este planificador solo despierta cada cierto rato y pregunta "¿algún
 * trabajo lleva más de N días sin correr?". Consecuencias buenas:
 *   · Un reinicio no pierde el calendario ni dispara todo de golpe.
 *   · Si el contenedor estuvo caído tres días, al volver recupera lo pendiente.
 *   · Dos réplicas no duplican trabajo: el primero que llega toma el cerrojo.
 *   · Cambiar una cadencia es un UPDATE, sin desplegar.
 *
 * Cada trabajo corre en un proceso propio y con plazo (`proceso-aparte.ts`): si uno
 * se cuelga o agota la memoria, cae él y los demás siguen.
 *
 * Uso:
 *   npx tsx cron/scheduler.ts            # queda escuchando
 *   npx tsx cron/scheduler.ts --once     # evalúa una vez y sale (para cron externo)
 *   npx tsx cron/scheduler.ts --forzar=remates   # corre uno ya, ignorando la cadencia
 */
import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODO_DEMO, supabase } from '../lib/supabase.js';
import { createLogger } from '../lib/logger.js';
import { isEntrypoint } from '../lib/is-main.js';
import { inicioDeLaUltimaCorrida, type Job } from '../lib/calendario.js';
import { porQueNoHayCorreo, queFalta } from '../lib/que-falta.js';
import { atenderEncargo, correrEnProcesoAparte, matarEncargos } from './proceso-aparte.js';

const log = createLogger('cron');

const HORA_MS = 60 * 60_000;
const DIA_MS = 24 * HORA_MS;
/** Cada cuánto se revisa si hay algo pendiente. */
const INTERVALO_REVISION_MS = 15 * 60_000;
/** Lo mira la comprobación de salud del contenedor (`Dockerfile.cron`). */
const LATIDO = join(tmpdir(), 'radar-cron.latido');
const INTERVALO_LATIDO_MS = 60_000;

interface Tarea {
  correr: () => Promise<unknown>;
  /** Pasadas estas horas se corta. Con holgura sobre lo más que ha tardado. */
  plazoHoras: number;
  /** Días que se espera para repetir una corrida que no trajo nada. */
  reintentoDias: number;
}

/**
 * Qué ejecuta cada trabajo, en el orden en que van dentro de una pasada: el motor
 * valora lo que traen las cargas, y los avisos salen de lo que valora el motor.
 *
 * Import dinámico: no cargar Playwright si no toca.
 */
const TAREAS: Record<string, Tarea> = {
  fincaraiz: {
    plazoHoras: 5,
    reintentoDias: 1,
    correr: async () => {
      const scraper = await import('../scrapers/CO/fincaraiz/index.js');
      const venta = await scraper.run({});
      const arriendo = await scraper.runRentals({});
      return { venta, arriendo };
    },
  },
  bancos: {
    plazoHoras: 2,
    // Cada pasada gasta crédito de Firecrawl: a diario se acabaría el del mes.
    reintentoDias: 3,
    correr: async () => (await import('./orchestrator.js')).runAll(),
  },
  remates: {
    plazoHoras: 2,
    reintentoDias: 1,
    correr: async () => (await import('../scrapers/CO/rematandobienes/index.js')).run({}),
  },
  motor: {
    plazoHoras: 3,
    reintentoDias: 1,
    correr: async () => {
      // Tras cualquier scrape hay que reclasificar, y los remates necesitan además
      // sus campos jurídicos al día.
      await (await import('../scripts/clasificar-remates.js')).clasificarRemates(false);
      return (await import('../engine/run.js')).run();
    },
  },
  alertas: {
    plazoHoras: 1,
    reintentoDias: 1,
    correr: async () => {
      const { correoListo } = await import('../server/correo.js');
      if (!correoListo()) throw new Error(`No se mandó ningún aviso. ${porQueNoHayCorreo()}`);
      const remates = await (await import('../server/aviso-remates.js')).enviarAvisosDeRemates()
        .catch((causa: unknown) => ({ ok: false, error: String(causa) }));
      const alertas = await (await import('../server/notifications.js')).runAlertDispatch();
      // Un solo resultado: si falla cualquiera de los dos se repite mañana, y a quien ya le llegó no le llega otra vez.
      return { ...alertas, ok: alertas.ok && remates.ok, remates };
    },
  },
};

/** Hace un trabajo aquí mismo, sin calendario ni cerrojo. */
export const hacerTarea = (nombre: string): Promise<unknown> => TAREAS[nombre].correr();

const PLAZOS_HORAS = Object.values(TAREAS).map((t) => t.plazoHoras);
/**
 * Un trabajo que lleva más de esto "corriendo" se da por muerto y se libera. Más que
 * cualquier plazo: mientras uno puede seguir vivo, nadie más lo toma.
 */
const CERROJO_MAX_MS = (Math.max(...PLAZOS_HORAS) + 1) * HORA_MS;
/** Más de lo que puede durar una pasada en la que cada trabajo agote su plazo. */
const REVISION_MAX_MS = (PLAZOS_HORAS.reduce((a, b) => a + b, 0) + 1) * HORA_MS;

/** ¿Está encendido, libre y sin un fallo demasiado reciente? */
function disponible(job: Job, ahora: Date): boolean {
  if (!job.habilitado) return false;
  // Tomado por otro. Si el cerrojo ya venció, aquel proceso murió sin soltarlo.
  if (job.corriendo_desde && ahora.getTime() - Date.parse(job.corriendo_desde) < CERROJO_MAX_MS) return false;
  if (job.ultimo_estado !== 'error' || !job.actualizado_en) return true;
  const espera = (TAREAS[job.nombre]?.reintentoDias ?? 1) * DIA_MS;
  return ahora.getTime() - Date.parse(job.actualizado_en) >= espera;
}

/** ¿Han pasado ya los días de su cadencia? */
function haVencido(job: Job, ahora: Date): boolean {
  if (!job.ultima_corrida) return true; // nunca ha traído nada
  return ahora.getTime() - Date.parse(job.ultima_corrida) >= job.cadencia_dias * DIA_MS;
}

/** ¿Le toca a este trabajo, mirándolo solo a él? */
export function toca(job: Job, ahora = new Date()): boolean {
  return disponible(job, ahora) && haVencido(job, ahora);
}

/** Las fuentes cuyas fichas tiene que valorar el motor. */
const CARGAS = ['fincaraiz', 'bancos', 'remates'];

/** ¿Ha entrado algo que la última vuelta del motor pudo no ver? */
function quedaPorValorar(jobs: Job[]): boolean {
  const motor = jobs.find((j) => j.nombre === 'motor');
  const desde = motor && inicioDeLaUltimaCorrida(motor);
  if (!desde) return true;
  return jobs.some((j) => CARGAS.includes(j.nombre) && Date.parse(j.ultima_corrida ?? '') > desde.getTime());
}

/** ¿Le toca, visto el calendario entero? */
export function leToca(nombre: string, jobs: Job[], ahora = new Date()): boolean {
  const job = jobs.find((j) => j.nombre === nombre);
  if (!job) return false;
  if (nombre === 'motor') return disponible(job, ahora) && (haVencido(job, ahora) || quedaPorValorar(jobs));
  if (nombre === 'alertas') {
    // Avisar antes de que el motor valore lo recién llegado sería mandar el corte viejo.
    const motor = jobs.find((j) => j.nombre === 'motor');
    if (motor?.habilitado && (motor.ultimo_estado === 'error' || quedaPorValorar(jobs))) return false;
  }
  return toca(job, ahora);
}

type ResultadoCerrojo = {
  data: Array<{ nombre: string }> | null;
  error: { message: string } | null;
};

export type ActualizarCerrojo = (
  estado: 'libre' | 'vencido',
  nombre: string,
  tomadoEn: string,
  limite: string,
) => Promise<ResultadoCerrojo>;

/**
 * Decisión testeable del cerrojo. La escritura concreta se inyecta para poder
 * verificar todos los caminos sin tocar Supabase durante las pruebas.
 */
export async function tomarCerrojoCon(
  actualizar: ActualizarCerrojo,
  nombre: string,
  ahora = new Date(),
): Promise<string | null> {
  // Solo se toma si sigue libre (o vencido): dos réplicas no pueden ganar ambas.
  //
  // PostgREST rechaza en UPDATE el filtro OR que mezcla IS NULL y LT, aunque el
  // mismo filtro sí funciona en SELECT. Hacemos dos UPDATE condicionales: ambos
  // siguen siendo atómicos porque la condición se evalúa en la base.
  const limite = new Date(ahora.getTime() - CERROJO_MAX_MS).toISOString();
  const tomadoEn = ahora.toISOString();
  const libre = await actualizar('libre', nombre, tomadoEn, limite);
  if (libre.error) { log.error(`cerrojo ${nombre}: ${libre.error.message}`); return null; }
  if ((libre.data ?? []).length > 0) return tomadoEn;

  const vencido = await actualizar('vencido', nombre, tomadoEn, limite);
  if (vencido.error) { log.error(`cerrojo ${nombre}: ${vencido.error.message}`); return null; }
  return (vencido.data ?? []).length > 0 ? tomadoEn : null;
}

const actualizarCerrojo: ActualizarCerrojo = async (estado, nombre, tomadoEn, limite) => {
  const base = supabase
    .from('radar_cron_jobs')
    .update({ corriendo_desde: tomadoEn })
    .eq('nombre', nombre);

  return estado === 'libre'
    ? base.is('corriendo_desde', null).select('nombre')
    : base.lt('corriendo_desde', limite).select('nombre');
};

async function tomarCerrojo(nombre: string): Promise<string | null> {
  return tomarCerrojoCon(actualizarCerrojo, nombre);
}

export type LiberarCerrojo = (
  nombre: string,
  token: string,
  cambios: Record<string, unknown>,
) => Promise<ResultadoCerrojo>;

/**
 * Decisión testeable de la liberación. Antes esta escritura era ciega: si fallaba,
 * el cerrojo quedaba tomado hasta vencer (6 h) y el trabajo no volvía a correr sin
 * que nadie se enterara. Ahora cada camino deja rastro en el log.
 */
export async function soltarCerrojoCon(
  liberar: LiberarCerrojo,
  nombre: string,
  token: string,
  desenlace: Desenlace,
  detalle: string,
  seg: number,
  ahora = new Date(),
): Promise<boolean> {
  const marca = ahora.toISOString();
  const { data, error } = await liberar(nombre, token, {
    corriendo_desde: null,
    ultimo_estado: desenlace === 'ok' ? 'ok' : 'error',
    ultimo_detalle: detalle.slice(0, 500),
    actualizado_en: marca,
    // Si no cuenta como hecha, la última corrida buena sigue siendo la de antes. Antes esta
    // fecha avanzaba siempre: una carga perdida no se repetía hasta la semana siguiente.
    ...(desenlace !== 'fallo' && { ultima_corrida: marca, duracion_seg: seg }),
  });

  if (error) { log.error(`soltar cerrojo ${nombre}: ${error.message}`); return false; }
  if (!(data ?? []).length) {
    // Cero filas no es un fallo: el cerrojo venció y otra réplica recuperó el
    // trabajo. Se registra porque significa que esta corrida tardó más de 6 h.
    log.warn(`soltar cerrojo ${nombre}: el cerrojo ya no es propio; no se sobrescribe el estado de la corrida vigente`);
    return false;
  }
  return true;
}

const liberarCerrojo: LiberarCerrojo = async (nombre, token, cambios) =>
  supabase.from('radar_cron_jobs').update(cambios)
    .eq('nombre', nombre)
    // Si el cerrojo venció y otra réplica lo recuperó, la corrida anterior ya
    // no es propietaria y no puede borrar ni sobrescribir el estado de la nueva.
    .eq('corriendo_desde', token)
    .select('nombre');

/** `parcial`: entró algo, pero faltó alguna parte. `fallo`: no cuenta como hecha. */
export type Desenlace = 'ok' | 'parcial' | 'fallo';

interface Parte { nombre: string; datos: Record<string, unknown> }

/** Las partes de un resultado: cada banco, la venta y el arriendo, o el trabajo entero. */
function partesDe(resultado: unknown, nombre = 'todo'): Parte[] {
  if (Array.isArray(resultado)) return resultado.flatMap((r) => partesDe(r));
  if (!resultado || typeof resultado !== 'object') return [];
  const datos = resultado as Record<string, unknown>;
  if (['status', 'ok', 'records_inserted', 'evaluated'].some((campo) => campo in datos)) {
    return [{ nombre: String(datos.portal ?? nombre), datos }];
  }
  return Object.entries(datos).flatMap(([clave, valor]) => partesDe(valor, clave));
}

function cumplio({ datos }: Parte): boolean {
  if (typeof datos.status === 'string') return datos.status !== 'error';
  if (typeof datos.ok === 'boolean') return datos.ok;
  if (Number(datos.pending) > 0) return false; // el motor dejó fichas sin guardar
  return Number(datos.records_inserted ?? datos.evaluated) > 0;
}

/**
 * Qué confiesa el resultado de un trabajo, aunque no haya lanzado ningún error.
 *
 * Los bancos atrapan el fallo de cada portal y lo devuelven en su lista —que BBVA caiga
 * no puede impedir que Bancolombia se guarde—, y los remates terminaban «bien» con cero
 * avisos. Con mirar solo si la tarea lanzaba, BBVA y AVAL estuvieron doce días sin traer
 * nada y los remates seis semanas, con el tablero en verde.
 *
 * Una parte que se sabe a medias —la sesión de remates caducó por el camino, un banco no
 * enseñó una sección— cuenta como hecha, pero se dice: si no, la fuente parecería fresca.
 *
 * Los `errors` sueltos no cuentan: una carga sana de FincaRaíz trae cientos de avisos mal
 * formados entre 106.000 buenos, y un aviso siempre encendido es uno que nadie mira.
 */
export function valorar(resultado: unknown): { desenlace: Desenlace; caidas: string[] } {
  const partes = partesDe(resultado);
  const caidas = partes.filter((p) => !cumplio(p) || p.datos.incompleta === true).map((p) => p.nombre);
  // Que la limpieza vaya bien no salva una carga en la que no entró nada.
  const sanas = partes.filter((p) => cumplio(p) && p.nombre !== 'limpieza');
  if (!sanas.length) return { desenlace: 'fallo', caidas };
  return { desenlace: caidas.length ? 'parcial' : 'ok', caidas };
}

const ESTE_ARCHIVO = fileURLToPath(import.meta.url);

/** El cerrojo que este proceso tiene tomado, o está tomando: al pararlo suelta ese y ningún otro. */
let propio: { nombre: string; toma: Promise<string | null> } | null = null;
let parando = false;
let huboFallos = false;
/** Con el proceso parándose, nada sigue: ni se anota como fallo ni se toma otro cerrojo. */
const detenido = () => new Promise<never>(() => {});

async function parar(senal: string, codigo: number): Promise<void> {
  if (parando) return;
  parando = true;
  log.info(`${senal}: parando`);
  matarEncargos();
  const token = await propio?.toma;
  if (propio && token) {
    const { error } = await liberarCerrojo(propio.nombre, token, { corriendo_desde: null });
    if (error) log.error(`soltar cerrojo ${propio.nombre}: ${error.message}`);
    else log.info(`${propio.nombre}: cerrojo suelto, se repetirá al volver`);
  }
  process.exit(codigo);
}

async function ejecutar(nombre: string): Promise<void> {
  if (parando) return detenido();
  const tarea = TAREAS[nombre];
  if (!tarea) { log.warn(`Sin tarea definida para "${nombre}"`); huboFallos = true; return; }
  propio = { nombre, toma: tomarCerrojo(nombre) };
  const token = await propio.toma;
  if (parando) return detenido();
  if (!token) { log.info(`${nombre}: ya lo está corriendo otro proceso`); return; }
  const t0 = Date.now();
  log.info(`▶ ${nombre}`);
  const { desenlace, caidas, detalle } = await correrEnProcesoAparte(
    ESTE_ARCHIVO, [`--tarea=${nombre}`], tarea.plazoHoras * HORA_MS,
  ).then(
    (r) => ({ ...valorar(r), detalle: JSON.stringify(r ?? {}) }),
    (e: Error) => ({ desenlace: 'fallo' as const, caidas: [], detalle: e.message }),
  );
  if (parando) return detenido();
  if (desenlace === 'fallo') huboFallos = true;
  const seg = Math.round((Date.now() - t0) / 1000);
  // Se suelta el cerrojo SIEMPRE: si un fallo lo dejara tomado, el trabajo no
  // volvería a correr hasta que venciera.
  await soltarCerrojoCon(liberarCerrojo, nombre, token, desenlace, detalle, seg);
  propio = null;
  if (desenlace === 'ok') log.info(`✅ ${nombre} en ${seg}s`);
  else if (desenlace === 'parcial') log.error(`⚠ ${nombre} en ${seg}s, pero falta algo de: ${caidas.join(', ')} · ${detalle.slice(0, 500)}`);
  else log.error(`✖ ${nombre} en ${seg}s, no cuenta como hecha: ${detalle.slice(0, 500)}`);
}

/** Si la última lectura falló, se deja de latir y el contenedor se ve enfermo. */
let calendarioLegible = true;
/** Un corte de un momento no es un calendario ilegible: la siguiente revisión es en un cuarto de hora. */
const PAUSAS_AL_LEER_MS = [2_000, 10_000];

async function leerCalendario(): Promise<Job[]> {
  const pedir = () => supabase.from('radar_cron_jobs').select('*').order('nombre');
  let { data, error } = await pedir();
  for (const pausa of PAUSAS_AL_LEER_MS) {
    if (!error) break;
    log.warn(`No se pudo leer el calendario (${error.message}); se intenta otra vez`);
    await new Promise((listo) => { setTimeout(listo, pausa); });
    ({ data, error } = await pedir());
  }
  calendarioLegible = !error && Boolean(data?.length);
  if (error) throw new Error(`No se pudo leer el calendario: ${error.message}`);
  if (!data?.length) throw new Error('El calendario está vacío (radar_cron_jobs): aplica scripts/instalar/configuracion.sql');
  return data as unknown as Job[];
}

function latir(): void {
  if (calendarioLegible) writeFileSync(LATIDO, '');
}

function proximas(jobs: Job[], ahora: Date): string {
  const lista = jobs.filter((j) => j.habilitado && j.ultima_corrida)
    .map((j) => `${j.nombre} en ${Math.max(0, Math.ceil(j.cadencia_dias - (ahora.getTime() - Date.parse(j.ultima_corrida!)) / DIA_MS))}d`);
  return lista.join(' · ') || '—';
}

/** Una pasada: corre lo que toque, en serie (no saturar Supabase ni Firecrawl). */
export async function darUnaPasada(
  leer: () => Promise<Job[]>,
  correr: (nombre: string) => Promise<void>,
  ahora = () => new Date(),
): Promise<void> {
  let jobs = await leer();
  let corridos = 0;
  for (const nombre of Object.keys(TAREAS)) {
    if (!leToca(nombre, jobs, ahora())) continue;
    await correr(nombre);
    corridos += 1;
    // Lo que toca después depende de cómo haya acabado este.
    jobs = await leer();
  }
  if (!corridos) log.info(`Nada pendiente. Próximas: ${proximas(jobs, ahora())}`);
}

/**
 * Serializa las revisiones: un tick que llega con otra revisión en curso se
 * engancha a ella en vez de abrir una segunda pasada.
 *
 * El cerrojo de `radar_cron_jobs` ya impide que dos pasadas corran el MISMO
 * trabajo, pero no que la segunda arranque OTRO: con FincaRaíz ocupando más de una
 * hora, el primer tick que viera el motor vencido lo lanzaría mientras la carga
 * todavía inserta.
 *
 * Los plazos de cada trabajo ya hacen que toda pasada termine. El techo es la última
 * red, por si lo que se cuelga es otra cosa: sin él, el planificador entero enmudecería.
 */
export function crearRevisionSerializada(
  ejecutar: () => Promise<void>,
  ahora = () => Date.now(),
): () => Promise<void> {
  let enCurso: Promise<void> | null = null;
  let desde = 0;
  return () => {
    if (enCurso && ahora() - desde < REVISION_MAX_MS) return enCurso;
    if (enCurso) {
      log.error(`Revisión colgada desde hace ${Math.round((ahora() - desde) / 60_000)} min; se abre una nueva pasada`);
    }
    desde = ahora();
    const pasada = ejecutar().finally(() => { if (enCurso === pasada) enCurso = null; });
    enCurso = pasada;
    return pasada;
  };
}

/** Deja el planificador en marcha: una pasada ya, y otra cada cuarto de hora. */
export function arrancar(
  revisar: () => Promise<void>,
  programar: (tic: () => void, cadaMs: number) => unknown = setInterval,
): void {
  const enSerie = crearRevisionSerializada(
    () => revisar().catch((e) => log.error('La revisión falló; se repite en la próxima', e)),
  );
  // El reloj va primero: se ponía al acabar la primera pasada y, si esta se colgaba,
  // no había ninguna más.
  programar(() => { void enSerie(); }, INTERVALO_REVISION_MS);
  void enSerie();
}

if (isEntrypoint(import.meta.url)) {
  const opcion = (nombre: string) => process.argv.find((a) => a.startsWith(`--${nombre}=`))?.split('=')[1];
  // `--tarea` es de uso interno: así llama `ejecutar` a su proceso aparte.
  const tarea = opcion('tarea');
  const forzar = opcion('forzar');
  const revisar = () => darUnaPasada(leerCalendario, ejecutar);

  if (MODO_DEMO) {
    log.error('RADAR_DEMO_DATOS=1 es solo para la web: aquí las cargas escribirían al vacío. No se arranca.');
    process.exit(1);
  } else if (tarea) {
    void atenderEncargo(() => hacerTarea(tarea));
  } else {
    for (const aviso of queFalta('cron')) log.warn(aviso);
    const deUnaVez = Boolean(forzar) || process.argv.includes('--once');
    // Cortar una corrida suelta no es haberla hecho; parar el planificador sí es normal.
    for (const senal of ['SIGTERM', 'SIGINT'] as const) process.on(senal, () => void parar(senal, deUnaVez ? 1 : 0));
    if (deUnaVez) {
      (forzar ? ejecutar(forzar) : revisar())
        .then(() => process.exit(huboFallos ? 1 : 0))
        .catch((e) => { log.error('Failed', e); process.exit(1); });
    } else {
      latir();
      setInterval(latir, INTERVALO_LATIDO_MS);
      arrancar(revisar);
      log.info(`Planificador activo · revisión cada ${INTERVALO_REVISION_MS / 60_000} min`);
    }
  }
}
