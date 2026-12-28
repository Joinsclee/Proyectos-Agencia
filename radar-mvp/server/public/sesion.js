/**
 * La sesión, para todas las páginas.
 *
 * `app.js` sabía renovar el token desde el primer día: si una petición vuelve 401
 * y hay token de refresco, lo canjea y reintenta. Las otras cinco páginas
 * —planes, cuenta, comparador, administración y pago— leían `radar_token` de
 * `localStorage` y lo mandaban tal cual.
 *
 * El efecto no se parecía a una sesión caducada, que es lo que lo hacía difícil de
 * ver: entrabas, usabas el Radar sin problema, ibas a «Planes» y la barra te
 * ofrecía «Ingresar» como si nunca hubieras entrado. La sesión estaba viva —el
 * token de refresco seguía siendo válido— pero esa página no sabía pedirlo, así
 * que trataba un 401 recuperable como «este visitante es anónimo». Y quien pulsa
 * «Ingresar» ya estando dentro no piensa «se me caducó el token»: piensa que la
 * herramienta le echó.
 *
 * También la usa la aplicación. Aquí se decide todo lo que toca la sesión guardada,
 * porque el almacenamiento es uno solo para todas las pestañas y para quien venga
 * detrás: entre que una página pide algo y le contestan, puede haber entrado otra
 * persona, u otra pestaña haberla renovado. Por eso tampoco se guarda copia: con una
 * vieja, «Reintentar» seguía mandando el token caducado.
 */
(function () {
  'use strict';

  /** De quién es lo personal que hay en este navegador. Sobrevive a la sesión, que puede caducar. */
  const DUENO = 'radar_dueno';
  /** Está puesta mientras lo que se guardó aquí antes de entrar no se haya sumado a la cuenta. */
  const POR_SUMAR = 'radar_por_sumar';
  /** Lo que su dueño cambió aquí y todavía no está en su cuenta: cómo quedó cada cosa, o `null` si la borró. */
  const POR_SUBIR = 'radar_por_subir_v1';
  /** Lo que cada persona va dejando aquí. */
  const LO_PERSONAL = [
    'radar_guest_favorites_v1', 'radar_preferences_v1', 'radar_setup_dismissed_v1', 'radar_simulations_v1', 'radar_alert_v1',
    POR_SUBIR,
  ];

  /** Lo que se espera por una respuesta. */
  const PLAZO_MS = 25_000;

  let renovando = null;
  /** Despierta a quien espera una renovación: vale la primera que llegue, aunque sea de un intento anterior. */
  let yaRenovada = () => {};

  const token = () => localStorage.getItem('radar_token');

  /** Quién es la persona de un token, o `null` si no lo dice. Solo sirve para comparar: quien lo comprueba es el servidor. */
  function personaDe(t) {
    try {
      return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub || null;
    } catch {
      return null;
    }
  }

  /** Para quién se pintó esta página. Cerrar la sesión no lo cambia. */
  const pintadaPara = personaDe(token());
  /** De quién es la sesión con la que esta página pide las cosas. */
  let persona = pintadaPara;
  const sigueSiendoSuya = () => personaDe(token()) === persona;

  const olvidarLoPersonal = () => [...LO_PERSONAL, DUENO, POR_SUMAR].forEach((clave) => localStorage.removeItem(clave));

  // Al cargar, antes de que nadie lea lo guardado. Sin dueño es de quien estuvo mirando sin
  // cuenta, y pasa a quien entra: es lo que se le promete al registrarse. Pero también puede
  // ser de quien usó antes este navegador, así que se suma a su cuenta y no la sustituye.
  if (persona) {
    const dueno = localStorage.getItem(DUENO);
    if (dueno && dueno !== persona) olvidarLoPersonal();
    try {
      if (!dueno && LO_PERSONAL.some((clave) => localStorage.getItem(clave))) localStorage.setItem(POR_SUMAR, '1');
      localStorage.setItem(DUENO, persona);
    } catch { /* almacenamiento lleno: la próxima vez */ }
  }

  // Alguien entró o salió desde otra pestaña, o el navegador devolvió esta página tal como
  // estaba al pulsar «atrás»: lo que enseña ya no es de quien está delante.
  window.addEventListener('storage', () => { if (!sigueSiendoSuya()) location.reload(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted && personaDe(token()) !== pintadaPara) location.reload(); });

  /** Ni la respuesta ni la petición de una persona valen para la sesión de otra. */
  function exigirQueSigaSiendoSuya() {
    if (sigueSiendoSuya()) return;
    location.reload();
    throw new Error('La sesión de este navegador ha cambiado');
  }

  /** Quita una sesión que ya no vale. Si entre tanto entró otra persona, la suya se queda. */
  function cerrar() {
    if (sigueSiendoSuya()) {
      localStorage.removeItem('radar_token');
      localStorage.removeItem('radar_refresh');
    }
    persona = null;
  }

  /** «Cerrar sesión»: quien use después este navegador no encuentra nada de quien se va. */
  function salir() {
    olvidarLoPersonal();
    cerrar();
  }

  function porSubir() {
    try { return JSON.parse(localStorage.getItem(POR_SUBIR)) || {}; } catch { return {}; }
  }
  function dejarPorSubir(cambios) {
    try { localStorage.setItem(POR_SUBIR, JSON.stringify(cambios)); } catch { /* almacenamiento lleno */ }
  }

  /**
   * Apunta un cambio para la cuenta de su dueño, tenga o no la sesión abierta ahora mismo. Sin dueño
   * no hace falta: al entrar se suma todo lo que haya. Y si ya es de otra persona, no es para la suya.
   */
  function apuntar(clave, valor) {
    const dueno = localStorage.getItem(DUENO);
    if (dueno && (!pintadaPara || dueno === pintadaPara)) dejarPorSubir({ ...porSubir(), [clave]: valor });
  }

  /** Quita lo que ya llegó a la cuenta. Lo que se volvió a cambiar por el camino sigue apuntado. */
  function yaSubido(enviado) {
    dejarPorSubir(Object.fromEntries(Object.entries(porSubir())
      .filter(([clave, valor]) => JSON.stringify(valor) !== JSON.stringify(enviado[clave]))));
  }

  /**
   * Canjea el token de refresco. Una sola renovación en vuelo a la vez.
   *
   * Al caducar fallan TODAS las peticiones de la página a la vez y cada una
   * pediría la suya. Además el token de refresco es de un solo uso: la segunda
   * llegaría con uno ya gastado y cerraría la sesión de verdad, que es
   * exactamente el fallo que esto viene a arreglar.
   *
   * Solo un 401 dice que la sesión está muerta. Cualquier otro fallo es del servicio o
   * de la red y sale como excepción, igual que un `fetch` sin conexión: borrar las
   * credenciales ahí echaría a quien las tiene bien.
   */
  async function renovar() {
    exigirQueSigaSiendoSuya();
    const refresh = localStorage.getItem('radar_refresh');
    if (!refresh) return false;
    if (renovando) return renovando;
    renovando = new Promise((listo, fallar) => {
      yaRenovada = listo;
      canjear(refresh).then(listo, fallar);
      // Se la deja de esperar, pero no se corta. Si no contestaba, la búsqueda se quedaba en
      // «Buscando…» y no había nada que pulsar; y si el servidor ya canjeó el refresco, la respuesta
      // que llegue tarde trae la única sesión que vale.
      setTimeout(() => fallar(new Error('La renovación de la sesión no contesta')), PLAZO_MS);
    }).finally(() => { renovando = null; });
    return renovando;
  }

  async function canjear(refresh) {
    const r = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refresh }),
    });
    const d = r.ok ? await r.json() : null;
    // De aquí al final no se espera a nada: nadie puede cambiar la sesión por el medio.
    exigirQueSigaSiendoSuya();
    // Otra pestaña de la misma persona se adelantó, y la buena es la suya.
    if (localStorage.getItem('radar_refresh') !== refresh) return true;
    if (r.status === 401) return false;
    if (!d) throw new Error(`No se pudo renovar la sesión: HTTP ${r.status}`);
    localStorage.setItem('radar_token', d.token);
    if (d.refreshToken) localStorage.setItem('radar_refresh', d.refreshToken);
    yaRenovada(true);
    return true;
  }

  /**
   * Una petición con ese token.
   *
   * A una lectura se la deja de esperar: si la red se muere a mitad no avisa nadie, y la página se
   * quedaba en «Cargando…». A un envío no, porque dejar de esperarlo no deshace lo que el servidor
   * ya hizo. Quien sepa que lo suyo tarda más, o que puede repetirse, dice su `plazo`.
   */
  function enviar(url, { plazo, ...opciones }, t) {
    const espera = plazo ?? (opciones.method ? null : PLAZO_MS);
    const corte = new AbortController();
    if (espera) setTimeout(() => corte.abort(new Error('El servidor no contesta')), espera);
    return fetch(url, {
      ...opciones,
      signal: corte.signal,
      headers: { ...opciones.headers, ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    });
  }

  /**
   * `fetch` con la sesión puesta, que la renueva si había caducado.
   *
   * Sin sesión hace la petición pelada, para poder usarse en rutas que responden
   * a cualquiera sin tener que preguntar antes si hay token.
   *
   * Si el servidor no reconoce el token, primero se mira el guardado: cuando ya es otro, lo renovó
   * otra petición, otra pestaña o una respuesta que llegó tarde, y se repite con ese. Sin mirarlo se
   * cerraba una sesión que estaba recién renovada.
   *
   * `laReconoce` es para las rutas que a una sesión caducada no le contestan 401, sino 200 con lo que
   * ve cualquiera. Recibe la respuesta y dice si el servidor supo quién preguntaba.
   */
  async function pedir(url, opciones = {}, laReconoce = () => true) {
    for (let renovada = false; ;) {
      exigirQueSigaSiendoSuya();
      const enviado = token();
      const res = await enviar(url, opciones, enviado);
      const rechazada = res.status === 401;
      const reconocida = !rechazada && await laReconoce(res);
      if (!enviado || reconocida) return res;
      if (token() !== enviado) continue;
      if (!renovada && await renovar()) { renovada = true; continue; }
      // Esta sesión sí está muerta. Se limpia para que la página siguiente no vuelva a intentarlo
      // con las mismas credenciales. Recién renovada y contestando 200 no es cosa de la sesión:
      // cerrarla echaría a quien la tiene bien.
      if (token() === enviado && (rechazada || !renovada)) {
        cerrar();
        window.RadarSesion.alCaducar();
      }
      return res;
    }
  }

  window.RadarSesion = {
    fetch: pedir, renovar, token, cerrar, salir,
    /** De quién es la sesión guardada. Sirve para saber si sigue delante la misma persona. */
    persona: () => personaDe(token()),
    /** Lo que hace la página cuando la sesión se acaba sola. Cada una pone lo suyo. */
    alCaducar() {},
    /** ¿Hay algo de antes de entrar que nadie ha sumado todavía? Lo puede haber hecho otra pestaña. */
    porSumar: () => localStorage.getItem(POR_SUMAR) === '1',
    yaSumado: () => localStorage.removeItem(POR_SUMAR),
    porSubir, apuntar, yaSubido,
  };
}());
