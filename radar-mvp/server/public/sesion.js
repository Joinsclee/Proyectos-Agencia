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

  /**
   * Lo último que contestó la cuenta, para enseñar algo mientras contesta otra vez. NUNCA se le sube:
   * la copia de un navegador que llevaba semanas sin usarse deshacía lo cambiado desde otro aparato.
   *
   * Lleva escrito `de` quién es, y eso se queda aunque la sesión caduque.
   */
  const CUENTA = 'radar_cuenta_v1';
  /** Las simulaciones que se guardaron sin haber entrado, hasta que pasan a la cuenta de quien entre. */
  const SIN_PASAR = 'radar_guest_simulations_v1';
  /** Lo que cada persona va dejando aquí. */
  const LO_PERSONAL = [CUENTA, SIN_PASAR, 'radar_setup_dismissed_v1'];
  /** Lo que dejaba la versión anterior. No dice de quién es, así que se quita sin leerlo. */
  const DE_ANTES = ['radar_guest_favorites_v1', 'radar_preferences_v1', 'radar_simulations_v1', 'radar_alert_v1'];

  /** Lo que se espera por una respuesta, y por la de un envío. */
  const PLAZO_MS = 25_000;
  const PLAZO_DE_ENVIO_MS = 120_000;

  let renovando = null;
  /** Despierta a quien espera una renovación: vale la primera que llegue, aunque sea de un intento anterior. */
  let yaRenovada = () => {};

  const token = () => localStorage.getItem('radar_token');

  /**
   * Quién es la persona de un token. Solo sirve para comparar: quien lo comprueba es el servidor.
   * El de la demo no lo lleva dentro, y vale él mismo.
   */
  function personaDe(t) {
    try {
      return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub || t;
    } catch {
      return t;
    }
  }

  /** Para quién se pintó esta página. Cerrar la sesión no lo cambia. */
  const pintadaPara = personaDe(token());
  /** De quién es la sesión con la que esta página pide las cosas. */
  let persona = pintadaPara;
  const sigueSiendoSuya = () => personaDe(token()) === persona;

  const olvidar = (claves) => claves.forEach((clave) => localStorage.removeItem(clave));

  function leerCuenta() {
    try { return JSON.parse(localStorage.getItem(CUENTA)); } catch { return null; }
  }
  /** Con el navegador lleno, solo de quién es: ocupa menos que lo que hubiera, y la de otro día no puede quedarse. */
  function guardarCuenta(cuenta) {
    for (const una of [cuenta, { de: cuenta.de }]) {
      try { localStorage.setItem(CUENTA, JSON.stringify(una)); return; } catch { /* no cabe */ }
    }
  }

  // Al cargar, antes de que nadie lea lo guardado. Lo que haya sin dueño es de quien estuvo mirando
  // sin cuenta, y pasa a quien entra: es lo que se le promete al registrarse.
  olvidar(DE_ANTES);
  const dueno = leerCuenta()?.de;
  if (persona && dueno !== persona) {
    if (dueno) olvidar(LO_PERSONAL);
    guardarCuenta({ de: persona });
  }
  /** La copia que había al cargar. Contra lo que conteste la cuenta no cuenta, aunque diga ser más nueva. */
  const alCargar = leerCuenta()?.updatedAt;
  /** Lo último que se ha sabido de la cuenta desde entonces: con el navegador lleno, la copia no cabe en él. */
  let sabida = null;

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

  /** Quita una sesión que ya no vale, y lo que se veía de su cuenta. Si entre tanto entró otra persona, lo suyo se queda. */
  function cerrar() {
    if (persona && sigueSiendoSuya()) {
      // Primero la sesión: con el navegador lleno, es la que hace sitio para apuntar de quién es lo que se queda.
      localStorage.removeItem('radar_token');
      localStorage.removeItem('radar_refresh');
      guardarCuenta({ de: persona });
      // Si aun así no cupiera, lo que no llegó a pasar no puede quedarse: sin nombre, pasaría a quien entre.
      if (leerCuenta()?.de !== persona) olvidar([SIN_PASAR]);
    }
    persona = null;
  }

  /**
   * «Cerrar sesión»: quien use después este navegador no encuentra nada de la cuenta de quien se va.
   *
   * Las que no llegaron a pasar a ella son la única copia, y se le dijo que pasarían la próxima vez: se
   * quedan, a su nombre.
   */
  function salir() {
    const esSuyo = sigueSiendoSuya();
    cerrar();
    if (!esSuyo) return;
    const seQueda = localStorage.getItem(SIN_PASAR) ? [SIN_PASAR, CUENTA] : [];
    olvidar(LO_PERSONAL.filter((clave) => !seQueda.includes(clave)));
  }

  const masNueva = (una, otra) => (Date.parse(otra?.updatedAt) > Date.parse(una.updatedAt) ? otra : una);
  /**
   * Apunta lo que acaba de contestar la cuenta, y devuelve lo que hay que enseñar.
   *
   * Dos respuestas se pueden cruzar, también con las de otra pestaña: vale la última que escribió. Con
   * la que llegó la última, lo que se acababa de borrar volvía a la vista.
   */
  function recordarCuenta({ updatedAt, preferences, simulations, alerts }) {
    if (!persona || !sigueSiendoSuya()) return null;
    const apuntada = leerCuenta();
    const deOtraPestana = apuntada?.updatedAt === alCargar ? null : apuntada;
    sabida = masNueva(masNueva({ de: persona, updatedAt, preferences, simulations, alerts }, sabida), deOtraPestana);
    guardarCuenta(sabida);
    return sabida;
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
   * Se la deja de esperar: si la red se muere a mitad no avisa nadie, y la página se quedaba en
   * «Cargando…» o con el botón apagado. A un envío, más tarde: dejar de esperarlo no deshace lo que
   * el servidor ya hizo. Quien sepa que lo suyo tarda más, o que puede repetirse, dice su `plazo`.
   */
  function enviar(url, { plazo, ...opciones }, t) {
    const corte = new AbortController();
    setTimeout(
      () => corte.abort(new Error('El servidor no contesta')),
      plazo ?? (opciones.method ? PLAZO_DE_ENVIO_MS : PLAZO_MS),
    );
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

  const CASILLAS = 'radar_casillas';
  const PAUSA_CASILLAS_MS = 60_000;
  /**
   * Quien entró con Google sin que se le pudieran enseñar las casillas de los términos pasa por ellas, y
   * vuelve a donde estaba. Dice si se va. Como mucho una vez por minuto: si allí tampoco se puede leer la
   * cuenta, las dos páginas se estarían mandando la una a la otra.
   */
  function pasarPorLasCasillas(cuenta) {
    if (!cuenta?.needsConsent) return false;
    try {
      if (Date.now() - Number(sessionStorage.getItem(CASILLAS)) < PAUSA_CASILLAS_MS) return false;
      sessionStorage.setItem(CASILLAS, String(Date.now()));
      sessionStorage.setItem('radar_oauth_destino', location.pathname + location.search);
    } catch { return false; }
    location.replace('/auth/callback?aceptar=1');
    return true;
  }

  window.RadarSesion = {
    fetch: pedir, token, salir, pasarPorLasCasillas,
    /** De quién es la sesión guardada. Sirve para saber si sigue delante la misma persona. */
    persona: () => personaDe(token()),
    /**
     * Lo que hace la página cuando la sesión se acaba sola: cargarse otra vez, ya sin ella. Se quedaban a
     * la vista el correo, las alertas y lo demás de su cuenta. La aplicación pone lo suyo, sin recargar.
     */
    alCaducar() { location.reload(); },
    /** ¿Sigue delante la persona de esta página? Pudo salir, o entrar otra, desde otra pestaña. */
    sigueSiendoSuya,
    recordarCuenta,
    /** Lo último que se supo de su cuenta. Al cargar ya se quitó la que fuera de otra persona. */
    ultimaCuenta: leerCuenta,
  };
}());
