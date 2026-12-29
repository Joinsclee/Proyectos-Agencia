'use strict';

let account = null;
/** Los que hay a la venta y qué incluye cada uno. No cambian con la página abierta. */
let plans = [];
let comparison = [];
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

/** Durante la cortesía, o si se cobra de verdad, no hay etiqueta: ya lo dice el precio. */
function etiqueta(plan) {
  if (plan.code !== 'pro' || deCortesia(plan) || (sePaga && !pagoDePrueba)) return '';
  return ` <span class="plan-badge">${sePaga ? 'Pago de prueba' : 'Próximamente'}</span>`;
}

/** La letra pequeña de cada plan, que aquí va en letra normal y debajo de su botón. */
function condiciones(plan) {
  if (plan.code === 'free') return 'Se renueva el primer día de cada mes.';
  if (deCortesia(plan)) {
    return `Hoy Radar Pro cuesta $0, sin tarjeta y sin cobros automáticos. Más adelante costará ${
      pesos(plan.priceMonthlyCop)} por ${plan.billingPeriodDays} días.`;
  }
  if (!sePaga) return 'Todavía no se puede pagar en línea. Cuando se pueda, será un pago único, sin cobros automáticos.';
  return `Un solo pago${pagoDePrueba ? ' de prueba, sin dinero de verdad' : ' con Wompi'}, sin cobros automáticos. Cuando se acaben los ${
    plan.billingPeriodDays} días, decides si renuevas. No guardamos los datos de tu tarjeta.`;
}

function avisar(tipo, texto) {
  const message = document.getElementById('message');
  message.className = `mensaje ${tipo}`.trim();
  message.textContent = texto;
  message.scrollIntoView?.({ block: 'nearest' }); // El botón puede quedar una pantalla más abajo.
}

/**
 * El botón de un plan: qué dice, a dónde lleva y qué hace.
 *
 * Radar Pro tiene tres caminos, en este orden: la cortesía (regala el acceso, y se controla con
 * RADAR_DEMO_PLAN), el pago con Wompi, o dejar los datos para que se le avise cuando salga. El plan
 * gratuito no se compra: se obtiene creando la cuenta, y con ella ya no le queda nada que hacer.
 */
function boton(plan) {
  const dentro = !!RadarSesion.token();
  const actual = account?.plan === plan.code;
  if (plan.code === 'free') {
    const dice = actual ? 'Es tu plan' : dentro ? 'Incluido en tu plan' : 'Crear cuenta gratis';
    return { dice, href: dentro ? '#' : '/login', accion: '', inerte: dentro };
  }
  const renueva = actual && sePaga && account.puedeRenovar === true;
  const pedido = account?.subscriptionStatus === 'interested';
  const primero = demoPlanActivation ? 'Probar Radar Pro'
    : sePaga ? `Activar Radar Pro por ${plan.billingPeriodDays} días`
      : pedido ? 'Te avisaremos' : 'Avísame cuando salga';
  const alPulsar = demoPlanActivation ? 'data-activate-demo' : sePaga ? 'data-start-checkout' : pedido ? '' : 'data-request-plan';
  return {
    dice: planSinComprobar ? 'Volver a comprobar mi plan'
      : renueva ? `Renovar por ${plan.billingPeriodDays} días más` : actual ? 'Es tu plan' : primero,
    href: !dentro ? '/login?next=/planes' : planSinComprobar ? '/planes' : '#',
    accion: renueva ? 'data-start-checkout' : dentro && !actual && !planSinComprobar ? alPulsar : '',
    inerte: !renueva && (actual || (!sePaga && !demoPlanActivation && pedido)),
  };
}

const esPro = (plan) => (plan.code === 'pro' ? ' es-pro' : '');

function cabezaDe(plan) {
  const { dice, href, accion, inerte } = boton(plan);
  return `<th scope="col" role="columnheader" abbr="${esc(plan.name)}" class="plan-card${plan.code === 'pro' ? ' es-pro noche featured' : ''}">
    <h2>${esc(plan.name)}${etiqueta(plan)}</h2>
    <strong class="plan-price">${price(plan)}</strong>
    <p>${esc(plan.description)}</p>
    ${inerte ? `<p class="boton plan-puesto">${esc(dice)}</p>`
    : `<a class="boton${plan.code === 'pro' ? ' boton-dorado' : ''}" href="${href}" ${accion}>${esc(dice)}</a>`}
    <p class="plan-nota">${condiciones(plan)}</p>
  </th>`;
}

/** En el celular la tabla se deshace en tarjetas y renglones: los `role` hacen que se siga leyendo como tabla. */
function render() {
  document.getElementById('planes-hoy').hidden = !demoPlanActivation;
  document.getElementById('plans').innerHTML = `<table class="planes-tabla" role="table" aria-label="Qué incluye cada plan">
    <thead role="rowgroup"><tr role="row"><td role="cell"></td>${plans.map(cabezaDe).join('')}</tr></thead>
    <tbody role="rowgroup">
      <tr class="planes-nombres" aria-hidden="true"><td></td>${plans.map((plan) => `<td>${esc(plan.name)}</td>`).join('')}</tr>
      ${comparison.map((fila) => `<tr role="row"><th scope="row" role="rowheader">${esc(fila.que)}</th>${
    plans.map((plan) => `<td role="cell" class="plan-dato${esPro(plan)}">${esc(fila[plan.code])}</td>`).join('')}</tr>`).join('')}
    </tbody></table>`;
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
  RadarSesion.pasarPorLasCasillas(account);
  // Si la sesión ya no valía, al preguntar se ha cerrado. Si sigue abierta, lo que falló fue la lectura.
  planSinComprobar = Boolean(RadarSesion.token()) && !account;
  RadarMarco.pintarCuenta({ usuario: account, cuenta: account });
}

async function init() {
  const [plansData, config] = await Promise.all([
    leer('/api/plans'),
    leer('/api/config'),
    leerLaCuenta(),
  ]);
  plans = plansData.plans;
  comparison = plansData.comparison;
  // Con las llaves de prueba solo paga un administrador, igual que en el servidor.
  pagoDePrueba = config.paymentSandbox === true;
  sePaga = config.paymentReady === true && (!pagoDePrueba || account?.role === 'admin');
  demoPlanActivation = config.demoPlanActivation === true;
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
  RadarMarco.pintarCuenta({ usuario: account, cuenta: account });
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
  document.getElementById('plans').hidden = true; // Seguía la silueta de la espera.
  avisar('error', 'No se pudieron cargar los planes. Intenta de nuevo.');
});
