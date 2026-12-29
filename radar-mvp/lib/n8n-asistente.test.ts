/**
 * El flujo del asistente se genera para el n8n de quien lo instala: con su dirección, sus
 * tutores y su credencial de OpenAI, y ninguna de quien escribió el guion.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

interface Nodo {
  name: string;
  onError?: string;
  parameters: { url?: string; options?: { systemMessage?: string; responseCode?: number } };
  credentials?: { openAiApi?: { id: string } };
}
interface Flujo { nodes: Nodo[]; connections: Record<string, unknown> }

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const VARIABLES = {
  RADAR_PUBLIC_URL: 'https://radar.cliente.co',
  RADAR_TUTOR_LEGAL_WEBHOOK: 'https://n8n.cliente.co/webhook/legal',
  RADAR_TUTOR_TRIBUTARIO_WEBHOOK: 'https://n8n.cliente.co/webhook/tributario',
  N8N_CREDENCIAL_OPENAI_ID: 'credencial-del-cliente',
};
const SIN_TUTORES = { RADAR_TUTOR_LEGAL_WEBHOOK: '', RADAR_TUTOR_TRIBUTARIO_WEBHOOK: '' };

function generar(cambios: Record<string, string> = {}): { codigo: number | null; salida: string; error: string } {
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/n8n-asistente.ts', '--json'], {
    cwd: RAIZ,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, DOTENV_CONFIG_PATH: '/dev/null', ...VARIABLES, ...cambios },
  });
  return { codigo: status, salida: stdout, error: stderr };
}

function flujo(cambios: Record<string, string> = {}): Flujo {
  const { codigo, salida, error } = generar(cambios);
  assert.equal(codigo, 0, error);
  return JSON.parse(salida);
}

const nodo = (f: Flujo, nombre: string): Nodo | undefined => f.nodes.find((n) => n.name === nombre);
const prompt = (f: Flujo): string => nodo(f, 'AI Agent')?.parameters.options?.systemMessage ?? '';

test('la dirección, los tutores y la credencial salen de las variables', () => {
  const f = flujo();

  assert.equal(nodo(f, 'buscar_propiedades')?.parameters.url, 'https://radar.cliente.co/api/asistente/buscar');
  assert.equal(nodo(f, 'consultar_tutor_legal')?.parameters.url, VARIABLES.RADAR_TUTOR_LEGAL_WEBHOOK);
  assert.equal(nodo(f, 'consultar_tutor_tributario')?.parameters.url, VARIABLES.RADAR_TUTOR_TRIBUTARIO_WEBHOOK);
  assert.equal(nodo(f, 'OpenAI Chat Model')?.credentials?.openAiApi?.id, 'credencial-del-cliente');
  assert.match(prompt(f), /consultar_tutor_legal/);
  assert.doesNotMatch(prompt(f), /con-tutores|sin-tutores/);
  assert.doesNotMatch(JSON.stringify(f), /joinsclee|juno8i/i);
});

test('sin tutores no quedan sus herramientas ni las promete el prompt', () => {
  const f = flujo(SIN_TUTORES);

  assert.equal(nodo(f, 'consultar_tutor_legal'), undefined);
  assert.equal(nodo(f, 'consultar_tutor_tributario'), undefined);
  assert.doesNotMatch(JSON.stringify(f.connections), /tutor/);
  assert.doesNotMatch(prompt(f), /tutor|con-tutores|sin-tutores/i);
  assert.match(prompt(f), /buscar_propiedades/);
});

test('APP_BASE_URL vale como dirección pública', () => {
  const f = flujo({ RADAR_PUBLIC_URL: '', APP_BASE_URL: 'https://otro.cliente.co/' });

  assert.equal(nodo(f, 'buscar_propiedades')?.parameters.url, 'https://otro.cliente.co/api/asistente/buscar');
});

for (const direccion of ['', 'http://localhost:8787', 'http://127.0.0.1:8787']) {
  test(`con la dirección «${direccion}» se niega: n8n no podría llamar al Radar`, () => {
    const { codigo, error } = generar({ RADAR_PUBLIC_URL: direccion });

    assert.equal(codigo, 1);
    assert.match(error, /RADAR_PUBLIC_URL/);
  });
}

test('sin la credencial de OpenAI se niega y la nombra', () => {
  const { codigo, error } = generar({ N8N_CREDENCIAL_OPENAI_ID: '' });

  assert.equal(codigo, 1);
  assert.match(error, /N8N_CREDENCIAL_OPENAI_ID/);
});

test('con un solo tutor se niega: sería un olvido', () => {
  const { codigo, error } = generar({ RADAR_TUTOR_TRIBUTARIO_WEBHOOK: '' });

  assert.equal(codigo, 1);
  assert.match(error, /RADAR_TUTOR_TRIBUTARIO_WEBHOOK/);
});

test('el fallo responde 500, para que el Radar no lo cobre como una consulta contestada', () => {
  assert.equal(nodo(flujo(), 'Respuesta Error')?.parameters.options?.responseCode, 500);
  // Sin esto, n8n para el flujo al fallar el agente y a «Respuesta Error» no llega nadie.
  assert.equal(nodo(flujo(), 'AI Agent')?.onError, 'continueErrorOutput');
});
