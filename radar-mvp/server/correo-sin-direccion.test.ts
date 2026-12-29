/** Publicado sin `APP_BASE_URL`, los botones de un correo llevarían a `localhost`: mejor que no salga. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.NODE_ENV = 'production';
delete process.env.APP_BASE_URL;
process.env.RESEND_API_KEY = 're_de_mentira_000';
process.env.ALERTS_FROM_EMAIL = 'radar@ejemplo.co';
const { correoListo } = await import('./correo.js');
const { hacerTarea } = await import('../cron/scheduler.js');

test('sin saber la dirección de la web no se manda ningún correo', () => {
  assert.equal(correoListo(), false);
});

test('y el trabajo de avisos falla diciendo por qué, que es lo que lee el panel', async () => {
  await assert.rejects(hacerTarea('alertas'), /No se mandó ningún aviso\. Falta APP_BASE_URL[^.]*$/);
});
