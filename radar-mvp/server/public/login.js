'use strict';

const $ = (id) => document.getElementById(id);
const esc = (valor) => String(valor).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let mode = 'register';
/** ¿Puede el servidor mandar el correo de recuperación? Lo dice `/api/config`. */
let recuperacionDisponible = false;
/** Lo que se guardó en este navegador sin haber entrado. Pasa a la cuenta al entrar: lo hace el Radar. */
const savedSimulations = (() => {
  try {
    const value = JSON.parse(localStorage.getItem('radar_guest_simulations_v1') || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
})();

// La ficha que el usuario estaba mirando cuando vino aquí, si vino desde una.
// Se lee, no se borra: quien la consume es el Radar al reabrirla, que es el único
// que sabe si el viaje terminó de verdad.
const fichaPendiente = (() => {
  try { return window.__fichaPendiente?.leer() || null; } catch { return null; }
})();

/** Qué gana quien rellena el formulario. Lo que ya guardó en este navegador, o el inmueble que dejó a medias, van primero. */
function pendingSubtitle(register) {
  if (fichaPendiente) return 'Al entrar vuelves al inmueble que estabas viendo.';
  // Donde se acabó la sesión de alguien, lo que haya puede ser suyo: solo pasa a su cuenta.
  const tieneDueno = localStorage.getItem('radar_cuenta_v1');
  if (!savedSimulations.length || (register && tieneDueno)) {
    return register ? 'Descubre 20 oportunidades de inmuebles al mes, gratis.' : 'Ingresa para ver tus oportunidades.';
  }
  if (tieneDueno) return 'Si entras con la misma cuenta de antes, pasa a ella lo que guardaste aquí.';
  return register
    ? 'Crea tu cuenta y pasa a ella lo que guardaste aquí.'
    : 'Ingresa y pasa a tu cuenta lo que guardaste aquí.';
}

function renderPendingContext() {
  const box = $('pending-context');
  box.hidden = !savedSimulations.length;
  box.textContent = savedSimulations.length === 1
    ? 'Guardada en este dispositivo: 1 simulación.'
    : `Guardadas en este dispositivo: ${savedSimulations.length} simulaciones.`;
}

/** Al lado del formulario, el inmueble que se estaba viendo: es lo que se viene a buscar. */
function pintarFicha({ kind, id, titulo, visto }) {
  $('volver').href = `/?kind=${kind}&id=${encodeURIComponent(id)}`;
  $('volver').hidden = false;
  $('entrada-titular').textContent = 'Te falta un paso para ver la dirección y el contacto';
  $('entrada-texto').hidden = true;
  $('entrada-mapa').hidden = true;
  if (!visto) return; // Una nota de antes de guardar lo que se veía.
  const remate = kind === 'remate';
  const foto = /^(https:\/\/|\/(?!\/))/.test(visto.foto ?? '') ? visto.foto : '';
  const caja = $('entrada-ficha');
  caja.innerHTML = `<div class="entrada-foto">${foto ? `<img src="${esc(foto)}" alt="">` : RadarTarjetas.sinFoto(visto, kind)}</div>
    <p class="valor">${remate ? 'Remate judicial' : RadarRegla.valoracionHTML(visto)}</p>
    <p class="precio"><span>${RadarRegla.millonesHTML(remate ? visto.minimum_bid : visto.price)}</span> ${
  remate ? '<small>Postura mínima</small>' : RadarRegla.diferenciaHTML(visto.discount_pct)}</p>
    <p>${esc(titulo || RadarTarjetas.titulo(visto))}</p>`;
  caja.hidden = false;
  // Una foto que ya no está deja su sitio al recuadro sin foto.
  caja.querySelector('img')?.addEventListener('error', () => { caja.querySelector('.entrada-foto').innerHTML = RadarTarjetas.sinFoto(visto, kind); });
}

const cifra = (n) => n.toLocaleString('es-CO');

/** Primero un dibujo con un punto por municipio, que sale al instante. Encima, cuando carga, el mapa de verdad. Sin respuesta se queda la frase. */
async function pintarMapa() {
  const pidiendoLuces = fetch('/api/mapa/luces').then((r) => r.json()).catch(() => null);
  try {
    const mapa = await (await fetch('/api/mapa')).json();
    if (!mapa.ok) return;
    $('entrada-dibujo').innerHTML = `<svg viewBox="0 0 ${mapa.ancho} ${mapa.alto}"><path d="${esc(mapa.apagados)}"/><path class="es-encendido" d="${esc(mapa.encendidos)}"/>${
      mapa.nombres.map(({ nombre, x, y }) => `<text x="${x + 9}" y="${y + 5}">${esc(nombre)}</text>`).join('')}</svg>`;
    if (mapa.avisos && mapa.municipios) {
      $('entrada-titular').textContent = `${cifra(mapa.avisos)} avisos en ${cifra(mapa.municipios)} municipios`;
      $('entrada-texto').textContent = 'Cada punto dorado es un municipio con avisos de portales o de bancos.';
    }
    const { luces, recorrido } = await pidiendoLuces ?? {};
    if (!luces?.length) return;
    const montado = await RadarMapaAcceso.montar({
      caja: $('entrada-calles'), boton: $('entrada-pausa'), formulario: $('cuerpo'), luces, paradas: recorrido,
    });
    if (montado) $('entrada-texto').textContent = 'Cada luz es un inmueble que pide menos que los parecidos de su sector.';
  } catch { /* El mapa acompaña: sin él se puede entrar igual. */ }
}

function setMode(nextMode) {
  mode = nextMode;
  const register = nextMode === 'register';
  $('name-field').hidden = !register;
  $('name').required = register;
  $('casillas').hidden = !register;
  $('acepta-terminos').required = register;
  $('title').textContent = register ? 'Crea tu cuenta' : 'Inicia sesión';
  document.title = `${register ? 'Crea tu cuenta' : 'Inicia sesión'} · Radar CRECE`;
  $('subtitle').textContent = pendingSubtitle(register);
  $('submit').textContent = register ? 'Crear cuenta gratis' : 'Iniciar sesión';
  $('cambio-texto').textContent = register ? '¿Ya tienes cuenta?' : '¿Aún no tienes cuenta?';
  $('cambiar-modo').textContent = register ? 'Inicia sesión' : 'Crea una gratis';
  const password = $('password');
  password.setAttribute('autocomplete', register ? 'new-password' : 'current-password');
  password.setAttribute('placeholder', register ? 'Mínimo 8 caracteres' : 'Tu contraseña');
  // Hay contraseñas de antes con menos de ocho, y tienen que poder entrar.
  if (register) password.setAttribute('minlength', '8');
  else password.removeAttribute('minlength');
  $('olvide-fila').hidden = register || !recuperacionDisponible;
  mostrarRecuperacion(false);
  hideMsg();
}

/**
 * Intercambia el formulario de acceso por el de recuperación, en el mismo sitio.
 *
 * No es una página aparte: quien acaba de fallar la contraseña está a mitad de una tarea. El cambio entre
 * crear e ingresar se esconde mientras tanto, porque ahí no está eligiendo eso.
 */
function mostrarRecuperacion(visible) {
  $('form').hidden = visible;
  $('form-olvide').hidden = !visible;
  $('cambio').hidden = visible;
  if (!visible) return;
  $('title').textContent = 'Recupera tu acceso';
  $('subtitle').textContent = 'Te mandamos un enlace para elegir una contraseña nueva.';
  // Volver a teclear el mismo correo es trabajo que ya hizo.
  const escrito = $('email').value.trim();
  if (escrito) $('olvide-email').value = escrito;
  $('olvide-email').focus();
}

/**
 * A dónde se va al entrar. Solo a las páginas de Radar que mandan aquí a mitad de algo: cualquier otra
 * dirección que venga en `next` la pudo escribir otra persona.
 */
const VUELTAS = new Set(['/pago', '/planes', '/cuenta', '/comparador']);
const destino = (() => {
  try {
    const pedido = new URL(new URLSearchParams(location.search).get('next') ?? '/', location.origin);
    return pedido.origin === location.origin && VUELTAS.has(pedido.pathname) ? pedido.pathname + pedido.search : '/';
  } catch { return '/'; }
})();

/**
 * Guarda la sesión completa, no solo el token de acceso.
 *
 * El de acceso caduca a la hora. Sin el de refresco la sesión se apagaba sola sin
 * avisar: la pestaña seguía diciendo «Mi cuenta» y las peticiones nuevas llegaban
 * como anónimas, así que a alguien registrado le aparecía «crea tu cuenta gratis»
 * al cambiar un filtro. El acceso con Google ya lo guardaba.
 */
function guardarSesion(data) {
  localStorage.setItem('radar_token', data.token);
  if (data.refreshToken) localStorage.setItem('radar_refresh', data.refreshToken);
}

function showMsg(text, ok) {
  const message = $('msg');
  message.textContent = text;
  message.className = `mensaje ${ok ? 'ok' : 'error'}`;
}

function hideMsg() {
  $('msg').className = 'mensaje';
  $('msg').textContent = '';
}

$('olvide').addEventListener('click', () => { hideMsg(); mostrarRecuperacion(true); });
$('olvide-volver').addEventListener('click', () => { mostrarRecuperacion(false); setMode('login'); });

$('form-olvide').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const boton = $('olvide-enviar');
  const aviso = $('olvide-msg');
  boton.disabled = true;
  boton.textContent = 'Enviando…';
  try {
    const res = await fetch('/api/auth/recover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: $('olvide-email').value.trim() }),
    });
    const data = await res.json();
    aviso.textContent = data.ok ? data.mensaje : (data.error || 'No se pudo enviar. Inténtalo de nuevo.');
    aviso.className = `mensaje ${data.ok ? 'ok' : 'error'}`;
    // El botón NO vuelve a habilitarse tras un envío correcto: reenviar en bucle
    // no acelera nada y el correo puede tardar un par de minutos en llegar.
    if (!data.ok) { boton.disabled = false; boton.textContent = 'Enviarme el enlace'; }
    else boton.textContent = 'Enlace enviado';
  } catch {
    aviso.textContent = 'Se cortó la conexión. Inténtalo de nuevo.';
    aviso.className = 'mensaje error';
    boton.disabled = false;
    boton.textContent = 'Enviarme el enlace';
  }
});

$('cambiar-modo').addEventListener('click', () => {
  setMode(mode === 'register' ? 'login' : 'register');
  $(mode === 'register' ? 'name' : 'email').focus();
});

/**
 * Los permisos que hay que pedirle a cada proveedor.
 *
 * Azure NO devuelve el correo si no se le pide expresamente, y Supabase Auth
 * exige un correo válido para crear la cuenta: sin esto, el usuario completa todo
 * el recorrido de Microsoft, acepta los permisos y vuelve con un error. Google sí
 * lo entrega por defecto, de ahí que uno lleve permisos y el otro no.
 */
const PERMISOS_OAUTH = { azure: 'email' };

/**
 * Entrar con un proveedor externo.
 *
 * Mismo camino para Google y Microsoft: los dos son OAuth de Supabase y solo
 * cambia el nombre del proveedor. Se comparte la función para que no haya dos
 * sitios donde comprobar que la URL es https, que es lo único que impide que un
 * `supabaseUrl` envenenado mande al usuario a un dominio ajeno con su sesión.
 */
async function entrarCon(proveedor, nombre) {
  try {
    const config = await fetch('/api/config').then((response) => response.json());
    const supabaseUrl = new URL(config.supabaseUrl);
    if (supabaseUrl.protocol !== 'https:') throw new Error('Proveedor OAuth no seguro');
    const redirect = encodeURIComponent(location.origin + '/auth/callback');
    // Se deja constancia de con quién se va, para que la página de vuelta pueda
    // nombrarlo si algo falla. Sin esto decía «no se pudo iniciar sesión con
    // Google» a quien lo había intentado con Microsoft.
    try {
      sessionStorage.setItem('radar_oauth', proveedor);
      sessionStorage.setItem('radar_oauth_destino', destino);
    } catch { /* modo privado */ }
    const permisos = PERMISOS_OAUTH[proveedor];
    location.href = `${supabaseUrl.origin}/auth/v1/authorize?provider=${proveedor}`
      + `&redirect_to=${redirect}${permisos ? `&scopes=${encodeURIComponent(permisos)}` : ''}`;
  } catch {
    showMsg(`No se pudo iniciar ${nombre}. Intenta de nuevo.`, false);
  }
}

$('google-btn').addEventListener('click', () => entrarCon('google', 'Google'));

// Microsoft solo aparece cuando el proveedor está dado de alta en Supabase. Un
// botón que devuelve un error de OAuth al pulsarlo es peor que no tenerlo.
(async () => {
  const boton = $('microsoft-btn');
  try {
    const config = await fetch('/api/config').then((r) => r.json());
    // La recuperación se esconde si el servidor no puede mandar el correo: sin
    // remitente configurado, quien la pide se queda esperando un mensaje que
    // nunca sale, y creyendo que va en camino.
    recuperacionDisponible = config.recuperacionDisponible === true;
    if (mode === 'login') $('olvide-fila').hidden = !recuperacionDisponible;

    // En modo demo, Google y Microsoft NO pueden funcionar. Esos botones mandan
    // el navegador directo al OAuth de Supabase y nunca pasan por este servidor,
    // así que con la API restringida devuelven un error pase lo que pase aquí.
    // Se esconden los dos —y su separador— y queda el camino que sí funciona:
    // correo y contraseña, que en demo aceptan cualquier cosa.
    if (config.modoDemo === true) {
      for (const id of ['google-btn', 'microsoft-btn', 'oauth-sep']) {
        const el = $(id);
        if (el) el.hidden = true;
      }
      return;
    }

    if (!boton || !config.microsoftLoginReady) return;
    boton.hidden = false;
    boton.addEventListener('click', () => entrarCon('azure', 'Microsoft'));
  } catch { /* si la config no responde, el botón se queda oculto */ }
})();

renderPendingContext();
if (fichaPendiente) pintarFicha(fichaPendiente);
else void pintarMapa();
// «Ingresar» trae directo a iniciar sesión.
setMode(location.hash === '#ingresar' ? 'login' : 'register');

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  hideMsg();
  const button = $('submit');
  button.disabled = true;
  const payload = { email: $('email').value, password: $('password').value };
  if (mode === 'register') {
    payload.name = $('name').value;
    payload.acceptTerms = $('acepta-terminos').checked;
    payload.acceptEmails = $('acepta-correos').checked;
  }

  try {
    const response = await fetch('/api/auth/' + mode, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!data.ok) {
      showMsg(data.error || 'Algo salió mal.', false);
      button.disabled = false;
      return;
    }

    if (mode === 'register') {
      showMsg('Cuenta creada. Entrando…', true);
      const loginResponse = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: payload.email, password: payload.password }),
      });
      const loginData = await loginResponse.json();
      if (loginData.ok) {
        guardarSesion(loginData);
        location.href = destino;
      } else {
        setMode('login');
        $('email').value = payload.email;
        button.disabled = false;
      }
    } else {
      showMsg('Entrando…', true);
      guardarSesion(data);
      window.setTimeout(() => (location.href = destino), 500);
    }
  } catch {
    showMsg('Error de conexión. Intenta de nuevo.', false);
    button.disabled = false;
  }
});
