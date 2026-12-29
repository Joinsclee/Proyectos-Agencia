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
import { abrirPanel, alLlegar } from './demo/panel-de-prueba.js';

test('el orden se lee siempre en español, se venga de donde se venga', async () => {
  const p = await abrirPanel();
  const ordenes = new Map<string, Array<{ value: string; textContent: string }>>();
  for (const seccion of ['portal', 'bancos', 'remates']) {
    await p.ir(seccion);
    ordenes.set(seccion, p.lista('f-order').options);
  }
  for (const [desde, deAqui] of ordenes) {
    for (const [hasta, deAlli] of ordenes) {
      for (const { value, textContent } of deAqui) {
        await p.ir('home');
        await p.ir(desde);
        p.cambiar('f-order', value);
        await p.ir(hasta);
        const tambienAlli = deAlli.some((o) => o.value === value);
        assert.equal(
          p.lista('f-order').seLee, tambienAlli ? textContent : deAlli[0].textContent,
          `de ${desde} a ${hasta} con «${textContent}»`,
        );
      }
    }
  }
});

test('un orden que no existe, escrito en la dirección, deja el de la sección', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=remates&order=precio_asc');
  assert.equal(p.lista('f-order').seLee, 'Audiencia próxima');
});

test('el banco que vende no se busca como si demandara, y la ciudad sí viaja', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=bancos&bank=aval&city=popayan');
  await p.ir('remates');
  await alLlegar();
  assert.equal(p.lista('f-bank').seLee, 'Todos los demandantes');
  // Aunque allí no haya ninguno: quitarla sin avisar enseñaría el país entero.
  assert.equal(p.ciudad.seLee, 'Popayán');

  p.cambiar('f-bank', '1');
  await p.ir('bancos');
  await alLlegar();
  assert.equal(p.busquedas.at(-1), 'tab=bancos&city=popayan');
});

test('un enlace guardado conserva su banco aunque hoy no tenga nada, y volver a pulsar la sección también', async () => {
  const p = await abrirPanel();
  await p.abrirEnlace('?tab=bancos&bank=aval');
  await alLlegar();
  assert.equal(p.lista('f-bank').value, 'aval');
  await p.ir('bancos');
  assert.equal(p.busquedas.at(-1), 'tab=bancos&bank=aval');
});
