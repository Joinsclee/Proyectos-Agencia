/**
 * La lista de barrios ayuda a acotar, pero buscar no puede depender de ella.
 *
 * La búsqueda iba detrás: al recargar con una ciudad puesta, si la lista tardaba la pantalla
 * se quedaba en «Preparando el portal…», y si se caía no salía de ahí nunca.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { leerPublico } from './demo/pagina-de-prueba.js';

/** Un desplegable como el del navegador: al cambiarle la lista se pierde lo elegido. */
function desplegable(...valores: string[]) {
  let options: Array<{ value: string; textContent: string }> = [];
  let elegida = 0;
  const sel = {
    tagName: 'SELECT',
    disabled: true,
    dataset: {} as Record<string, string>,
    get options() { return options; },
    get value() { return options[elegida]?.value ?? ''; },
    set value(valor: string) { elegida = options.findIndex((o) => o.value === valor); },
    get seLee() { return options[elegida]?.textContent ?? ''; },
    set innerHTML(html: string) {
      options = [...html.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)]
        .map(([, value, textContent]) => ({ value, textContent }));
      elegida = 0;
    },
    appendChild(opcion: { value: string; textContent: string }) { options.push(opcion); },
  };
  sel.innerHTML = valores.map((v) => `<option value="${v}">${v}</option>`).join('');
  return sel;
}

const conBarrios = (...zones: string[]) => Response.json({ zones });
const paginaDeError = () => new Response('<html>Service is not reachable</html>', { status: 502 });
const nunca = () => new Promise<Response>(() => {});
/** Deja que terminen las respuestas que ya llegaron. */
const alLlegar = () => new Promise((listo) => setTimeout(listo, 5));

/** Los filtros de Portales con el código de `app.js`, y la red en manos de la prueba. */
async function filtrosDePortales(responder: (ciudad: string) => Response | Promise<Response>) {
  const app = await leerPublico('app.js');
  const trozo = (patron: RegExp) => patron.exec(app)?.[0] ?? assert.fail(`app.js ya no trae ${patron}`);
  const panel: Record<string, ReturnType<typeof desplegable>> = {
    'f-city': desplegable('', 'medellin', 'cali'),
    'f-zone': desplegable(''),
  };
  const pedidas: string[] = [];
  const contexto = vm.createContext({
    $: (id: string) => panel[id] ?? null,
    document: { createElement: () => ({ value: '', textContent: '' }) },
    window: { __radarUrlEstado: { CONTROLES: [['f-city', 'city'], ['f-zone', 'zone']] } },
    state: { tab: 'portal' },
    nombreCiudad: String, nombreLugar: String, typeLbl: String, srcLbl: String, cap: String, esc: String,
    updateFilterCount() {}, console: { warn() {} }, AbortSignal,
    fetch: async (ruta: string) => {
      const ciudad = new URL(ruta, 'http://radar.test').searchParams.get('city') ?? '';
      pedidas.push(ciudad);
      return responder(ciudad);
    },
  });
  vm.runInContext([
    'let estadoUrlPendiente = null;',
    trozo(/^const LECTURA_DE_FILTRO = .*$/m),
    trozo(/^function loOfrece\([\s\S]*?^\}/m),
    trozo(/^function restaurarValorDeFiltro\([\s\S]*?^\}/m),
    trozo(/^const barriosPorCiudad = .*$/m),
    trozo(/^function pedirBarrios\([\s\S]*?^\}/m),
    trozo(/^function repopZones\([\s\S]*?^\}/m),
    trozo(/^function reintentarBarrios\([\s\S]*?^\}/m),
    trozo(/^function restaurarFiltrosCompatibles\([\s\S]*?^\}/m),
    trozo(/^function aplicarEstadoDeLaUrl\([\s\S]*?^\}/m),
  ].join('\n'), contexto);
  return {
    ciudad: panel['f-city'], barrio: panel['f-zone'], pedidas,
    ...contexto as unknown as {
      repopZones(ciudad: string, barrio?: string): void;
      reintentarBarrios(): void;
      restaurarFiltrosCompatibles(previos: Map<string, string>): void;
      aplicarEstadoDeLaUrl(estado: { filtros: Record<string, string> }): void;
    },
  };
}

test('un enlace con ciudad y barrio se puede buscar sin esperar a la lista', async () => {
  const p = await filtrosDePortales(nunca);
  p.aplicarEstadoDeLaUrl({ filtros: { city: 'medellin', zone: 'laureles' } });
  // Sin `await`: es lo que lee la búsqueda, que sale en la línea siguiente.
  assert.deepEqual([p.ciudad.value, p.barrio.value], ['medellin', 'laureles']);
});

test('al llegar la lista se conserva el barrio, y si ya lo quitaron no vuelve', async () => {
  const p = await filtrosDePortales(() => conBarrios('belen', 'laureles'));
  p.aplicarEstadoDeLaUrl({ filtros: { city: 'medellin', zone: 'laureles' } });
  await alLlegar();
  assert.deepEqual([p.barrio.value, p.barrio.options.length, p.barrio.disabled], ['laureles', 3, false]);

  const otra = await filtrosDePortales(() => conBarrios('belen', 'laureles'));
  otra.aplicarEstadoDeLaUrl({ filtros: { city: 'medellin', zone: 'laureles' } });
  otra.barrio.value = '';
  await alLlegar();
  assert.equal(otra.barrio.seLee, 'Todos los barrios');
});

test('al cambiar de ciudad, el barrio de la anterior se quita al momento', async () => {
  const p = await filtrosDePortales(nunca);
  p.aplicarEstadoDeLaUrl({ filtros: { city: 'medellin', zone: 'laureles' } });
  p.ciudad.value = 'cali';
  p.repopZones('cali');
  // Con él puesto se buscaba «Laureles» en Cali, y salía «Sin resultados».
  assert.equal(p.barrio.value, '');
});

test('los barrios de una ciudad que ya no está puesta no se pintan', async () => {
  let soltarMedellin = (_: Response) => {};
  const p = await filtrosDePortales((ciudad) => (ciudad === 'cali'
    ? conBarrios('granada')
    : new Promise((llega) => { soltarMedellin = llega; })));
  p.ciudad.value = 'medellin'; p.repopZones('medellin');
  p.ciudad.value = 'cali'; p.repopZones('cali');
  await alLlegar();
  soltarMedellin(conBarrios('laureles'));
  await alLlegar();
  assert.deepEqual(p.barrio.options.map((o) => o.value), ['', 'granada']);
});

test('si la lista se cae lo dice, y el barrio que venía puesto se puede quitar', async () => {
  const p = await filtrosDePortales(paginaDeError);
  p.ciudad.value = 'medellin'; p.repopZones('medellin');
  await alLlegar();
  assert.deepEqual([p.barrio.seLee, p.barrio.disabled], ['Barrios no disponibles', true]);

  p.repopZones('medellin', 'laureles');
  await alLlegar();
  assert.deepEqual([p.barrio.value, p.barrio.disabled], ['laureles', false]);
});

test('la búsqueda siguiente vuelve a pedir la lista que se cayó, y solo esa', async () => {
  let caida = true;
  const p = await filtrosDePortales(() => (caida ? paginaDeError() : conBarrios('belen', 'laureles')));
  p.ciudad.value = 'medellin'; p.repopZones('medellin', 'laureles');
  await alLlegar();
  caida = false;
  p.reintentarBarrios();
  await alLlegar();
  assert.deepEqual([p.barrio.value, p.barrio.options.length], ['laureles', 3]);
  p.reintentarBarrios();
  assert.deepEqual(p.pedidas, ['medellin', 'medellin']);
});

test('al entrar en Portales con una ciudad ya elegida se ofrecen sus barrios, pedidos una sola vez', async () => {
  const p = await filtrosDePortales(() => conBarrios('belen', 'laureles'));
  // Desde Bancos no viaja ningún barrio, y el desplegable se quedaba en «Elige una ciudad primero».
  p.restaurarFiltrosCompatibles(new Map([['f-city', 'medellin']]));
  p.restaurarFiltrosCompatibles(new Map([['f-city', 'medellin']]));
  await alLlegar();
  assert.equal(p.barrio.options.length, 3);
  assert.deepEqual(p.pedidas, ['medellin']);
});
