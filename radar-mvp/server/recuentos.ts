/**
 * Cuántas fichas cumplen un filtro, sin que nadie se quede esperando la cifra.
 *
 * Contar es lo caro: medido el 2026-12-27, la lista de apartamentos salía en 0,3 s y
 * contar los 75.497 que hay costaba 13. Y cortar la petición no para la consulta, que
 * sigue en la base hasta acabar: con un recuento por visitante, los que se cansan de
 * esperar y recargan la van hundiendo.
 *
 * Así que cada filtro se cuenta una vez para todos, nunca hay más de dos recuentos a
 * la vez y quien busca espera por el suyo segundo y medio como mucho.
 */
import { createLogger } from '../lib/logger.js';

const log = createLogger('recuentos');

const VIGENCIA_MS = 10 * 60_000;
const ESPERA_MS = 1_500;
const MAX_A_LA_VEZ = 2;
/** Los filtros los escribe quien llama: sin tope, esta memoria crecería sin fin. */
const MAX_FILTROS = 500;

interface Recuento {
  /** Lo último que se supo, o `null` si todavía no se sabe. */
  total: number | null;
  lanzadoEn: number;
  /** Termina cuando acaba de contar, haya ido bien o mal. */
  terminado: Promise<void>;
}

export class Recuentos {
  private readonly porFiltro = new Map<string, Recuento>();
  private enCurso = 0;

  /**
   * El total de ese filtro, o `null` si aún no se sabe y hay que enseñar otra cosa.
   *
   * Uno caducado se sirve igual y se pone al día por detrás. Uno que falla no se vuelve
   * a lanzar hasta que caduque: si no cupo en el tiempo, repetirlo con cada visita
   * tendría la base siempre ocupada en algo que va a volver a fallar.
   */
  async sinEsperar(filtro: string, contar: () => Promise<number>): Promise<number | null> {
    const previo = this.porFiltro.get(filtro);
    if (!previo || Date.now() - previo.lanzadoEn >= VIGENCIA_MS) {
      this.lanzar(filtro, contar, previo?.total ?? null);
    }
    const recuento = this.porFiltro.get(filtro);
    if (recuento && recuento.total === null) {
      await comoMucho(recuento.lanzadoEn + ESPERA_MS - Date.now(), recuento.terminado);
    }
    return this.porFiltro.get(filtro)?.total ?? null;
  }

  private lanzar(filtro: string, contar: () => Promise<number>, ultimoTotal: number | null): void {
    if (this.enCurso >= MAX_A_LA_VEZ) return;
    this.enCurso += 1;
    const lanzadoEn = Date.now();
    const terminado: Promise<void> = contar()
      .then((total) => this.guardar(filtro, { total, lanzadoEn, terminado }))
      .catch((e) => log.warn(`no se pudo contar ${filtro}: ${String(e)}`))
      .finally(() => { this.enCurso -= 1; });
    this.guardar(filtro, { total: ultimoTotal, lanzadoEn, terminado });
  }

  /** Lo recién guardado va al final, así que al llegar al tope se olvida lo más antiguo. */
  private guardar(filtro: string, recuento: Recuento): void {
    this.porFiltro.delete(filtro);
    this.porFiltro.set(filtro, recuento);
    const [masAntiguo] = this.porFiltro.keys();
    if (this.porFiltro.size > MAX_FILTROS) this.porFiltro.delete(masAntiguo);
  }
}

/** Lo que dé ese trabajo si termina a tiempo; si no, `undefined`, y él sigue por detrás. */
export async function comoMucho<T>(ms: number, trabajo: Promise<T>): Promise<T | undefined> {
  if (ms <= 0) return undefined;
  let reloj: NodeJS.Timeout | undefined;
  const plazo = new Promise<undefined>((seguir) => { reloj = setTimeout(seguir, ms, undefined); });
  try { return await Promise.race([trabajo, plazo]); } finally { clearTimeout(reloj); }
}
