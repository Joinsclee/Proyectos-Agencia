// Captura cada pieza del portafolio en escritorio y móvil con un navegador invisible y sin sesiones.
// Uso: node capturar.mjs <lista.json> <carpeta de salida> [id,id,...]
// La lista es [{id, url, espera?, pasos?}]. No inicia sesión ni envía formularios.
// Cada paso puede ser {clic}, {elige: [select, opción]}, {baja: px} o {oculta: css}; con `opcional` no falla si no está.
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(AQUI, '../../Playwright/package.json'));
const { chromium } = require('playwright');

const [, , lista, salida, solo] = process.argv;
const ids = solo ? new Set(solo.split(',')) : null;
const piezas = JSON.parse(readFileSync(lista, 'utf8')).filter((p) => !ids || ids.has(p.id));
mkdirSync(salida, { recursive: true });

const PANTALLAS = [
  { nombre: 'escritorio', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 },
  { nombre: 'movil', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
];
const EN_PARALELO = 3; // la Mac tiene 8 GB
const RETO = /just a moment|un momento|attention required|verify you are human/i;

// Playwright pide su versión exacta de Chromium. Si no está, sirve la más nueva ya instalada en la Mac.
function chromiumInstalado() {
  if (existsSync(chromium.executablePath())) return undefined;
  const base = path.join(homedir(), 'Library/Caches/ms-playwright');
  const rutas = readdirSync(base)
    .filter((d) => d.startsWith('chromium_headless_shell-'))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    .map((d) => path.join(base, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell'))
    .filter(existsSync);
  if (!rutas.length) throw new Error('No hay ningún Chromium instalado para Playwright');
  return rutas[0];
}

const navegador = await chromium.launch({ executablePath: chromiumInstalado() });
const informe = [];

async function captura(pieza, pantalla) {
  const { nombre, ...opciones } = pantalla;
  const contexto = await navegador.newContext({ ...opciones, locale: 'es-CO', colorScheme: pieza.esquema || 'light' });
  const pagina = await contexto.newPage();
  const fila = { id: pieza.id, pantalla: nombre, url: pieza.url };
  try {
    const r = await pagina.goto(pieza.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    // Con el reto de Cloudflare delante no hay nada que esperar: se anota y se pasa a la siguiente.
    if (r?.status() === 403 && RETO.test(await pagina.title())) {
      Object.assign(fila, { estado: 403, titulo: await pagina.title(), final: pagina.url(), reto: true });
      return;
    }
    await pagina.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    await pagina.waitForTimeout(pieza.espera ?? 1500);
    for (const paso of pieza.pasos ?? []) {
      try {
        if (paso.clic) await pagina.locator(paso.clic).filter({ visible: true }).first().click({ timeout: 4000 });
        if (paso.elige) await pagina.locator(paso.elige[0]).first().selectOption({ label: paso.elige[1] }, { timeout: 4000 });
        if (paso.baja) await pagina.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), paso.baja);
        if (paso.oculta) await pagina.addStyleTag({ content: `${paso.oculta}{display:none!important}` });
      } catch (error) {
        if (!paso.opcional) throw error;
      }
      await pagina.waitForTimeout(paso.espera ?? 900);
    }
    // El anillo de foco del titular no se ve al usar la app: en la foto parece un fallo.
    await pagina.evaluate(() => document.activeElement?.blur?.());
    fila.estado = r?.status();
    fila.titulo = await pagina.title();
    fila.final = pagina.url();
    fila.reto = RETO.test(fila.titulo);
    if (!fila.reto) await pagina.screenshot({ path: path.join(salida, `${pieza.id}-${nombre}.png`) });
  } catch (error) {
    fila.error = String(error).split('\n')[0];
  } finally {
    await contexto.close();
    informe.push(fila);
  }
}

const cola = piezas.flatMap((p) => PANTALLAS.map((v) => [p, v]));
await Promise.all(
  Array.from({ length: EN_PARALELO }, async () => {
    while (cola.length) await captura(...cola.shift());
  }),
);
await navegador.close();
writeFileSync(path.join(salida, 'informe.json'), JSON.stringify(informe, null, 1));
for (const f of informe.sort((a, b) => a.id.localeCompare(b.id))) {
  console.log([f.id, f.pantalla, f.estado ?? '-', f.reto ? 'RETO' : f.error ?? 'ok', (f.titulo ?? '').slice(0, 60), f.final !== f.url ? f.final : ''].join(' | '));
}
