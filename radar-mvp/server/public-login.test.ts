/** Crear cuenta e ingresar: qué se pide, qué se manda y a dónde se va después. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { abrirPagina, textoDe, type OpcionesDePagina, type Respuesta } from './demo/pagina-de-prueba.js';

const GUIONES = ['ficha-pendiente.js', 'nombres.js', 'regla.js', 'tarjetas.js', 'marco.js', 'login.js'];
const MAPA = { ok: true, ancho: 470, alto: 642, apagados: 'M1 1h0', encendidos: 'M2 2h0', nombres: [], municipios: 140, avisos: 137_000 };

async function abrir(opciones: Partial<OpcionesDePagina> = {}, red: Record<string, Respuesta> = {}) {
  const mandado: Array<[string, unknown]> = [];
  const pagina = await abrirPagina({
    html: 'login.html', guiones: GUIONES, ...opciones,
    responder: (ruta, peticion) => {
      if (peticion.body) mandado.push([ruta, JSON.parse(String(peticion.body))]);
      return red[ruta] ?? { cuerpo: ruta === '/api/mapa' ? MAPA : {} };
    },
  });
  const enviar = async (form: string) => {
    for (const f of pagina.el(form).escuchas('submit', false)) await f({ preventDefault() {} });
    await pagina.asentar();
  };
  return { ...pagina, mandado, enviar };
}

test('para crear una cuenta se piden ocho caracteres; para entrar valen las contraseñas de antes, más cortas', async () => {
  const { el, pulsar } = await abrir();
  assert.equal(el('password').getAttribute('minlength'), '8');
  assert.equal(el('acepta-terminos').hidden || el('casillas').hidden, false);

  pulsar(el('cambiar-modo'));
  assert.equal(el('title').textContent, 'Inicia sesión');
  assert.equal(el('password').getAttribute('autocomplete'), 'current-password');
  assert.equal(el('password').getAttribute('placeholder'), 'Tu contraseña');
  assert.equal(el('password').getAttribute('minlength'), null);
  // Una casilla escondida y obligatoria no deja enviar, y no dice por qué.
  assert.equal(el('casillas').hidden, true);
  assert.equal((el('acepta-terminos') as unknown as { required: boolean }).required, false);
  assert.equal((el('name') as unknown as { required: boolean }).required, false);
});

test('las dos casillas nacen sin marcar y su respuesta viaja con el registro', async () => {
  const cuenta = { '/api/auth/register': { cuerpo: { ok: true } }, '/api/auth/login': { cuerpo: { ok: true, token: 't', refreshToken: 'r' } } };
  for (const correos of [false, true]) {
    const { el, enviar, mandado, guardado, contexto } = await abrir({}, cuenta);
    assert.deepEqual([el('acepta-terminos').checked, el('acepta-correos').checked], [false, false]);
    Object.assign(el('name'), { value: 'Ana' });
    Object.assign(el('email'), { value: 'ana@radar.example' });
    Object.assign(el('password'), { value: 'una-clave-larga' });
    el('acepta-terminos').checked = true;
    el('acepta-correos').checked = correos;
    await enviar('form');

    assert.deepEqual(mandado[0], ['/api/auth/register', {
      name: 'Ana', email: 'ana@radar.example', password: 'una-clave-larga', acceptTerms: true, acceptEmails: correos,
    }]);
    assert.equal(guardado.get('radar_token'), 't');
    assert.equal(contexto.location.href, '/');
  }
});

test('al entrar se vuelve a la página de Radar que mandó aquí, y a ninguna otra', async () => {
  const entra = { '/api/auth/login': { cuerpo: { ok: true, token: 't' } } };
  for (const [next, llega] of [
    ['/pago?reference=RADAR-1', '/pago?reference=RADAR-1'], ['/planes', '/planes'], ['', '/'], ['/admin', '/'],
    ['https://otra.example/pago', '/'], ['//otra.example/pago', '/'], ['javascript:alert(1)', '/'],
  ]) {
    const pagina = await abrir({ direccion: `/login?next=${encodeURIComponent(next)}` }, entra);
    pagina.pulsar(pagina.el('cambiar-modo'));
    await pagina.enviar('form');
    await pagina.avanzar(1_000);
    assert.equal(pagina.contexto.location.href, llega, next);
  }
});

test('quien viene de una ficha la ve al lado, y puede volver a ella', async () => {
  const visto = { type: 'apartment', city: 'medellin', price: 470_000_000, discount_pct: 53, crece_tier: 'oportunidad_fuerte', foto: 'https://fotos.example/1.jpg' };
  const nota = (cambios: object) => ({ radar_ficha_pendiente_v1: JSON.stringify({ kind: 'portal', id: 'a-1', titulo: 'Apartamento en Medellín', ts: Date.UTC(2026, 11, 27, 15), visto, ...cambios }) });
  const { el, peticiones } = await abrir({ guardado: nota({}) });
  assert.match(textoDe(el('entrada-ficha').innerHTML), /Oportunidad Fuerte \$470 millones 53% menos Apartamento en Medellín/);
  assert.match(el('entrada-ficha').innerHTML, /src="https:\/\/fotos\.example\/1\.jpg"/);
  assert.equal(el('volver').href, '/?kind=portal&id=a-1');
  assert.equal(el('volver').hidden, false);
  assert.ok(!peticiones.some((ruta) => ruta.startsWith('/api/mapa')), 'el mapa no se pide si no se va a ver');

  // Lo que sale del almacenamiento no puede escribir en la página.
  const rara = await abrir({ guardado: nota({ titulo: '<img src=x>', visto: { ...visto, foto: 'javascript:alert(1)', city: '"><script>' } }) });
  assert.doesNotMatch(rara.el('entrada-ficha').innerHTML, /javascript:|<img src=x>|<script/);
  // Y una nota de antes, sin lo que se veía, no rompe nada.
  const vieja = await abrir({ guardado: nota({ visto: undefined }) });
  assert.equal(vieja.el('entrada-ficha').hidden, true);
  assert.match(vieja.el('entrada-titular').textContent, /Te falta un paso/);
});

test('sin ficha se ve el mapa con sus cifras, y si no se han contado no se dice ninguna', async () => {
  const con = await abrir();
  assert.equal(con.el('entrada-titular').textContent, '137.000 avisos en 140 municipios');
  assert.match(con.el('entrada-dibujo').innerHTML, /<path class="es-encendido" d="M2 2h0"/);
  for (const respuesta of [{ cuerpo: { ...MAPA, avisos: null } }, { status: 502, cuerpo: '<html>' }]) {
    const sin = await abrir({}, { '/api/mapa': respuesta });
    assert.doesNotMatch(sin.el('entrada-titular').textContent, /\d|null/);
  }
});

test('el mapa de verdad se pone encima del dibujo, y si no se puede la página sigue igual', async () => {
  const luces = { cuerpo: { ok: true, luces: [[-75.58, 6.24]], recorrido: [{ lat: 6.24, lng: -75.58, titulo: 'Casa en Medellín', precio: 1, rebaja: 30 }] } };
  for (const pasa of ['se monta', 'falla', 'ahorra datos']) {
    const pedidos: Array<Record<string, any>> = [];
    const RadarMapaAcceso = { montar: async (que: Record<string, any>) => { pedidos.push(que); if (pasa === 'falla') throw new Error('sin WebGL'); return pasa === 'se monta'; } };
    const { el } = await abrir({ globales: { RadarMapaAcceso } }, { '/api/mapa/luces': luces });
    assert.equal(pedidos.length, 1);
    assert.deepEqual([pedidos[0].caja.id, pedidos[0].luces.length, pedidos[0].paradas.length], ['entrada-calles', 1, 1]);
    assert.equal(el('entrada-titular').textContent, '137.000 avisos en 140 municipios');
    // Lo que se explica es lo que se ve: luces en el mapa, puntos en el dibujo.
    assert.match(el('entrada-texto').textContent, pasa === 'se monta' ? /^Cada luz/ : /^Cada punto dorado/, pasa);
  }
});

test('la página de entrada nombra lo que pasa a la cuenta: las simulaciones guardadas sin haber entrado', async () => {
  const guardadas = (cuantas: number) => JSON.stringify(Array.from({ length: cuantas }, (_, id) => ({ key: `banco:${id}`, kind: 'banco', id, base: 500 })));
  for (const [guardado, crear, entrar, detalle] of [
    [{}, 'Descubre 20 oportunidades de inmuebles al mes, gratis.', 'Ingresa para ver tus oportunidades.', ''],
    [{ radar_guest_simulations_v1: 'esto no se lee' }, 'Descubre 20 oportunidades de inmuebles al mes, gratis.', 'Ingresa para ver tus oportunidades.', ''],
    [{ radar_guest_simulations_v1: guardadas(1) }, 'Crea tu cuenta y pasa a ella lo que guardaste aquí.', 'Ingresa y pasa a tu cuenta lo que guardaste aquí.', 'Guardada en este dispositivo: 1 simulación.'],
    [{ radar_guest_simulations_v1: guardadas(2) }, 'Crea tu cuenta y pasa a ella lo que guardaste aquí.', 'Ingresa y pasa a tu cuenta lo que guardaste aquí.', 'Guardadas en este dispositivo: 2 simulaciones.'],
    // Aquí se acabó la sesión de alguien: lo guardado puede ser suyo, y solo pasa a su cuenta.
    [{ radar_guest_simulations_v1: guardadas(1), radar_cuenta_v1: '{"de":"ana"}' }, 'Descubre 20 oportunidades de inmuebles al mes, gratis.', 'Si entras con la misma cuenta de antes, pasa a ella lo que guardaste aquí.', 'Guardada en este dispositivo: 1 simulación.'],
  ] as Array<[Record<string, string>, string, string, string]>) {
    const { el, pulsar } = await abrir({ guardado });

    assert.equal(el('subtitle').textContent, crear);
    assert.equal(el('pending-context').hidden, !detalle);
    if (detalle) assert.equal(el('pending-context').textContent, detalle);
    pulsar(el('cambiar-modo'));
    assert.equal(el('subtitle').textContent, entrar);
  }
});
