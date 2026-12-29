/**
 * La oportunidad que abre la portada.
 *
 * De la selección de portales de la semana, la de mayor descuento que tenga dos fotos y al menos
 * veinte parecidos. Se vuelve a medir al elegirla: lo guardado en la base puede tener días, y la
 * portada no puede anunciar tres estrellas que la propia ficha desmienta al abrirla.
 */
import type { Verdict } from '../engine/comparables.js';
import type { BloqueDestacados, Destacados, FichaDestacada, FilaInmueble } from './destacados.js';
import type { Parecidos } from './parecidos.js';

export const MIN_FOTOS = 2;
export const MIN_PARECIDOS = 20;
/** Medir una ficha trae todos los avisos de su ciudad: no se prueba la selección entera. */
const MAX_INTENTOS = 8;
const FOTOS_QUE_VIAJAN = 3;

export interface OportunidadSemanal {
  ficha: FichaDestacada;
  parecidos: Parecidos;
  /** Precio medio por m² de sus parecidos, y el de este inmueble. */
  ppm2_medio: number;
  ppm2: number;
}

export interface Medida {
  fila: FilaInmueble;
  verdict: Verdict;
  parecidos: Parecidos | null;
}

const fotosDe = (fila: FilaInmueble): string[] => [...new Set([fila.image_url, ...(fila.features?.images ?? [])])]
  .filter((u): u is string => typeof u === 'string' && /^https?:/.test(u));

const deLaPortada = (bloques: BloqueDestacados[]): FichaDestacada[] =>
  bloques.filter((b) => b.id === 'portal').flatMap((b) => b.grupos.flatMap((g) => g.fichas));

/** Si la medida cumple, la ficha lista para la portada, con las cifras recién calculadas. */
function siCumple(ficha: FichaDestacada, { fila, verdict, parecidos }: Medida): OportunidadSemanal | null {
  const fotos = fotosDe(fila);
  const cumple = verdict.crece_tier === 'oportunidad_fuerte' && verdict.market_ppm2 && verdict.candidate_ppm2
    && fotos.length >= MIN_FOTOS && (parecidos?.total ?? 0) >= MIN_PARECIDOS;
  if (!cumple) return null;
  return {
    ficha: {
      ...ficha,
      discount_pct: verdict.discount_pct,
      crece_index: verdict.crece_index,
      crece_tier: verdict.crece_tier,
      cascada_nivel: verdict.cascada_nivel,
      image_url: fotos[0],
      features: { ...(ficha as FilaInmueble).features, images: fotos.slice(0, FOTOS_QUE_VIAJAN) },
    },
    parecidos: parecidos!,
    ppm2_medio: verdict.market_ppm2!,
    ppm2: verdict.candidate_ppm2!,
  };
}

export async function elegirOportunidad(
  bloques: BloqueDestacados[],
  medir: (id: string) => Promise<Medida | null>,
  avisar: (mensaje: string) => void = () => {},
): Promise<OportunidadSemanal | null> {
  const candidatas = deLaPortada(bloques)
    .sort((a, b) => (b._destacado.descuento ?? 0) - (a._destacado.descuento ?? 0))
    .slice(0, MAX_INTENTOS);
  for (const ficha of candidatas) {
    try {
      const medida = await medir(ficha.id);
      const elegida = medida && siCumple(ficha, medida);
      if (elegida) return elegida;
    } catch (e) {
      avisar(`oportunidad de la semana: no se pudo medir una ficha (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  return null;
}

const DESCANSO_ENTRE_BUSQUEDAS_MS = 60 * 60_000;

/**
 * Busca la oportunidad de una portada que no la tiene. Si ninguna cumplió, no se vuelven a medir las
 * mismas en una hora; si alguna no se pudo medir, o `guardar` dice que ya no servía, se intenta en el
 * próximo refresco.
 */
export function crearBuscador(
  medir: (id: string) => Promise<Medida | null>,
  guardar: (portada: Destacados & { semanal: OportunidadSemanal }) => boolean,
  avisar: (mensaje: string) => void,
  ahora: () => number = Date.now,
): (portada: Destacados) => Promise<void> {
  let proxima = 0;
  return async (portada) => {
    if (ahora() < proxima) return;
    proxima = ahora() + DESCANSO_ENTRE_BUSQUEDAS_MS;
    let fallo = false;
    const semanal = await elegirOportunidad(portada.bloques, medir, (mensaje) => { fallo = true; avisar(mensaje); });
    if (semanal ? !guardar({ ...portada, semanal }) : fallo) proxima = 0;
  };
}

/** ¿Sigue valiendo la que ya se eligió? Mientras sea la misma semana y siga en la selección. */
export function sigueValiendo(antes: Destacados | null, ahora: Destacados): OportunidadSemanal | null {
  if (!antes?.semanal || antes.semana !== ahora.semana) return null;
  const { ficha } = antes.semanal;
  const hoy = deLaPortada(ahora.bloques).find((f) => f.id === ficha.id) as FilaInmueble | undefined;
  return hoy && hoy.price === (ficha as FilaInmueble).price ? antes.semanal : null;
}

/** La que abre la portada no se repite en las tarjetas de debajo. */
export function sinLaQueAbre(bloques: BloqueDestacados[], id: string | undefined): BloqueDestacados[] {
  if (!id) return bloques;
  return bloques.map((bloque) => ({
    ...bloque,
    grupos: bloque.grupos.map((grupo) => {
      const fichas = grupo.fichas.filter((f) => f.id !== id);
      return { ...grupo, fichas, preview: Math.min(grupo.preview, fichas.length) };
    }),
  }));
}
