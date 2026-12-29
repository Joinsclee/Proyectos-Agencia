/**
 * Los textos que Camilo aprobó, y las palabras de dentro que no se enseñan.
 *
 * Los guiones de `public/` se ejecutan de verdad sobre una página mínima: se lee lo
 * que pintan en cada caso, no si la frase está escrita en alguna parte.
 */
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { PLAN_CATALOG, planComparison } from './commercial.js';
import { abrirPagina, leerPublico, textoDe } from './demo/pagina-de-prueba.js';
import { diferenciaConElMedio } from './nombres.js';

// ─────────────────────────────  la diferencia con el mercado  ─────────────────────────────

test('la diferencia se dice con palabras, y lo caro no se llama oportunidad', () => {
  assert.equal(diferenciaConElMedio(-28.6), '29% por debajo');
  assert.equal(diferenciaConElMedio(129), '129% por encima');
  assert.equal(diferenciaConElMedio(-7), '7% por debajo');
  // Con menos de 7%, dos avisos parecidos cuestan lo mismo: la cifra sería ruido.
  assert.equal(diferenciaConElMedio(-6.4), 'Casi igual al precio medio');
  assert.equal(diferenciaConElMedio(6.9), 'Casi igual al precio medio');
  assert.equal(diferenciaConElMedio(0), 'Casi igual al precio medio');
});

// ─────────────────────────────  la confirmación del pago  ─────────────────────────────

const REFERENCIA = 'RADAR-DEMOAPPROVED000000000000';
const abrirPago = (estado: string | null, opciones: { token?: string | null; direccion?: string; status?: number; sandbox?: boolean } = {}) => abrirPagina({
  html: 'pago.html',
  guiones: ['pago.js'],
  token: opciones.token === undefined ? 'una-sesion' : opciones.token,
  direccion: opciones.direccion ?? `/pago?reference=${REFERENCIA}`,
  responder: () => ({
    status: opciones.status ?? 200,
    cuerpo: opciones.status
      ? { ok: false, error: 'No autorizado' }
      : { ok: true, payment: { reference: REFERENCIA, status: estado, validUntil: null, sandbox: opciones.sandbox ?? false } },
  }),
});
type Pago = Awaited<ReturnType<typeof abrirPago>>;
const loQueDice = (pagina: Pago) => [pagina.el('payment-title').textContent, pagina.el('payment-copy').textContent];

test('pago: cada estado de Wompi se dice con su título y su texto', async () => {
  const esperado: Record<string, [string, string]> = {
    PENDING: ['Confirmando tu pago', 'Wompi nos avisa en unos segundos. Puedes dejar esta página abierta.'],
    APPROVED: ['Radar Pro quedó activo', 'Ya puedes abrir todas las fichas durante 30 días.'],
    DECLINED: ['El pago no pasó', 'Wompi no lo aprobó y no se cobró nada. Puedes intentarlo otra vez.'],
    ERROR: ['El pago no pasó', 'Wompi no lo aprobó y no se cobró nada. Puedes intentarlo otra vez.'],
    VOIDED: ['El pago se anuló', 'El acceso que dependía de ese pago quedó cancelado.'],
  };
  for (const [estado, textos] of Object.entries(esperado)) {
    assert.deepEqual(loQueDice(await abrirPago(estado)), textos, estado);
  }
});

test('pago: antes de contestar el servidor, la página ya dice que está confirmando', async () => {
  const html = textoDe(await leerPublico('pago.html'));
  assert.match(html, /Confirmando tu pago Wompi nos avisa en unos segundos\. Puedes dejar esta página abierta\./);
});

test('pago: solo dice que no se mueve dinero cuando de verdad no se mueve', async () => {
  // Estaba fijo en la página: con el cobro real encendido se lo habría dicho a quien acababa de pagar.
  assert.match(textoDe(await leerPublico('pago.html')), /Pago de prueba: no se mueve dinero/);
  assert.equal((await abrirPago('APPROVED', { sandbox: true })).el('payment-sandbox').hidden, false);
  assert.equal((await abrirPago('APPROVED')).el('payment-sandbox').hidden, true);
  assert.equal((await abrirPago(null, { token: null })).el('payment-sandbox').hidden, true);
});

test('pago: a los veinte segundos avisa de que tarda, y sigue preguntando', async () => {
  const pagina = await abrirPago('PENDING');
  await pagina.avanzar(19_000);
  assert.equal(pagina.el('payment-copy').textContent, 'Wompi nos avisa en unos segundos. Puedes dejar esta página abierta.');
  await pagina.avanzar(2_000);
  assert.deepEqual(loQueDice(pagina), [
    'Confirmando tu pago', 'Está tardando más de lo normal. Puedes ver el estado en Tu cuenta.',
  ]);
  const hastaAhora = pagina.peticiones.length;
  await pagina.avanzar(60_000);
  assert.ok(pagina.peticiones.length > hastaAhora, 'dejó de preguntar justo cuando más falta hace');
  // Pero no toda la noche: la pestaña se puede quedar abierta.
  await pagina.avanzar(3_600_000);
  const trasUnaHora = pagina.peticiones.length;
  await pagina.avanzar(3_600_000);
  assert.equal(pagina.peticiones.length, trasUnaHora);
  assert.ok(trasUnaHora < 150, `${trasUnaHora} preguntas en una hora`);
});

test('pago: sin sesión, o con la sesión caducada, pide entrar', async () => {
  for (const pagina of [await abrirPago(null, { token: null }), await abrirPago(null, { status: 401 })]) {
    assert.deepEqual(loQueDice(pagina), ['Inicia sesión para consultar el pago', 'Solo puede verlo la cuenta que lo hizo.']);
    assert.equal(pagina.el('payment-primary').textContent, 'Ingresar');
    assert.equal(pagina.el('payment-primary').href, `/login?next=${encodeURIComponent(`/pago?reference=${REFERENCIA}`)}`);
  }
});

test('pago: si se cae la conexión se dice en español y se sigue intentando', async () => {
  let sinRed = false;
  const pagina = await abrirPagina({
    html: 'pago.html',
    guiones: ['pago.js'],
    token: 'una-sesion',
    direccion: `/pago?reference=${REFERENCIA}`,
    responder: () => {
      if (sinRed) throw new TypeError('Failed to fetch');
      return { cuerpo: { ok: true, payment: { reference: REFERENCIA, status: 'PENDING', validUntil: null } } };
    },
  });
  sinRed = true;
  await pagina.avanzar(5_000);
  assert.equal(pagina.el('payment-title').textContent, 'No pudimos consultar el pago');
  assert.doesNotMatch(pagina.el('payment-copy').textContent, /fetch|undefined|null/i);
  sinRed = false;
  await pagina.avanzar(10_000);
  assert.equal(pagina.el('payment-title').textContent, 'Confirmando tu pago');
});

test('pago: cuando el botón principal ya lleva a Planes no hay otro igual al lado', async () => {
  const rechazado = await abrirPago('DECLINED');
  assert.deepEqual([rechazado.el('payment-primary').href, rechazado.el('payment-secondary').hidden], ['/planes', true]);
  const aprobado = await abrirPago('APPROVED');
  assert.deepEqual([aprobado.el('payment-primary').href, aprobado.el('payment-secondary').hidden], ['/', false]);
});

test('pago: sin referencia no hay nada que consultar, y no se pregunta', async () => {
  const pagina = await abrirPago(null, { direccion: '/pago' });
  assert.deepEqual(loQueDice(pagina), ['No sabemos qué pago consultar', 'Vuelve a Planes y empieza de nuevo.']);
  assert.deepEqual(pagina.peticiones, []);
});

test('pago: si no está en esta cuenta no invita a pagar otra vez', async () => {
  // Decía «Vuelve a Planes y empieza de nuevo»: quien pagó con otra cuenta podía pagar dos veces.
  for (const status of [404, 400]) {
    const pagina = await abrirPago(null, { status });
    assert.deepEqual(loQueDice(pagina), [
      'No encontramos ese pago en tu cuenta',
      'Si lo hiciste con otra, ingresa con ella para verlo. No hace falta pagar de nuevo.',
    ], String(status));
    assert.equal(pagina.el('payment-primary').href, '/cuenta');
    await pagina.avanzar(60_000);
    assert.equal(pagina.peticiones.length, 1, 'preguntar otra vez no la va a encontrar');
  }
});

test('pago: mientras nada cambia, la pantalla no se vuelve a escribir', async () => {
  // La tarjeta se anuncia sola: reescrita en cada pregunta, un lector de pantalla podía
  // repetirla diez minutos, y la ruedita volvía a empezar cada dos segundos.
  const pagina = await abrirPago('PENDING');
  const escrito: string[] = [];
  for (const [id, propiedad] of [['payment-icon', 'innerHTML'], ['payment-title', 'textContent'], ['payment-copy', 'textContent']] as const) {
    let actual = pagina.el(id)[propiedad];
    Object.defineProperty(pagina.el(id), propiedad, {
      get: () => actual,
      set: (nuevo: string) => { escrito.push(id); actual = nuevo; },
    });
  }
  await pagina.avanzar(19_000);
  assert.ok(pagina.peticiones.length > 5, 'sigue preguntando');
  assert.deepEqual(escrito, []);
  await pagina.avanzar(60_000);
  assert.equal(escrito.filter((id) => id === 'payment-copy').length, 1, 'solo cuando pasa a «está tardando»');
});

// ─────────────────────────────  los planes  ─────────────────────────────

interface ConfigDePlanes { demoPlanActivation?: boolean; paymentReady?: boolean; paymentSandbox?: boolean }
const abrirPlanes = (config: ConfigDePlanes, cuenta?: Record<string, unknown>) => abrirPagina({
  html: 'planes.html',
  guiones: ['marco.js', 'planes.js'],
  token: cuenta ? 'una-sesion' : null,
  responder: (ruta) => ({
    cuerpo: ruta === '/api/config' ? config : ruta === '/api/account' ? { ok: true, account: cuenta } : { plans: PLAN_CATALOG, comparison: planComparison() },
  }),
});
const tarjetaPro = (html: string) => html.slice(html.indexOf('plan-card es-pro'), html.indexOf('</thead>'));

test('planes: durante la cortesía dice cuánto cuesta hoy y cuánto costará, sin tachados ni etiqueta', async () => {
  const pagina = await abrirPlanes({ demoPlanActivation: true });
  const pro = tarjetaPro(pagina.el('plans').innerHTML);
  assert.match(textoDe(pro), /Radar Pro Gratis por ahora .* Hoy Radar Pro cuesta \$0, sin tarjeta y sin cobros automáticos\. Más adelante costará \$49\.900 por 30 días\./);
  assert.doesNotMatch(pro, /plan-badge|tachado/);
  assert.equal(pagina.el('planes-hoy').hidden, false, 'los dos son gratis');
  // El plazo guardado no se hace cumplir en la cortesía: anunciar que dura 30 días sería falso.
  assert.doesNotMatch(textoDe(pro), /dura|vigencia|vence/);
});

test('planes: fuera de la cortesía, el precio y una etiqueta que se entiende', async () => {
  const dePrueba = { paymentReady: true, paymentSandbox: true };
  for (const [config, etiqueta, role] of [
    [dePrueba, 'Pago de prueba', 'admin'], [dePrueba, 'Próximamente', 'user'], [dePrueba, 'Próximamente', undefined],
    [{ paymentReady: true, paymentSandbox: false }, '', undefined], [{}, 'Próximamente', undefined],
  ] as const) {
    const cuenta = role && { plan: 'free', subscriptionStatus: 'none', role };
    const pro = tarjetaPro((await abrirPlanes(config, cuenta)).el('plans').innerHTML);
    assert.equal(textoDe(/<span class="plan-badge">[\s\S]*?<\/span>/.exec(pro)?.[0] ?? ''), etiqueta);
    assert.match(textoDe(pro), /\$49\.900 COP \/ 30 días/);
  }
});

test('planes: cuando se cobra de verdad, nada en la página habla de pruebas', async () => {
  const pagina = await abrirPlanes({ paymentReady: true, paymentSandbox: false }, { plan: 'free', subscriptionStatus: 'none' });
  const todo = textoDe(pagina.el('plans').innerHTML);
  assert.equal(pagina.el('planes-hoy').hidden, true, 'Radar Pro ya no es gratis');
  assert.doesNotMatch(todo, /prueba|piloto|próximamente/i);
  assert.match(tarjetaPro(pagina.el('plans').innerHTML), /data-start-checkout/);
  assert.match(todo, /sin cobros automáticos/);
});

test('planes: quien ya es Pro puede renovar en la última semana, y antes no se le ofrece pagar otra vez', async () => {
  const pro = { plan: 'pro', subscriptionStatus: 'active', subscriptionSource: 'wompi' };
  const botonDe = async (cuenta: Record<string, unknown>, config: ConfigDePlanes = { paymentReady: true }) =>
    /<(a|p) class="boton[\s\S]*?<\/\1>/.exec(tarjetaPro((await abrirPlanes(config, cuenta)).el('plans').innerHTML))?.[0] ?? '';

  const renovar = await botonDe({ ...pro, puedeRenovar: true });
  assert.equal(textoDe(renovar), 'Renovar por 30 días más');
  assert.match(renovar, /data-start-checkout/);

  const recienPagado = await botonDe({ ...pro, puedeRenovar: false });
  assert.equal(textoDe(recienPagado), 'Es tu plan');
  assert.doesNotMatch(recienPagado, /<a|data-/, 'no hay nada que pulsar');
  assert.equal(textoDe(await botonDe({ ...pro, puedeRenovar: true }, {})), 'Es tu plan', 'sin cobro abierto no hay cómo renovar');
});

// ─────────────────────────────  tu cuenta  ─────────────────────────────

/** Aísla una función de un guion y la ejecuta con lo que necesite alrededor. */
async function funcionDe(archivo: string, nombre: string, alrededor: Record<string, unknown> = {}) {
  const fuente = await leerPublico(archivo);
  const arbol = ts.createSourceFile(archivo, fuente, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const nodo = arbol.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === nombre);
  assert.ok(nodo, `${archivo} ya no declara «${nombre}»`);
  return vm.runInNewContext(`(${nodo.getText(arbol)})`, { ...globalThis, ...alrededor });
}

test('tu cuenta: la cortesía dice que es gratis por ahora, y su fecha cuando ya se cobra', async () => {
  const plan = await funcionDe('cuenta.js', 'comoSeLlamaElPlan', { formatDate: () => '26 de enero', PAGADO: ['wompi', 'wompi_sandbox'] });
  const cortesia = { plan: 'pro', subscriptionSource: 'demo', subscriptionValidUntil: '2027-01-26T15:00:00Z' };
  assert.deepEqual({ ...plan({ ...cortesia, subscriptionValidUntil: null }) }, { titulo: 'Radar Pro, gratis por ahora', vigencia: '' });
  assert.deepEqual({ ...plan(cortesia) }, { titulo: 'Radar Pro', vigencia: 'Activo hasta el 26 de enero.' });
  assert.deepEqual({ ...plan({ ...cortesia, subscriptionSource: 'wompi_sandbox' }) },
    { titulo: 'Radar Pro', vigencia: 'Activo hasta el 26 de enero. No se renueva solo.' });
  assert.deepEqual({ ...plan({ plan: 'free', subscriptionValidUntil: null }) }, { titulo: 'Explorador', vigencia: '' });
});

// ─────────────────────────────  una lista vacía  ─────────────────────────────

test('remates: sin ninguno se dice que no hay, y no se culpa a los filtros', async () => {
  const aviso = await funcionDe('app.js', 'avisoDeListaVacia');
  const sinRemates = aviso({ seccion: 'remates', alReves: [], conFiltros: false, remates: undefined });
  assert.equal(sinRemates.titulo, 'Ahora no hay remates con audiencia próxima');
  assert.equal(sinRemates.detalle, 'Cuando entre uno, aquí verás la fecha, la postura mínima y el avalúo.');
  assert.match(textoDe(sinRemates.accion), /^Ver inmuebles de banco$/);
  // Con un filtro puesto y ninguno en el país, quitar el filtro no arregla nada.
  assert.equal(aviso({ seccion: 'remates', alReves: [], conFiltros: true, remates: 0 }).titulo, sinRemates.titulo);
});

test('una lista vacía por los filtros dice que son los filtros, y sin filtros no los culpa', async () => {
  const aviso = await funcionDe('app.js', 'avisoDeListaVacia');
  for (const remates of [12, undefined]) {
    const { titulo, detalle } = aviso({ seccion: 'remates', alReves: [], conFiltros: true, remates });
    assert.equal(titulo, 'Ningún inmueble cumple todo eso');
    assert.match(detalle, /Quita alguno de estos filtros/);
  }
  const sinFiltros = aviso({ seccion: 'portal', alReves: [], conFiltros: false, remates: 0 });
  assert.equal(sinFiltros.titulo, 'Sin resultados');
  assert.doesNotMatch(sinFiltros.detalle, /filtro/);
  assert.equal(aviso({ seccion: 'remates', alReves: ['postura'], conFiltros: true, remates: 0 }).titulo, 'El filtro está al revés');
});

// ─────────────────────────────  lo que se ve de cada archivo  ─────────────────────────────

/** Las cadenas de un archivo, sin comentarios. De una plantilla se quitan las etiquetas. */
function cadenasDe(nombre: string, fuente: string): Array<{ texto: string; propiedad: string | null }> {
  const arbol = ts.createSourceFile(nombre, fuente, ts.ScriptTarget.Latest, true);
  const salida: Array<{ texto: string; propiedad: string | null }> = [];
  const visitar = (nodo: ts.Node): void => {
    const crudo = ts.isStringLiteralLike(nodo) ? nodo.text
      : ts.isTemplateExpression(nodo) ? [nodo.head.text, ...nodo.templateSpans.map((s) => s.literal.text)].join('…')
        : null;
    if (crudo !== null) {
      let dueno: ts.Node = nodo.parent;
      while (ts.isConditionalExpression(dueno) || ts.isBinaryExpression(dueno) || ts.isParenthesizedExpression(dueno)) dueno = dueno.parent;
      salida.push({ texto: textoDe(crudo), propiedad: ts.isPropertyAssignment(dueno) ? dueno.name.getText(arbol) : null });
    }
    ts.forEachChild(nodo, visitar);
  };
  visitar(arbol);
  return salida;
}

/** Una frase, o una palabra suelta con mayúscula. `'fincaraiz'` a secas es un valor, no un texto. */
const loLeeAlguien = (texto: string) => /\p{L}\s+\p{L}/u.test(texto) || /^\p{Lu}\p{Ll}/u.test(texto);

test('los textos aprobados están donde se leen', async () => {
  const deApp = cadenasDe('app.js', await leerPublico('app.js')).map((c) => c.texto).join('\n');
  for (const frase of [
    'Avisos publicados por inmobiliarias y propietarios.',
    'Tus guardados y una alerta semanal por correo',
  ]) assert.ok(deApp.includes(frase), `falta «${frase}»`);
  for (const archivo of ['app.js', 'tour.js']) {
    const texto = cadenasDe(archivo, await leerPublico(archivo)).map((c) => c.texto).join('\n');
    assert.doesNotMatch(texto, /visitar hoy|alertas por correo, sin límite|vs mercado/, archivo);
  }
});

test('ninguna página enseña palabras de dentro', async () => {
  // «fincaraiz.com.co» es la dirección de un sitio y los términos la citan como tal.
  const deDentro = /sandbox|webhook|checkout|commercial|fincaraiz(?!\.com\.co)/i;
  const archivos = (await readdir(new URL('./public/', import.meta.url))).filter((a) => /\.(html|js)$/.test(a));
  assert.ok(archivos.length > 15, 'no se están leyendo los archivos públicos');
  for (const archivo of archivos) {
    const fuente = await leerPublico(archivo);
    const visibles = archivo.endsWith('.js')
      ? cadenasDe(archivo, fuente).map((c) => c.texto).filter(loLeeAlguien)
      : [textoDe(fuente), ...[...fuente.matchAll(/\s(?:alt|title|aria-label|placeholder|content)="([^"]*)"/g)].map((m) => m[1])];
    for (const texto of visibles) assert.doesNotMatch(texto, deDentro, `${archivo}: ${texto.slice(0, 120)}`);
  }
  for (const archivo of ['pago.html', 'pago.js', 'planes.html', 'planes.js', 'cuenta.html', 'cuenta.js']) {
    const fuente = await leerPublico(archivo);
    const visibles = archivo.endsWith('.js') ? cadenasDe(archivo, fuente).map((c) => c.texto).filter(loLeeAlguien) : [textoDe(fuente)];
    for (const texto of visibles) assert.doesNotMatch(texto, /\bdemo\b/i, `${archivo}: ${texto.slice(0, 120)}`);
  }
});

test('ni los errores y las notas del servidor que acaban en pantalla', async () => {
  for (const archivo of ['payments.ts', 'account.ts', 'commercial.ts', 'index.ts', 'analysis-access.ts', 'acceso.ts']) {
    const fuente = await readFile(new URL(`./${archivo}`, import.meta.url), 'utf8');
    const mensajes = cadenasDe(archivo, fuente)
      .filter((c) => ['error', 'note', 'description', 'name'].includes(c.propiedad ?? '') && loLeeAlguien(c.texto));
    for (const { texto } of mensajes) assert.doesNotMatch(texto, /sandbox|webhook|checkout|\bdemo\b/i, `${archivo}: ${texto}`);
  }
});
