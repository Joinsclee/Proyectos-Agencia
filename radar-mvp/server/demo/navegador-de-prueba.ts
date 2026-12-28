/**
 * Un navegador sin navegador: un almacenamiento, las pestañas que lo comparten y el código de verdad
 * de `sesion.js` y de `app.js`. La red queda en manos de la prueba.
 */
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { leerPublico, textoDe, tokenDe } from './pagina-de-prueba.js';

const [app, sesion] = await Promise.all(['app.js', 'sesion.js'].map(leerPublico));

/** El trozo de `app.js` que va de un texto a otro. */
function trozo(desde: string, hasta: string): string {
  const [inicio, fin] = [app.indexOf(desde), app.indexOf(hasta)];
  assert.ok(inicio >= 0 && fin > inicio, `app.js ya no trae «${desde}» antes de «${hasta}»`);
  return app.slice(inicio, fin);
}
/** Lo que hace la página con los clics: la orden entera, desde ese texto hasta que se cierra. */
function escucha(desde: string): string {
  const inicio = app.indexOf(desde);
  assert.ok(inicio >= 0, `app.js ya no trae «${desde}»`);
  return app.slice(inicio, app.indexOf('\n});', inicio) + 4);
}

const PAGINAS = {
  'la aplicación': {
    guion: [
      sesion,
      trozo('const GUEST_FAVS_KEY', '/** Debe coincidir con CUPO_MENSUAL_FREE'),
      trozo('function readStoredJson', 'const favSet = new Set('),
      trozo('const propertyCache', '/**\n * La bienvenida de una cuenta nueva.'),
      trozo('function normalizeRadarPreferences', '/**\n * ¿Ya se aplicó solo el Radar guardado'),
      trozo('const radarSetupState', 'const RADAR_BUDGETS'),
      trozo('function persistRadarAlert', '/**\n * Municipios que forman un mismo mercado'),
      trozo('function persistSimulations', '/**\n * La lista de simulaciones guardadas'),
      trozo('function saveSimulation', '// ── Análisis preliminar automático'),
      trozo('window.__toggleFav', "document.addEventListener('click', (event) => {\n  const target = event.target instanceof Element ? event.target.closest('.fav-btn"),
      escucha("$('radar-setup').addEventListener('click'"),
      escucha("document.addEventListener('click', (e) => {\n  if (e.target.closest?.('[data-ver-simulaciones]'))"),
    ].join('\n'),
    pedir: 'fetchConSesion',
  },
  'las demás páginas': { guion: sesion, pedir: 'RadarSesion.fetch' },
};
export type Donde = keyof typeof PAGINAS;
export const DONDE = Object.keys(PAGINAS) as Donde[];

export interface Sesion { radar_token: string; radar_refresh: string }
export const sesionDe = (persona: string, vuelta = 1): Sesion => (
  { radar_token: tokenDe(persona, vuelta), radar_refresh: `refresco-${persona}-${vuelta}` }
);

export type Contestar = (
  url: string, opciones?: { method?: string; headers?: Record<string, string>; body?: string },
) => Response | Promise<Response>;

/** «Mi Radar», como se guarda. */
export interface MiRadar { complete: true; city: string; budget: string; type: string[] }

/** Deja que terminen las respuestas que ya llegaron. */
export const turno = (): Promise<void> => new Promise((listo) => { setImmediate(listo); });

export function navegador(inicial: Record<string, string> | Sesion) {
  const guardado = new Map<string, string>(Object.entries(inicial));
  const pestanas: Array<{ oyentes: Array<[string, (e: object) => void]> }> = [];
  const almacen = (propia?: object) => {
    const avisar = (key: string) => pestanas.filter((p) => p !== propia)
      .forEach((p) => p.oyentes.filter(([tipo]) => tipo === 'storage').forEach(([, f]) => f({ key })));
    return {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => { guardado.set(k, String(v)); avisar(k); },
      removeItem: (k: string) => { if (guardado.delete(k)) avisar(k); },
    };
  };
  return {
    guardado: () => Object.fromEntries(guardado),
    /** Lo que hace otra pestaña con el almacenamiento. */
    otraPestana: almacen(),
    guardar: (cosas: Record<string, string> | Sesion) => {
      Object.entries(cosas).forEach(([k, v]) => almacen().setItem(k, v));
    },
    abrir(donde: Donde, contestar: Contestar = () => Response.json({ ok: true })) {
      const pestana = { oyentes: [] as Array<[string, (e: object) => void]>, recargas: 0 };
      const avisos: string[] = [];
      let bienvenidas = 0;
      /** Lo que la página dejó para dentro de un rato. */
      let relojes: Array<{ vence: () => void; ms: number }> = [];
      /** Lo que hace la página al pulsar, según dónde escucha. */
      const alPulsar: Record<string, (e: object) => unknown> = {};
      const quienEscucha = (sitio: string) => ({
        innerHTML: '',
        addEventListener: (_: string, f: (e: object) => unknown) => { alPulsar[sitio] = f; },
      });
      const favSet = new Set<string>();
      const tarjeta = { html: '', pintadas: 0 };
      const miRadar = {
        ...quienEscucha('Mi Radar'),
        get innerHTML() { return tarjeta.html; },
        set innerHTML(html: string) { tarjeta.html = html; tarjeta.pintadas += 1; },
      };
      pestanas.push(pestana);
      const contexto = vm.createContext({
        localStorage: almacen(pestana), atob, AbortController,
        fetch: async (url: string, opciones: Parameters<Contestar>[1] & { signal?: AbortSignal } = {}) => Promise.race([
          contestar(url, opciones),
          new Promise<never>((_, cortar) => { opciones.signal?.addEventListener('abort', () => cortar(opciones.signal?.reason)); }),
        ]),
        setTimeout: (vence: () => void, ms: number) => { relojes = [...relojes, { vence, ms }]; },
        addEventListener: (tipo: string, f: (e: object) => void) => { pestana.oyentes.push([tipo, f]); },
        location: { reload() { pestana.recargas += 1; } },
        document: quienEscucha('la lista de simulaciones'),
        $: (id: string) => (id === 'radar-setup' ? miRadar : null),
        state: { tab: 'portal' }, favSet, RADAR_BUDGETS: [], RADAR_TYPES: [],
        ic: () => '', esc: String, nombreCiudad: String, etiquetaDeTipos: String, radarBudgetLabel: String,
        renderCalc: (valor: number) => ({ expenses: 0, acquisitionTotal: valor }),
        showToast: (texto: string) => { avisos.push(texto); },
        darLaBienvenidaSiHaceFalta: () => { bienvenidas += 1; },
        ...Object.fromEntries([
          'renderAuthBar', 'paintFavs', 'updateFavCount', 'ponerCiudadesDelRadar', 'ponerRadarDeLaCuenta', 'abrirSimulaciones',
        ].map((f) => [f, () => {}])),
        // Trae el listado, que puede tardar o no llegar.
        aplicarRadar: async () => { try { await contestar('/api/portal'); } catch { /* lo dice el listado */ } },
      });
      vm.runInContext('window = globalThis; class Element {}', contexto);
      vm.runInContext(PAGINAS[donde].guion, contexto);
      const correr = (codigo: string) => vm.runInContext(codigo, contexto);
      /** Pulsa algo que la página reconoce por ese atributo. */
      const pulsar = (sitio: string, atributo: string, dataset: Record<string, string> = {}) => {
        const target = Object.assign(correr('new Element()'), {
          closest: (selector: string) => (selector === `[${atributo}]` ? { dataset } : null),
        });
        return alPulsar[sitio]!({ target });
      };
      return {
        avisos,
        recargas: () => pestana.recargas,
        bienvenidas: () => bienvenidas,
        /** Pulsa el corazón de una ficha. */
        corazon: (kind: string, id: string): Promise<void> => (
          correr('window.__toggleFav')({ stopPropagation() {}, preventDefault() {} }, kind, id)
        ),
        /** Las fichas con el corazón encendido. */
        encendidos: () => [...favSet],
        /** Pasa ese rato: corre lo que la página había dejado para entonces. */
        pasan(ms: number) {
          const vencidos = relojes.filter((reloj) => reloj.ms <= ms);
          relojes = relojes.filter((reloj) => !vencidos.includes(reloj));
          vencidos.forEach(({ vence }) => vence());
        },
        suceso: (tipo: string, e: object) => pestana.oyentes.filter(([t]) => t === tipo).forEach(([, f]) => f(e)),
        pedir: correr(`(url) => ${PAGINAS[donde].pedir}(url)`) as (url: string) => Promise<Response>,
        /** Un listado o una ficha, que a una sesión caducada le contestan como a cualquiera. */
        listado: (url: string) => correr('pedirJSON')(url) as Promise<{ plan: string }>,
        salir: () => correr('RadarSesion.salir()'),
        sincronizar: () => correr('syncAccountContext()') as Promise<void>,
        /** Lo que hace la página al cargar: saber quién es y pedir su cuenta. */
        cargar: () => correr('initAuth()') as Promise<void>,

        /** «Guardar simulación» en la calculadora de una ficha de banco. */
        guardarSimulacion: (id: string, base: number) => correr('saveSimulation')({
          dataset: { kind: 'banco', id },
          querySelector: (selector: string) => (selector === '.calc-input' ? { value: String(base) } : null),
        }),
        borrarSimulacion: (key: string) => pulsar('la lista de simulaciones', 'data-sim-borrar', { key }),
        /** «Guardar y ver resultados», con los tres pasos ya elegidos. */
        personalizar(radar: Omit<MiRadar, 'complete'>) {
          correr(`Object.assign(radarSetupState, { open: true, step: 3, draft: ${JSON.stringify(radar)} })`);
          return pulsar('Mi Radar', 'data-setup-next');
        },
        empezarAPersonalizar: () => pulsar('Mi Radar', 'data-setup-start'),
        dejarDePersonalizar: () => pulsar('Mi Radar', 'data-setup-close'),
        activarAlerta: () => pulsar('Mi Radar', 'data-setup-alert'),
        /** Lo que enseña la página de lo que vive en la cuenta. */
        aLaVista: () => ({
          ciudad: correr('radarPreferences.city') as string | undefined,
          simulaciones: correr('[...savedSimulations.values()].map(({ key, base }) => `${key} ${base}`).sort().join()') as string,
          alerta: correr('radarAlertDraft && `${radarAlertDraft.city} ${radarAlertDraft.status}`') as string | null,
        }),
        /** Lo que se lee en la tarjeta de Mi Radar. */
        tarjeta: () => textoDe(tarjeta.html),
        /** Cuántas veces se ha pintado. Cada una quita el foco de lo que se estuviera usando en ella. */
        pintadas: () => tarjeta.pintadas,
      };
    },
  };
}
export type Navegador = ReturnType<typeof navegador>;
export type Pestana = ReturnType<Navegador['abrir']>;
