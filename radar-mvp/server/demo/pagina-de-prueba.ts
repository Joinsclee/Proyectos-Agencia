/**
 * Una página sin navegador: lo justo del DOM para correr un guion de `public/` y
 * leer lo que pinta, con un reloj que mueve la prueba.
 *
 * Los elementos salen de los `id` del HTML de verdad. Si un guion busca uno que ya no
 * está, falla aquí igual que fallaría en la web.
 */
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { conPartes } from '../partes.js';

/** Un archivo de `public/` como lo recibe el navegador: las páginas, con su cabecera y su pie. */
export async function leerPublico(archivo: string): Promise<string> {
  const contenido = await readFile(new URL(`../public/${archivo}`, import.meta.url), 'utf8');
  return archivo.endsWith('.html') ? conPartes(contenido) : contenido;
}

/** Los guiones con los que se escribe una ficha, en el orden en que los carga la página. */
export const GUIONES_DE_LA_FICHA = [
  'nombres.js', 'regla.js', 'tarjetas.js', 'piezas.js', 'regla-viva.js', 'compra.js', 'ficha.js', 'ficha-remate.js', 'ficha-viva.js',
];
/** Lo que cuelgan esos guiones de la página: `RadarFicha`, `RadarCompra`, `RadarTarjetas`… */
export async function leerLaFicha(): Promise<Record<string, any>> {
  const contexto = vm.createContext({});
  for (const guion of GUIONES_DE_LA_FICHA) vm.runInContext(await leerPublico(guion), contexto, { filename: guion });
  return contexto;
}

/** Lo que lee una persona: sin etiquetas ni comentarios y con los espacios en su sitio. */
export const textoDe = (html: string): string => html
  .replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/g, ' ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim();

/** Las etiquetas de un HTML, con sus atributos. */
const etiquetasDe = (html: string) =>
  [...html.matchAll(/<([a-z][\w-]*)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>/gi)].map(([, nombre, resto]) => ({
    etiqueta: nombre.toLowerCase(),
    atributos: Object.fromEntries([...resto.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, a, v = '']) => [a, v])) as Record<string, string>,
  }));

type Manejador = (evento: any) => unknown;

/** Una etiqueta: lo que un guion de `public/` le pregunta y lo que le escribe. */
export interface ElementoDePrueba {
  id: string; etiqueta: string; className: string; textContent: string; innerHTML: string;
  href: string; value: string; title: string; hidden: boolean; disabled: boolean; checked: boolean; tabIndex: number;
  dataset: Record<string, string>;
  style: { setProperty(nombre: string, valor: string): void; removeProperty(nombre: string): void };
  /** Falso cuando lo quitaron de la página, a él o a quien lo contiene. */
  readonly isConnected: boolean;
  manejadores: Record<string, Manejador[]>;
  /** El elemento en cuyo `innerHTML` está escrito. */
  padre: ElementoDePrueba | null;
  classList: { add(c: string): void; remove(c: string): void; toggle(c: string, si?: boolean): void; contains(c: string): boolean };
  addEventListener(tipo: string, f: Manejador, opciones?: unknown): void;
  removeEventListener(tipo: string, f: Manejador): void;
  escuchas(tipo: string, captura: boolean): Manejador[];
  setAttribute(nombre: string, valor: string): void;
  getAttribute(nombre: string): string | null;
  removeAttribute(nombre: string): void;
  readonly firstElementChild: ElementoDePrueba | null;
  querySelector(selector: string): ElementoDePrueba | null;
  querySelectorAll(selector: string): ElementoDePrueba[];
  closest(selector: string): ElementoDePrueba | null;
  contains(otro: ElementoDePrueba | null): boolean;
  appendChild(hijo: ElementoDePrueba): void;
  remove(): void;
  focus(opciones?: { preventScroll?: boolean }): void;
  getBoundingClientRect(): { width: number; height: number };
}

/** Lo que comparten los elementos de una página. */
interface Registro {
  elementos: Map<string, ElementoDePrueba>;
  activo: ElementoDePrueba | null;
  focos: Array<{ elemento: ElementoDePrueba; opciones?: { preventScroll?: boolean } }>;
}

const PIEZA = /^(?:([a-z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]|:not\(((?:\[[^\]]*\]|[^()[\]])+)\))/i;

/**
 * Si un elemento cumple un selector. Entiende etiquetas, `#id`, `.clase`, `[atributo]`,
 * `:not(…)` y listas con comas; ante cualquier otra cosa falla, igual que un navegador
 * ante un selector mal escrito.
 */
function cumple(uno: ElementoDePrueba, selector: string): boolean {
  return selector.split(',').map((parte) => {
    let resto = parte.trim();
    let si = resto !== '';
    do {
      const pieza = PIEZA.exec(resto);
      if (!pieza) throw new SyntaxError(`'${selector}' is not a valid selector`);
      const [todo, etiqueta, id, clase, atributo, valor, no] = pieza;
      const tiene = atributo ? uno.getAttribute(atributo) : null;
      si &&= etiqueta ? uno.etiqueta === etiqueta.toLowerCase()
        : id ? uno.id === id
          : clase ? uno.classList.contains(clase)
            : atributo ? tiene !== null && (valor === undefined || tiene === valor)
              : !cumple(uno, no);
      resto = resto.slice(todo.length);
    } while (resto);
    return si;
  }).some(Boolean);
}

function crearElemento(registro: Registro, etiqueta = 'div', escritos: Record<string, string> = {}, padre: ElementoDePrueba | null = null): ElementoDePrueba {
  const atributos = new Map(Object.entries(escritos));
  const capturas = new Set<Manejador>();
  let html = '';
  let dentro: ElementoDePrueba[] = [];
  let quitado = false;
  const clases = () => uno.className.split(/\s+/).filter(Boolean);
  const uno: ElementoDePrueba = {
    id: escritos.id ?? '', etiqueta, className: escritos.class ?? '', textContent: '', href: escritos.href ?? '',
    value: escritos.value ?? '', title: escritos.title ?? '', hidden: 'hidden' in escritos, disabled: 'disabled' in escritos,
    checked: 'checked' in escritos,
    tabIndex: 0, style: { setProperty() {}, removeProperty() {} }, manejadores: {}, padre,
    get isConnected() { return !quitado && (padre?.isConnected ?? true); },
    dataset: Object.fromEntries(Object.entries(escritos).filter(([a]) => a.startsWith('data-'))
      .map(([a, v]) => [a.slice(5).replace(/-(\w)/g, (_, letra: string) => letra.toUpperCase()), v])),
    get innerHTML() { return html; },
    set innerHTML(nuevo: string) {
      html = String(nuevo);
      dentro = etiquetasDe(html).map(({ etiqueta: nombre, atributos: suyos }) => crearElemento(registro, nombre, suyos, uno));
    },
    classList: {
      add: (c) => { if (!clases().includes(c)) uno.className = [...clases(), c].join(' '); },
      remove: (c) => { uno.className = clases().filter((otra) => otra !== c).join(' '); },
      toggle: (c, si = !clases().includes(c)) => uno.classList[si ? 'add' : 'remove'](c),
      contains: (c) => clases().includes(c),
    },
    addEventListener(tipo, f, opciones) {
      (uno.manejadores[tipo] ??= []).push(f);
      if (opciones === true || (opciones as { capture?: boolean } | undefined)?.capture) capturas.add(f);
    },
    removeEventListener(tipo, f) { uno.manejadores[tipo] = (uno.manejadores[tipo] ?? []).filter((otro) => otro !== f); },
    escuchas: (tipo, captura) => (uno.manejadores[tipo] ?? []).filter((f) => capturas.has(f) === captura),
    setAttribute(nombre, valor) { atributos.set(nombre, String(valor)); },
    getAttribute: (nombre) => atributos.get(nombre) ?? null,
    removeAttribute(nombre) { atributos.delete(nombre); },
    get firstElementChild() { return dentro[0] ?? null; },
    querySelector: (selector) => uno.querySelectorAll(selector)[0] ?? null,
    querySelectorAll: (selector) => dentro.filter((otro) => cumple(otro, selector)),
    closest: (selector) => (cumple(uno, selector) ? uno : padre?.closest(selector) ?? null),
    contains: (otro) => otro === uno || (!!otro && dentro.includes(otro)),
    appendChild(hijo) { if (hijo.id) registro.elementos.set(hijo.id, hijo); },
    remove() {
      quitado = true;
      registro.elementos.delete(uno.id);
      if (uno.contains(registro.activo)) registro.activo = null;
    },
    focus(opciones) { registro.focos.push({ elemento: uno, opciones }); registro.activo = uno; },
    getBoundingClientRect: () => ({ width: 0, height: 0 }),
  };
  return uno;
}

/** Un `cuerpo` de texto se lee como tal: con HTML, `json()` falla igual que en el navegador. */
export interface Respuesta { status?: number; cuerpo: unknown }

/** Un token como los de Supabase: lo que dice quién es va dentro, en `sub`. */
export const tokenDe = (persona: string, vuelta = 1): string =>
  ['e30', Buffer.from(JSON.stringify({ sub: persona, vuelta, name: 'Íñigo Ñáñez' })).toString('base64url'), 'firma'].join('.');

export interface OpcionesDePagina {
  /** El HTML del que salen los elementos. */
  html: string;
  /** Los guiones, en el orden en que los carga la página. */
  guiones: string[];
  direccion?: string;
  token?: string | null;
  /** Lo demás que ya había en el navegador. */
  guardado?: Record<string, string>;
  /** Qué contesta el servidor a cada ruta. */
  responder?: (ruta: string, peticion: RequestInit) => Respuesta | Promise<Respuesta>;
  /** Lo que dejó puesto otro guion que aquí no se puede correr: el del mapa necesita un navegador. */
  globales?: Record<string, unknown>;
}

export async function abrirPagina({ html, guiones, direccion = '/', token = null, guardado = {}, responder, globales = {} }: OpcionesDePagina) {
  const registro: Registro = { elementos: new Map(), activo: null, focos: [] };
  const { elementos } = registro;
  const pagina = await leerPublico(html);
  const almacen = new Map(Object.entries({ ...(token ? { radar_token: token } : {}), ...guardado }));
  const escritos = etiquetasDe(pagina).map(({ etiqueta, atributos }) => crearElemento(registro, etiqueta, atributos));
  for (const uno of escritos) if (uno.id) elementos.set(uno.id, uno);
  const peticiones: string[] = [];
  const destinos: string[] = [];
  const pestana = new Map<string, string>();
  const pendientes: Array<{ cuando: number; f: () => void; n: number }> = [];
  let reloj = Date.UTC(2026, 11, 27, 15);

  const pedir = async (ruta: string, peticion: RequestInit = {}) => {
    peticiones.push(ruta);
    const cortada = new Promise<never>((_, cortar) => {
      peticion.signal?.addEventListener('abort', () => cortar(peticion.signal?.reason));
    });
    const { status = 200, cuerpo } = await Promise.race([
      responder?.(ruta, peticion) ?? { status: 404, cuerpo: { ok: false } }, cortada,
    ]);
    return { ok: status < 400, status, json: async () => (typeof cuerpo === 'string' ? JSON.parse(cuerpo) : cuerpo) };
  };
  const url = new URL(direccion, 'https://radar.example');
  const documento = crearElemento(registro);
  const cuerpo = crearElemento(registro, 'body');
  Object.defineProperty(documento, 'activeElement', { get: () => registro.activo ?? cuerpo });
  const contexto = vm.createContext({
    ...globales,
    document: Object.assign(documento, {
      getElementById: (id: string) => elementos.get(id) ?? null,
      querySelector: (selector: string) => escritos.find((uno) => uno.isConnected && cumple(uno, selector)) ?? null,
      querySelectorAll: (selector: string) => escritos.filter((uno) => uno.isConnected && cumple(uno, selector)),
      createElement: (etiqueta: string) => crearElemento(registro, etiqueta),
      body: cuerpo,
      cookie: '',
    }),
    location: { href: url.href, origin: url.origin, pathname: url.pathname, search: url.search, reload() {}, replace(a: string) { destinos.push(a); } },
    sessionStorage: { getItem: (clave: string) => pestana.get(clave) ?? null, setItem(clave: string, valor: string) { pestana.set(clave, valor); } },
    localStorage: {
      getItem: (clave: string) => almacen.get(clave) ?? null,
      setItem(clave: string, valor: string) { almacen.set(clave, String(valor)); },
      removeItem(clave: string) { almacen.delete(clave); },
    },
    fetch: pedir,
    URL, URLSearchParams, AbortController, atob, console,
    // Sin hojas de estilo nada está fijo ni escondido por ellas.
    getComputedStyle: () => ({ position: 'static', display: 'block' }),
    addEventListener() {},
    setTimeout: (f: () => void, espera = 0) => pendientes.push({ cuando: reloj + espera, f, n: pendientes.length }),
    clearTimeout(n: number) { const uno = pendientes[n - 1]; if (uno) uno.cuando = Infinity; },
  });
  vm.runInContext(`window = globalThis; Date = class extends Date {
    constructor(...a) { super(...(a.length ? a : [Date.now()])); } static now() { return __ahora(); } };`,
  Object.assign(contexto, { __ahora: () => reloj }));
  // La sesión va siempre que la página la cargue: lo que se pide pasa por ella.
  const conSesion = pagina.includes('src="/sesion.js"') ? ['sesion.js', ...guiones] : guiones;
  for (const guion of conSesion) vm.runInContext(await leerPublico(guion), contexto, { filename: guion });

  /** Deja que terminen las promesas que ya no esperan a nada. */
  const asentar = async () => { for (let i = 0; i < 12; i += 1) await new Promise((listo) => setImmediate(listo)); };
  await asentar();

  /** Un suceso baja desde el documento hasta donde ocurre y vuelve a subir, salvo que alguien lo pare. */
  const lanzar = (tipo: string, donde: ElementoDePrueba, extra: Record<string, unknown> = {}) => {
    const suceso = {
      ...extra, type: tipo, target: donde, defaultPrevented: false, parado: false,
      preventDefault() { suceso.defaultPrevented = true; },
      stopPropagation() { suceso.parado = true; },
    };
    const camino = [donde, ...(donde.padre ? [donde.padre] : []), documento as ElementoDePrueba];
    const turnos = [...[...camino].reverse().map((e) => [e, true] as const), ...camino.map((e) => [e, false] as const)];
    for (const [quien, captura] of turnos) {
      if (suceso.parado) break;
      for (const f of quien.escuchas(tipo, captura)) f(suceso);
    }
    return suceso;
  };
  return {
    peticiones, asentar,
    /** A qué páginas mandó, en orden. */
    destinos,
    /** Lo guardado solo para esta pestaña. */
    pestana,
    /** Cada vez que un guion mueve el foco, en orden. */
    focos: registro.focos,
    /** Dónde está el foco ahora. */
    activo: () => registro.activo,
    /** Si hay algo en pantalla con ese `id`. */
    hay: (id: string) => elementos.has(id),
    /** Un elemento suelto de la página, a partir de su HTML. */
    poner(fragmento: string): ElementoDePrueba {
      const caja = crearElemento(registro);
      caja.innerHTML = fragmento;
      return caja.querySelectorAll(':not(#ninguno)')[0];
    },
    pulsar: (elemento: ElementoDePrueba) => lanzar('click', elemento),
    /** Pulsa una tecla donde esté el foco. */
    tecla: (key: string, extra: { shiftKey?: boolean } = {}) => lanzar('keydown', registro.activo ?? cuerpo, { key, shiftKey: false, ...extra }),
    contexto: contexto as Record<string, any>,
    /** Lo que hay guardado en el navegador, que la prueba también puede cambiar. */
    guardado: almacen,
    el: (id: string) => { const uno = elementos.get(id); if (!uno) throw new Error(`no hay #${id}`); return uno; },
    /** Mueve el reloj y corre, en orden, lo que venza por el camino. */
    async avanzar(ms: number) {
      const hasta = reloj + ms;
      for (;;) {
        const [turno] = pendientes.filter((p) => p.cuando <= hasta).sort((a, b) => a.cuando - b.cuando || a.n - b.n);
        if (!turno) break;
        reloj = Math.max(reloj, turno.cuando);
        turno.cuando = Infinity;
        turno.f();
        await asentar();
      }
      reloj = hasta;
    },
  };
}
