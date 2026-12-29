'use strict';

let account = null;
/** Los que hay a la venta. No cambian con la página abierta. */
let plans = [];
/** Hay sesión, pero no se pudo leer la cuenta: puede que ya tenga Radar Pro. */
let planSinComprobar = false;
/** Si se puede pagar en línea, y si es con dinero de mentira. */
let sePaga = false;
let pagoDePrueba = false;
let demoPlanActivation = false;

function esc(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

const pesos = (valor) => `$${valor.toLocaleString('es-CO')}`;

/** Radar Pro se regala por ahora. Depende de la misma variable que decide si se cobra. */
const deCortesia = (plan) => plan.code === 'pro' && demoPlanActivation;

/**
 * Lo que cuesta HOY, no lo que costará.
 *
 * Con «$49.900» en letra grande y la gratuidad en pequeño, alguien cauteloso asume que
 * hay que pagar y se va antes de registrarse. Tachar el precio tampoco servía: parecía
 * una rebaja de algo que nunca se ha cobrado.
 */
function price(plan) {
  if (plan.priceMonthlyCop === 0) return 'Gratis';
  if (typeof plan.priceMonthlyCop !== 'number') return 'Próximamente';
  if (deCortesia(plan)) return 'Gratis por ahora';
  const period = plan.billingPeriodDays ? ` / ${plan.billingPeriodDays} días` : '/mes';
  return `${pesos(plan.priceMonthlyCop)} <small>COP${period}</small>`;
}

/** Cuánto cuesta hoy y cuánto costará, en letra normal y con la cifra del catálogo. */
function loQueCostara(plan) {
  if (!deCortesia(plan)) return '';
  return `<p class="plan-cortesia">Hoy Radar Pro cuesta $0, sin tarjeta y sin cobros automáticos. Más adelante costará ${
    pesos(plan.priceMonthlyCop)} por ${plan.billingPeriodDays} días.</p>`;
}

/** Durante la cortesía, o si se cobra de verdad, no hay etiqueta: ya lo dice el precio. */
function etiqueta(plan) {
  if (plan.code !== 'pro' || deCortesia(plan) || (sePaga && !pagoDePrueba)) return '';
  return `<span class="plan-badge">${sePaga ? 'Pago de prueba' : 'Próximamente'}</span>`;
}

function condiciones(plan) {
  if (plan.code !== 'pro' || deCortesia(plan)) return '';
  if (!sePaga) return '<p class="plan-terms">Activación manual del piloto · sin cobros automáticos · vigencia de 30 días.</p>';
  return `<p class="plan-terms">Pago único${pagoDePrueba ? ' de prueba' : ''
  } · sin cobros automáticos · no guardamos los datos de tu tarjeta.</p>`;
}

function avisar(tipo, texto) {
  const message = document.getElementById('message');
  message.className = `message ${tipo}`.trim();
  message.textContent = texto;
}

function render() {
  const dentro = !!RadarSesion.token();
  document.getElementById('plans').innerHTML = plans.map((plan) => {
    const current = account?.plan === plan.code;
    const renueva = plan.code === 'pro' && current && sePaga && account.puedeRenovar === true;
    const requested = plan.code === 'pro' && account?.subscriptionStatus === 'interested';
    // Tres caminos posibles para el plan de pago, en este orden: la cortesía (regala
    // el acceso, se controla con RADAR_DEMO_PLAN), el pago con Wompi, o
    // dejar constancia del interés.
    // El tercer camino es el que el cliente quiere para salir: «¿hay plan de
    // pago? Próximamente. Va a salir. Genera expectativa» — y de paso deja los
    // datos de quien lo pide. Se dice así, sin rodeos: «avísame» promete algo
    // concreto que el sistema cumple, «solicitar acceso demo» sonaba a trámite.
    const proAction = demoPlanActivation
      ? 'Obtener acceso completo'
      : sePaga ? `Activar Radar Pro por ${plan.billingPeriodDays} días`
        : requested ? 'Te avisaremos' : 'Avísame cuando salga';
    const esFree = plan.code === 'free';
    // El plan gratuito no se "compra": se obtiene creando la cuenta. Sin sesión el
    // botón lleva al registro, que es lo único que hace falta. Antes apuntaba a la
    // portada para todo el mundo, así que quien pulsaba "Empezar gratis" volvía al
    // buscador sin cuenta y sin entender qué había pasado.
    const label = esFree
      ? (current ? 'Tu plan actual' : dentro ? 'Incluido en tu plan' : 'Empezar gratis')
      : planSinComprobar ? 'Volver a comprobar mi plan'
        : renueva ? `Renovar por ${plan.billingPeriodDays} días más` : current ? 'Plan actual' : proAction;
    const href = !dentro ? '/login' : !esFree && planSinComprobar ? '/planes' : '#';
    // Ya con sesión, la tarjeta gratuita no tiene nada que hacer: o es su plan, o
    // tiene uno mejor.
    const inerte = esFree ? dentro : !renueva && (current || (!sePaga && !demoPlanActivation && requested));
    const action = renueva ? 'data-start-checkout' : plan.code === 'pro' && dentro && !current && !planSinComprobar
      ? demoPlanActivation ? 'data-activate-demo'
        : sePaga ? 'data-start-checkout' : !requested ? 'data-request-plan' : ''
      : '';
    return `<article class="plan-card ${plan.code === 'pro' ? 'featured' : ''}">
      ${etiqueta(plan)}
      <h2>${esc(plan.name)}</h2>
      <div class="plan-price">${price(plan)}</div>
      ${loQueCostara(plan)}
      <p class="plan-description">${esc(plan.description)}</p>
      <ul class="plan-features">${plan.features.map((feature) => `<li>${esc(feature)}</li>`).join('')}</ul>
      ${condiciones(plan)}
      <a class="portal-button ${plan.code === 'free' ? 'secondary' : ''}" href="${href}"
        ${action}
        ${inerte ? 'aria-disabled="true"' : ''}>${esc(label)}</a>
    </article>`;
  }).join('');
}

function submitCheckout(checkout) {
  if (checkout.action !== 'https://checkout.wompi.co/p/' || checkout.method !== 'GET') {
    throw new Error('Destino de pago no permitido');
  }
  const form = document.createElement('form');
  form.method = 'GET';
  form.action = checkout.action;
  form.hidden = true;
  Object.entries(checkout.fields).forEach(([name, value]) => {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = String(value);
    form.appendChild(input);
  });
  document.body.appendChild(form);
  form.submit();
}

async function leer(ruta) {
  const response = await RadarSesion.fetch(ruta);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/** La cuenta de quien mira. Si no se puede leer, los planes se enseñan igual. */
async function leerLaCuenta() {
  if (!RadarSesion.token()) return;
  try {
    account = (await leer('/api/account')).account ?? null;
  } catch { /* se distingue aquí abajo */ }
  // Si la sesión ya no valía, al preguntar se ha cerrado. Si sigue abierta, lo que falló fue la lectura.
  if (!RadarSesion.token()) return;
  planSinComprobar = !account;
  document.getElementById('account-link').hidden = true;
  document.getElementById('session-link').textContent = 'Mi cuenta';
  document.getElementById('session-link').href = '/cuenta';
}

async function init() {
  const [plansData, config] = await Promise.all([
    leer('/api/plans'),
    leer('/api/config'),
    leerLaCuenta(),
  ]);
  plans = plansData.plans;
  // Con las llaves de prueba solo paga un administrador, igual que en el servidor.
  pagoDePrueba = config.paymentSandbox === true;
  sePaga = config.paymentReady === true && (!pagoDePrueba || account?.role === 'admin');
  demoPlanActivation = config.demoPlanActivation === true;
  const availability = document.getElementById('payment-availability');
  availability.textContent = demoPlanActivation
    ? 'Acceso completo de cortesía durante el piloto: se activa al instante, sin cobro ni datos de pago.'
    : sePaga
      ? pagoDePrueba
        ? 'Pago de prueba con Wompi: no se mueve dinero y la renovación es manual.'
        : 'Pagas con Wompi una sola vez. Cuando se acaben los 30 días, decides si renuevas.'
      : 'Radar Pro se activa a mano por ahora. El pago en línea llegará más adelante.';
  render();
  if (planSinComprobar) avisar('error', 'No pudimos comprobar qué plan tienes. Puede ser tu conexión o el servidor.');
}

document.addEventListener('click', async (event) => {
  const demoButton = event.target.closest('[data-activate-demo]');
  const checkoutButton = event.target.closest('[data-start-checkout]');
  const interestButton = event.target.closest('[data-request-plan]');
  const button = demoButton || checkoutButton || interestButton;
  if (!button) return;
  event.preventDefault();
  if (button.getAttribute('aria-disabled') === 'true') return;
  button.setAttribute('aria-disabled', 'true');
  avisar('', demoButton ? 'Activando tu acceso completo…'
    : checkoutButton ? 'Preparando el pago…' : 'Registrando tu solicitud…');

  const endpoint = demoButton ? '/api/account/activar-demo'
    : checkoutButton ? '/api/account/checkout' : '/api/account/plan-interest';
  let data;
  try {
    data = await RadarSesion.fetch(endpoint, {
      method: 'POST',
      // Pedir dos veces cualquiera de los tres no hace daño: si no contesta, que se pueda repetir.
      plazo: 90_000,
      headers: { 'Content-Type': 'application/json' },
      body: interestButton ? JSON.stringify({ plan: 'pro' }) : '{}',
    }).then((response) => response.json());
  } catch {
    data = { ok: false, error: 'No pudimos continuar con la solicitud. Revisa tu conexión e inténtalo otra vez.' };
  }
  if (!data.ok) {
    avisar('error', data.error || 'No pudimos continuar con la solicitud.');
    button.removeAttribute('aria-disabled');
    return;
  }
  if (checkoutButton) {
    avisar('ok', `Te llevamos a Wompi para hacer el pago${data.checkout.sandbox ? ' de prueba' : ''}…`);
    submitCheckout(data.checkout);
    return;
  }
  account = data.account;
  // Quien llegó aquí desde una ficha bloqueada acaba de comprar el derecho a ver
  // ESA ficha. Dejarlo en la página de planes lo obliga a repetir la búsqueda que
  // acaba de pagar, así que se le devuelve solo. La nota no se borra aquí: la
  // consume el Radar al reabrirla, que es el único que sabe si llegó a abrirse.
  const pendiente = demoButton ? window.__fichaPendiente?.leer() : null;
  // Cada camino termina en algo distinto: uno concede el acceso ya, el otro solo
  // deja constancia. Anunciar "solicitud registrada" a quien acaba de obtener el
  // plan lo deja sin saber si tiene que esperar a alguien.
  avisar('ok', demoButton
    ? (pendiente
      ? 'Listo: tu acceso completo está activo. Te devolvemos a la ficha que estabas viendo…'
      : 'Listo: tu acceso completo está activo. Ya puedes abrir cualquier ficha sin límite.')
    : 'Solicitud registrada. Te avisaremos cuando se pueda pagar en línea.');
  if (pendiente) {
    // La espera es para que el mensaje se lea; sin ella el salto parece un fallo.
    setTimeout(() => { location.href = '/'; }, 1_200);
    return;
  }
  render();
});

init().catch(() => {
  document.getElementById('payment-availability').hidden = true; // Seguía «Comprobando…».
  avisar('error', 'No se pudieron cargar los planes. Intenta de nuevo.');
});
