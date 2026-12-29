/**
 * El aviso de cookies.
 *
 * El servidor no pone ni una cookie, no hay analítica ni publicidad, y el mapa de las fichas tampoco las pone
 * (`mapa.js`). Lo único que se guarda es lo que hace falta para usar Radar, y vive en este navegador. Por eso el
 * aviso informa una vez, se acepta y vale para todo el sitio: no hay nada que configurar.
 *
 * Si un día entra una herramienta de otra empresa que ponga cookies, hay que volver a preguntar antes de
 * cargarla, con otra clave.
 */
(function () {
  'use strict';

  /** La primera (`_v1`) guardaba también a quien decía que no al mapa de Google: esa respuesta no vale para este aviso. */
  var CLAVE = 'radar_cookies_v2';
  /** En una cookie y no en `localStorage`, para que caduque sola. */
  var MESES_VIGENCIA = 6;

  function yaAcepto() {
    return new RegExp('(?:^|; )' + CLAVE + '=').test(document.cookie);
  }
  function guardar() {
    var partes = [CLAVE + '=' + encodeURIComponent(new Date().toISOString()), 'path=/', 'max-age=' + (MESES_VIGENCIA * 30 * 24 * 60 * 60), 'SameSite=Lax'];
    if (location.protocol === 'https:') partes.push('Secure');
    document.cookie = partes.join('; ');
  }

  var vigia = null;
  var vigiaDeLaFicha = null;

  /**
   * El aviso comparte la franja de abajo con la barra de pestañas del celular o la de la
   * ficha, y con el botón del asistente. Se mide y se reparte: con alturas escritas a mano, el aviso se
   * metía bajo la barra y el botón se quedaba flotando a media pantalla.
   */
  function acomodar() {
    var aviso = document.getElementById('cookie-banner');
    if (!aviso) return;
    var alto = 0;
    document.querySelectorAll('.tabs-bar, .fic-fija').forEach(function (barra) {
      if (getComputedStyle(barra).position === 'fixed') alto = Math.max(alto, barra.getBoundingClientRect().height);
    });
    aviso.classList.toggle('sobre-barra', alto > 0);
    aviso.style.bottom = alto ? alto + 'px' : '';
    // La leen los avisos cortos y el panel del asistente.
    document.body.style.setProperty('--alto-aviso', aviso.getBoundingClientRect().height + 'px');
  }

  function aceptar() {
    guardar();
    document.getElementById('cookie-banner').remove();
    if (vigia) vigia.disconnect();
    if (vigiaDeLaFicha) vigiaDeLaFicha.disconnect();
    document.body.style.removeProperty('--alto-aviso');
  }

  function avisar() {
    var n = document.createElement('div');
    n.id = 'cookie-banner';
    // En Inicio la clase no está en <body>, y sin ella el botón sale con la letra del navegador.
    n.className = 'cookie-banner sistema';
    n.setAttribute('role', 'region');
    n.setAttribute('aria-label', 'Aviso de cookies');
    n.innerHTML = ''
      + '<div class="cookie-caja">'
      + '<p class="cookie-texto">Radar guarda en tu navegador tu sesión, tus filtros y lo que marcas. '
      + '<span class="cookie-largo">No hay cookies de publicidad ni de otras empresas. </span>'
      + '<a href="/terminos#cookies">Política de cookies</a></p>'
      + '<button type="button" class="cookie-btn" data-cookie="si">Aceptar</button>'
      + '</div>';
    n.querySelector('.cookie-btn').addEventListener('click', aceptar);
    document.body.appendChild(n);
    acomodar();
    if (!window.ResizeObserver) return;
    vigia = new ResizeObserver(acomodar);
    vigia.observe(n);
    var barra = document.querySelector('.tabs-bar');
    if (barra) vigia.observe(barra);
    // La barra de la ficha se pone y se quita con ella, y cambia de alto cuando llega el precio medio.
    var ficha = document.getElementById('modal-content');
    if (!ficha) return;
    var mirarLaFicha = function () {
      var suya = ficha.querySelector('.fic-fija');
      if (suya) vigia.observe(suya);
      acomodar();
    };
    mirarLaFicha();
    vigiaDeLaFicha = new MutationObserver(mirarLaFicha);
    vigiaDeLaFicha.observe(ficha, { childList: true });
  }

  if (!yaAcepto()) avisar();
})();
