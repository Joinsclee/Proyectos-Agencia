/**
 * Pide las páginas de FincaRaíz. El portal es Next.js y trae los avisos dentro de
 * `<script id="__NEXT_DATA__">`, en props.pageProps.fetchResult.searchFast.
 */
import { setTimeout as esperar } from 'node:timers/promises';
import { createLogger } from '../../../lib/logger.js';
import type { FincaRaizRaw } from './parser.js';

const log = createLogger('fincaraiz');

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const INTENTOS = 3;
const PLAZO_MS = 30_000;
/** Con lo que un portal pide calma o cierra la puerta. */
const PIDE_CALMA = new Set([403, 429, 503]);

export interface RitmoDeDescarga {
  /** Espera antes de repetir una página; la segunda vez, el doble. */
  reintentoMs: number;
  /** Pausa de cortesía después de cada página, al azar entre estas dos. */
  pausaMinimaMs: number;
  pausaMaximaMs: number;
  /** Cuánto se paran todas las páginas la primera vez que el portal pide calma; cada vez seguida, otro tanto más. */
  frenoMs: number;
  /** Negativas seguidas, sin ninguna página buena en medio, tras las que se deja de insistir. */
  frenosSeguidosMaximo: number;
}

export const RITMO_DE_DESCARGA: RitmoDeDescarga = {
  reintentoMs: 1_200, pausaMinimaMs: 80, pausaMaximaMs: 200, frenoMs: 30_000, frenosSeguidosMaximo: 6,
};

export type Pagina =
  | { estado: 'leida'; data: FincaRaizRaw[]; lastPage: number; total: number }
  /** El portal no tiene ese lugar y enseñó el listado de todo el país. */
  | { estado: 'lugar-desconocido' }
  | { estado: 'caida' };

export interface Descarga {
  pagina: (url: string, numero: number) => Promise<Pagina>;
}

class PideCalma extends Error {}

/** `/venta` a secas. Lo que el portal conoce acaba en `/venta/{ciudad}/{departamento}`. */
const esElPaisEntero = (urlFinal: string): boolean => new URL(urlFinal).pathname.split('/').filter(Boolean).length <= 1;

async function leer(url: string, numero: number): Promise<Pagina> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'es-CO,es;q=0.9' },
    signal: AbortSignal.timeout(PLAZO_MS),
  });
  if (PIDE_CALMA.has(res.status)) throw new PideCalma(`HTTP ${res.status}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (esElPaisEntero(res.url)) return { estado: 'lugar-desconocido' };

  const m = (await res.text()).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('sin __NEXT_DATA__');
  const sf = JSON.parse(m[1]!)?.props?.pageProps?.fetchResult?.searchFast;
  if (!sf) throw new Error('sin searchFast');

  const data = (sf.data ?? []) as FincaRaizRaw[];
  const lastPage = Number(sf.paginatorInfo?.lastPage ?? 1);
  // Darla por leída contaría como desaparecidos los avisos que traía.
  if (data.length === 0 && numero <= lastPage) throw new Error(`vacía, y el portal dice que hay ${lastPage}`);
  return { estado: 'leida', data, lastPage, total: Number(sf.paginatorInfo?.total ?? 0) };
}

/** Las páginas que pasan por la misma descarga comparten freno: si el portal pide calma, paran todas. */
export function crearDescarga(ritmo: RitmoDeDescarga = RITMO_DE_DESCARGA): Descarga {
  let calmaHasta = 0;
  let frenosSeguidos = 0;
  const cerrado = () => frenosSeguidos >= ritmo.frenosSeguidosMaximo;

  const frenar = (motivo: string): void => {
    // Las diez que estaban en camino reciben la misma negativa: cuenta una vez.
    if (Date.now() < calmaHasta) return;
    frenosSeguidos += 1;
    const pausaMs = ritmo.frenoMs * frenosSeguidos;
    calmaHasta = Date.now() + pausaMs;
    if (cerrado()) log.error(`el portal no deja seguir (${motivo}): se dejan las páginas que faltan`);
    else log.warn(`el portal pide calma (${motivo}): todo parado ${pausaMs / 1_000} s`);
  };

  return {
    async pagina(url, numero) {
      let negativas = 0;
      for (let intento = 1; intento <= INTENTOS && !cerrado(); intento += 1) {
        while (Date.now() < calmaHasta) await esperar(calmaHasta - Date.now());
        if (cerrado()) break;
        try {
          const leida = await leer(url, numero);
          frenosSeguidos = 0;
          await esperar(ritmo.pausaMinimaMs + Math.random() * (ritmo.pausaMaximaMs - ritmo.pausaMinimaMs));
          return leida;
        } catch (causa) {
          const motivo = causa instanceof Error ? causa.message : String(causa);
          if (causa instanceof PideCalma) {
            frenar(motivo);
            negativas += 1;
            // Esperar no gasta intentos, salvo que la negativa sea solo con esta página.
            if (negativas < ritmo.frenosSeguidosMaximo) { intento -= 1; continue; }
            log.error(`  ✖ ${url}: ${negativas} negativas (${motivo})`);
            break;
          }
          if (intento === INTENTOS) log.error(`  ✖ ${url} falló tras ${INTENTOS} intentos: ${motivo}`);
          else {
            log.warn(`  ⚠ intento ${intento} falló (${motivo}); reintento…`);
            await esperar(ritmo.reintentoMs * intento);
          }
        }
      }
      return { estado: 'caida' };
    },
  };
}
