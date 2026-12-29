/**
 * Un navegador sin navegador: un almacenamiento, las pestañas que lo comparten y el código de verdad
 * de `sesion.js` y de `app.js`. La red queda en manos de la prueba.
 */
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { GUIONES_DE_LA_FICHA, leerPublico, textoDe, tokenDe } from './pagina-de-prueba.js';

const [app, sesion, marco, ...deLaFicha] = await Promise.all(['app.js', 'sesion.js', 'marco.js', ...GUIONES_DE_LA_FICHA].map(leerPublico));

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
      ...deLaFicha,
      sesion,
      marco,
      trozo('const mismoLugar', '/** La zona solo aporta'),
      trozo('const GUEST_SIMULATIONS_KEY', '/**\n * La bienvenida de una cuenta nueva.'),
      trozo('function renderAuthBar', '/**\n * Esconde de la interfaz'),
      trozo('function aplicarVisibilidadDeCuenta', 'function updateFavCount'),
      trozo('window.__toggleFav', "document.addEventListener('click', (event) => {\n  const target = event.target instanceof Element ? event.target.closest('.fav-btn"),
      trozo('function normalizeRadarPreferences', '/**\n * ¿Ya se aplicó solo el Radar guardado'),
      trozo('const radarSetupState', '/**\n * Municipios que forman un mismo mercado'),
      trozo('const enfocarEnMiRadar', "$('radar-setup').addEventListener('change'"),
      escucha("$('radar-setup').addEventListener('click'"),
      trozo('const GASTOS = ', '/** Lo que contesta `pedirJSON` cuando'),
      trozo('/** Cómo se llama una ficha para una persona.', '// ---------- Reporte descargable'),
      trozo('let ventanaPuesta = null;', "for (const caja of [$('ventana')"),
      trozo('/** Lo que `ficha.js` necesita saber', 'function apuntarOrigen('),
      escucha("$('modal').addEventListener('input'"),
      trozo('async function loadGuardados', 'function renderPager'),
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
  url: string, opciones?: { method?: string; headers?: Record<string, string>; body?: string; keepalive?: boolean },
) => Response | Promise<Response>;

/** «Mi Radar», como se guarda. */
export interface MiRadar { complete: true; city: string; budget: string; type: string[] }

/** Deja que terminen las respuestas que ya llegaron. */
export const turno = (): Promise<void> => new Promise((listo) => { setImmediate(listo); });

/** Un trozo de la página: lo que enseña y lo que hace al pulsar en él. */
interface Caja { innerHTML: string; alPulsar(evento: object): unknown }

export function navegador(inicial: Record<string, string> | Sesion) {
  const guardado = new Map<string, string>(Object.entries(inicial));
  const pestanas: Array<{ oyentes: Array<[string, (e: object) => void]> }> = [];
  let capacidad = Infinity;
  const ocupa = (cosas: Map<string, string>) => [...cosas].reduce((total, [k, v]) => total + k.length + v.length, 0);
  const almacen = (propia?: object) => {
    const avisar = (key: string) => pestanas.filter((p) => p !== propia)
      .forEach((p) => p.oyentes.filter(([tipo]) => tipo === 'storage').forEach(([, f]) => f({ key })));
    return {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (ocupa(new Map([...guardado, [k, String(v)]])) > capacidad) throw new Error('QuotaExceededError');
        guardado.set(k, String(v));
        avisar(k);
      },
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
    /** Desde ahora solo cabe algo si antes se quita otra cosa. */
    llenar: () => { capacidad = ocupa(guardado); },
    hacerSitio: () => { capacidad = Infinity; },
    abrir(donde: Donde, contestar: Contestar = () => Response.json({ ok: true })) {
      const pestana = { oyentes: [] as Array<[string, (e: object) => void]>, recargas: 0 };
      const avisos: string[] = [];
      let [bienvenidas, pintadas, busquedas, alAsistente] = [0, 0, 0, 0];
      /** Lo que la página dejó para dentro de un rato. */
      let relojes: Array<{ vence: () => void; ms: number }> = [];
      /** Lo que hay abierto encima del listado. */
      let capa: { ficha: { kind: string; id: string } | null; ventana: string | null } | null = null;
      /** Lo que hace la ficha cuando se escribe en ella. */
      let alEscribir: (evento: object) => void = () => assert.fail('nadie escucha lo que se escribe');
      /** Las veces que el teclado vuelve a la ventana. */
      let alTeclado = 0;
      const caja = (): Caja => ({ innerHTML: '', alPulsar: () => assert.fail('aquí no escucha nadie') });
      const [consumo, barra, miRadar, ventana] = [caja(), caja(), caja(), caja()];
      /** Donde salen los guardados, o lo que se dice si no hay. */
      const listado = { grid: { innerHTML: '' }, legend: { innerHTML: '' }, empty: { innerHTML: '', hidden: true } };
      /** Las calculadoras de las fichas abiertas. */
      const calculadoras: object[] = [];
      const escuchando = (en: Caja) => (_: string, f: Caja['alPulsar']) => { en.alPulsar = f; };
      const elementos: Record<string, object> = {
        'consumo-slot': consumo,
        authbar: barra,
        'radar-setup': {
          addEventListener: escuchando(miRadar),
          querySelector: () => null,
          get innerHTML() { return miRadar.innerHTML; },
          set innerHTML(html: string) { miRadar.innerHTML = html; pintadas += 1; },
        },
        ...listado,
        'ventana-contenido': ventana,
        ventana: {
          open: false, showModal() {}, close() {}, contains: () => false,
          querySelector: () => ({ focus: () => { alTeclado += 1; } }),
        },
        modal: { addEventListener: (_: string, f: typeof alEscribir) => { alEscribir = f; } },
      };
      const estado = { tab: 'portal', loadSeq: 0 };
      /** Las pestañas que se ponen y se quitan según haya cuenta. */
      const secciones: Record<string, { hidden: boolean; click(): void }> = Object.fromEntries(
        ['home', 'guardados'].map((tab) => [`.tab-btn[data-tab="${tab}"]`, { hidden: false, click: () => { estado.tab = tab; } }]),
      );
      secciones['.tab-fav'] = secciones['.tab-btn[data-tab="guardados"]'];
      pestanas.push(pestana);
      const contexto = vm.createContext({
        localStorage: almacen(pestana), atob, AbortController,
        // La configuración del marco no es cosa de ninguna de estas pruebas.
        fetch: async (url: string, opciones: Parameters<Contestar>[1] & { signal?: AbortSignal } = {}) => (url === '/api/config' ? Response.json({}) : Promise.race([
          contestar(url, opciones),
          new Promise<never>((_, cortar) => { opciones.signal?.addEventListener('abort', () => cortar(opciones.signal?.reason)); }),
        ])),
        setTimeout: (vence: () => void, ms: number) => { relojes = [...relojes, { vence, ms }]; },
        addEventListener: (tipo: string, f: (e: object) => void) => { pestana.oyentes.push([tipo, f]); },
        location: { reload() { pestana.recargas += 1; } },
        document: {
          addEventListener: escuchando(ventana),
          getElementById: (id: string) => elementos[id] ?? null,
          body: { classList: { toggle() {} } },
          querySelector: (selector: string) => secciones[selector] ?? assert.fail(`nadie esperaba ${selector}`),
          querySelectorAll: (selector: string) => (selector === '.calc' ? calculadoras : assert.fail(`nadie esperaba ${selector}`)),
        },
        $: (id: string) => elementos[id] ?? null,
        state: estado,
        historial: {
          capaActual: () => capa,
          abrir: ({ ventana: cual }: { ventana: string }) => { capa = { ficha: null, ventana: cual }; },
          cerrar: () => { capa = null; },
          mostrada() {},
        },
        // Lo de la página que una ficha necesita para pintarse, y aquí no se mira.
        CUPO_FREE_MENSUAL: 20, CUPO_REPORTES_MENSUAL: 20, enlaceDeFicha: () => '', enlaceSeguro: () => null, imgList: () => [],
        ic: () => '', icono: () => '', esc: String, ultimoAviso: null, fmtCOP: String, nombreCiudad: String, etiquetaDeTipos: String,
        showToast: (texto: string) => { avisos.push(texto); },
        emptyState: (titulo: string) => titulo,
        pintarFichas: (fichas: Array<{ id: string }>) => { listado.grid.innerHTML = fichas.map(({ id }) => id).join(' '); },
        darLaBienvenidaSiHaceFalta: () => { bienvenidas += 1; },
        __radarAsistente: { iniciar: () => { alAsistente += 1; } },
        aplicarRadar: async () => { busquedas += 1; },
        ...Object.fromEntries([
          'paintFavs', 'updateFavCount', 'ponerRadarDeLaCuenta', 'setResultText', 'limpiarAlrededor', 'setFiltersOpen',
          'renderLoadingSkeletons', 'clearLoadingSkeletons', 'botonReintentar',
        ].map((f) => [f, () => {}])),
      });
      vm.runInContext('window = globalThis; class Element {}', contexto);
      vm.runInContext(PAGINAS[donde].guion, contexto);
      const correr = (codigo: string) => vm.runInContext(codigo, contexto);
      /** Pulsa el botón que se está viendo con ese atributo. Si está apagado no pasa nada, como en un navegador. */
      const pulsar = (en: Caja, atributo: string, valor = '') => {
        const boton = [...en.innerHTML.matchAll(/<button\b[^>]*>/g)].map(([etiqueta]) => etiqueta)
          .find((etiqueta) => etiqueta.includes(atributo) && etiqueta.includes(valor));
        assert.ok(boton, `no se ve ningún botón con «${atributo}» ${valor}`);
        if (/\sdisabled\b/.test(boton)) return undefined;
        const dataset = Object.fromEntries([...boton.matchAll(/data-(\w+)="([^"]*)"/g)].map(([, dato, suyo]) => [dato, suyo]));
        return en.alPulsar({
          target: Object.assign(correr('new Element()'), {
            closest: (selector: string) => (selector === `[${atributo}]` ? { dataset } : null),
          }),
        });
      };
      /** La calculadora de la ficha de un banco. */
      const calculadora = (id: string) => {
        const partes: Record<string, { value: string; textContent: string; innerHTML: string; closest(): object }> = Object.fromEntries([
          '.calc-input', '[data-rent]', '[data-admin]', '[data-save-simulation]', '.calc-save-status',
          '.calc-rows', '.calc-total', '.calc-grand',
        ].map((parte) => [parte, { value: '', textContent: '', innerHTML: '', closest: () => calc }]));
        const calc = { dataset: { kind: 'banco', id, mode: 'compra' }, querySelector: (parte: string) => partes[parte] ?? null };
        calculadoras.push(calc);
        const escribirEn = (parte: string, importe: number) => {
          partes[parte]!.value = String(importe);
          alEscribir({ target: { closest: () => calc, matches: () => false } });
        };
        return {
          escribir: (base: number) => escribirEn('.calc-input', base),
          escribirArriendo: (alMes: number) => escribirEn('[data-rent]', alMes),
          guardar: () => { void correr('saveSimulation')(calc); },
          boton: () => partes['[data-save-simulation]']!.textContent,
          estado: () => partes['.calc-save-status']!.textContent,
        };
      };
      return {
        avisos,
        recargas: () => pestana.recargas,
        bienvenidas: () => bienvenidas,
        /** Pasa ese rato: corre lo que la página había dejado para entonces. */
        pasan(ms: number) {
          const vencidos = relojes.filter((reloj) => reloj.ms <= ms);
          relojes = relojes.filter((reloj) => !vencidos.includes(reloj));
          vencidos.forEach(({ vence }) => vence());
        },
        suceso: (tipo: string, e: object) => pestana.oyentes.filter(([t]) => t === tipo).forEach(([, f]) => f(e)),
        /** Lo que la página dejó para después, de lo primero a lo último. */
        esperas: () => relojes.map(({ ms }) => ms),
        pedir: correr(`(url, opciones) => ${PAGINAS[donde].pedir}(url, opciones)`) as (url: string, opciones?: object) => Promise<Response>,
        /** Un listado o una ficha, que a una sesión caducada le contestan como a cualquiera. */
        listado: (url: string) => correr('pedirJSON')(url) as Promise<{ plan: string }>,
        salir: () => correr('RadarSesion.salir()'),
        recordarCuenta: (cuenta: object) => { correr('RadarSesion.recordarCuenta')(cuenta); },
        /** Lo que hace la página al cargar: saber quién es y pedir su cuenta. */
        cargar: () => correr('initAuth()') as Promise<void>,

        /** Pulsa el corazón de una ficha. */
        corazon: (kind: string, id: string): Promise<void> => (
          correr('window.__toggleFav')({ stopPropagation() {}, preventDefault() {} }, kind, id)
        ),
        /** Entra en Guardados. */
        verGuardados() {
          estado.tab = 'guardados';
          return correr('loadGuardados()') as Promise<void>;
        },
        /** La pestaña que se está viendo. */
        pestana: () => estado.tab,
        hayGuardados: () => !secciones['.tab-btn[data-tab="guardados"]']!.hidden,
        /** Lo que se lee en Guardados. */
        guardados: () => `${listado.grid.innerHTML} ${listado.empty.innerHTML}`.trim(),
        calculadora,
        /** La administración con la que se abre la ficha de un banco cuyo anuncio dice esta. */
        administracion: (id: string, admin: number) => /data-admin[^>]*value="([^"]*)"/.exec(
          correr(`(p) => RadarFicha.inmueble(p, contextoDeFicha('banco', p, null))`)(
            { id, type: 'apartment', city: 'cali', price: 900, features: { administracion: admin } },
          ) as string,
        )?.[1],
        /** «Guardar simulación» en la ficha de un banco. */
        guardarSimulacion(id: string, base: number) {
          const calc = calculadora(id);
          calc.escribir(base);
          calc.guardar();
        },
        abrirLista: () => correr('abrirSimulaciones()'),
        /** Abre otra cosa en la misma ventana: una ficha, la bienvenida… */
        abrirOtraCosa(texto: string) {
          ventana.innerHTML = texto;
          capa = { ficha: null, ventana: 'otra' };
        },
        /** Abre la ficha de un banco. */
        abrirFicha(id: string) { capa = { ficha: { kind: 'banco', id }, ventana: null }; },
        fichaAbierta: () => capa?.ficha?.id,
        alTeclado: () => alTeclado,
        /** Las veces que se le ha dicho al asistente que mire quién está delante. */
        alAsistente: () => alAsistente,
        borrarSimulacion(key: string) {
          if (!capa) correr('abrirSimulaciones()');
          pulsar(ventana, 'data-sim-borrar', key);
        },
        /** Lo que se lee en la ventana. */
        lista: () => (capa ? textoDe(ventana.innerHTML) : ''),
        /** «Guardar y ver resultados», con los tres pasos ya elegidos. */
        personalizar(radar: Omit<MiRadar, 'complete'>) {
          correr(`Object.assign(radarSetupState, { open: true, step: 3, draft: ${JSON.stringify(radar)} }); renderRadarSetup()`);
          return pulsar(miRadar, 'data-setup-next');
        },
        pintarMiRadar: () => correr('renderRadarSetup()'),
        guardarMiRadar: () => pulsar(miRadar, 'data-setup-next'),
        empezarAPersonalizar: () => pulsar(miRadar, 'data-setup-start'),
        dejarDePersonalizar: () => pulsar(miRadar, 'data-setup-close'),
        activarAlerta: () => pulsar(miRadar, 'data-setup-alert'),
        irA: (seccion: string) => { estado.tab = seccion; },
        /** Las veces que se ha buscado con lo de Mi Radar. */
        busquedas: () => busquedas,

        /** Lo que enseña la página como guardado. */
        aLaVista: () => ({
          ciudad: correr('radarPreferences.city') as string | undefined,
          simulaciones: correr('[...savedSimulations.values()].map(({ key, base }) => `${key} ${base}`).sort().join()') as string,
          alerta: correr("radarAlert && `${radarAlert.city} ${radarAlert.active ? 'activa' : 'en pausa'}`") as string | null,
          corazones: correr('[...favSet].sort().join()') as string,
        }),
        /** Lo que se lee en la tarjeta de Mi Radar. */
        tarjeta: () => textoDe(miRadar.innerHTML),
        /** Lo que se lee en la barra de la cuenta. */
        barra: () => textoDe(`${consumo.innerHTML} ${barra.innerHTML}`),
        /** El nombre que sale al pasar por encima de «Tu cuenta». */
        deQuien: () => / title="([^"]*)"/.exec(barra.innerHTML)?.[1],
        /** Cuántas veces se ha pintado Mi Radar. Cada una quita el foco de lo que se estuviera usando en él. */
        pintadas: () => pintadas,
      };
    },
  };
}
export type Navegador = ReturnType<typeof navegador>;
export type Pestana = ReturnType<Navegador['abrir']>;
