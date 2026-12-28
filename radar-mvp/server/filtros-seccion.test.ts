/**
 * Lo que la persona eligió la acompaña al pasar de una sección a otra, salvo lo que allí
 * significa otra cosa.
 *
 * Remates se ordena por audiencia o por postura, y su «banco» es quien demanda, no quien
 * vende. Con «Precio menor» el desplegable decía «Precio_asc»; con «Aval» elegido en
 * Bancos, Remates salía vacío.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { leerPublico } from './demo/pagina-de-prueba.js';
import { nombreDeCiudad } from './nombres.js';

type Opcion = [valor: string, texto: string];

/** Un desplegable como el del navegador: solo se queda con un valor que esté en su lista. */
function desplegable(opciones: Opcion[]) {
  const options = opciones.map(([value, textContent]) => ({ value, textContent }));
  let elegida = 0;
  return {
    tagName: 'SELECT',
    options,
    get value() { return options[elegida]?.value ?? ''; },
    set value(valor: string) { elegida = options.findIndex((o) => o.value === valor); },
    get seLee() { return options[elegida]?.textContent ?? ''; },
    appendChild(opcion: { value: string; textContent: string }) { options.push(opcion); },
  };
}
type Panel = Record<string, ReturnType<typeof desplegable>>;

/** Lo de `app.js` que decide qué viaja, con un panel de filtros en lugar de la página. */
async function abrirSeccion(panel: Panel) {
  const app = await leerPublico('app.js');
  const trozo = (patron: RegExp) => patron.exec(app)?.[0] ?? assert.fail(`app.js ya no trae ${patron}`);
  const contexto = vm.createContext({
    $: (id: string) => panel[id] ?? null,
    document: { createElement: () => ({ value: '', textContent: '' }) },
    nombreCiudad: nombreDeCiudad, nombreLugar: String, typeLbl: String, srcLbl: String, cap: String,
    repopZones: async () => {}, updateFilterCount() {},
  });
  vm.runInContext([
    trozo(/^const ORDERS = \{[\s\S]*?^\};/m),
    trozo(/^const LECTURA_DE_FILTRO = .*$/m),
    trozo(/^function loOfrece\([\s\S]*?^\}/m),
    trozo(/^function restaurarValorDeFiltro\([\s\S]*?^\}/m),
    trozo(/^async function restaurarFiltrosCompatibles\([\s\S]*?^\}/m),
    'this.ORDERS = ORDERS;',
  ].join('\n'), contexto);
  return contexto as {
    ORDERS: Record<string, Opcion[]>;
    restaurarFiltrosCompatibles(previos: Map<string, string>): Promise<void>;
    restaurarValorDeFiltro(id: string, valor: string): void;
  };
}

test('el orden se lee siempre en español, se venga de donde se venga', async () => {
  const { ORDERS } = await abrirSeccion({});
  const secciones = ['portal', 'bancos', 'remates'];
  for (const desde of secciones) {
    for (const hasta of secciones) {
      for (const [elegido, texto] of ORDERS[desde]) {
        const panel = { 'f-order': desplegable(ORDERS[hasta]) };
        await (await abrirSeccion(panel)).restaurarFiltrosCompatibles(new Map([['f-order', elegido]]));
        const tambienAlli = ORDERS[hasta].some(([valor]) => valor === elegido);
        assert.equal(
          panel['f-order'].seLee, tambienAlli ? texto : ORDERS[hasta][0][1],
          `de ${desde} a ${hasta} con «${texto}»`,
        );
      }
    }
  }
});

test('un orden que no existe, escrito en la dirección, deja el de la sección', async () => {
  const panel = { 'f-order': desplegable([['auction_asc', 'Audiencia próxima'], ['min_asc', 'Postura menor']]) };
  (await abrirSeccion(panel)).restaurarValorDeFiltro('f-order', 'precio_asc');
  assert.equal(panel['f-order'].seLee, 'Audiencia próxima');
});

test('el banco que vende no se busca como si demandara, y la ciudad sí viaja', async () => {
  const enRemates = () => ({
    'f-bank': desplegable([['', 'Todos los demandantes'], ['1', 'Solo bancos (todos)'], ['Banco de ejemplo', 'Banco de ejemplo (3)']]),
    'f-city': desplegable([['', 'Todas'], ['cali', 'Cali']]),
  });
  const panel = enRemates();
  await (await abrirSeccion(panel)).restaurarFiltrosCompatibles(new Map([['f-bank', 'aval'], ['f-city', 'popayan']]));
  assert.equal(panel['f-bank'].seLee, 'Todos los demandantes');
  // Aunque allí no haya ninguno: quitarla sin avisar enseñaría el país entero.
  assert.equal(panel['f-city'].seLee, 'Popayán');

  const enBancos = { 'f-bank': desplegable([['', 'Todos los bancos'], ['aval', 'Aval (9)']]) };
  await (await abrirSeccion(enBancos)).restaurarFiltrosCompatibles(new Map([['f-bank', '1']]));
  assert.equal(enBancos['f-bank'].seLee, 'Todos los bancos');

  // Un enlace guardado sí conserva su banco, aunque hoy no tenga nada publicado.
  const delEnlace = { 'f-bank': desplegable([['', 'Todos los bancos']]) };
  (await abrirSeccion(delEnlace)).restaurarValorDeFiltro('f-bank', 'aval');
  assert.equal(delEnlace['f-bank'].value, 'aval');
});
