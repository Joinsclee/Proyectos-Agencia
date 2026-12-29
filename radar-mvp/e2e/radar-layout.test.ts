import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { after, before, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import { calentarLaWeb } from './calentar.js';

const port = Number(process.env.E2E_LAYOUT_PORT || 8791);
const externalBaseUrl = process.env.E2E_BASE_URL?.replace(/\/+$/, '');
const baseUrl = externalBaseUrl || `http://127.0.0.1:${port}`;
let browser: Browser;
let server: ChildProcess | undefined;

async function waitForHealth() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {
      // El servidor todavía está iniciando.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('El servidor de la prueba de layout no respondió');
}

before(async () => {
  if (!externalBaseUrl) {
    server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
      cwd: process.cwd(),
      env: { ...process.env, PORT: String(port) },
      stdio: 'ignore',
    });
  }
  await waitForHealth();
  await calentarLaWeb(baseUrl);
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server && !server.killed) server.kill('SIGTERM');
});

/**
 * El buscador vive detrás de la pestaña Portal desde que la portada es la primera
 * pantalla. Estas pruebas miden la disposición del BUSCADOR, así que van hasta él.
 */
async function abrirBuscador(page: import('playwright').Page) {
  await page.locator('#tabs [data-tab="portal"]').click();
  await page.waitForFunction(
    () => document.querySelector('#tabs [data-tab="portal"]')?.getAttribute('aria-current') === 'page',
  );
  await page.waitForFunction(() => /\d[\d.,]*\s+inmuebles?/.test(document.getElementById('count')?.textContent || ''));
}

test('pone los filtros encima de los resultados y los oculta donde no aplican', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  // El tutorial de bienvenida tapa la portada en la primera visita; estas pruebas
  // miden la disposición de filtros y resultados, no el tutorial.
  await context.addInitScript(() => {
    try { localStorage.setItem('radar_onboarding_v1', '1'); } catch { /* modo privado */ }
  });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await abrirBuscador(page);

  const filtersBox = await page.locator('.controls').boundingBox();
  const resultsBox = await page.locator('#results').boundingBox();
  assert.ok(filtersBox && resultsBox);
  assert.ok(filtersBox.y + filtersBox.height <= resultsBox.y, 'Los filtros van encima de los resultados');
  assert.ok(filtersBox.height <= 80, `La barra de filtros mide ${filtersBox.height} px: se partió en dos líneas`);
  const primera = await page.locator('#grid article.card').first().boundingBox();
  assert.ok(primera && primera.y < 500, `Los inmuebles empiezan en ${primera?.y} px`);

  // Se comprueba con la PORTADA y no con Guardados: esa pestaña solo existe con
  // cuenta desde que la personalización y los favoritos pasaron a exigirla, y lo
  // que esta prueba defiende —que los filtros desaparecen donde no aplican— vale
  // igual en Inicio, que tampoco es una búsqueda sino una selección.
  await page.locator('#tabs [data-tab="home"]').click();
  await page.waitForFunction(() => document.querySelector('.controls')?.hasAttribute('hidden'));
  assert.equal(await page.locator('.controls').isVisible(), false);

  await context.close();
});

test('en el celular los filtros se abren en una ventana, y se cierra con Escape', async () => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  // El tutorial de bienvenida tapa la portada en la primera visita; estas pruebas
  // miden la disposición de filtros y resultados, no el tutorial.
  await context.addInitScript(() => {
    try { localStorage.setItem('radar_onboarding_v1', '1'); } catch { /* modo privado */ }
  });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await abrirBuscador(page);

  const toggle = page.locator('#filters-toggle');
  assert.equal(await toggle.isVisible(), true);
  assert.equal(await page.locator('#filters-panel').isVisible(), false);
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('#filters-panel').isVisible(), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#filters-panel').isVisible(), false);
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await toggle.evaluate((boton) => boton === document.activeElement), true, 'el teclado vuelve al botón');

  await context.close();
});

test('el aviso de cookies deja ver el celular y no mueve la página', async () => {
  for (const width of [360, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    const page = await context.newPage();

    await page.goto(`${baseUrl}/terminos`, { waitUntil: 'load' });
    await page.locator('#cookie-banner').waitFor();
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'Los términos se abren por el principio');

    await page.goto(baseUrl, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const aviso = await page.locator('#cookie-banner').boundingBox();
    const barra = await page.locator('.tabs-bar').boundingBox();
    assert.ok(aviso && barra);
    assert.ok(aviso.height <= 82, `El aviso mide ${aviso.height} px en una pantalla de ${width}`);
    assert.ok(Math.abs(aviso.y + aviso.height - barra.y) < 1, 'El aviso va justo encima de la barra de pestañas');

    // En una ficha cerrada, la barra de abajo es la suya: tampoco lo tapa.
    await page.goto(await fichaCualquiera((ficha) => Boolean(ficha._bloqueada)), { waitUntil: 'domcontentloaded' });
    await page.locator('#modal.open .fic-fija').waitFor();
    await page.waitForFunction(() => {
      const [aviso, barra] = ['#cookie-banner', '.fic-fija'].map((s) => document.querySelector(s)!.getBoundingClientRect());
      return Math.abs(aviso!.bottom - barra!.top) < 1;
    });

    // Se acepta una vez y vale para todo el sitio.
    await page.locator('[data-cookie="si"]').click();
    await page.goto(`${baseUrl}/terminos`, { waitUntil: 'load' });
    assert.equal(await page.locator('#cookie-banner').count(), 0);

    await context.close();
  }
});

/**
 * Las primeras tarjetas tienen ya sus letras y sus fotos. En el celular una foto vertical estira su
 * tarjeta al llegar y el navegador corrige la posición de la lista: si se mide antes, se compara con
 * un sitio en el que ya no se está.
 */
async function esperarListaQuieta(page: import('playwright').Page, tarjetas: number) {
  await page.waitForFunction((cuantas) => document.fonts.status === 'loaded'
    && Array.from(document.querySelectorAll('#grid article.card')).slice(0, cuantas)
      .every((tarjeta) => Array.from(tarjeta.querySelectorAll('img')).every((foto) => foto.complete)), tarjetas);
  // La corrección llega con el siguiente dibujado de la página.
  await page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));
}

test('en el celular, Atrás cierra la ficha y la lista se queda donde estaba', async () => {
  // Sin animaciones, para que la posición de la lista sea la misma antes y después.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    try { localStorage.setItem('radar_onboarding_v1', '1'); } catch { /* modo privado */ }
  });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await abrirBuscador(page);
  const tarjeta = page.locator('#grid article.card .card-open').nth(3);
  await tarjeta.scrollIntoViewIfNeeded();
  await esperarListaQuieta(page, 4);
  const dondeEsta = () => page.evaluate(() => ({ direccion: location.href, altura: Math.round(window.scrollY) }));
  const listado = await dondeEsta();
  assert.ok(listado.altura > 0);

  await tarjeta.click();
  await page.locator('#modal.open').waitFor();
  assert.match(page.url(), /[?&]kind=portal&id=[^&]+$/, 'La ficha abierta va en la dirección');
  await page.goBack();
  await page.locator('#modal').waitFor({ state: 'hidden' });
  assert.deepEqual(await dondeEsta(), listado);

  // La X quita el paso que puso la ficha, en vez de dejarlo para el siguiente Atrás.
  await tarjeta.click();
  await page.locator('#modal.open').waitFor();
  await page.locator('#modal-close').click();
  await page.waitForURL(listado.direccion);

  await context.close();
});

/** Una página sin el tutorial ni animaciones, en computador: es donde se usa el teclado. */
async function abrirEnComputador() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    try { localStorage.setItem('radar_onboarding_v1', '1'); } catch { /* modo privado */ }
  });
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  // Varios botones cambian de color poco a poco, y con ellos su aro: aquí, de golpe.
  await page.addStyleTag({ content: '* { transition: none !important; }' });
  return { context, page };
}

/** Abre con Enter la ficha de esa tarjeta del listado, y espera a que el teclado esté en ella. */
async function abrirConEnter(page: import('playwright').Page, cual: number) {
  await page.locator('#grid article.card .card-open').nth(cual).press('Enter');
  await page.locator('#modal.open h1').waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'modal-close');
}

/** Las fichas llegan como a quien tiene cuenta: abiertas, y con ello se repinta su tarjeta. */
async function comoConCuenta(page: import('playwright').Page, antesDeContestar: Promise<void> = Promise.resolve()) {
  await page.route('**/api/property?**', async (route) => {
    const respuesta = await route.fetch();
    const cuerpo = await respuesta.json();
    await antesDeContestar;
    await route.fulfill({ response: respuesta, json: { ...cuerpo, plan: 'pro', data: { ...cuerpo.data, _bloqueada: false } } });
  });
}

/** Los colores opacos que nombra un valor de CSS, como `[r, g, b]`. */
function coloresDe(css: string) {
  return Array.from(css.matchAll(/rgba?\(([^)]+)\)/g), (m) => m[1]!.split(',').map(Number))
    .filter((color) => (color[3] ?? 1) === 1);
}

function contraste(uno: number[], otro: number[]) {
  const [a, b] = [uno, otro].map((color) => {
    const [r, g, azul] = color.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * azul! + 0.05;
  });
  return Math.max(a!, b!) / Math.min(a!, b!);
}

test('con una ficha abierta, el teclado no pasa por el listado de detrás, y en cada parada se ve dónde se está', async () => {
  const { context, page } = await abrirEnComputador();
  await abrirBuscador(page);
  await abrirConEnter(page, 0);
  // Todo desplegado, para pasar por cada campo.
  await page.evaluate(() => {
    for (const bloque of Array.from(document.querySelectorAll<HTMLDetailsElement>('#modal details'))) bloque.open = true;
  });

  for (const tecla of ['Tab', 'Shift+Tab']) {
    await page.locator('#modal-close').focus();
    const paradas = new Set<string>();
    for (let paso = 1; paso <= 100; paso += 1) {
      await page.keyboard.press(tecla);
      const foco = await page.evaluate(() => {
        const activo = document.activeElement!;
        // El enlace de una tarjeta la cubre entera, y el aro lo pinta ella.
        const estilo = getComputedStyle(activo.matches('.card-open') ? activo.closest('.card')! : activo);
        // Lo que queda detrás del aro: la primera caja pintada que contiene al elemento.
        let fondo = activo.parentElement;
        while (fondo?.parentElement && getComputedStyle(fondo).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(fondo).backgroundImage === 'none') fondo = fondo.parentElement;
        return {
          enLaPagina: activo !== document.body, // Tras el último enlace el foco pasa por el navegador.
          detras: Boolean(activo.closest('.portada, #home, #search-workspace')),
          enLaFicha: document.querySelector('#modal')!.contains(activo),
          nombre: activo.getAttribute('aria-label') || activo.textContent!.trim().replace(/\s+/g, ' ').slice(0, 40) || activo.id || activo.tagName,
          aro: `${estilo.outlineStyle === 'none' ? '' : estilo.outlineColor} ${estilo.boxShadow}`,
          fondo: fondo ? `${getComputedStyle(fondo).backgroundColor} ${getComputedStyle(fondo).backgroundImage}` : 'rgb(255, 255, 255)',
        };
      });
      if (!foco.enLaPagina) break;
      assert.equal(foco.detras, false, `${tecla}, paso ${paso}: el foco cayó en el listado, en «${foco.nombre}»`);
      if (!foco.enLaFicha) continue;
      for (const fondo of coloresDe(foco.fondo)) {
        const mejor = Math.max(0, ...coloresDe(foco.aro).map((color) => contraste(color, fondo)));
        assert.ok(mejor >= 3, `«${foco.nombre}»: el aro (${foco.aro.trim()}) tiene contraste ${mejor.toFixed(1)} sobre ${fondo}`);
      }
      paradas.add(foco.nombre);
    }
    if (tecla === 'Tab') assert.ok(paradas.has('Compartir') && paradas.has('Arriendo al mes') && paradas.size > 6, `no recorre la ficha entera: ${[...paradas].join(' · ')}`);
  }

  await context.close();
});

test('al cerrar la ficha, el teclado vuelve a la tarjeta desde la que se abrió', async () => {
  const { context, page } = await abrirEnComputador();
  await abrirBuscador(page);
  /** Qué tarjeta tiene el foco en su botón de abrir, o qué otra cosa lo tiene. */
  const dondeEstaElFoco = () => page.evaluate(() => {
    const activo = document.activeElement!;
    const tarjeta = activo.matches('.card-open') ? activo.closest('article') : null;
    return tarjeta ? Array.from(document.querySelectorAll('#grid article.card')).indexOf(tarjeta) : `${activo.tagName} ${activo.className}`;
  });
  const cerrar = async () => {
    await page.keyboard.press('Escape');
    await page.locator('#modal').waitFor({ state: 'hidden' });
  };

  await abrirConEnter(page, 4);
  const quinta = new URL(page.url()).searchParams.get('id')!;
  await cerrar();
  assert.equal(await dondeEstaElFoco(), 4);

  // Pasando por otra ficha, como desde «Otras oportunidades cercanas».
  await abrirConEnter(page, 2);
  await page.evaluate((id) => (window as unknown as { __openRec(kind: string, id: string): Promise<void> }).__openRec('portal', id), quinta);
  assert.equal(new URL(page.url()).searchParams.get('id'), quinta);
  // Escape vuelve un paso: primero a la ficha de la que se venía.
  await page.keyboard.press('Escape');
  await page.waitForFunction((id) => new URL(location.href).searchParams.get('id') !== id, quinta);
  await page.locator('#modal.open h1').waitFor();
  await cerrar();
  assert.equal(await dondeEstaElFoco(), 2, 'Se vuelve a donde se empezó, y no a la última ficha');

  // Volviendo antes de que la ficha llegue: al llegar repinta la tarjeta que tiene el foco.
  let contestar = () => {};
  await comoConCuenta(page, new Promise((seguir) => { contestar = seguir; }));
  const tarjeta = page.locator('#grid article.card').nth(2);
  await tarjeta.evaluate((nodo) => nodo.setAttribute('data-antes', ''));
  await tarjeta.locator('.card-open').press('Enter');
  await page.waitForURL(/[?&]id=/);
  await page.goBack();
  contestar();
  await page.locator('[data-antes]').waitFor({ state: 'detached', timeout: 10_000 });
  assert.equal(await dondeEstaElFoco(), 2, 'El foco sigue en la tarjeta aunque se repinte');

  await context.close();
});

test('una tarjeta de Inicio abre su ficha cada vez que se toca', async () => {
  const { context, page } = await abrirEnComputador();
  await comoConCuenta(page);
  const tarjeta = page.locator('#home article.card').first();
  const direcciones: string[] = [];
  for (let vez = 1; vez <= 2; vez += 1) {
    await tarjeta.locator('.card-open').click();
    await page.locator('#modal.open h1').waitFor({ timeout: 10_000 });
    direcciones.push(new URL(page.url()).search);
    await page.locator('#modal-close').click();
    await page.locator('#modal').waitFor({ state: 'hidden' });
  }
  assert.match(direcciones[0]!, /[?&]kind=(portal|banco|remate)&id=/);
  assert.equal(direcciones[1], direcciones[0]);
  await context.close();
});

test('una foto que no carga se cambia por un dibujo, y la tarjeta conserva lo que dice encima', async () => {
  const { context, page } = await abrirEnComputador();
  // Las siluetas de carga también son `article.card`: se espera a una que ya se pueda abrir.
  await page.locator('#home article.card .card-open').first().waitFor();
  /** Lo que dice cada tarjeta, sin lo que haya en el hueco de la foto. */
  const loQueDice = () => page.locator('#home article.card:has(img)').evaluateAll((tarjetas) => tarjetas.map((tarjeta) => {
    const copia = tarjeta.cloneNode(true) as Element;
    copia.querySelectorAll('.card-img-wrap').forEach((uno) => uno.remove());
    return copia.textContent!.trim();
  }));
  const conFoto = await page.locator('#home article.card:has(img)').count();
  assert.ok(conFoto > 10, `solo hay ${conFoto} tarjetas con foto`);
  await page.locator('#home article.card:has(img)').evaluateAll((tarjetas) => tarjetas.forEach((t) => t.setAttribute('data-tenia-foto', '')));
  const antes = await loQueDice();
  assert.ok(antes.every((texto) => texto.length > 1), 'las tarjetas ya venían sin nada escrito');

  await page.locator('#home .card-img-wrap img').evaluateAll((fotos) => {
    for (const foto of fotos as HTMLImageElement[]) Object.assign(foto, { loading: 'eager', src: '/no-existe.jpg' });
  });
  await page.waitForFunction(() => !document.querySelector('#home article.card img'));
  const despues = await page.locator('#home [data-tenia-foto]').evaluateAll((tarjetas) => tarjetas.map((tarjeta) => {
    const copia = tarjeta.cloneNode(true) as Element;
    copia.querySelectorAll('.card-img-wrap').forEach((uno) => uno.remove());
    return copia.textContent!.trim();
  }));
  assert.deepEqual(despues, antes);
  const vacios = await page.locator('#home [data-tenia-foto] .card-img-wrap').evaluateAll((marcos) => marcos.filter((marco) => !marco.textContent!.trim() && !marco.querySelector('svg')).length);
  assert.equal(vacios, 0, 'hay huecos de foto sin dibujo');
  await context.close();
});

test('una tarjeta sin ciudad no deja un separador suelto detrás del barrio', async () => {
  const { context, page } = await abrirEnComputador();
  const lugar = await page.evaluate(() => {
    const { tarjeta } = (window as unknown as { RadarTarjetas: { tarjeta(p: object, kind: string, opciones: object): string } }).RadarTarjetas;
    const marco = document.createElement('div');
    marco.innerHTML = tarjeta({ id: 'una', source: 'fincaraiz', type: 'house', price: 300_000_000, zone: 'laureles', city: null }, 'portal', { href: '/' });
    return marco.querySelector('.card-ubic > :first-child')!.textContent!.trim();
  });
  assert.equal(lugar, 'Laureles');
  await context.close();
});

test('con la letra más grande no se corta un precio ni la página se mueve de lado', async () => {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  /** Cuánto se sale por la derecha lo que más se sale, de cada cosa que hay que poder leer. */
  const sobra = (selector: string) => page.evaluate((s) => Math.max(...Array.from(document.querySelectorAll(s)).map((uno) => {
    const texto = document.createRange();
    texto.selectNodeContents(uno);
    return Math.round(texto.getBoundingClientRect().right - uno.closest('.card-img-wrap, .card, .fic-lee, .cookie-btn, body')!.getBoundingClientRect().right);
  })), selector);
  const agrandar = (cuanto: number) => page.evaluate((v) => document.documentElement.style.setProperty('font-size', `${v}%`, 'important'), cuanto);
  const deLado = () => page.evaluate(() => Math.max(...[document.documentElement, ...Array.from(document.querySelectorAll('#modal.open'))].map((e) => e.scrollWidth - e.clientWidth)));

  for (const ruta of ['/planes', '/?tab=bancos', '/?tab=remates', '/']) {
    await page.goto(`${baseUrl}${ruta}`, { waitUntil: 'load' });
    await page.locator(ruta === '/' ? '#home article.card .card-open' : ruta === '/planes' ? '.plan-card' : '#grid article.card, #empty:not([hidden])').first().waitFor(); // puede no haber remates
    await page.evaluate(() => document.fonts.ready); // la letra de reserva es más ancha
    await agrandar(200);
    assert.equal(await deLado(), 0, `${ruta} se mueve de lado`);
  }
  // Sin lo que solo oye un lector de pantalla, que no ocupa sitio.
  await page.evaluate(() => document.querySelectorAll('#home .card-price .sr-only').forEach((uno) => uno.remove()));
  // El precio más largo que se ve de verdad, para que no dependa de lo que haya ese día en Inicio.
  await page.evaluate(() => { document.querySelector('#home .card-price b')!.textContent = '$12.800'; });
  assert.ok(await sobra('#home .card-price') <= 0, 'un precio de Inicio se corta');
  assert.ok(await sobra('#home .opp-badge') <= 0, 'el «% menos» se sale de su tarjeta');
  assert.ok(await sobra('.cookie-btn') <= 0, 'un botón del aviso de cookies sale cortado');

  await agrandar(130);
  await page.evaluate(() => {
    const { sinFoto } = (window as unknown as { RadarTarjetas: { sinFoto(p: object, kind: string): string } }).RadarTarjetas;
    document.querySelector('#home .card-img-wrap')!.innerHTML = sinFoto({ source: 'bbva', type: 'apartamento', area_m2: 1240 }, 'banco');
  });
  assert.ok(await sobra('#home .sin-foto > *') <= 0, '«Apartamento» se corta en el dibujo de un activo de banco');

  await page.locator('#home article.card .card-open').first().click();
  await page.locator('#modal.open .fic-lee .precio').waitFor();
  await agrandar(200);
  assert.equal(await deLado(), 0, 'la ficha se mueve de lado');
  assert.ok(await sobra('.fic-lee .precio b, .fic-lee h1, .calc-rows dd') <= 0, 'un precio de la ficha se corta');
  assert.deepEqual(await recuadrosDesbordados(page), []);
  await context.close();
});

/** Los datos de la ficha abierta que se salen de su sitio. */
const recuadrosDesbordados = (page: Page) => page.locator('#modal.open :is(.fic-hechos, .fic-datos) > div')
  .evaluateAll((recuadros) => recuadros.filter((uno) => uno.scrollWidth > uno.clientWidth).map((uno) => uno.textContent));

test('una administración de más de un millón cabe en su sitio', async () => {
  const { context, page } = await abrirEnComputador();
  await page.route('**/api/property?*', async (route) => {
    const ficha = await (await route.fetch()).json();
    ficha.data.features = { ...ficha.data.features, administracion: 12_380_000 };
    await route.fulfill({ json: ficha });
  });
  await page.locator('#home article.card .card-open').first().click();
  await page.locator('#modal.open .fic-datos dd', { hasText: '$12.380.000 al mes' }).waitFor();
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.deepEqual(await recuadrosDesbordados(page), [], `${width} px`);
  }
  await context.close();
});

test('en Tu cuenta, un nombre y un correo muy largos se parten en vez de mover la página', async () => {
  const context = await browser.newContext({ viewport: { width: 320, height: 780 } });
  await context.addInitScript(() => localStorage.setItem('radar_token', 'sesion-de-mentira'));
  const page = await context.newPage();
  await page.route('**/api/account', (route) => route.fulfill({ json: { ok: true, account: {
    email: 'maria.fernanda.rodriguez.castellanos@constructora-ejemplo.example',
    name: 'María Fernanda RodríguezCastellanosDeLaEspriella',
    plan: 'free', role: 'user', subscriptionStatus: 'none', preferences: {},
    alerts: [], deliveryHistory: [], subscriptionHistory: [], entitlements: { maxAlerts: 1 },
  } } }));
  await page.goto(`${baseUrl}/cuenta`, { waitUntil: 'load' });
  await page.locator('#account-email').filter({ hasText: 'maria.fernanda' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await context.close();
});

test('en un celular de 360 px, la barra de arriba no parte ningún nombre en dos líneas', async () => {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await context.newPage();
  await page.goto(`${baseUrl}/planes`, { waitUntil: 'load' });
  await page.locator('.plan-card').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const partidos = await page.locator('.cuenta-bar :is(.marca-nombre, .cuenta-enlace, .aprende-eyebrow):visible').evaluateAll((enlaces) => enlaces.filter((enlace) => {
    const texto = document.createRange();
    texto.selectNodeContents(enlace);
    return texto.getBoundingClientRect().height > parseFloat(getComputedStyle(enlace).fontSize) * 1.8;
  }).map((enlace) => enlace.textContent!.trim()));
  assert.deepEqual(partidos, []);
  await context.close();
});

test('sin fichas por abrir sale el aviso, y al cerrarlo se sigue en el listado', async () => {
  const { context, page } = await abrirEnComputador();
  await page.route('**/api/property?*', async (route) => {
    const ficha = await (await route.fetch()).json();
    await route.fulfill({ json: {
      ...ficha, plan: 'free', cupo: { limite: 20, usadas: 20, restantes: 0, ilimitado: false, diasParaReinicio: 5 },
      data: { ...ficha.data, _bloqueada: true, _acceso: { completa: false, requiere: 'suscripcion' } },
    } });
  });
  for (const cerrar of [() => page.keyboard.press('Escape'), () => page.getByRole('button', { name: 'Seguir explorando' }).click()]) {
    await page.locator('#home article.card .card-open').first().click();
    await page.getByRole('dialog', { name: /Se te acabaron las 20 fichas/ }).waitFor();
    assert.match(await page.locator('#ventana').innerText(), /se reinicia en 5 días/);
    await cerrar();
    await page.locator('#ventana').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => !location.search.includes('id='));
    assert.equal(await page.locator('#modal.open').count(), 0);
    assert.equal(await page.locator('#home').isVisible(), true);
  }
  await context.close();
});

test('las fotos se amplían, se pasan con las flechas y al cerrarlas se vuelve a la ficha', async () => {
  const { context, page } = await abrirEnComputador();
  await page.route('**/api/property?*', async (route) => {
    const ficha = await (await route.fetch()).json();
    const images = ['uno', 'dos', 'tres'].map((n) => `https://fotos.radar.example/${n}.jpg`);
    await route.fulfill({ json: { ...ficha, data: { ...ficha.data, image_url: images[0], features: { ...ficha.data.features, images } } } });
  });
  await page.route('https://fotos.radar.example/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#888"/></svg>' }));
  await page.locator('#home article.card .card-open').first().click();
  await page.locator('#modal [data-foto]').first().click();
  const cuenta = page.locator('#visor .visor-barra p');
  await cuenta.getByText('1 de 3').waitFor();
  await page.keyboard.press('ArrowRight');
  await cuenta.getByText('2 de 3').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#visor').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#modal.open h1').isVisible(), true, 'debajo sigue la ficha');
  await page.waitForFunction(() => document.activeElement?.matches('#modal [data-foto]'));
  await context.close();
});

test('lo importante de una ficha se ve sin bajar', async () => {
  for (const { width, height, visibles } of [
    { width: 1440, height: 789, visibles: ['.fic-lee .valor', '.fic-lee .precio', '.fic-pide .boton', '.fic-regla-dibujo'] },
    { width: 390, height: 664, visibles: ['.fic-lee .valor', '.fic-lee .precio', '.fic-fija .boton'] },
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.locator('.semana a[data-id], #home article.card .card-open').first().click();
    await page.locator('#modal.open h1').waitFor();
    await page.locator('.fic-regla:not(.es-silueta)').waitFor({ state: 'attached', timeout: 20_000 });
    for (const cual of visibles) {
      const caja = await page.locator(`#modal ${cual}`).first().boundingBox();
      assert.ok(caja && caja.y >= 0 && caja.y + caja.height <= height, `a ${width} px, ${cual} queda fuera: ${JSON.stringify(caja)}`);
    }
    await context.close();
  }
});

const CALLES = 'https://tiles.openfreemap.org/**';

interface FichaDeLista { id: string; _bloqueada?: boolean }
/** La dirección de la primera ficha de portal que cumpla. */
async function fichaCualquiera(cumple: (ficha: FichaDeLista) => boolean): Promise<string> {
  const { data } = await (await fetch(`${baseUrl}/api/portal?pageSize=48`)).json() as { data: FichaDeLista[] };
  const hallada = data.find(cumple);
  assert.ok(hallada, 'no hay ninguna ficha así');
  return `${baseUrl}/?kind=portal&id=${hallada.id}`;
}

test('la ficha pone el mapa sin pedir permiso, y el enlace al aviso va al final', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  let pedidas = 0;
  await page.route(CALLES, (route) => { pedidas += 1; return route.abort(); });
  await page.goto(await fichaCualquiera((ficha) => !ficha._bloqueada), { waitUntil: 'domcontentloaded' });
  await page.locator('#modal.open h1').waitFor();
  assert.equal(await page.locator('#cookie-banner').count(), 1, 'nadie ha aceptado nada todavía');

  await page.locator('#modal [data-mapa]').scrollIntoViewIfNeeded();
  // Aquí no llegan las calles, así que además tiene que decirlo.
  await page.locator('#modal .fic-mapa-fallo').waitFor({ state: 'visible' });
  assert.ok(pedidas > 0, 'el mapa no se pidió solo');

  const aviso = page.locator('#modal a[target="_blank"]', { hasText: 'Ver el aviso en' });
  assert.equal(await aviso.count(), 1);
  const alto = async (selector: string) => (await page.locator(`#modal ${selector}`).first().boundingBox())!.y;
  const salida = (await aviso.boundingBox())!.y;
  // No todas las fichas de verdad tienen con qué calcular el arriendo.
  const conArriendo = await page.locator('#modal .fic-arriendo').count() > 0;
  for (const antes of ['.fic-lee', '[data-mapa]', '.fic-costos', ...(conArriendo ? ['.fic-arriendo'] : [])]) {
    assert.ok(await alto(antes) < salida, `${antes} va antes del enlace al aviso`);
  }
  await context.close();
});

test('el mapa de «Crea tu cuenta» se puede parar, y se para solo al escribir', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  // Calles de mentira: vacías, para no depender de la red.
  await page.route(CALLES, (route) => (route.request().url().endsWith('.pbf')
    ? route.fulfill({ body: '', contentType: 'application/x-protobuf', headers: { 'Access-Control-Allow-Origin': '*' } })
    : route.fulfill({ json: { tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 }, headers: { 'Access-Control-Allow-Origin': '*' } })));
  await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
  const boton = page.locator('#entrada-pausa');
  await boton.waitFor({ timeout: 20_000 });
  assert.equal((await boton.innerText()).trim(), 'Pausar');
  await boton.click();
  assert.equal((await boton.innerText()).trim(), 'Seguir');
  await boton.click();
  await page.locator('#email').focus();
  assert.equal((await boton.innerText()).trim(), 'Seguir', 'se mueve al lado de quien escribe');
  await context.close();
});

type Cuenta = 'sin cuenta' | 'gratis' | 'pro';

/**
 * La portada con cada tipo de cuenta, sin entrar en ninguna: por el servidor contesta la
 * prueba. Con comunidad y formación configuradas, que es cuando la cabecera lleva más cosas.
 */
async function abrirComo(cuenta: Cuenta, width: number) {
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  if (cuenta !== 'sin cuenta') {
    await context.addInitScript(() => localStorage.setItem('radar_token', 'sesion-de-mentira'));
  }
  const cuentaDePrueba = { ok: true, account: { plan: cuenta === 'pro' ? 'pro' : 'free', hitos: ['bienvenida'] } };
  const respuestas: Record<string, unknown> = {
    '/api/config': { comunidadUrl: 'https://comunidad.example/', formacion: { kitUrl: 'https://formacion.example/' }, asistenteReady: true },
    '/api/favorites': {
      ok: true,
      user: { name: 'Persona de prueba', email: 'persona@example.com' },
      favorites: Array.from({ length: 12 }, (_, n) => ({ kind: 'portal', id: `guardado-${n}` })),
    },
    '/api/account': cuentaDePrueba,
    '/api/account/sync': cuentaDePrueba,
  };
  const page = await context.newPage();
  await page.route('**/api/**', (route) => {
    const respuesta = respuestas[new URL(route.request().url()).pathname];
    return respuesta ? route.fulfill({ json: respuesta }) : route.abort();
  });
  await page.goto(baseUrl, { waitUntil: 'load' });
  await page.locator('#aprende-btn').waitFor();
  await page.locator(cuenta === 'sin cuenta' ? '#authbar .auth-link' : '#authbar a[href="/cuenta"]').waitFor();
  if (cuenta === 'pro') await page.locator('.auth-plan').waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  return { context, page };
}

test('con cuenta, Mateo flota a la vista en toda la página y no tapa lo que hay abajo', async () => {
  for (const width of [390, 1280]) {
    const { context, page } = await abrirComo('gratis', width);
    const boton = page.getByRole('button', { name: 'Pregúntale a Mateo', exact: true });
    await boton.waitFor();
    // Con todo lo demás sin contestar, la página puede quedarse corta: aquí hace falta que baje.
    await page.addStyleTag({ content: 'body { min-height: 3000px; }' });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const { arriba, abajo, tope } = await page.evaluate(() => {
      const caja = document.querySelector('#asistente-btn')!.getBoundingClientRect();
      const barras = Array.from(document.querySelectorAll('.tabs-bar, #cookie-banner'))
        .filter((barra) => getComputedStyle(barra).position === 'fixed')
        .map((barra) => barra.getBoundingClientRect().top);
      return { arriba: caja.top, abajo: caja.bottom, tope: Math.min(innerHeight, ...barras) };
    });
    assert.ok(arriba > 0 && abajo <= tope, `${width} px: el botón va de ${arriba} a ${abajo} y solo hay sitio hasta ${tope}`);

    await boton.click();
    await page.locator('#asistente-panel.abierto').waitFor();
    assert.equal(await boton.isVisible(), false, 'el botón se queda encima de la conversación');
    await page.locator('#asistente-cerrar').click();
    assert.equal(await boton.evaluate((uno) => uno === document.activeElement), true, 'al cerrar, el foco no vuelve al botón');
    await context.close();
  }
  const { context, page } = await abrirComo('sin cuenta', 390);
  assert.equal(await page.locator('#asistente-btn').isVisible(), false);
  await context.close();
});

test('la cabecera cabe en el celular con cada tipo de cuenta', async () => {
  for (const cuenta of ['sin cuenta', 'gratis', 'pro'] as const) {
    for (const width of [320, 360, 390, 430]) {
      const { context, page } = await abrirComo(cuenta, width);
      const donde = `${cuenta}, ${width} px`;
      const { ancho, piezas } = await page.evaluate(() => ({
        ancho: document.documentElement.scrollWidth,
        piezas: Array.from(document.querySelectorAll('.cuenta-marca, .tab-fav, #comunidad-link, #authbar a, #aprende-btn'))
          .filter((pieza) => pieza.getClientRects().length)
          .map((pieza) => {
            const caja = pieza.getBoundingClientRect();
            return {
              nombre: pieza.getAttribute('aria-label') || pieza.textContent!.trim(),
              x: caja.left, y: caja.top, x2: caja.right, y2: caja.bottom,
              // Lo que ocupa su contenido de verdad, quepa o no en la caja.
              sobra: pieza.scrollWidth - pieza.clientWidth,
            };
          }),
      }));
      const pieza = (nombre: string) => piezas.find((p) => p.nombre.startsWith(nombre));

      assert.equal(ancho, width, `${donde}: la página mide ${ancho}`);
      const [marca, aprende] = [pieza('Radar CRECE'), pieza('Aprende con')];
      assert.ok(marca && aprende && pieza(cuenta === 'sin cuenta' ? 'Ingresar' : 'Tu cuenta'), `${donde}: faltan piezas`);
      for (const p of piezas) {
        assert.ok(p.x >= 0 && p.x2 <= width, `${donde}: «${p.nombre}» se sale (${p.x} a ${p.x2})`);
        assert.ok(p.sobra <= 1, `${donde}: «${p.nombre}» sale cortado`);
        assert.ok(p.y < marca.y2 && marca.y < p.y2, `${donde}: «${p.nombre}» se cayó de la línea de la marca`);
        assert.ok(p.x2 - p.x >= 44 && p.y2 - p.y >= 44, `${donde}: «${p.nombre}» mide ${p.x2 - p.x}×${p.y2 - p.y}, menos que un dedo`);
        for (const otra of piezas) {
          if (otra === p) continue;
          const sePisan = p.x < otra.x2 && otra.x < p.x2 && p.y < otra.y2 && otra.y < p.y2;
          assert.ok(!sePisan, `${donde}: «${p.nombre}» pisa «${otra.nombre}»`);
        }
      }
      const logo = await page.locator('.marca-radar').boundingBox();
      assert.ok(!logo || logo.width >= 26, `${donde}: el logo se encogió a ${logo?.width} px`);
      if (cuenta !== 'sin cuenta') {
        assert.equal(await page.locator('#c-guardados').textContent(), '12');
        const corazon = await page.locator('.tab-fav .corazon').boundingBox();
        assert.ok(corazon && corazon.width >= 16, `${donde}: el corazón mide ${corazon?.width} px`);
      }

      assert.equal(await page.locator('.pie [data-comunidad]').isVisible(), true, `${donde}: no hay por dónde ir a la comunidad`);

      // El menú cuelga de su botón: con el botón en el lado equivocado, se sale.
      await page.locator('#aprende-btn').click();
      const caja = await page.locator('#aprende-menu').boundingBox();
      assert.ok(caja && caja.x >= 0 && caja.x + caja.width <= width, `${donde}: el menú va de ${caja?.x} a ${caja && caja.x + caja.width}`);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#aprende-menu').isVisible(), false);
      await context.close();
    }
  }
});
