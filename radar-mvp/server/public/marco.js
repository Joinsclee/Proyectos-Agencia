/**
 * El marco de todas las páginas: lo que cambia en la cabecera y en el pie que pone `server/partes.ts`.
 *
 * Nada de lo que depende de la configuración se ve hasta que el servidor la da: la comunidad, el menú de
 * «Aprende con Andrés Giraldo» y la ayuda nacen escondidos. Un enlace que no lleva a nadie es peor que
 * no tenerlo.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (valor) => String(valor).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icono = (nombre) => `<svg class="icono" aria-hidden="true"><use href="#s-${nombre}"/></svg>`;
  const aqui = (ruta) => (location.pathname === ruta ? ' aria-current="page"' : '');

  /**
   * Lo que le queda del mes a una cuenta gratis, sin tener que gastarlo para saberlo. En Pro no hay límite
   * que contar. Las preguntas a Mateo se cuentan dentro del asistente y en «Tu cuenta».
   */
  function consumo(cuenta) {
    const cupo = cuenta?.cupo;
    if (!cupo || cuenta.plan === 'pro' || cupo.ilimitado || !Number.isFinite(cupo.restantes)) return '';
    return `<a class="consumo" href="/cuenta">Te quedan <b>${esc(cupo.restantes)} de ${esc(cupo.limite)}</b> oportunidades</a>`;
  }

  /**
   * El lado derecho de la barra de cuenta: lo de quien entró, o cómo entrar.
   *
   * Basta con la sesión: hasta que el servidor dice de quién es, «Ingresar» sería mentira. En la
   * demostración no hay sesión que iniciar, porque el servidor ya trata a cualquiera como suscriptor.
   */
  function pintarCuenta({ conSesion = Boolean(RadarSesion.token()), usuario, cuenta, modoDemo = false } = {}) {
    const barra = $('authbar');
    if (!barra) return;
    document.body.classList.toggle('sin-cuenta', !conSesion);
    document.querySelector('.tab-fav').hidden = !conSesion;
    $('consumo-slot').innerHTML = conSesion ? consumo(cuenta) : '';
    if (conSesion) {
      const quien = usuario?.name || (usuario?.email || '').split('@')[0];
      const plan = cuenta?.plan === 'pro' ? '<span class="auth-plan">Pro</span>' : '';
      barra.innerHTML = `<a class="cuenta-enlace es-icono" href="/cuenta"${aqui('/cuenta')}${quien ? ` title="${esc(quien)}"` : ''}>${
        icono('persona')}<span>Tu cuenta</span>${plan}</a>`;
      return;
    }
    const planes = `<a class="cuenta-enlace solo-computador" href="/planes"${aqui('/planes')}>Planes</a>`;
    barra.innerHTML = modoDemo ? planes : `${planes}
      <a class="cuenta-enlace auth-link" href="/login#ingresar">Ingresar</a>
      <a class="boton boton-dorado boton-chico solo-computador" href="/login">Crear cuenta gratis</a>`;
  }

  /**
   * Los tres destinos de «Aprende con Andrés Giraldo», de menos a más compromiso.
   *
   * Los nombres son los de las propias landings y el pie dice el formato, que es lo que las separa. «3 a
   * 1» son TRES sesiones privadas, una a una, y no tres personas con un mentor: por eso el pie lo aclara.
   */
  const FORMACION = [
    ['kitUrl', 'Kit de inicio', 'El método, por tu cuenta'],
    ['mentoria1a1Url', 'Sesión de Despegue', 'Una sesión 1 a 1 con Andrés'],
    ['mentoria3a1Url', 'Mentoría de Transformación', 'Tres sesiones 1 a 1 de 90 minutos'],
  ];

  /** Sin destinos la marca se queda como marca, a la vista y sin menú. Con ellos, el botón la sustituye. */
  function montarMenuDeFormacion(destinos) {
    const [boton, menu] = [$('aprende-btn'), $('aprende-menu')];
    const opciones = FORMACION.filter(([clave]) => typeof destinos?.[clave] === 'string' && destinos[clave]);
    if (!boton || !opciones.length) return;
    $('aprende-marca').hidden = true;
    boton.hidden = false;
    menu.innerHTML = opciones.map(([clave, titulo, pie]) => (
      `<a href="${esc(destinos[clave])}" target="_blank" rel="noopener noreferrer">${titulo}<small>${pie}</small></a>`)).join('');
    conectarDesplegable(boton, menu);
  }

  /**
   * Abrir, cerrar con Escape o con un clic fuera, y devolver el foco al botón.
   *
   * El clic sigue su camino hasta `document`: ahí escuchan también las ventanas y las fichas, y cortarlo
   * las dejaba abiertas. Se cierra salvo que el clic sea dentro del panel o en su botón, que ya lo trató.
   */
  function conectarDesplegable(btn, panel) {
    const cerrar = () => {
      if (panel.hidden) return;
      panel.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
    };
    btn.addEventListener('click', () => {
      const abierto = !panel.hidden;
      panel.hidden = abierto;
      btn.setAttribute('aria-expanded', String(!abierto));
      // Si el foco no entra, tabular desde el botón lleva a lo que hay detrás del panel.
      if (!abierto) panel.querySelector('a')?.focus();
    });
    document.addEventListener('click', (e) => {
      if (panel.contains(e.target) || btn.contains(e.target)) return;
      cerrar();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || panel.hidden) return;
      cerrar();
      btn.focus();
    });
  }

  function ponerAyuda(ayudaUrl) {
    for (const enlace of [$('ayuda-pie'), $('ayuda-pago')].filter(Boolean)) {
      enlace.href = ayudaUrl;
      // Una web va en otra pestaña, para no perder la página del pago. Un correo no: dejaría una en blanco.
      if (ayudaUrl.startsWith('https:')) {
        enlace.setAttribute('target', '_blank');
        enlace.setAttribute('rel', 'noopener noreferrer');
      }
      enlace.hidden = false;
    }
  }

  async function configurar() {
    let config;
    try {
      config = await (await fetch('/api/config')).json();
    } catch { return; /* Sin respuesta no hay a dónde llevar a nadie. */ }
    if (config.ayudaUrl) ponerAyuda(config.ayudaUrl);
    if (config.comunidadUrl) {
      for (const enlace of document.querySelectorAll('[data-comunidad]')) {
        enlace.href = config.comunidadUrl;
        enlace.hidden = false;
      }
    }
    montarMenuDeFormacion(config.formacion);
  }

  window.RadarMarco = { pintarCuenta };
  pintarCuenta();
  void configurar();
}());
