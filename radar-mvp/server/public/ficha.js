'use strict';

/**
 * La página de un inmueble, escrita como HTML. La de un remate está en `ficha-remate.js`, que usa estas piezas.
 *
 * No toca la página: `app.js` pide los datos, le pasa lo que sabe de la cuenta y la pone en pantalla.
 * Guion clásico: cuelga de `globalThis` y necesita antes `nombres.js`, `regla.js`, `tarjetas.js`, `piezas.js` y `compra.js`.
 */
(function (global) {
  const { fuente, lugar } = global.RadarNombres;
  const { millones, millonesHTML, pesos, diferencia, diferenciaHTML, valoracion, valoracionHTML, nivelDe, precioMedio, fraseDeParecidos, unParecido } = global.RadarRegla;
  const { titulo, medidas, sinFoto } = global.RadarTarjetas;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const numero = (n, decimales = 0) => Number(n).toLocaleString('es-CO', { maximumFractionDigits: decimales });
  const icono = (cual) => `<svg class="icono" aria-hidden="true"><use href="#s-${cual}"/></svg>`;
  const minuscula = (s) => s.charAt(0).toLowerCase() + s.slice(1);

  /* ── La acción: abrir el aviso, o lo que falta para poder abrirlo ── */

  const LO_QUE_ABRE = 'ves la dirección, el contacto, las demás fotos y el aviso original.';
  /** Lo que ofrece una ficha protegida, según lo que le falte a la persona. */
  function llave(p, { conCuenta, propia, abre = LO_QUE_ABRE }) {
    const requiere = p._acceso?.requiere ?? (conCuenta ? 'suscripcion' : 'registro');
    if (requiere === 'registro') return { llave: true, boton: 'Crear cuenta gratis', href: '/login', nota: `Con ella ${abre}` };
    if (requiere === 'cupo') return { llave: true, boton: 'Abrirla con mi cupo', href: propia, nota: `Usa una de tus fichas del mes: ${abre}` };
    return { llave: true, boton: 'Ver Radar Pro', href: '/planes', nota: `Con Radar Pro ${abre}` };
  }
  /** «La abriste con tu cupo», para quien tiene uno. */
  function loQueQueda(p, { cupo, limite }) {
    if (!p._acceso?.desbloqueada || !cupo || cupo.ilimitado) return '';
    return ` La abriste con tu cupo. Te quedan ${Number(cupo.restantes) || 0} de ${limite} este mes.`;
  }
  function accion(p, c) {
    if (p._bloqueada) return llave(p, c);
    return { nota: loQueQueda(p, c).trim() };
  }
  /** El aviso original está al final: lo que Radar sabe del inmueble se lee antes de irse. */
  function salida(p, c) {
    if (p._bloqueada) return '';
    const donde = esc(fuente(p.source));
    const cuerpo = c.aviso
      ? `<div><h2 class="titulo-2" id="fic-salida">¿Te interesa este inmueble?</h2>
          <p>En el aviso están el contacto y las condiciones de quien vende. Se abre en otra pestaña y esta página se queda aquí.</p></div>
        <a class="boton" href="${esc(c.aviso)}" target="_blank" rel="noopener noreferrer">Ver el aviso en ${donde}</a>`
      : `<div><h2 class="titulo-2" id="fic-salida">El aviso original</h2><p>Este aviso no trae un enlace a ${donde}.</p></div>`;
    return `<section class="ancho" aria-labelledby="fic-salida"><div class="fic-salida">${cuerpo}</div></section>`;
  }
  const enlaceDe = ({ boton, corto, href }, enCorto = false) => {
    const texto = enCorto && corto ? corto : boton;
    return `<a class="boton boton-dorado" href="${esc(href)}">${texto}</a>`;
  };
  const pide = (a) => (a.boton || a.nota ? `<div class="fic-pide${a.llave ? ' es-llave' : ''}">${a.boton ? enlaceDe(a) : ''}<p>${a.nota}</p></div>` : '');
  /** En celular, el precio y la acción se quedan abajo. Sin acción no hay barra: le quita sitio a la página. */
  const fija = (precio, dice, a) => (a.boton ? `<div class="fic-fija"><p><b>${millones(precio)}</b><small>${dice}</small></p>${enlaceDe(a, true)}</div>` : '');

  /* ── Las fotos ── */

  /** `fotos`: `[{ url, hoja }]`. La hoja es el aviso del banco entero, con letra: se ve desde arriba. */
  function galeria(p, { kind, fotos, conCuenta }) {
    if (!fotos.length) {
      const nota = p._hoja_reservada ? '<p class="fic-hoja">La hoja del banco se ve al abrir la ficha.</p>' : '';
      return `<div class="fic-fotos es-vacia">${sinFoto(p, kind)}${nota}</div>`;
    }
    const una = ({ url, hoja }, i) => `<button type="button" data-foto="${i}" aria-label="Ampliar la foto ${i + 1} de ${fotos.length}">`
      + `<img src="${esc(url)}" alt="" width="840" height="560" decoding="async"${i ? '' : ' fetchpriority="high"'}${i > 2 ? ' loading="lazy"' : ''}${hoja ? ' class="es-hoja"' : ''}></button>`;
    const varias = fotos.length > 1;
    const mas = varias && p._bloqueada && !conCuenta ? '<a class="fic-mas-con" href="/login">Las demás fotos se abren con tu <u>cuenta gratis</u></a>' : '';
    return `<div class="fic-fotos"><div class="fic-galeria con-${Math.min(3, fotos.length)}">${fotos.map(una).join('')}${mas}</div>
      ${varias ? `<button class="fic-todas" type="button" data-foto="0">Ver las ${fotos.length} fotos</button><span class="fic-cuenta" aria-hidden="true">1 de ${fotos.length}</span>` : ''}</div>`;
  }

  /* ── El precio frente a los parecidos ── */

  const POR_QUE_NO_CUADRA = {
    area_minima: 'El área publicada no encaja con el tipo de inmueble que dice ser.',
    area_maxima: 'El área publicada no encaja con el tipo de inmueble que dice ser.',
    ppm2_alto: 'El precio por metro cuadrado de este aviso está fuera de lo razonable.',
    ppm2_bajo: 'El precio por metro cuadrado de este aviso está fuera de lo razonable.',
  };
  const PARECIDOS_MINIMOS = 4;

  /** Si no hay veredicto, lo que piden los avisos de alrededor sirve de referencia, sin compararse con este. */
  function referencia(mercado) {
    if (!(Number(mercado?.n) >= PARECIDOS_MINIMOS) || !(Number(mercado.median_total) > 0)) return '';
    const ambito = global.RadarNombres.ambito(mercado);
    const cuales = mercado.matched_type === false ? 'avisos de varios tipos' : 'avisos';
    const bajo = Number(mercado.p25_total) > 0 ? ` La cuarta parte más barata pide ${millones(mercado.p25_total)} o menos.` : '';
    return ` Como referencia, el precio medio de ${numero(mercado.n)} ${cuales}${ambito ? ` (${esc(ambito.replace('.', ','))})` : ''} es de ${millones(mercado.median_total)}.${bajo}`;
  }

  /** La cuenta que respalda la ficha: la que contestó `/api/market` o, si no contestó, la que ya venía guardada. */
  function leer(p, respuesta) {
    const v = respuesta?.verdict;
    if (v && !v.datos_implausibles && v.market_ppm2 != null && v.candidate_ppm2 != null) {
      const ficha = { ...p, crece_tier: v.crece_tier, discount_pct: v.discount_pct, cascada_nivel: v.cascada_nivel };
      const parecidos = respuesta.parecidos ?? { total: v.n_comparables, ninguno_pide_menos: false, puntos: [] };
      return { ficha, parecidos, medio: v.market_ppm2, propio: v.candidate_ppm2, criterios: v.criteria };
    }
    if (respuesta) {
      const motivo = p.features?.solo_una_parte ? 'parte' : v?.datos_implausibles ? 'datos' : Number(p.area_m2) > 0 ? 'parecidos' : 'area';
      const ficha = { ...p, crece_tier: null, discount_pct: null, _sin_comparar: motivo };
      return { ficha, motivo, dato: v?.datos_implausibles, mercado: respuesta.market };
    }
    const m = p.features?.market;
    if (m?.market_ppm2 == null || !(Number(p.price_per_m2) > 0) || p.discount_pct == null) return { ficha: p };
    return {
      ficha: p, medio: Number(m.market_ppm2), propio: Number(p.price_per_m2), criterios: m.criteria,
      parecidos: { total: Number(m.n_comparables) || 0, ninguno_pide_menos: false, puntos: [] },
    };
  }

  function porQueNo({ motivo, dato, mercado }) {
    if (motivo === 'datos') {
      return `${POR_QUE_NO_CUADRA[dato] ?? 'Los datos del aviso no permiten comparar este inmueble.'} Suele ser un error al publicarlo: `
        + 'verifícalo en el aviso original antes de sacar conclusiones.';
    }
    if (motivo === 'parte') {
      return 'El banco informa que tiene solo una parte de este inmueble. El precio puede ser el de esa parte o el del inmueble entero, '
        + 'así que Radar no lo compara. Pregúntalo antes de hacer cuentas.';
    }
    if (motivo === 'area') return `Este aviso no publica el área, así que no se puede calcular su precio por m² ni compararlo.${referencia(mercado)}`;
    return `Radar no encontró suficientes inmuebles parecidos cerca para comparar este precio.${referencia(mercado)}`;
  }

  /** «mismo sector (1.5 km a la redonda)» y compañía. Un lote no se compara por habitaciones, así que no se dice. */
  function criteriosDelTipo(criterios, modulos) {
    return (Array.isArray(criterios) ? criterios : []).map(String).filter((c) => (
      !(!modulos.habitaciones && /habitacion/i.test(c)) && !(!modulos.parqueaderos && /parqueadero/i.test(c))
    )).map((c) => c.replace(/(\d)\.(\d)/g, '$1,$2'));
  }

  /**
   * Las piezas que cambian cuando llega la cuenta, todas de la misma respuesta.
   * `respuesta`: `undefined` mientras se calcula, `null` si no se pudo, y si no, lo que dijo `/api/market`.
   */
  const REINTENTAR = ' <button class="enlace" type="button" data-reintentar-mercado>Reintentar</button>';
  /** `alFallar`: lo que sigue a «No se pudo…». En pantalla, un botón; en el reporte, una frase. */
  function comparacion(p, respuesta, { modulos = {}, auditoria = false, alFallar = REINTENTAR } = {}) {
    const cuenta = leer(p, respuesta);
    const { ficha, medio, propio, parecidos } = cuenta;
    const calculando = respuesta === undefined;
    const hayRegla = !calculando && medio != null;
    const aPrecioMedio = !cuenta.motivo && precioMedio(ficha);
    const frases = cuenta.motivo ? [porQueNo(cuenta)] : [
      aPrecioMedio && `Al precio medio de su ${nivelDe(ficha.cascada_nivel)} costaría unos <strong>${millones(aPrecioMedio)}</strong>.`,
      calculando ? 'Comparándolo con los parecidos…' : parecidos?.total > 0 && fraseDeParecidos({ ...parecidos, tipo: ficha.type }),
      respuesta === null && 'No se pudo volver a comparar el precio ahora.',
    ].filter(Boolean);
    return {
      valor: valoracionHTML(ficha),
      diferencia: diferenciaHTML(ficha.discount_pct),
      frases: `${frases.map((f) => `<span>${f}</span>`).join(' ')}${respuesta === null ? alFallar : ''}`,
      regla: hayRegla
        ? { ...global.RadarPiezas.datosDeLaRegla({ ficha, parecidos, ppm2_medio: medio, ppm2: propio }), nombres: rotulosDe(ficha.cascada_nivel) } : null,
      enCorto: enCorto(ficha),
      porM2: hayRegla ? porM2(ficha, propio, medio) : '',
      nota: hayRegla ? notaDeLaRegla(ficha, parecidos, criteriosDelTipo(cuenta.criterios, modulos), auditoria) : '',
    };
  }
  /** La línea bajo el precio, en la barra fija del celular. */
  function enCorto(ficha) {
    const d = ficha.discount_pct == null ? null : diferencia(ficha.discount_pct);
    return d && d.clase !== 'igual' ? `${d.texto} que el medio de su ${nivelDe(ficha.cascada_nivel)}` : valoracion(ficha).nombre;
  }
  const rotulosDe = (nivel) => ['Precio por m² de este inmueble', `Precio medio de comparables en ${{ ciudad: 'la ciudad', zona: 'la zona' }[nivelDe(nivel)] ?? 'el sector'}`];
  const porM2 = (ficha, propio, medio) => {
    const [suyo, elMedio] = rotulosDe(ficha.cascada_nivel);
    return `<dt>${suyo}</dt><dd>${pesos(propio)}</dd><dt>${elMedio}</dt><dd>${pesos(medio)}</dd>`;
  };
  function notaDeLaRegla(ficha, parecidos, criterios, auditoria) {
    const puntos = parecidos.puntos?.length ? `Cada punto es ${unParecido(ficha.type)}. ` : '';
    const buscados = criterios.length ? `Se buscaron con ${criterios.map(minuscula).map(esc).join(', ')}. ` : '';
    const tabla = auditoria && parecidos.total > 0
      ? `<button class="enlace" type="button" data-comparables="${esc(ficha.id)}" aria-expanded="false">Ver los ${numero(parecidos.total)} en una tabla</button><div class="fic-tabla" id="comp-lista-${esc(ficha.id)}" tabindex="0" hidden></div>` : '';
    return `<p>${puntos}${buscados}Se compara lo que piden en los avisos, y el precio de cierre puede ser distinto. Antes de decidir, `
      + `verifica los documentos, el estado jurídico, los costos y la disponibilidad.</p>${tabla}`;
  }

  /** La lista de los que se usaron para comparar, del más barato al más caro por metro. */
  function tabla({ comparables, omitidos }) {
    if (!comparables.length) return '<p>Radar no encontró suficientes inmuebles parecidos para comparar este.</p>';
    const filas = comparables.map((c) => `<tr><td>${esc(global.RadarNombres.tipo(c.type))}</td><td>${numero(c.area_m2, 1)} m²</td><td>${millones(c.price)}</td>`
      + `<td>${pesos(c.ppm2)}</td><td>${esc(lugar(c.zone) || 'Sin dato')}</td></tr>`).join('');
    return `<table><thead><tr>${['Tipo', 'Área', 'Precio', 'Por m²', 'Zona'].map((t) => `<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${filas}</tbody></table>
      ${omitidos ? `<p>Hay ${numero(omitidos)} más que no caben en la lista.</p>` : ''}`;
  }

  /* ── Lo que se vende ── */

  /** Palabras que no cierran una frase: si el texto acaba en una, lo cortaron. */
  const PALABRAS_COLGANTES = new Set([
    'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'y', 'e', 'o', 'u',
    'en', 'con', 'por', 'para', 'que', 'se', 'su', 'sus', 'al', 'a', 'como', 'sobre',
    'desde', 'hasta', 'entre', 'sin', 'tras', 'lo', 'le', 'les',
  ]);
  /** Consonantes en las que sí acaba una palabra en español. */
  const FINALES_DE_PALABRA = 'nrsldzjxym';
  /** ¿Lo cortaron en la fuente? Mejor callarse que acusar de cortado a un texto que está entero. */
  function descripcionIncompleta(texto) {
    const limpio = String(texto ?? '').trim();
    if (limpio.length < 12 || /[.!?…»”’")\]]$/.test(limpio)) return false;
    if (/[,;:—–-]$/.test(limpio)) return true;
    const ultima = limpio.split(/\s+/).pop() ?? '';
    if (/[./:@]|\d/.test(ultima)) return false;
    const letras = ultima.toLowerCase().replace(/[^a-záéíóúüñ]/g, '');
    if (!letras) return false;
    if (PALABRAS_COLGANTES.has(letras)) return true;
    if (ultima[0] !== ultima[0].toLowerCase()) return false;
    if (letras.endsWith('ing')) return false; // «leasing», «parking»: préstamos completos
    const fin = letras.slice(-1);
    if ('aeoáéíóúü'.includes(fin)) return false;
    if (fin === 'i' || fin === 'u') return letras.length >= 4;
    return !FINALES_DE_PALABRA.includes(fin);
  }
  const LARGO_MAXIMO_DESCRIPCION = 900;
  /** Lo que dice el anuncio. Si se recortó aquí o venía cortado, se dice cuál de las dos. */
  function descripcion(texto, encabezado = 'Lo que dice el anuncio') {
    const completo = String(texto ?? '').trim();
    if (!completo) return '';
    const recortada = completo.length > LARGO_MAXIMO_DESCRIPCION;
    const corte = completo.lastIndexOf(' ', LARGO_MAXIMO_DESCRIPCION);
    const visible = recortada ? `${completo.slice(0, corte > 400 ? corte : LARGO_MAXIMO_DESCRIPCION)}…` : completo;
    const aviso = recortada ? 'Descripción recortada aquí; el aviso original la trae completa.'
      : descripcionIncompleta(completo) ? 'Texto incompleto en la fuente original.' : '';
    return `<div class="fic-dice"><h3>${encabezado}</h3><p>${esc(visible)}</p>${aviso ? `<p class="nota">${aviso}</p>` : ''}</div>`;
  }

  const lista = (clase, pares) => {
    const hay = pares.filter(([, valor]) => valor);
    return hay.length ? `<dl class="${clase}">${hay.map(([dice, valor]) => `<div><dt>${dice}</dt><dd>${valor}</dd></div>`).join('')}</dl>` : '';
  };
  const cifras = (pares) => lista('fic-hechos', pares);
  const datos = (pares) => lista('fic-datos', pares);
  const TOPE_DE_COMODIDADES = 30;

  function loQueSeVende(p, c) {
    const f = p.features ?? {};
    const m = c.modulos;
    const area = (n) => (Number(n) > 0 ? `${numero(n, n < 1000 ? 1 : 0)} <small>m²</small>` : '');
    const comodidades = Array.isArray(f.amenities) ? f.amenities.slice(0, TOPE_DE_COMODIDADES).map(esc).join(', ') : '';
    const grandes = cifras([
      ['Área', area(p.area_m2)], ['Habitaciones', m.habitaciones && Number(f.bedrooms)], ['Baños', m.banos && Number(f.bathrooms)],
      ['Garajes', m.parqueaderos && Number(f.garages)], ['Estrato', Number(f.stratum)],
    ]);
    const demas = datos([
      ['Área del inmueble entero', f.solo_una_parte && area(f.area_entera)],
      ['Área privada', m.construccion && area(f.m2_private)], ['Piso', m.construccion && f.floor && esc(f.floor)],
      ['Antigüedad', m.construccion && f.antiguedad && esc(f.antiguedad)],
      ['Administración', Number(f.administracion) > 0 && `${pesos(f.administracion)} al mes`],
      ['Comodidades', comodidades], ['Dirección', !p._bloqueada && p.address && esc(p.address)],
    ]);
    return `<section aria-labelledby="fic-que"><h2 class="titulo-2" id="fic-que">Qué se vende</h2>${grandes}${demas}
      ${p._bloqueada ? `${cerrado(p, c)}${mapa(p)}` : `${descripcion([f.description, f.observaciones].filter(Boolean).join(' '))}${mapa(p)}${herramientas(p, c)}`}</section>`;
  }

  /** Lo que una ficha protegida guarda, en una frase y sin candados. */
  function cerrado(p, c, que = 'La dirección, la descripción del anuncio y el contacto') {
    const con = { '/login': 'tu cuenta gratis', '/planes': 'Radar Pro' };
    const { href } = llave(p, c);
    return `<p class="fic-cerrado muro-sus">${que} se abren con <a class="enlace" href="${esc(href)}">${con[href] ?? 'una de tus fichas del mes'}</a>.</p>`;
  }

  /* ── El mapa ── */

  /** Qué se está viendo en el mapa. `nivel` lo pone el servidor (`ubicacion.ts`). */
  const LO_QUE_MARCA = {
    punto: 'Es el punto que publica el aviso y puede no ser exacto. Confirma la dirección antes de ir.',
    kilometro: 'El inmueble está dentro del círculo.',
    sector: 'El aviso no publica el punto. El círculo marca su sector.',
    municipio: 'El aviso no publica el punto. Este es su municipio.',
    'municipio-probable': 'El aviso no dice el departamento. Este es el municipio más conocido con ese nombre: confírmalo.',
  };
  const loQueMarca = (nivel) => LO_QUE_MARCA[nivel] ?? '';
  /** Aquí va el sitio y lo que se dice de él. Las calles las dibuja `mapa.js`. */
  function mapa(p) {
    const u = p._ubicacion;
    if (!u) return '<p class="nota">Con lo que dice el aviso no se puede situar en el mapa. Pregunta la dirección antes de desplazarte.</p>';
    const direccion = [p.address, p.city, 'Colombia'].filter(Boolean).join(', ');
    const buscar = !p._bloqueada && p.address
      ? ` <a class="enlace" href="https://www.google.com/maps/search/?api=1&amp;query=${esc(encodeURIComponent(direccion))}" target="_blank" rel="noopener noreferrer">Buscar la dirección en Google Maps</a>` : '';
    return `<div class="fic-mapa"><h3>Ubicación aproximada</h3>
      <div class="fic-mapa-caja" data-mapa data-lat="${Number(u.lat)}" data-lng="${Number(u.lng)}" data-nivel="${esc(u.nivel)}"><p class="fic-mapa-fallo">El mapa no cargó. Recarga la página para verlo.</p></div>
      <p class="nota"><span data-mapa-dice>${loQueMarca(u.nivel)}</span>${buscar}</p></div>`;
  }

  /* ── El reporte y la opinión de la IA ── */

  function textoCupoReportes(estado, limite) {
    if (!estado) return `El plan gratuito incluye ${limite} reportes al mes.`;
    if (estado.ilimitado) return 'Tu plan incluye descargas ilimitadas.';
    const quedan = Number(estado.restantes ?? 0);
    if (quedan <= 0) return `Agotaste los ${limite} reportes de este mes. Con Radar Pro no hay límite.`;
    return `Te ${quedan === 1 ? 'queda 1 reporte' : `quedan ${quedan} reportes`} de ${limite} este mes.`;
  }
  /** Lo que trae, según el archivo que genera `server/reporte.ts`: prometer otra cosa se descubre al abrirlo. */
  const textoDelReporte = (kind) => (kind === 'remate'
    ? 'La postura mínima, el avalúo, la audiencia y los datos del proceso.' : 'El precio, la diferencia, los comparables y las características.');

  function reporte(kind, p, { conCuenta, reportes, limiteReportes }) {
    const agotado = Boolean(reportes) && !reportes.ilimitado && Number(reportes.restantes ?? 0) <= 0 && !p._reporteSinGastar;
    const queda = p._reporteSinGastar && !reportes?.ilimitado ? 'Este no gasta de tus reportes del mes.' : textoCupoReportes(reportes, limiteReportes);
    const boton = !conCuenta ? '<a class="boton boton-linea boton-chico reporte-cta" href="/login">Crear cuenta gratis</a>'
      : agotado ? '<a class="boton boton-linea boton-chico reporte-cta" href="/planes">Ver el plan sin límite</a>'
        : `<button class="boton boton-linea boton-chico reporte-cta" type="button" data-reporte-kind="${esc(kind)}" data-reporte-id="${esc(p.id)}"><span>Descargar</span></button>`;
    return `<li class="reporte-box"><div><h3>Reporte para guardar o imprimir</h3><p>${textoDelReporte(kind)} <span data-reporte-cupo aria-live="polite">${esc(conCuenta ? queda : textoCupoReportes(null, limiteReportes))}</span></p></div>${boton}</li>`;
  }
  const opinion = (kind, p) => `<li class="ai-wrap"><div><h3>Análisis con IA</h3><p>Compara con el mercado del sector y da una opinión preliminar.</p></div>
      <button class="boton boton-linea boton-chico ai-btn" type="button" data-ai-kind="${esc(kind)}" data-ai-id="${esc(p.id)}">Analizar</button></li>`;
  const listaCon = (encabezado, puntos) => (puntos?.length ? `<div><h4>${encabezado}</h4><ul>${puntos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '');
  const VEREDICTOS = { atractiva: 'atractiva', neutral: 'neutral', riesgosa: 'riesgosa' };
  /** Lo que contestó la IA, o por qué no contestó. `precio`: lo que pide este inmueble. */
  function dictamen(resultado, { kind, precio }) {
    if (!resultado?.ok) {
      const dice = resultado?.needs_key ? 'El análisis con IA no está disponible por ahora.'
        : resultado?.error ? esc(resultado.error) : 'No se pudo generar el análisis. Inténtalo de nuevo en un momento.';
      return `<div><h3>Análisis con IA</h3><p>${dice}</p></div>`;
    }
    const { ai } = resultado;
    const estimado = Number(ai.estimado_mercado_cop) || 0;
    const frente = estimado && precio > 0 ? ` Lo que pide es ${diferenciaHTML(((estimado - precio) / estimado) * 100)}.` : '';
    const cuantos = Number(ai._meta?.comparables_n ?? resultado.market?.n) || 0;
    return `<div class="fic-dictamen"><h3>Análisis con IA: ${esc(VEREDICTOS[ai.veredicto] ?? ai.veredicto ?? 'sin veredicto')}, ${Number(ai.puntaje) || 0} de 100</h3>
      <p>${esc(ai.resumen ?? '')}</p>${estimado ? `<p>Valor de mercado estimado: <b>${millones(estimado)}</b>.${frente}</p>` : ''}
      <div class="fic-dictamen-partes">${listaCon('A favor', ai.a_favor)}${listaCon('En contra', ai.en_contra)}${listaCon(tituloDueDiligence(kind), ai.riesgos_due_diligence)}</div>
      ${ai.recomendacion ? `<p><strong>Recomendación:</strong> ${esc(ai.recomendacion)}</p>` : ''}
      <p class="nota">Generado por IA${cuantos ? ` con ${numero(cuantos)} comparables` : ''}. Es una opinión orientativa: no sustituye el estudio de títulos ni la asesoría profesional.</p></div>`;
  }
  /** En un banco o un portal no se puja: se negocia. */
  const tituloDueDiligence = (kind) => (kind === 'remate' ? 'Verificar antes de pujar' : 'Verificar antes de comprar');

  function herramientas(p, c) {
    const mateo = c.conCuenta ? `<button class="enlace fic-mateo" type="button" data-pregunta-a-mateo>${icono('charla')}Pregúntale a Mateo por este inmueble</button>` : '';
    return `<ul class="fic-acciones">${reporte(c.kind, p, c)}${opinion(c.kind, p)}</ul>${mateo}`;
  }

  /* ── La página ── */

  const DIAS_SIN_VERSE = 30;
  const UN_DIA_MS = 86_400_000;
  /** «Publicado en FincaRaíz», y si hace más de un mes que no aparece, se dice. */
  function publicado(p, kind, ahora) {
    const donde = `${kind === 'banco' ? 'Publicado por' : 'Publicado en'} ${esc(fuente(p.source))}`;
    const visto = Date.parse(p.last_seen_at ?? '');
    if (!(ahora - visto > DIAS_SIN_VERSE * UN_DIA_MS)) return donde;
    const dia = new Date(visto).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', timeZone: 'America/Bogota' });
    return `${donde}. No lo hemos vuelto a ver ahí desde el ${dia}. Confirma que siga disponible.`;
  }

  /** Los números que alguien ajustó son suyos, no los del aviso: se dice al recuperarlos. */
  function guardar(guardada) {
    const estado = guardada
      ? `Recuperada tu simulación del ${new Date(guardada.savedAt).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}.` : '';
    return `<div class="calc-guardar"><button class="boton boton-linea boton-chico" type="button" data-save-simulation>${guardada ? 'Actualizar simulación' : 'Guardar simulación'}</button>
      <span class="calc-save-status" aria-live="polite">${estado}</span></div>`;
  }

  /** Las cuentas de comprar y de arrendar comparten caja: mover el precio mueve también lo que deja. */
  function conCuentas(p, c, { modo, valor, izquierda, tarde = '' }) {
    const guardada = c.simulacion;
    const base = Number(guardada?.base) > 0 ? Number(guardada.base) : Number(valor) || 0;
    const conArriendo = modo !== 'remate' && c.modulos.arriendo && base > 0;
    const importes = {
      arriendo: Number(guardada?.monthlyRent) > 0 ? pesos(guardada.monthlyRent) : '',
      administracion: pesos(guardada?.monthlyAdmin ?? (Number(p.features?.administracion) || 0)),
    };
    const costos = base > 0
      ? global.RadarCompra.costos({ valor: base, modo, tarifas: c.tarifas, editable: pesos, guardar: conArriendo ? '' : guardar(guardada) }) : '';
    return `<div class="calc" data-mode="${modo}" data-kind="${esc(c.kind)}" data-id="${esc(p.id)}" data-title="${esc(c.titulo)}" data-city="${esc(p.city ?? '')}">
        <div class="ancho fic-cuerpo">${izquierda}<div>${costos}${tarde}</div></div>
        ${conArriendo ? global.RadarCompra.arriendo({ importes, guardar: guardar(guardada) }) : ''}</div>`;
  }

  function inmueble(p, c) {
    const { kind, modulos } = c;
    const f = p.features ?? {};
    const que = comparacion(p, undefined, c);
    const a = accion(p, c);
    const garajes = modulos.parqueaderos && Number(f.garages) > 0 ? `${Number(f.garages)} ${Number(f.garages) === 1 ? 'garaje' : 'garajes'}` : '';
    const detalle = [esc(medidas(p, modulos)), garajes, Number(f.stratum) > 0 && `estrato ${Number(f.stratum)}`].filter(Boolean).join(', ');
    return `<div class="noche">
        <section class="fic-abre" aria-labelledby="fic-titulo">${galeria(p, c)}
          <div class="fic-lee"><p class="valor" data-fic="valor">${que.valor}</p><h1 id="fic-titulo">${esc(titulo(p))}</h1>
            <p class="fic-detalle">${detalle}<small>${publicado(p, kind, c.ahora)}</small></p>
            <p class="precio"><span>${millonesHTML(p.price)}</span> <span data-fic="diferencia">${que.diferencia}</span></p>
            <p class="fic-texto" data-fic="frases" aria-live="polite">${que.frases}</p>${pide(a)}</div></section>
        <div class="ancho fic-regla es-silueta" data-fic="regla"><div class="fic-regla-dibujo"></div><dl class="fic-por-m2" data-fic="porM2"></dl></div>
        <div class="ancho fic-nota" data-fic="nota"></div></div>
      ${conCuentas(p, c, { modo: 'compra', valor: p.price, izquierda: loQueSeVende(p, c) })}
      ${salida(p, c)}
      <section class="ancho home-bloque fic-otras" id="recs-ficha"></section>
      ${fija(p.price, `<span data-fic="enCorto">${que.enCorto}</span>`, a)}`;
  }

  /** Lo que se puede mirar después de esta. Las ordena el servidor: primero las del mismo sector. */
  const MAXIMO_DE_OTRAS = 4;
  function otras(sugeridas, tarjetaDe) {
    if (!sugeridas?.length) return '';
    const cercanas = sugeridas.some((r) => r.same_zone);
    const elegidas = [...sugeridas].sort((a, b) => Number(b.same_type) - Number(a.same_type)).slice(0, MAXIMO_DE_OTRAS);
    return `<header class="bloque-cab"><h2>Otras oportunidades cercanas</h2>
      <p>${cercanas ? 'Primero las de su mismo sector.' : 'De la misma ciudad.'} No son las que se usaron para calcular el precio medio.</p></header>
      <div class="cards-grid carril">${elegidas.map(tarjetaDe).join('')}</div>`;
  }

  global.RadarFicha = {
    inmueble, comparacion, tabla, otras, galeria, descripcion, descripcionIncompleta, reporte, textoCupoReportes, dictamen, tituloDueDiligence,
    // Las piezas con las que se arma también la de un remate.
    esc, numero, llave, loQueQueda, pide, fija, cifras, datos, cerrado, mapa, loQueMarca, herramientas, conCuentas,
  };
})(globalThis);
