/**
 * La cabecera y el pie de todas las páginas: Planes, los términos y a quién escribirle.
 *
 * En el celular y sin cuenta no había forma de llegar a Planes. Y el contacto lo pone una
 * variable: mientras no exista no se enseña nada en su lugar.
 */
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { abrirPagina, leerPublico } from './demo/pagina-de-prueba.js';
import { arrancarServidor } from './demo/servidor-de-prueba.js';

/** Todas menos `auth-callback`, que solo se ve el instante que tarda en entrar la sesión. */
const paginas = (await readdir(new URL('./public/', import.meta.url)))
  .filter((nombre) => nombre.endsWith('.html') && nombre !== 'auth-callback.html');

test('desde el pie de cualquier página se llega a Planes y a los términos, sin esperar a ningún guion', async () => {
  assert.ok(paginas.includes('index.html') && paginas.includes('login.html'));
  for (const pagina of paginas) {
    const [pie = ''] = /<footer[\s\S]*<\/footer>/.exec(await leerPublico(pagina)) ?? [];
    assert.match(pie, /<a [^>]*href="\/planes">Planes<\/a>/, `${pagina}: sin Planes en el pie`);
    assert.match(pie, /<a [^>]*href="\/terminos">Términos/, `${pagina}: sin los términos en el pie`);
  }
});

test('todas las páginas llevan la misma cabecera, escrita una sola vez, menos crear cuenta', async () => {
  const carpeta = new URL('./public/', import.meta.url);
  const cabeceras = new Set<string>();
  // Crear cuenta e ingresar llevan solo el logotipo: ahí no hay nada más que hacer.
  for (const pagina of paginas.filter((nombre) => nombre !== 'login.html')) {
    const suyo = await readFile(new URL(pagina, carpeta), 'utf8');
    assert.doesNotMatch(suyo, /class="[^"]*\b(?:cuenta-bar|tabs-bar)\b/, `${pagina}: tiene su propia cabecera`);
    assert.equal(suyo.split('<!--CABECERA-->').length, 2, `${pagina}: la cabecera va una vez`);
    const [cabecera = ''] = /<header[^>]*cabecera[\s\S]*?<\/header>/.exec(await leerPublico(pagina)) ?? [];
    assert.ok(cabecera, `${pagina}: se sirve sin cabecera`);
    cabeceras.add(cabecera);
  }
  assert.equal(cabeceras.size, 1);
});

/** Abre una página con ese contacto configurado y devuelve sus enlaces de ayuda. */
async function ayudaEn(html: string, ayudaUrl: string | null, responde = true) {
  const pagina = await abrirPagina({
    html,
    guiones: ['marco.js'],
    responder: (ruta) => {
      assert.equal(ruta, '/api/config');
      if (!responde) throw new TypeError('Failed to fetch');
      return { cuerpo: { ayudaUrl } };
    },
  });
  return ['ayuda-pie', 'ayuda-pago'].filter((id) => pagina.hay(id)).map((id) => pagina.el(id));
}

test('sin un contacto, ninguna página ofrece ayuda', async () => {
  for (const html of paginas) {
    for (const responde of [true, false]) {
      const enlaces = await ayudaEn(html, null, responde);
      assert.ok(enlaces.length, `${html}: no tiene dónde poner la ayuda`);
      for (const enlace of enlaces) assert.equal(enlace.hidden, true, `${html}: enseña una ayuda que no lleva a nadie`);
    }
  }
});

test('con un contacto, sale en el pie de todas y en la confirmación de pago', async () => {
  const correo = 'mailto:ayuda@radar.example';
  for (const html of paginas) {
    assert.match(await leerPublico(html), /<script src="\/marco\.js"><\/script>/, `${html} no carga marco.js`);
    const enlaces = await ayudaEn(html, correo);
    assert.deepEqual(enlaces.map((e) => e.id), html === 'pago.html' ? ['ayuda-pie', 'ayuda-pago'] : ['ayuda-pie'], html);
    for (const enlace of enlaces) {
      assert.equal(enlace.hidden, false, html);
      assert.equal(enlace.href, correo, html);
    }
  }
});

test('escribir por una web abre otra pestaña, y por correo no deja una en blanco', async () => {
  const [web] = (await ayudaEn('pago.html', 'https://wa.me/570000000000')).slice(-1);
  assert.equal(web.id, 'ayuda-pago');
  assert.equal(web.getAttribute('target'), '_blank', 'se pierde la confirmación de pago');
  assert.match(web.getAttribute('rel') ?? '', /noopener/);
  const [correo] = (await ayudaEn('pago.html', 'mailto:ayuda@radar.example')).slice(-1);
  assert.equal(correo.getAttribute('target'), null);
});

test('el servidor publica el contacto, y sin configurarlo dice que no hay', async () => {
  const [con, sin] = await Promise.all([
    arrancarServidor('elegir', { RADAR_AYUDA_URL: 'https://wa.me/570000000000' }),
    arrancarServidor('elegir'),
  ]);
  try {
    const [ayuda, nada] = await Promise.all([con, sin].map(async ({ url }) => (await (await fetch(`${url}/api/config`)).json()).ayudaUrl));
    assert.equal(ayuda, 'https://wa.me/570000000000');
    assert.equal(nada, null);
  } finally {
    await Promise.all([con.parar(), sin.parar()]);
  }
});

test('un contacto que no es una página segura ni un correo no deja arrancar', async () => {
  await Promise.all(['javascript:alert(1)', 'http://ayuda.radar.example'].map((valor) => assert.rejects(
    arrancarServidor('elegir', { RADAR_AYUDA_URL: valor }).then((servidor) => servidor.parar()),
    /RADAR_AYUDA_URL/,
    valor,
  )));
});
