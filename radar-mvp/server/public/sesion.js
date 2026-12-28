/**
 * La sesión, para las páginas que no son la aplicación.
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
 * También la carga la aplicación. Aquí se decide todo lo que toca la sesión guardada,
 * porque el almacenamiento es uno solo para todas las pestañas y para quien venga
 * detrás: entre que una página pide algo y le contestan, puede haber entrado otra
 * persona. Va con nombre propio porque `app.js` define `fetchConSesion` en el ámbito
 * global que comparten estos scripts clásicos.
 */
(function () {
  'use strict';

  /** De quién es lo personal que hay en este navegador. Sobrevive a la sesión, que puede caducar. */
  const DUENO = 'radar_dueno';
  /** Está puesta mientras lo que se guardó aquí antes de entrar no se haya sumado a la cuenta. */
  const POR_SUMAR = 'radar_por_sumar';
  /** Lo que cada persona va dejando aquí y la aplicación sube a su cuenta al entrar. */
  const LO_PERSONAL = [
    'radar_guest_favorites_v1', 'radar_preferences_v1', 'radar_setup_dismissed_v1', 'radar_simulations_v1', 'radar_alert_v1',
  ];

  /** Lo que se espera por una renovación: lo mismo que por todo lo demás que pide la página. */
  const PLAZO_MS = 25_000;

  let renovando = null;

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
  let porSumar = false;
  if (persona) {
    const dueno = localStorage.getItem(DUENO);
    if (dueno && dueno !== persona) olvidarLoPersonal();
    porSumar = dueno ? localStorage.getItem(POR_SUMAR) === '1' : LO_PERSONAL.some((clave) => localStorage.getItem(clave));
    try {
      if (porSumar) localStorage.setItem(POR_SUMAR, '1');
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
    renovando = conPlazo(canjear(refresh)).finally(() => { renovando = null; });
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
    return true;
  }

  /**
   * Deja de esperar a la renovación, pero no la corta.
   *
   * Sin esto, si no contestaba, la búsqueda se quedaba en «Buscando…» y no había nada que pulsar. Y
   * el token de refresco es de un solo uso: si el servidor ya lo canjeó, la respuesta que llegue
   * tarde trae la única sesión que vale.
   */
  function conPlazo(renovacion) {
    const plazo = new Promise((_, fallar) => {
      setTimeout(() => fallar(new Error('La renovación de la sesión no contesta')), PLAZO_MS);
    });
    return Promise.race([renovacion, plazo]);
  }

  /**
   * `fetch` con el token puesto y renovación automática ante un 401.
   *
   * Sin sesión hace la petición pelada, para poder usarse en rutas que responden
   * a cualquiera sin tener que preguntar antes si hay token.
   */
  async function pedir(url, opciones = {}) {
    const con = () => {
      exigirQueSigaSiendoSuya();
      const t = token();
      return fetch(url, {
        ...opciones,
        headers: { ...(opciones.headers || {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      });
    };
    let res = await con();
    if (res.status !== 401 || !token()) return res;
    if (await renovar()) {
      res = await con();
      if (res.status !== 401) return res;
    }
    // El refresco tampoco vale: esta sesión sí está muerta. Se limpia para que la
    // página siguiente no vuelva a intentarlo con las mismas credenciales.
    cerrar();
    return res;
  }

  window.RadarSesion = {
    fetch: pedir, renovar, token, cerrar, salir,
    /** ¿Hay algo de antes de entrar que todavía no está en la cuenta? Vale lo que había al cargar. */
    porSumar: () => porSumar,
    yaSumado() { porSumar = false; localStorage.removeItem(POR_SUMAR); },
  };
}());
