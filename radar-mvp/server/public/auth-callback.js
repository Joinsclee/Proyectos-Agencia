'use strict';

/**
 * La vuelta de un acceso con Google o Microsoft.
 *
 * Si algo falla, este es el único sitio donde el usuario se entera, así que el
 * mensaje tiene que decirle qué hacer. Antes se pintaba tal cual lo que mandaba
 * Supabase —en inglés, a medio descodificar y hablando siempre de Google— y el
 * resultado era «Unable to exchange external code%3A M.C5», que no ayuda ni al
 * usuario ni a quien tiene que arreglarlo.
 */
const params = new URLSearchParams(location.hash.slice(1));
const query = new URLSearchParams(location.search);
const token = params.get('access_token');
const crudo = params.get('error_description') || params.get('error')
  || query.get('error_description') || query.get('error');

/**
 * Con qué proveedor salió de aquí. Lo dejó `login.js` antes de redirigir, y vale para una sola vuelta.
 *
 * Sin esa marca la sesión no empezó en esta pestaña: viene en un enlace, y podría ser la de otra persona.
 */
function gastarMarca() {
  try {
    const marca = sessionStorage.getItem('radar_oauth');
    sessionStorage.removeItem('radar_oauth');
    return ({ google: 'Google', azure: 'Microsoft' })[marca] || null;
  } catch {
    return null;
  }
}
const proveedor = gastarMarca();

/**
 * Descodifica lo que llega, aunque venga codificado dos veces.
 *
 * `URLSearchParams` ya descodifica una vez, pero Supabase manda el mensaje dentro
 * del fragmento y a veces llega con otra capa encima: de ahí el «%3A» que se veía
 * en pantalla donde debería ir un dos puntos.
 */
function limpiar(texto) {
  if (!texto) return '';
  let salida = String(texto).replace(/\+/g, ' ');
  for (let i = 0; i < 2 && /%[0-9A-Fa-f]{2}/.test(salida); i += 1) {
    try { salida = decodeURIComponent(salida); } catch { break; }
  }
  return salida.trim();
}

/**
 * Traduce el fallo a algo que se pueda accionar.
 *
 * Los tres que importan son de configuración, no del usuario: por más veces que
 * lo intente no va a entrar, así que decirle «vuelve a intentarlo» sería mentirle.
 * En esos casos se le dice que el problema es nuestro.
 */
function explicar(mensaje, quien) {
  const con = quien ? ` con ${quien}` : '';
  const m = mensaje.toLowerCase();
  if (m.includes('unable to exchange external code') || m.includes('invalid_client') || m.includes('unauthorized_client')) {
    return {
      titulo: 'No pudimos completar el ingreso',
      texto: `El acceso${con} está a medio configurar de nuestro lado. Ya estamos avisados; `
        + 'entra con tu correo y contraseña mientras lo resolvemos.',
      reintentar: false,
    };
  }
  if (m.includes('redirect_uri') || m.includes('redirect uri')) {
    return {
      titulo: 'No pudimos completar el ingreso',
      texto: `La dirección de retorno${con} no está autorizada. Es cosa nuestra: entra con tu `
        + 'correo y contraseña mientras lo corregimos.',
      reintentar: false,
    };
  }
  // Supabase lo dice de varias formas según por dónde falle; la que manda al
  // pedirle el correo a Azure sin el permiso `email` es «error getting user email
  // from external provider».
  if (m.includes('email') && /missing|required|no email|getting user email|without email/.test(m)) {
    return {
      titulo: 'Falta tu correo',
      texto: `${quien || 'El proveedor'} no nos compartió tu correo, y lo necesitamos para crear la cuenta. `
        + 'Puedes registrarte con correo y contraseña.',
      reintentar: false,
    };
  }
  if (m.includes('access_denied') || m.includes('cancel')) {
    return {
      titulo: 'Ingreso cancelado',
      texto: `Cancelaste el acceso${con}. Puedes volver a intentarlo cuando quieras.`,
      reintentar: true,
    };
  }
  return {
    titulo: 'Ups…',
    texto: `No pudimos completar el ingreso${con}. Vuelve a intentarlo o entra con tu correo y contraseña.`,
    reintentar: true,
  };
}

/** Deja de esperar y dice qué pasa. */
function parar(titulo, texto) {
  document.getElementById('spinner').hidden = true;
  document.getElementById('title').textContent = titulo;
  document.getElementById('msg').textContent = texto;
}

function fail(mensajeCrudo) {
  const { titulo, texto } = explicar(limpiar(mensajeCrudo), proveedor);
  parar(titulo, texto);
  document.getElementById('err').hidden = false;
  // El mensaje técnico no se pierde: queda en la consola para quien tenga que
  // arreglarlo, sin ocupar la pantalla de quien solo quería entrar.
  if (mensajeCrudo) console.error('auth/callback:', limpiar(mensajeCrudo));
}

/** El correo de la cuenta de un enlace, leído del propio enlace. */
function correoDelEnlace(token) {
  try {
    const datos = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(datos)).email || '';
  } catch { return ''; }
}

/**
 * Pide la contraseña nueva antes de dejar entrar.
 *
 * Un enlace de recuperación trae un token de sesión válido, así que la tentación
 * es entrar directamente. No se hace: quien llega aquí es porque no puede entrar,
 * y meterlo en el Radar sin cambiar nada lo dejaría igual de fuera la próxima vez.
 * Peor aún, el enlace del correo se quedaría siendo la única llave de la cuenta.
 *
 * El token del enlace NO se guarda nunca como sesión: solo sirve para cambiarla.
 */
function pedirContrasenaNueva(tokenRecuperacion) {
  // De quién es la cuenta, a la vista: el enlace pudo mandarlo otra persona.
  const correo = correoDelEnlace(tokenRecuperacion);
  parar('Elige tu contraseña nueva', correo
    ? `Es la de la cuenta ${correo}. Con ella entrarás a partir de ahora.`
    : 'Con esta contraseña entrarás a partir de ahora.');
  const form = document.getElementById('form-nueva');
  const aviso = document.getElementById('aviso-nueva');
  const boton = document.getElementById('guardar-nueva');
  form.hidden = false;
  document.getElementById('nueva').focus();

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    boton.disabled = true;
    boton.textContent = 'Guardando…';
    aviso.textContent = '';
    aviso.className = 'mensaje';
    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenRecuperacion, password: document.getElementById('nueva').value }),
      });
      const data = await res.json();
      if (!data.ok) {
        aviso.textContent = data.error || 'No se pudo cambiar la contraseña.';
        aviso.className = 'mensaje error';
        boton.disabled = false;
        boton.textContent = 'Guardar y entrar';
        return;
      }
      // Cambiada: ahora sí se guarda la sesión y entra, sin obligarle a escribir
      // otra vez la contraseña que acaba de elegir. La que vale es la que devuelve
      // el servidor: cambiarla cerró todas las demás, también la de este enlace.
      aviso.textContent = data.token ? 'Listo. Entrando…' : 'Contraseña guardada. Ya puedes entrar con ella.';
      aviso.className = 'mensaje ok';
      history.replaceState(null, '', '/auth/callback');
      if (!data.token) {
        location.replace('/login');
        return;
      }
      localStorage.setItem('radar_token', data.token);
      localStorage.setItem('radar_refresh', data.refreshToken);
      location.replace('/');
    } catch {
      aviso.textContent = 'Se cortó la conexión. Inténtalo de nuevo.';
      aviso.className = 'mensaje error';
      boton.disabled = false;
      boton.textContent = 'Guardar y entrar';
    }
  });
}

/** A dónde iba quien salió hacia el proveedor. Lo dejó `login.js`, que ya comprobó que es de Radar. */
function gastarDestino() {
  try {
    const destino = sessionStorage.getItem('radar_oauth_destino');
    sessionStorage.removeItem('radar_oauth_destino');
    return /^\/(?![/\\])/.test(destino ?? '') ? destino : '/';
  } catch {
    return '/';
  }
}

const ESPERA_CUENTA_MS = 8_000;
const conSesion = (sesion, ruta, opciones = {}) => fetch(ruta, {
  ...opciones, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sesion}` },
}).then((respuesta) => respuesta.json());

/**
 * Entra con lo que trajo la vuelta. Si la cuenta acaba de nacer, antes van las casillas.
 *
 * Si no se puede leer la cuenta, se entra: quien ya la tenía no puede quedarse fuera por eso, y a una nueva se
 * las pide la primera página que la lea (`pasarPorLasCasillas`, en `sesion.js`).
 */
async function entrar(sesion, refresco) {
  const destino = gastarDestino();
  const pasar = () => {
    localStorage.setItem('radar_token', sesion);
    if (refresco) localStorage.setItem('radar_refresh', refresco);
    location.replace(destino);
  };
  const cuenta = await Promise.race([
    conSesion(sesion, '/api/account').then((leida) => leida.account, () => null),
    new Promise((listo) => { setTimeout(listo, ESPERA_CUENTA_MS, null); }),
  ]);
  if (cuenta?.needsConsent) pedirCasillas(sesion, pasar);
  else pasar();
}

/** La sesión no se guarda hasta que acepta: cerrar aquí es no haber entrado. */
function pedirCasillas(sesion, pasar) {
  parar('Un último paso', 'Para terminar de crear tu cuenta, dinos qué aceptas.');
  const form = document.getElementById('form-casillas');
  const boton = document.getElementById('guardar-casillas');
  const aviso = document.getElementById('aviso-casillas');
  form.hidden = false;
  document.getElementById('acepta-terminos').focus();
  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!document.getElementById('acepta-terminos').checked) return;
    boton.disabled = true;
    try {
      const guardado = await conSesion(sesion, '/api/account/consents', {
        method: 'POST',
        body: JSON.stringify({ terms: true, emails: document.getElementById('acepta-correos').checked }),
      });
      if (guardado.ok) { pasar(); return; }
    } catch { /* se dice aquí abajo */ }
    aviso.className = 'mensaje error';
    aviso.textContent = 'No pudimos guardar tu respuesta. Inténtalo de nuevo.';
    boton.disabled = false;
  });
}

// `type=recovery` lo pone Supabase en el enlace del correo. Se comprueba ANTES
// que el camino normal: los dos traen token, y la diferencia es justo que este no
// debe entrar todavía.
if (token && params.get('type') === 'recovery') {
  pedirContrasenaNueva(token);
} else if (token && proveedor) {
  history.replaceState(null, '', '/auth/callback');
  void entrar(token, params.get('refresh_token'));
} else if (query.get('aceptar') && localStorage.getItem('radar_token')) {
  // Ya había entrado: solo le faltan las casillas.
  void entrar(localStorage.getItem('radar_token'));
} else if (crudo) {
  fail(crudo);
} else if (query.get('code')) {
  // Llegó el código pero no el token: el proveedor está a medias en Supabase.
  fail('unable to exchange external code');
} else {
  if (token) history.replaceState(null, '', '/auth/callback');
  fail('');
}
