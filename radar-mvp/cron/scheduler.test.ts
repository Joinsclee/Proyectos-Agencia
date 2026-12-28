/**
 * Tests del planificador. Lo que se prueba aquí es la decisión de "¿le toca?",
 * que es donde un error se traduce en que el radar deje de actualizarse en
 * silencio — o en que se scrapee de más y se queme la cuota de Firecrawl.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  arrancar,
  crearRevisionSerializada,
  darUnaPasada,
  leToca,
  soltarCerrojoCon,
  toca,
  tomarCerrojoCon,
  valorar,
  type ActualizarCerrojo,
  type LiberarCerrojo,
} from './scheduler.js';
import type { Job } from '../lib/calendario.js';

const AHORA = new Date('2026-07-20T12:00:00Z');
const haceDias = (n: number) => new Date(AHORA.getTime() - n * 86_400_000).toISOString();
const job = (o: Partial<Job> = {}): Job => ({
  nombre: 'x', cadencia_dias: 7, habilitado: true,
  ultima_corrida: null, duracion_seg: null, ultimo_estado: null,
  corriendo_desde: null, actualizado_en: null, ...o,
});

test('cron: si nunca ha corrido, toca', () => {
  assert.equal(toca(job({ ultima_corrida: null }), AHORA), true);
});

test('cron: respeta la cadencia de 7 días', () => {
  assert.equal(toca(job({ ultima_corrida: haceDias(6) }), AHORA), false);
  assert.equal(toca(job({ ultima_corrida: haceDias(7) }), AHORA), true);
  assert.equal(toca(job({ ultima_corrida: haceDias(9) }), AHORA), true);
});

test('cron: los bancos se verifican cada 7 días', () => {
  const bancos = job({ nombre: 'bancos', cadencia_dias: 7, ultima_corrida: haceDias(6) });
  assert.ok(!toca(bancos, AHORA), 'a los 6 días todavía no');
  assert.equal(toca(job({ nombre: 'bancos', cadencia_dias: 7, ultima_corrida: haceDias(7) }), AHORA), true);
});

test('cron: las alertas respetan la cadencia semanal y el interruptor operativo', () => {
  const alertaReciente = job({
    nombre: 'alertas',
    cadencia_dias: 7,
    ultima_corrida: haceDias(6),
  });
  assert.ok(!toca(alertaReciente, AHORA), 'a los 6 días todavía no');
  assert.ok(toca(job({
    nombre: 'alertas',
    cadencia_dias: 7,
    ultima_corrida: haceDias(7),
  }), AHORA));
  assert.ok(!toca(job({
    nombre: 'alertas',
    cadencia_dias: 7,
    habilitado: false,
    ultima_corrida: haceDias(30),
  }), AHORA), 'no se activa antes del canary');
});

test('cron: un trabajo deshabilitado nunca corre', () => {
  assert.equal(toca(job({ habilitado: false, ultima_corrida: haceDias(90) }), AHORA), false);
});

test('cron: el cerrojo evita que dos procesos corran lo mismo', () => {
  const tomado = job({ ultima_corrida: haceDias(30), corriendo_desde: haceDias(0) });
  assert.ok(!toca(tomado, AHORA), 'otro proceso lo tiene tomado');
});

test('cron: un cerrojo viejo se ignora (el proceso anterior murió)', () => {
  // Sin esto, un contenedor que muere a mitad de un scrape dejaría el trabajo
  // bloqueado para siempre y el radar se congelaría sin avisar.
  const zombi = job({ ultima_corrida: haceDias(30), corriendo_desde: haceDias(1) });
  assert.ok(toca(zombi, AHORA), 'cerrojo de más de 6 h debe liberarse');
});

test('cron: tras una caída larga recupera lo pendiente', () => {
  // El calendario vive en la base, así que estar caído 20 días no salta corridas.
  assert.equal(toca(job({ cadencia_dias: 7, ultima_corrida: haceDias(20) }), AHORA), true);
});

test('cron: una corrida que no trajo nada se repite al día siguiente', () => {
  // Antes contaba como hecha y no se volvía a intentar hasta la semana siguiente.
  const fallida = (horas: number) => job({
    nombre: 'fincaraiz', ultima_corrida: haceDias(8), ultimo_estado: 'error', actualizado_en: haceDias(horas / 24),
  });
  assert.ok(!toca(fallida(1), AHORA), 'tampoco cada quince minutos');
  assert.equal(toca(fallida(24), AHORA), true);
});

test('cron: repetir los bancos gasta crédito, así que esperan tres días', () => {
  const fallida = (dias: number) => job({
    nombre: 'bancos', ultima_corrida: haceDias(9), ultimo_estado: 'error', actualizado_en: haceDias(dias),
  });
  assert.equal(toca(fallida(2), AHORA), false);
  assert.equal(toca(fallida(3), AHORA), true);
});

/** Un día cualquiera, con todo al corriente: el motor corrió hace doce horas y tardó 43 minutos. */
const calendario = (cambios: Record<string, Partial<Job>> = {}): Job[] => [
  job({ nombre: 'fincaraiz', ultima_corrida: haceDias(4), ultimo_estado: 'ok' }),
  job({ nombre: 'bancos', ultima_corrida: haceDias(4), ultimo_estado: 'ok' }),
  job({ nombre: 'remates', ultima_corrida: haceDias(4), ultimo_estado: 'ok' }),
  job({ nombre: 'motor', cadencia_dias: 1, ultima_corrida: haceDias(0.5), duracion_seg: 2_580, ultimo_estado: 'ok' }),
  job({ nombre: 'alertas', ultima_corrida: haceDias(4), ultimo_estado: 'ok' }),
].map((j) => ({ ...j, ...cambios[j.nombre] }));

test('cron: detrás de una carga va el motor, aunque ya corriera hoy', () => {
  assert.equal(leToca('motor', calendario(), AHORA), false);
  assert.equal(leToca('motor', calendario({ fincaraiz: { ultima_corrida: haceDias(0.1) } }), AHORA), true);
});

test('cron: lo que entró con el motor en marcha pide otra vuelta', () => {
  // El motor acabó hace 12 h y empezó hace 12 h 43 min; la carga terminó en medio.
  assert.equal(leToca('motor', calendario({ remates: { ultima_corrida: haceDias(0.52) } }), AHORA), true);
});

test('cron: los avisos esperan a que el motor valore lo último que entró', () => {
  const tocaAvisar = { alertas: { ultima_corrida: haceDias(7) } };
  assert.equal(leToca('alertas', calendario(tocaAvisar), AHORA), true);
  assert.equal(leToca('alertas', calendario({ ...tocaAvisar, fincaraiz: { ultima_corrida: haceDias(0.1) } }), AHORA), false);
  assert.equal(leToca('alertas', calendario({ ...tocaAvisar, motor: { ultimo_estado: 'error' } }), AHORA), false);
});

test('cron: con el motor apagado a propósito, los avisos no lo esperan', () => {
  const sinMotor = calendario({ alertas: { ultima_corrida: haceDias(7) }, motor: { habilitado: false, ultimo_estado: 'error' } });
  assert.equal(leToca('alertas', sinMotor, AHORA), true);
});

/** Pasadas sobre un calendario en memoria, en el que cada trabajo acaba como se diga. */
function simular(inicial: Job[], acaba: (nombre: string) => 'ok' | 'error') {
  let filas = inicial;
  const corridos: string[] = [];
  const pasada = (ahora: Date) => darUnaPasada(async () => filas, async (nombre) => {
    corridos.push(nombre);
    const estado = acaba(nombre);
    const marca = ahora.toISOString();
    filas = filas.map((j) => (j.nombre !== nombre ? j : {
      ...j, ultimo_estado: estado, actualizado_en: marca, ...(estado === 'ok' && { ultima_corrida: marca, duracion_seg: 0 }),
    }));
  }, () => ahora);
  return { corridos, pasada };
}

test('cron: una pasada corre lo pendiente en orden: cargas, motor y avisos', async () => {
  const { corridos, pasada } = simular(calendario({
    alertas: { ultima_corrida: haceDias(7) }, remates: { ultima_corrida: haceDias(7) }, fincaraiz: { ultima_corrida: haceDias(7) },
  }), () => 'ok');

  await pasada(AHORA);

  assert.deepEqual(corridos, ['fincaraiz', 'remates', 'motor', 'alertas']);
});

test('cron: si el motor falla, no salen avisos con el corte anterior ni se repite cada 15 minutos', async () => {
  const { corridos, pasada } = simular(calendario({
    fincaraiz: { ultima_corrida: haceDias(7) }, alertas: { ultima_corrida: haceDias(7) },
  }), (nombre) => (nombre === 'motor' ? 'error' : 'ok'));

  await pasada(AHORA);
  await pasada(new Date(AHORA.getTime() + 15 * 60_000));

  assert.deepEqual(corridos, ['fincaraiz', 'motor']);
});

const resultado = (tomado: boolean, error?: string) => ({
  data: tomado ? [{ nombre: 'motor' }] : [],
  error: error ? { message: error } : null,
});

test('cron: toma un cerrojo libre sin consultar vencimiento', async () => {
  const llamadas: Parameters<ActualizarCerrojo>[] = [];
  const actualizar: ActualizarCerrojo = async (...args) => {
    llamadas.push(args);
    return resultado(true);
  };

  assert.equal(await tomarCerrojoCon(actualizar, 'motor', AHORA), AHORA.toISOString());
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0][0], 'libre');
  assert.equal(llamadas[0][1], 'motor');
  assert.equal(llamadas[0][2], AHORA.toISOString());
  assert.equal(llamadas[0][3], new Date(AHORA.getTime() - 6 * 60 * 60_000).toISOString());
});

test('cron: recupera un cerrojo vencido después de comprobar que no está libre', async () => {
  const estados: string[] = [];
  const actualizar: ActualizarCerrojo = async (estado) => {
    estados.push(estado);
    return resultado(estado === 'vencido');
  };

  assert.equal(await tomarCerrojoCon(actualizar, 'motor', AHORA), AHORA.toISOString());
  assert.deepEqual(estados, ['libre', 'vencido']);
});

test('cron: no toma un cerrojo ocupado y vigente', async () => {
  const actualizar: ActualizarCerrojo = async () => resultado(false);
  assert.equal(await tomarCerrojoCon(actualizar, 'motor', AHORA), null);
});

test('cron: un error al comprobar el cerrojo libre corta sin una segunda escritura', async () => {
  let llamadas = 0;
  const actualizar: ActualizarCerrojo = async () => {
    llamadas++;
    return resultado(false, 'fallo PostgREST');
  };

  assert.equal(await tomarCerrojoCon(actualizar, 'motor', AHORA), null);
  assert.equal(llamadas, 1);
});

test('cron: un error al recuperar el cerrojo vencido también impide ejecutar', async () => {
  const actualizar: ActualizarCerrojo = async (estado) => (
    estado === 'libre' ? resultado(false) : resultado(false, 'fallo PostgREST')
  );
  assert.equal(await tomarCerrojoCon(actualizar, 'motor', AHORA), null);
});

test('cron: soltar el cerrojo escribe el estado de la corrida y lo confirma', async () => {
  const escrituras: Array<Parameters<LiberarCerrojo>> = [];
  const liberar: LiberarCerrojo = async (...args) => {
    escrituras.push(args);
    return resultado(true);
  };

  assert.equal(
    await soltarCerrojoCon(liberar, 'motor', 'token-1', 'ok', '{"evaluated":10}', 42, AHORA),
    true,
  );
  assert.equal(escrituras.length, 1);
  const [nombre, token, cambios] = escrituras[0];
  assert.equal(nombre, 'motor');
  assert.equal(token, 'token-1');
  assert.equal(cambios.corriendo_desde, null);
  assert.equal(cambios.ultima_corrida, AHORA.toISOString());
  assert.equal(cambios.ultimo_estado, 'ok');
  assert.equal(cambios.duracion_seg, 42);
});

/** Lo que se escribe en el calendario al terminar una corrida. */
async function anotado(desenlace: Parameters<typeof soltarCerrojoCon>[3]): Promise<Record<string, unknown>> {
  let cambios: Record<string, unknown> = {};
  const liberar: LiberarCerrojo = async (_n, _t, c) => { cambios = c; return resultado(true); };
  await soltarCerrojoCon(liberar, 'fincaraiz', 'token-1', desenlace, 'detalle', 3, AHORA);
  return cambios;
}

test('cron: una corrida que no trajo nada no cuenta como la última buena', async () => {
  const cambios = await anotado('fallo');
  assert.ok(!('ultima_corrida' in cambios), 'si avanzara, el panel daría por fresco lo de la semana pasada');
  assert.ok(!('duracion_seg' in cambios), 'es la duración de la última buena');
  assert.equal(cambios.ultimo_estado, 'error');
  assert.equal(cambios.actualizado_en, AHORA.toISOString());
  assert.equal(cambios.corriendo_desde, null);
});

test('cron: si solo faltó una parte, la corrida cuenta pero queda en error', async () => {
  const cambios = await anotado('parcial');
  assert.equal(cambios.ultima_corrida, AHORA.toISOString());
  assert.equal(cambios.ultimo_estado, 'error');
});

test('cron: el detalle del cerrojo se recorta a 500 caracteres', async () => {
  // `ultimo_detalle` guarda el JSON del resultado; una corrida de FincaRaíz puede
  // traer miles de errores de validación y reventaría la columna.
  let guardado = '';
  const liberar: LiberarCerrojo = async (_n, _t, cambios) => {
    guardado = String(cambios.ultimo_detalle);
    return resultado(true);
  };

  await soltarCerrojoCon(liberar, 'fincaraiz', 'token-1', 'fallo', 'x'.repeat(2000), 1, AHORA);
  assert.equal(guardado.length, 500);
});

test('cron: si la liberación falla se informa y no se da por soltado', async () => {
  // Sin esto el trabajo quedaba bloqueado hasta que venciera el cerrojo (6 h) y
  // el radar se congelaba en silencio.
  const liberar: LiberarCerrojo = async () => resultado(false, 'fallo PostgREST');
  assert.equal(
    await soltarCerrojoCon(liberar, 'motor', 'token-1', 'ok', '{}', 1, AHORA),
    false,
  );
});

test('cron: si el cerrojo ya no es propio no se sobrescribe el estado ajeno', async () => {
  // Cero filas: el cerrojo venció y otra réplica recuperó el trabajo.
  const liberar: LiberarCerrojo = async () => resultado(false);
  assert.equal(
    await soltarCerrojoCon(liberar, 'motor', 'token-viejo', 'ok', '{}', 1, AHORA),
    false,
  );
});

test('cron: dos ticks solapados no abren dos revisiones', async () => {
  // El cerrojo impide repetir el MISMO trabajo, no que un tick lance otro trabajo
  // mientras un scraper largo todavía inserta.
  let corridas = 0;
  let liberar!: () => void;
  const enEspera = new Promise<void>((resolve) => { liberar = resolve; });
  const revisar = crearRevisionSerializada(async () => { corridas++; await enEspera; });

  const primera = revisar();
  const segunda = revisar();
  assert.equal(corridas, 1, 'el segundo tick se engancha al primero');

  liberar();
  await Promise.all([primera, segunda]);
  assert.equal(corridas, 1);
});

test('cron: terminada una revisión, el siguiente tick vuelve a entrar', async () => {
  let corridas = 0;
  const revisar = crearRevisionSerializada(async () => { corridas++; });

  await revisar();
  await revisar();
  assert.equal(corridas, 2);
});

test('cron: una pasada larga no se dobla, pero una colgada no enmudece el planificador', async () => {
  // Una pasada legítima puede durar la suma de los plazos de sus trabajos (13 h).
  // Abrir otra antes pondría dos cargas a la vez.
  let corridas = 0;
  let reloj = 0;
  const revisar = crearRevisionSerializada(
    async () => { corridas++; await new Promise<void>(() => {}); },
    () => reloj,
  );

  void revisar();
  assert.equal(corridas, 1);

  reloj += 13 * 60 * 60_000;
  void revisar();
  assert.equal(corridas, 1, 'a las 13 h todavía puede estar trabajando');

  reloj += 60 * 60_000;
  void revisar();
  assert.equal(corridas, 2, 'pasado el techo se abre una pasada nueva');
});

test('cron: el reloj queda puesto aunque la primera pasada se cuelgue', () => {
  // El reloj se ponía al terminar la primera pasada: si se colgaba, no había más.
  let tic: (() => void) | undefined;
  let pasadas = 0;

  arrancar(async () => { pasadas++; await new Promise<void>(() => {}); }, (f) => { tic = f; });

  assert.equal(pasadas, 1);
  assert.ok(tic, 'sin reloj, el radar se quedaba parado para siempre');
  tic();
  assert.equal(pasadas, 1, 'y no se abre otra pasada encima');
});

test('cron: una pasada que falla no tumba el planificador', async () => {
  let tic = () => {};
  let pasadas = 0;

  arrancar(async () => { pasadas++; throw new Error('Supabase caído'); }, (f) => { tic = f; });
  await new Promise((r) => { setImmediate(r); });
  tic();

  assert.equal(pasadas, 2);
});

test('cron: una revisión que falla no deja el planificador bloqueado', async () => {
  // Si el `finally` no limpiara la promesa en curso, un error dejaría el cron
  // mudo para siempre.
  let corridas = 0;
  const revisar = crearRevisionSerializada(async () => {
    corridas++;
    throw new Error('Supabase caído');
  });

  await assert.rejects(revisar());
  await assert.rejects(revisar());
  assert.equal(corridas, 2);
});

const sinNada = { records_found: 0, records_inserted: 0, errors: [] };

test('un trabajo que no trajo nada es un fallo, aunque no apunte ningún error', () => {
  // Así estuvieron los remates seis semanas: cero avisos y el tablero en verde.
  assert.equal(valorar({ ...sinNada, records_inactivated: 0 }).desenlace, 'fallo');
  assert.equal(valorar({ venta: sinNada, arriendo: sinNada }).desenlace, 'fallo');
  assert.equal(valorar({ evaluated: 0, opportunities: 0 }).desenlace, 'fallo');
  assert.equal(valorar({ ok: false, configured: false, sent: 0, errors: [] }).desenlace, 'fallo');
  assert.equal(valorar(undefined).desenlace, 'fallo');
});

test('el motor no cuenta como hecho si dejó fichas sin guardar', () => {
  // Los avisos dan por valorado todo lo anterior a su última corrida buena. Si avanzara,
  // una oportunidad que no se pudo guardar hoy ya no saldría en ningún correo.
  assert.equal(valorar({ evaluated: 148_173, opportunities: 26_758, written: 415, pending: 3 }).desenlace, 'fallo');
  assert.equal(valorar({ evaluated: 148_173, opportunities: 26_758, written: 418, pending: 0 }).desenlace, 'ok');
});

test('si solo falla una parte, el resto cuenta y se dice cuál faltó', () => {
  // El 25 de agosto Davivienda y Bancolombia guardaron, y BBVA y AVAL murieron con
  // `pdfinfo: not found`. Todo se anotó como «ok» y así estuvo doce días.
  assert.deepEqual(valorar([
    { portal: 'davivienda', status: 'partial', found: 29, inserted: 28, errors: 1 },
    { portal: 'bancolombia', status: 'ok', found: 13, inserted: 13, errors: 0 },
    { portal: 'bbva', status: 'error', found: 0, inserted: 0, errors: 1 },
    { portal: 'aval', status: 'error', found: 0, inserted: 0, errors: 1 },
  ]), { desenlace: 'parcial', caidas: ['bbva', 'aval'] });

  assert.deepEqual(
    valorar({ venta: sinNada, arriendo: { records_found: 49_300, records_inserted: 49_224, errors: [] } }),
    { desenlace: 'parcial', caidas: ['venta'] },
  );
});

test('una parte que entró a medias cuenta como hecha, pero no se da por buena', () => {
  assert.deepEqual(valorar([
    { portal: 'davivienda', status: 'partial', found: 15, inserted: 15, errors: 1, incompleta: true },
    { portal: 'aval', status: 'ok', found: 199, inserted: 191, errors: 0, incompleta: false },
  ]), { desenlace: 'parcial', caidas: ['davivienda'] });

  // Remates: la sesión caducó cuando llevaba nueve avisos guardados.
  assert.equal(valorar({ records_found: 625, records_inserted: 9, errors: [{ message: 'sesión caducada' }], incompleta: true }).desenlace, 'parcial');
});

test('que la limpieza vaya bien no salva una carga en la que no entró nada', () => {
  const limpieza = { portal: 'limpieza', status: 'ok', found: 900, inserted: 900, errors: 0 };
  const bbva = { portal: 'bbva', status: 'error', found: 0, inserted: 0, errors: 1 };
  assert.equal(valorar([bbva, limpieza]).desenlace, 'fallo');
});

test('una corrida sana no se pone en rojo por sus avisos sueltos', () => {
  const sanas = [
    // Un registro perdido de 29 no justifica declarar vencido el inventario de bancos.
    [{ portal: 'davivienda', status: 'partial', found: 29, inserted: 28, errors: 1 }],
    // Sin nada que limpiar, la limpieza también fue bien.
    [{ portal: 'aval', status: 'ok', found: 199, inserted: 191, errors: 0 }, { portal: 'limpieza', status: 'ok', found: 0, inserted: 0, errors: 0 }],
    // FincaRaíz trae cientos de avisos mal formados entre 106.000 buenos.
    { venta: { records_found: 108_624, records_inserted: 106_197, errors: [{ message: 'area_m2: Number must be greater than 0', status: 'error' }] } },
    // El motor solo escribe lo que cambia: puede no escribir nada.
    { evaluated: 144_730, opportunities: 25_662, written: 0 },
    { ok: true, configured: true, dueAlerts: 0, sent: 0, failed: 0, errors: [] },
  ];
  for (const sana of sanas) assert.deepEqual(valorar(sana), { desenlace: 'ok', caidas: [] });
});
