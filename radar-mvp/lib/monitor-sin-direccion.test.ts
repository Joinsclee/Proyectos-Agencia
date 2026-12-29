/**
 * El monitor mira la web que se le diga. Sin decírsela no puede inventarse una: estaría
 * vigilando el Radar de otro y dando por sano el propio.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
/** Sin red: cada petición solo se apunta. */
const SIN_RED = 'data:text/javascript,globalThis.fetch=async(u)=>{console.error("PIDIO",String(u));throw new Error("sin red")}';

test('sin MONITOR_BASE_URL no vigila nada y lo dice', () => {
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', 'tsx', '--import', SIN_RED, 'scripts/monitor-production.ts'], {
    cwd: RAIZ,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, MONITOR_OUTPUT: '/dev/null' },
  });

  assert.equal(status, 1);
  assert.doesNotMatch(stdout + stderr, /PIDIO/);
  assert.match(stderr, /MONITOR_BASE_URL/);
});
