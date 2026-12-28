/**
 * El botón Atrás.
 *
 * En un celular la ficha tapa la pantalla entera y se sale de ella con Atrás; antes eso
 * sacaba de Radar. La cuenta de los pasos vive aparte del DOM, en `public/historial.js`,
 * y se prueba con un navegador de mentira cuyo `go()` contesta después, como el de verdad.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

interface Capa { ficha: { kind: string; id: string } | null; ventana: string | null }
interface Historial {
  abrir(pedida: { kind?: string; id?: string; ventana?: string }): Capa | null;
  mostrada(): void;
  cerrar(): void;
  volver(): void;
  escribir(query: string, empujar?: boolean): void;
  arrancar(ficha: { kind: string; id: string } | null): Capa | null;
  alVolver(estado: unknown): boolean;
  capaActual(): Capa | null;
}

const LISTADO = '/?tab=portal&city=cali';
const DE_FUERA = 'https://otra-web.example/';

/** Radar abierto en una pestaña que venía de otra web, con lo justo de la app para usar el historial. */
async function abrirRadar(direccion = LISTADO, { recargada = false, sinHistorial = false, sordo = false } = {}) {
  const ventana: Record<string, any> = {};
  const contexto = vm.createContext({ window: ventana, URLSearchParams });
  for (const guion of ['url-estado.js', 'historial.js']) {
    vm.runInContext(await readFile(new URL(`./public/${guion}`, import.meta.url), 'utf8'), contexto);
  }

  const fichaDe = (url: string) => ventana.__radarUrlEstado.leer(url.split('?')[1] ?? '').ficha;
  const pasos: Array<{ url: string; estado: any }> = [{ url: DE_FUERA, estado: null }, { url: direccion, estado: null }];
  if (recargada) {
    const { kind, id } = fichaDe(direccion);
    pasos.splice(1, 1, { url: LISTADO, estado: null }, { url: direccion, estado: { radar: { nivel: 1, ficha: { kind, id }, ventana: null } } });
  }
  let aqui = pasos.length - 1;
  const saltos: Array<() => void> = [];
  const alarmas: Array<() => void> = [];
  let pantalla: string | null = null;
  let laMovioLaPersona: boolean | null = null;
  const pedidas: string[] = [];

  const escribir = (donde: () => void) => { if (sinHistorial) throw new Error('SecurityError'); donde(); };
  const historia = {
    get state() { return pasos[aqui].estado; },
    pushState: (estado: unknown, _: string, url: string) => escribir(() => {
      pasos.splice(aqui + 1, Infinity, { url, estado: structuredClone(estado) });
      aqui += 1;
    }),
    replaceState: (estado: unknown, _: string, url: string) => escribir(() => { pasos[aqui] = { url, estado: structuredClone(estado) }; }),
    go(cuantos: number) {
      if (sordo) return;
      saltos.push(() => {
        if (!pasos[aqui + cuantos]) return;
        aqui += cuantos;
        if (pasos[aqui].url !== DE_FUERA) laMovioLaPersona = h.alVolver(pasos[aqui].estado);
      });
    },
  };
  const h: Historial = ventana.__radarHistorial.crear({
    historia,
    ruta: {
      ahora: () => pasos[aqui].url,
      con: (ficha: unknown, query = pasos[aqui].url.split('?')[1] ?? '') => `/?${ventana.__radarUrlEstado.conFicha(query, ficha)}`.replace(/\?$/, ''),
    },
    alAbrir: (capa: Capa) => { pedidas.push(nombre(capa)); enseñar(capa); },
    alCerrar: () => { pantalla = null; },
    esperar: (f: () => void) => alarmas.push(f),
  });
  const nombre = (capa: Capa) => capa.ventana ?? `${capa.ficha?.kind} ${capa.ficha?.id}`;
  /** Lo que hace la app cuando por fin tiene qué enseñar: solo si sigue siendo lo que se espera. */
  const enseñar = (capa: Capa) => { if (h.capaActual() === capa) { pantalla = nombre(capa); h.mostrada(); } };
  const asentar = () => { while (saltos.length) saltos.shift()!(); };

  return {
    h, pedidas, enseñar, asentar,
    /** Tocar una tarjeta: devuelve la ficha que queda cargando, o `null` si ya lo estaba. */
    tocar(kind: string, id: string) { const capa = h.abrir({ kind, id }); if (capa) pedidas.push(nombre(capa)); return capa; },
    /** Tocarla y que llegue. */
    abrirFicha(kind: string, id: string) { const capa = h.abrir({ kind, id }); assert.ok(capa); enseñar(capa); },
    atras() { historia.go(-1); asentar(); },
    adelante() { historia.go(1); asentar(); },
    pantalla: () => pantalla,
    direccion: () => pasos[aqui].url,
    /** Cuántas veces hay que pulsar Atrás para salir de Radar. */
    paraSalir: () => aqui,
    pasos: () => pasos.length - 1,
    laMovioLaPersona: () => laMovioLaPersona,
    sonarAlarmas: () => { while (alarmas.length) alarmas.shift()!(); },
  };
}

test('historial: abrir una ficha suma un paso y la pone en la dirección, junto a los filtros', async () => {
  const radar = await abrirRadar();
  radar.abrirFicha('portal', '7');
  assert.equal(radar.direccion(), `${LISTADO}&kind=portal&id=7`);
  assert.equal(radar.paraSalir(), 2);
});

test('historial: Atrás cierra la ficha y Adelante la vuelve a abrir', async () => {
  const radar = await abrirRadar();
  radar.abrirFicha('portal', '7');
  radar.atras();
  assert.deepEqual([radar.pantalla(), radar.direccion()], [null, LISTADO]);
  radar.adelante();
  assert.deepEqual([radar.pantalla(), radar.direccion()], ['portal 7', `${LISTADO}&kind=portal&id=7`]);
});

test('historial: cerrar con la X quita ese mismo paso', async () => {
  const radar = await abrirRadar();
  radar.abrirFicha('portal', '7');
  assert.equal(radar.paraSalir(), 2);
  radar.h.cerrar();
  assert.equal(radar.pantalla(), null, 'se cierra ya, sin esperar al navegador');
  radar.asentar();
  assert.deepEqual([radar.direccion(), radar.paraSalir()], [LISTADO, 1]);
});

test('historial: de una ficha a otra, Atrás vuelve a la anterior y la X cierra las dos', async () => {
  const radar = await abrirRadar();
  radar.abrirFicha('portal', '7');
  radar.abrirFicha('banco', '8');
  radar.atras();
  assert.equal(radar.pantalla(), 'portal 7');
  radar.abrirFicha('banco', '9');
  radar.h.cerrar();
  radar.asentar();
  assert.deepEqual([radar.pantalla(), radar.direccion(), radar.paraSalir()], [null, LISTADO, 1]);
});

test('historial: quien llega por un enlace a una ficha y la cierra se queda en el listado', async () => {
  const radar = await abrirRadar('/?city=cali&kind=banco&id=9');
  const capa = radar.h.arrancar({ kind: 'banco', id: '9' });
  assert.ok(capa);
  radar.enseñar(capa);
  assert.equal(radar.direccion(), '/?city=cali&kind=banco&id=9');
  radar.h.cerrar();
  radar.asentar();
  assert.deepEqual([radar.pantalla(), radar.direccion()], [null, '/?city=cali']);
});

test('historial: una ventana sin dirección propia también se cierra con Atrás', async () => {
  const radar = await abrirRadar();
  radar.h.abrir({ ventana: 'bienvenida' });
  radar.h.mostrada();
  assert.deepEqual([radar.direccion(), radar.paraSalir()], [LISTADO, 2]);
  radar.atras();
  assert.deepEqual([radar.direccion(), radar.paraSalir(), radar.h.capaActual()], [LISTADO, 1, null]);
});

test('historial: recargar con una ficha abierta la vuelve a poner sin sumar pasos', async () => {
  const radar = await abrirRadar(`${LISTADO}&kind=portal&id=7`, { recargada: true });
  const capa = radar.h.arrancar({ kind: 'portal', id: '7' });
  assert.deepEqual([capa?.ficha?.kind, capa?.ficha?.id], ['portal', '7']);
  assert.deepEqual([radar.pasos(), radar.paraSalir()], [2, 2]);
  radar.enseñar(capa!);
  radar.h.cerrar();
  radar.asentar();
  assert.deepEqual([radar.direccion(), radar.paraSalir()], [LISTADO, 1]);
});

test('historial: cambiar un filtro no suma pasos, y cambiar de sección sí', async () => {
  const radar = await abrirRadar();
  radar.h.escribir('tab=portal&city=bogota');
  assert.deepEqual([radar.direccion(), radar.paraSalir()], ['/?tab=portal&city=bogota', 1]);
  radar.h.escribir('tab=bancos', true);
  assert.deepEqual([radar.direccion(), radar.paraSalir()], ['/?tab=bancos', 2]);
});

test('historial: lo que se busca con una ficha abierta no la saca de la dirección, y sigue ahí al cerrarla', async () => {
  for (const cerrar of ['cerrar', 'atras'] as const) {
    const radar = await abrirRadar();
    radar.abrirFicha('portal', '7');
    radar.h.escribir('tab=bancos&city=cali', true);
    assert.deepEqual([radar.direccion(), radar.paraSalir()], ['/?tab=bancos&city=cali&kind=portal&id=7', 2]);
    if (cerrar === 'cerrar') { radar.h.cerrar(); radar.asentar(); } else radar.atras();
    assert.deepEqual([radar.pantalla(), radar.direccion(), radar.paraSalir()], [null, '/?tab=bancos&city=cali', 1]);
  }
});

test('historial: si se vuelve atrás mientras la ficha carga, al llegar ya no se enseña', async () => {
  const radar = await abrirRadar();
  const cargando = radar.tocar('portal', '7');
  radar.atras();
  radar.enseñar(cargando!);
  assert.deepEqual([radar.pantalla(), radar.direccion(), radar.paraSalir()], [null, LISTADO, 1]);
});

test('historial: dos toques en la misma tarjeta son un paso y una petición', async () => {
  const radar = await abrirRadar();
  assert.ok(radar.tocar('portal', '7'));
  assert.equal(radar.tocar('portal', '7'), null);
  assert.deepEqual([radar.pedidas, radar.paraSalir()], [['portal 7'], 2]);
});

test('historial: otra tarjeta tocada mientras la primera carga ocupa su paso', async () => {
  const radar = await abrirRadar();
  const primera = radar.tocar('portal', '7');
  const segunda = radar.tocar('banco', '8');
  radar.enseñar(segunda!);
  radar.enseñar(primera!);
  assert.deepEqual([radar.pantalla(), radar.paraSalir()], ['banco 8', 2]);
  radar.atras();
  assert.deepEqual([radar.pantalla(), radar.direccion()], [null, LISTADO]);
});

test('historial: cerrar una ficha y abrir otra enseguida deja el listado debajo', async () => {
  const radar = await abrirRadar();
  radar.abrirFicha('portal', '7');
  radar.h.cerrar();
  radar.abrirFicha('banco', '8');
  radar.asentar();
  assert.deepEqual([radar.pantalla(), radar.direccion(), radar.paraSalir()], ['banco 8', `${LISTADO}&kind=banco&id=8`, 2]);
  radar.atras();
  assert.deepEqual([radar.pantalla(), radar.direccion()], [null, LISTADO]);
});

test('historial: cerrar y cambiar de sección en el mismo gesto deja la sección nueva', async () => {
  const radar = await abrirRadar();
  radar.abrirFicha('portal', '7');
  radar.h.cerrar();
  radar.h.escribir('tab=bancos', true);
  radar.asentar();
  assert.deepEqual([radar.direccion(), radar.paraSalir()], ['/?tab=bancos', 2]);
  // La pantalla ya va por delante: releer aquí la búsqueda devolvería a la sección anterior.
  assert.equal(radar.laMovioLaPersona(), false);
  radar.atras();
  assert.equal(radar.direccion(), LISTADO);
  assert.equal(radar.laMovioLaPersona(), true);
});

test('historial: un aviso encima de una ficha se cierra y la ficha vuelve', async () => {
  const radar = await abrirRadar();
  radar.tocar('portal', '7');
  radar.h.abrir({ ventana: 'bienvenida' });
  radar.h.mostrada();
  assert.equal(radar.paraSalir(), 3);
  radar.h.cerrar();
  radar.asentar();
  assert.deepEqual([radar.pantalla(), radar.paraSalir()], ['portal 7', 2]);
});

test('historial: una ficha que no se pudo abrir devuelve a donde se estaba', async () => {
  const radar = await abrirRadar();
  radar.abrirFicha('portal', '7');
  radar.tocar('banco', '8');
  radar.h.volver();
  radar.asentar();
  assert.deepEqual([radar.h.capaActual()?.ficha?.id, radar.paraSalir()], ['7', 2]);
});

test('historial: si el navegador no contesta al cerrar, se pueden seguir abriendo fichas', async () => {
  const radar = await abrirRadar(LISTADO, { sordo: true });
  radar.abrirFicha('portal', '7');
  radar.h.cerrar();
  radar.sonarAlarmas();
  assert.equal(radar.direccion(), LISTADO);
  radar.abrirFicha('banco', '8');
  assert.deepEqual([radar.pantalla(), radar.direccion()], ['banco 8', `${LISTADO}&kind=banco&id=8`]);
});

test('historial: si el navegador no deja escribir pasos, las fichas abren y cierran sin salir de Radar', async () => {
  const radar = await abrirRadar(LISTADO, { sinHistorial: true });
  radar.abrirFicha('portal', '7');
  assert.equal(radar.pantalla(), 'portal 7');
  radar.h.cerrar();
  radar.asentar();
  assert.deepEqual([radar.pantalla(), radar.direccion()], [null, LISTADO]);
});
