import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { leerPublico } from './demo/pagina-de-prueba.js';

/** Las páginas se leen como las recibe el navegador, con su cabecera y su pie. */
const readProjectFile = (path: string): Promise<string> => (path.startsWith('server/public/')
  ? leerPublico(path.slice('server/public/'.length))
  : readFile(new URL(`../${path}`, import.meta.url), 'utf8'));

const GUIONES_DE_LA_APP = [
  'app.js', 'asistente.js', 'compra.js', 'cookies.js', 'ficha.js', 'ficha-remate.js', 'ficha-viva.js', 'mapa.js', 'marco.js', 'nombres.js', 'piezas.js', 'regla.js',
  'regla-viva.js', 'tarjetas.js', 'tour.js', 'visor.js',
];
const guiones = await Promise.all(GUIONES_DE_LA_APP.map(async (archivo) => [archivo, await readProjectFile(`server/public/${archivo}`)] as const));

test('cada icono que se usa está en la página, y cada uno que está se usa', async () => {
  const html = await readProjectFile('server/public/index.html');
  const puestos = [...html.matchAll(/<symbol id="([is]-[\w-]+)"/g)].map(([, id]) => id);
  const todo = [html, ...guiones.map(([, guion]) => guion)].join('\n');

  const directos = [...todo.matchAll(/href="#([is]-[\w-]+)"/g)].map(([, id]) => id);
  const conNombre = [...todo.matchAll(/\bicono\('([\w-]+)'/g)].map(([, nombre]) => `s-${nombre}`);
  const deAntes = [...todo.matchAll(/\bic\('([\w-]+)'/g)].map(([, nombre]) => `i-${nombre}`);
  assert.deepEqual([...new Set([...directos, ...conNombre, ...deAntes])].filter((id) => !puestos.includes(id)), [], 'se pide un icono que no está');
  // Algunos se eligen por su nombre desde una lista («icono: 'bank'»).
  assert.deepEqual(puestos.filter((id) => !directos.includes(id) && !todo.includes(`'${id.slice(2)}'`)), [], 'hay iconos que nadie usa');
});

test('sin emojis que dependan del sistema, y el pago con sus iconos de Reicon', async () => {
  const [paymentHtml, paymentJs, paymentStyles, notices] = await Promise.all([
    readProjectFile('server/public/pago.html'),
    readProjectFile('server/public/pago.js'),
    readProjectFile('server/public/paginas.css'),
    readProjectFile('THIRD_PARTY_NOTICES.md'),
  ]);
  for (const [archivo, guion] of guiones) assert.doesNotMatch(guion, /[✅⚠️🔎🟢🟡🟠]/u, archivo);
  assert.match(paymentHtml, /payment-spinner/);
  assert.match(paymentJs, /PAYMENT_ICONS/);
  assert.doesNotMatch(paymentJs, /icon\.textContent/);
  assert.match(paymentStyles, /@keyframes payment-spin/);
  assert.match(notices, /Reicon 1\.1\.103/);
  assert.match(notices, /MIT License/);
});

test('el botón de comunidad no se pinta si no hay comunidad a la que ir', async () => {
  const [html, css, app, index] = await Promise.all([
    readProjectFile('server/public/index.html'),
    readProjectFile('server/public/sistema.css'),
    readProjectFile('server/public/marco.js'),
    readProjectFile('server/index.ts'),
  ]);

  // Nace oculto y solo lo enciende la configuración. Un icono que lleva a `#`
  // es peor que no tener icono.
  assert.match(html, /id="comunidad-link"[\s\S]{0,400}?hidden/, 'el botón nace oculto');
  assert.match(app, /config\.comunidadUrl/, 'quien lo enciende es /api/config, no el HTML');
  assert.match(index, /comunidadUrl: env\.RADAR_COMUNIDAD_URL/, 'la URL viene del entorno');

  // Y la regla que hace que «oculto» signifique oculto.
  //
  // Cualquier clase que declare `display` GANA al `display: none` que el navegador aplica
  // por defecto a [hidden]. Sin esta regla el botón se vería igual, apuntando a `#`. Ya
  // mordió dos veces, y por eso ahora vale para toda la página y no clase por clase.
  assert.match(css, /^\[hidden\]\s*\{\s*display:\s*none\s*!important/m, 'sin esto, [hidden] no oculta nada');

  // Los dos logotipos llevan al inicio.
  assert.match(html, /<a class="cuenta-marca" href="\/"/, 'pulsar el logotipo tiene que llevar al inicio');
});

test('los acuerdos de la reunión que se pierden sin hacer ruido', async () => {
  const [html, css, app] = await Promise.all([
    readProjectFile('server/public/index.html'),
    readProjectFile('server/public/sistema.css'),
    readProjectFile('server/public/marco.js'),
  ]);

  // ── El sello de beta ──
  // «Es importante porque eso nos valida los posibles detalles que surjan.» Un
  // fallo bajo un sello de beta es algo esperado; el mismo fallo sin él es una
  // decepción, y quien se decepciona se va callado en vez de reportarlo.
  assert.match(html, /class="sello-beta"/, 'el sello de beta se pidió en la reunión');
  assert.ok(
    html.indexOf('sello-beta') > html.indexOf('cuenta-marca'),
    'va pegado al nombre del producto, no flotando en una esquina',
  );

  // ── «Aprende con Andrés Giraldo» ──
  // El logotipo del socio hace de botón, y por eso tuvo que salir de la esquina
  // superior izquierda: ahí todo el mundo espera que un clic devuelva al inicio.
  assert.match(html, /id="aprende-btn"/);
  assert.ok(
    html.indexOf('aprende-btn') > html.indexOf('id="nav-right"'),
    'el logotipo del socio va en la barra derecha; la esquina izquierda es del producto',
  );
  assert.match(html, /class="aprende-eyebrow"/, '«Aprende con» es lo que convierte una firma en una invitación');
  assert.doesNotMatch(
    css,
    /\.aprende-eyebrow\s*\{\s*display:\s*none/,
    'sin el rótulo el botón dice solo «Andrés Giraldo», que no se lee como algo que se pulsa',
  );
  assert.match(html, /<button[^>]*id="aprende-btn"[^>]*\shidden/, 'nace oculto hasta que haya un destino');
  assert.match(app, /montarMenuDeFormacion/, 'lo enciende /api/config, no el HTML');

  // ── El copy que Andrés pidió cambiar ──
  // «Mediana» es palabra de estadístico, y es la cifra contra la que se mide
  // todo: si esa no se entiende, no se entiende ni el porcentaje ni las
  // estrellas. La mediana se sigue calculando; cambia cómo se llama en pantalla.
  //
  // Y se comprueba en TODAS las superficies, no solo en app.js. La primera
  // versión de esta prueba enunciaba la regla en términos amplios —«a la vista
  // del usuario»— y la ataba a un solo archivo; el barrido dejó cuatro
  // «medianas» vivas en el reporte descargable, una en el aviso que manda el
  // servidor y una instrucción al modelo cuyo texto libre se pinta en la ficha.
  // Una prueba cuyo alcance es más estrecho que su propia afirmación da una
  // seguridad que no tiene.
  const superficies = [
    ...guiones.map(([archivo, guion]) => [`server/public/${archivo}`, guion]),
    ['server/reporte.ts', await readProjectFile('server/reporte.ts')],
    ['server/analysis.ts', await readProjectFile('server/analysis.ts')],
  ];
  const conMediana: string[] = [];
  for (const [ruta, fuente] of superficies) {
    // Los bloques /* … */ se blanquean CONSERVANDO los saltos de línea, para que
    // el número de línea del hallazgo siga siendo el del archivo. Hace falta
    // hacerlo sobre la fuente entera y no línea a línea: este repositorio usa
    // `${/* … */ ''}` dentro de plantillas para comentar sin romper el HTML, y
    // esas líneas intermedias no empiezan por `*`.
    const limpia = fuente
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
      .replace(/\/\/.*$/gm, '');
    limpia.split('\n').forEach((l, i) => {
      // `medianaPpm2` y compañía son nombres de campo, no texto de pantalla.
      if (/[Mm]ediana/.test(l.replace(/\bmediana(Ppm2|Total)\b/g, ''))) {
        conMediana.push(`${ruta}:${i + 1} ${fuente.split('\n')[i].trim().slice(0, 90)}`);
      }
    });
  }
  assert.deepEqual(
    conMediana, [],
    'no puede quedar ninguna «mediana» a la vista del usuario:\n  ' + conMediana.join('\n  '),
  );
  const ficha = await readProjectFile('server/public/ficha.js');
  assert.match(ficha, /Precio por m² de este inmueble/, '«Este inmueble» no decía de qué cifra hablaba');
  assert.match(ficha, /Precio medio de comparables/);
});

test('un desplegable de la barra se cierra al pulsar en cualquier otro sitio', async () => {
  const marco = await readProjectFile('server/public/marco.js');
  const fn = marco.slice(marco.indexOf('function conectarDesplegable'));
  // Sin comentarios: el propio comentario que explica por qué no hay
  // `stopPropagation` contiene la palabra, y sin esto la prueba se caza a sí
  // misma. El guardián tiene que mirar el código, no la prosa que lo justifica.
  const cuerpo = fn
    .slice(0, fn.indexOf('\n  }\n') + 4)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^\s*\/\/.*$/gm, ' ');

  // La mecánica llevaba `stopPropagation` en el botón. Con dos desplegables, el clic
  // sobre el botón de uno dejaba de llegar a `document`, así que el oyente del otro no se
  // enteraba y quedaban los dos abiertos, solapándose. Hoy hay uno, y la regla sigue: el
  // clic también cierra las ventanas y abre las fichas desde `document`.
  assert.doesNotMatch(
    cuerpo,
    /stopPropagation/,
    'cortar la propagación deja abierto lo que escucha en `document`',
  );
  // Lo que lo sustituye: cada panel se cierra salvo que el clic sea dentro de él
  // o sobre su propio botón. El botón se excluye porque su oyente ya corrió —los
  // eventos burbujean de dentro afuera— y cerrar aquí desharía la apertura.
  assert.match(cuerpo, /panel\.contains\(e\.target\) \|\| btn\.contains\(e\.target\)/);
  assert.match(marco, /conectarDesplegable\(boton, menu\)/);
});
