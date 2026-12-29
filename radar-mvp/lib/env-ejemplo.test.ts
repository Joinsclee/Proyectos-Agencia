/**
 * `.env.example` es la única lista de variables que ve quien instala el Radar. Una que
 * falte es una función apagada sin que nadie sepa por qué, y un valor de relleno que pasa
 * la validación deja arrancar contra una cuenta que no existe.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
/** Las pone el sistema o la plataforma: no se configuran. */
const DEL_SISTEMA = ['PATH', 'HOME', 'DISPLAY', 'WAYLAND_DISPLAY', 'VERCEL', 'GITHUB_STEP_SUMMARY'];
/** Las únicas que pueden traer valor: son el comportamiento por defecto. */
const CON_VALOR = [
  'DEFAULT_COUNTRY_CODE', 'OPENAI_MODEL', 'RADAR_DEMO_PLAN', 'RADAR_PROXIES_DELANTE', 'REMATES_HEADLESS', 'SCRAPE_LOG_LEVEL',
];

const leer = (ruta: string): string => readFileSync(`${RAIZ}${ruta}`, 'utf8');

function variablesDelCodigo(): string[] {
  const archivos = ['api', 'cron', 'e2e', 'engine', 'lib', 'scrapers', 'scripts', 'server']
    .flatMap((carpeta) => readdirSync(`${RAIZ}${carpeta}`, { recursive: true, encoding: 'utf8' })
      .map((ruta) => `${carpeta}/${ruta}`))
    .filter((ruta) => /\.(ts|sh)$/.test(ruta) && !ruta.includes('.test.') && !ruta.includes('node_modules'));
  const usadas = archivos.flatMap((ruta) => [...leer(ruta).matchAll(/process\.env(?:\.|\[')([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]!));
  const delEsquema = [...leer('lib/env.ts').matchAll(/^ {2}([A-Z][A-Z0-9_]+): z\./gm)].map((m) => m[1]!);
  // `FINCARAIZ_API_KEY` sigue en el esquema de `lib/env.ts`, pero nadie la lee.
  return [...new Set([...usadas, ...delEsquema])].filter((v) => !DEL_SISTEMA.includes(v) && v !== 'FINCARAIZ_API_KEY');
}

const EJEMPLO = leer('.env.example');
const lineas = [...EJEMPLO.matchAll(/^(# )?([A-Z][A-Z0-9_]+)=(.*)$/gm)]
  .map(([, comentada, nombre, valor]) => ({ comentada: Boolean(comentada), nombre: nombre!, valor: valor! }));

test('están todas las variables que lee el código', () => {
  const listadas = new Set(lineas.map((l) => l.nombre));
  assert.deepEqual(variablesDelCodigo().filter((v) => !listadas.has(v)).sort(), []);
});

test('no sobran las que nadie usa ni quedan rastros de la agencia', () => {
  assert.doesNotMatch(EJEMPLO, /SUPABASE_ANON_KEY|FINCARAIZ_API_KEY/);
  assert.doesNotMatch(EJEMPLO, /joinsclee|juno8i|aspscrnvukrpuhsinswa|uqlfgnylvnefhyuvtncd|sistemacrece/i);
});

test('ninguna trae un valor de mentira que pase por bueno', () => {
  const conValor = lineas.filter((l) => !l.comentada && l.valor.trim() && !CON_VALOR.includes(l.nombre));
  assert.deepEqual(conValor.map((l) => l.nombre), []);
});
