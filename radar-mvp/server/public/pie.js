/**
 * A quién escribirle si algo falla: el enlace del pie y el de la confirmación de pago.
 *
 * Los dos nacen escondidos en el HTML y salen solo si el servidor tiene un contacto
 * (`RADAR_AYUDA_URL`). Sin él, o si no contesta, siguen escondidos: un «Ayuda» que no
 * lleva a nadie es peor que no tenerlo.
 */
(async () => {
  const enlaces = ['ayuda-pie', 'ayuda-pago'].map((id) => document.getElementById(id)).filter(Boolean);
  try {
    const { ayudaUrl } = await (await fetch('/api/config')).json();
    if (!ayudaUrl) return;
    for (const enlace of enlaces) {
      enlace.href = ayudaUrl;
      // Una web va en otra pestaña, para no perder la página del pago. Un correo no: dejaría
      // una pestaña en blanco.
      if (ayudaUrl.startsWith('https:')) {
        enlace.setAttribute('target', '_blank');
        enlace.setAttribute('rel', 'noopener noreferrer');
      }
      enlace.hidden = false;
    }
  } catch { /* Sin respuesta no hay contacto que enseñar. */ }
})();
