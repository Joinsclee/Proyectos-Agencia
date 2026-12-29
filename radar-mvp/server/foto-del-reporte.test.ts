/** La foto del reporte: la misma de la ficha, empotrada, y nunca la hoja del banco. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { crearFotoDelReporte, primeraFoto } from './foto-del-reporte.js';

const DEL_PORTAL = 'https://cdn2.infocasas.com.uy/repo/img/1.jpg';
const HOJA = 'https://base.radar.example/storage/v1/object/public/inmuebles-pdf/bbva/1.png';
const foto = (ancho: number) => sharp({ create: { width: ancho, height: 600, channels: 3, background: '#7799bb' } }).png().toBuffer();

const preparar = (cambios: Partial<Parameters<typeof crearFotoDelReporte>[0]> = {}) => {
  const [pedidas, avisos] = [[] as string[], [] as string[]];
  const traer = crearFotoDelReporte({
    bajar: async (direccion) => { pedidas.push(direccion); return foto(2_000); },
    recortada: async (id) => { pedidas.push(`recorte ${id}`); return foto(700); },
    avisar: (texto) => { avisos.push(texto); },
    ...cambios,
  });
  return { traer, pedidas, avisos };
};

test('se queda con la primera foto que se puede enseñar', () => {
  assert.equal(primeraFoto({ image_url: DEL_PORTAL }), DEL_PORTAL);
  assert.equal(primeraFoto({ image_url: HOJA, features: { images: [HOJA, DEL_PORTAL] } }), DEL_PORTAL, 'la hoja trae dirección y teléfono');
  assert.equal(primeraFoto({ image_url: 'https://base.radar.example/placeholders/ai/house.jpg' }), null, 'un dibujo nuestro no es su foto');
  assert.equal(primeraFoto({ image_url: null, features: {} }), null);
});

test('solo se baja de los servidores de los portales y los bancos', () => {
  for (const direccion of [
    'http://127.0.0.1:8787/ready', 'https://169.254.169.254/latest', 'https://localhost/x.jpg', 'http://cdn2.infocasas.com.uy/1.jpg',
    'https://infocasas.com.uy.otro.example/1.jpg', 'https://otroinfocasas.com.uy/1.jpg', 'file:///etc/passwd', 'no es una dirección',
  ]) assert.equal(primeraFoto({ image_url: direccion }), null, direccion);
});

test('va empotrada y reducida', async () => {
  const { traer, pedidas } = preparar();
  const enLinea = await traer({ id: 'a', image_url: DEL_PORTAL });
  assert.match(enLinea ?? '', /^data:image\/jpeg;base64,/);
  const { width, format } = await sharp(Buffer.from(enLinea!.split(',')[1]!, 'base64')).metadata();
  assert.deepEqual([width, format], [800, 'jpeg']);
  assert.deepEqual(pedidas, [DEL_PORTAL]);
});

test('la de un banco es el recorte de su hoja', async () => {
  const { traer, pedidas } = preparar();
  assert.ok(await traer({ id: 'b-1', _foto_banco: '/img/banco/b-1', image_url: HOJA }));
  assert.deepEqual(pedidas, ['recorte b-1']);
  assert.equal(await preparar({ recortada: async () => null }).traer({ id: 'b-1', _foto_banco: '/img/banco/b-1' }), null, 'la hoja no traía foto');
});

test('si no se puede traer, el reporte sale sin foto y queda dicho en el registro', async () => {
  const caida = preparar({ bajar: async () => { throw new Error('respondió 503'); } });
  assert.equal(await caida.traer({ id: 'a', image_url: DEL_PORTAL }), null);
  assert.match(caida.avisos[0] ?? '', /reporte de a: sale sin foto: respondió 503/);

  const rota = preparar({ bajar: async () => Buffer.from('<html>no es una foto</html>') });
  assert.equal(await rota.traer({ id: 'a', image_url: DEL_PORTAL }), null);
  assert.equal(rota.avisos.length, 1);
});
