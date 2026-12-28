'use strict';

const token = localStorage.getItem('radar_token');
const headers = (json = false) => ({
  ...(json ? { 'Content-Type': 'application/json' } : {}),
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});
let account = null;
let paymentDemoReady = false;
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

/** Durante la cortesía no hay etiqueta: ya lo dice el precio. */
function etiqueta(plan) {
  if (plan.code !== 'pro' || deCortesia(plan)) return '';
  return `<span class="plan-badge">${paymentDemoReady ? 'Pago de prueba' : 'Próximamente'}</span>`;
}

function condiciones(plan) {
  if (plan.code !== 'pro' || deCortesia(plan)) return '';
  return `<p class="plan-terms">${paymentDemoReady
    ? 'Pago único de prueba · renovación manual · no se almacena información de tarjeta.'
    : 'Activación manual del piloto · sin cobros automáticos · vigencia de 30 días.'}</p>`;
}

function render(plans) {
  document.getElementById('plans').innerHTML = plans.map((plan) => {
    const current = account?.plan === plan.code;
    const requested = plan.code === 'pro' && account?.subscriptionStatus === 'interested';
    // Tres caminos posibles para el plan de pago, en este orden: la cortesía (regala
    // el acceso, se controla con RADAR_DEMO_PLAN), el pago de prueba de Wompi, o
    // dejar constancia del interés.
    // El tercer camino es el que el cliente quiere para salir: «¿hay plan de
    // pago? Próximamente. Va a salir. Genera expectativa» — y de paso deja los
    // datos de quien lo pide. Se dice así, sin rodeos: «avísame» promete algo
    // concreto que el sistema cumple, «solicitar acceso demo» sonaba a trámite.
    const proAction = demoPlanActivation
      ? 'Obtener acceso completo'
      : paymentDemoReady ? `Activar Radar Pro por ${plan.billingPeriodDays} días`
        : requested ? 'Te avisaremos' : 'Avísame cuando salga';
    const esFree = plan.code === 'free';
    // El plan gratuito no se "compra": se obtiene creando la cuenta. Sin sesión el
    // botón lleva al registro, que es lo único que hace falta. Antes apuntaba a la
    // portada para todo el mundo, así que quien pulsaba "Empezar gratis" volvía al
    // buscador sin cuenta y sin entender qué había pasado.
    const label = esFree
      ? (current ? 'Tu plan actual' : token ? 'Incluido en tu plan' : 'Empezar gratis')
      : current ? 'Plan actual' : proAction;
    const href = esFree
      ? (token ? '#' : '/login')
      : (!token ? '/login' : '#');
    // Ya con sesión, la tarjeta gratuita no tiene nada que hacer: o es su plan, o
    // tiene uno mejor.
    const inerte = esFree ? !!token : (current || (!paymentDemoReady && !demoPlanActivation && requested));
    const action = plan.code === 'pro' && token && !current
      ? demoPlanActivation ? 'data-activate-demo'
        : paymentDemoReady ? 'data-start-checkout' : !requested ? 'data-request-plan' : ''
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

async function init() {
  const [plansResponse, accountResponse, configResponse] = await Promise.all([
    RadarSesion.fetch('/api/plans'),
    token ? RadarSesion.fetch('/api/account', { headers: headers() }) : Promise.resolve(null),
    RadarSesion.fetch('/api/config'),
  ]);
  const plansData = await plansResponse.json();
  const config = await configResponse.json();
  paymentDemoReady = config.paymentDemoReady === true;
  demoPlanActivation = config.demoPlanActivation === true;
  if (accountResponse?.ok) {
    const accountData = await accountResponse.json();
    account = accountData.account;
    document.getElementById('account-link').hidden = true;
    document.getElementById('session-link').textContent = 'Mi cuenta';
    document.getElementById('session-link').href = '/cuenta';
  }
  const availability = document.getElementById('payment-availability');
  availability.textContent = demoPlanActivation
    ? 'Acceso completo de cortesía durante el piloto: se activa al instante, sin cobro ni datos de pago.'
    : paymentDemoReady
      ? 'Pago de prueba con Wompi: no se mueve dinero y la renovación es manual.'
      : 'Radar Pro se activa a mano por ahora. El pago en línea llegará más adelante.';
  render(plansData.plans || []);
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
  const message = document.getElementById('message');
  message.className = 'message';
  message.textContent = demoButton ? 'Activando tu acceso completo…'
    : checkoutButton ? 'Preparando el pago…' : 'Registrando tu solicitud…';

  const endpoint = demoButton ? '/api/account/activar-demo'
    : checkoutButton ? '/api/account/checkout' : '/api/account/plan-interest';
  const response = await RadarSesion.fetch(
    endpoint,
    {
      method: 'POST',
      headers: headers(true),
      body: interestButton ? JSON.stringify({ plan: 'pro' }) : '{}',
    },
  );
  const data = await response.json();
  if (!response.ok || !data.ok) {
    message.className = 'message error';
    message.textContent = data.error || 'No pudimos continuar con la solicitud.';
    button.removeAttribute('aria-disabled');
    return;
  }
  if (checkoutButton) {
    message.className = 'message ok';
    message.textContent = 'Te llevamos a Wompi para hacer el pago de prueba…';
    submitCheckout(data.checkout);
    return;
  }
  account = data.account;
  message.className = 'message ok';
  // Quien llegó aquí desde una ficha bloqueada acaba de comprar el derecho a ver
  // ESA ficha. Dejarlo en la página de planes lo obliga a repetir la búsqueda que
  // acaba de pagar, así que se le devuelve solo. La nota no se borra aquí: la
  // consume el Radar al reabrirla, que es el único que sabe si llegó a abrirse.
  const pendiente = demoButton ? window.__fichaPendiente?.leer() : null;
  // Cada camino termina en algo distinto: uno concede el acceso ya, el otro solo
  // deja constancia. Anunciar "solicitud registrada" a quien acaba de obtener el
  // plan lo deja sin saber si tiene que esperar a alguien.
  message.textContent = demoButton
    ? (pendiente
      ? 'Listo: tu acceso completo está activo. Te devolvemos a la ficha que estabas viendo…'
      : 'Listo: tu acceso completo está activo. Ya puedes abrir cualquier ficha sin límite.')
    : 'Solicitud registrada. Te avisaremos cuando se pueda pagar en línea.';
  if (pendiente) {
    // La espera es para que el mensaje se lea; sin ella el salto parece un fallo.
    setTimeout(() => { location.href = '/'; }, 1_200);
    return;
  }
  const plansData = await RadarSesion.fetch('/api/plans').then((result) => result.json());
  render(plansData.plans || []);
});

init().catch(() => {
  document.getElementById('message').className = 'message error';
  document.getElementById('message').textContent = 'No se pudieron cargar los planes. Intenta de nuevo.';
});
