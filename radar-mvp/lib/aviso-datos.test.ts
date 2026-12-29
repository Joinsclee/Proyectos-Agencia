/**
 * El aviso de «Datos sin actualizar» se abre cuando toca y no se calla por error.
 *
 * Se ejecuta el guion de verdad con un `gh` de mentira que solo apunta lo que haría.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DATA_PROBES, runProductionMonitor, type MonitorReport } from './production-monitor.js';

const GUION = fileURLToPath(new URL('../scripts/aviso-datos.sh', import.meta.url));
const TITULO = '[Radar CRECE] Datos sin actualizar';
const YA_ABIERTO = [{ number: 41, title: TITULO }];
const conJq = spawnSync('jq', ['--version']).status === 0;

const dir = mkdtempSync(join(tmpdir(), 'radar-aviso-'));
after(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(join(dir, 'gh'), `#!/bin/bash
if [ "$1 $2" = "issue list" ]; then
  while [ $# -gt 0 ]; do [ "$1" = --jq ] && filtro=$2; shift; done
  printf '%s' "$AVISOS" | jq -r "$filtro"
else
  printf '%s\\n' "$*"
fi
`);
chmodSync(join(dir, 'gh'), 0o755);

/** Lo que escribe el monitor cuando la web contesta eso a cada ruta. */
const informe = (contesta: (ruta: string) => Response): Promise<MonitorReport> => runProductionMonitor({
  baseUrl: 'https://radar.test', probes: DATA_PROBES, fetchImpl: async (url) => contesta(new URL(url).pathname),
});

function avisar(datos: MonitorReport | null, avisos: object[] = []): { codigo: number | null; hizo: string } {
  const archivo = join(dir, 'informe.json');
  rmSync(archivo, { force: true });
  if (datos) writeFileSync(archivo, JSON.stringify(datos));
  const { status, stdout } = spawnSync('bash', [GUION], {
    encoding: 'utf8',
    env: {
      PATH: `${dir}${delimiter}${process.env.PATH}`,
      MONITOR_OUTPUT: archivo,
      AVISOS: JSON.stringify(avisos),
      EJECUCION: 'https://github.test/runs/1',
    },
  });
  return { codigo: status, hizo: stdout };
}

const VIVA = { ok: true, status: 'alive', uptime_s: 20 };
const carga = { nombre: 'bancos', dias: 4.8, estado: 'ok', vencida: false };
const cifras = (cambios: object = {}) => ({
  available: true, portal_total: 137_555, bancos: 375, remates: 80, frescura: { fuentes: [carga] }, ...cambios,
});
const web = (deLasCifras: () => Response) => (ruta: string) => (ruta === '/health' ? Response.json(VIVA) : deLasCifras());

describe('el aviso de datos sin actualizar', { skip: conJq ? false : 'sin jq en este equipo' }, () => {
  test('se abre si falta algo, y al día siguiente se pone al día en vez de abrir otro', async () => {
    const vacia = await informe(web(() => Response.json(cifras({ remates: 0 }))));

    assert.match(avisar(vacia).hizo, /^issue create .*Remates está vacía/s);
    assert.match(avisar(vacia, YA_ABIERTO).hizo, /^issue edit 41 .*Remates está vacía/s);
  });

  test('se cierra cuando los datos vuelven', async () => {
    const alDia = await informe(web(() => Response.json(cifras())));

    assert.match(avisar(alDia, YA_ABIERTO).hizo, /^issue close 41 /);
    assert.equal(avisar(alDia).hizo, '');
  });

  test('con la web entera caída no se toca: de eso avisa la otra revisión', async () => {
    const caida = await informe(() => new Response('Bad Gateway', { status: 502 }));

    assert.doesNotMatch(avisar(caida, YA_ABIERTO).hizo, /^issue/m);
  });

  test('si la web va bien y solo fallan las cifras, avisa: nadie más mira esa ruta', async () => {
    const rota = await informe(web(() => new Response('Bad Gateway', { status: 502 })));

    assert.match(avisar(rota).hizo, /^issue create .*\/api\/stats.*HTTP 502/s);
  });

  test('sin informe del monitor la revisión queda en rojo, no callada', () => {
    assert.notEqual(avisar(null).codigo, 0);
  });
});
