'use strict';

/**
 * La regla de precios, y todo lo que se escribe a su lado.
 *
 * El precio medio de los inmuebles parecidos es una raya; el de esta ficha, un punto. La distancia
 * entre los dos es lo que Radar tiene que decir. De aquí salen la regla pequeña de las tarjetas, la
 * grande de la portada y la ficha, y los textos que las acompañan, para que en ninguna pantalla
 * digan otra cosa.
 *
 * Guion clásico: cuelga de `globalThis`, no toca la página y necesita `nombres.js` antes.
 */
(function (global) {
  /**
   * Las categorías que se pueden pedir en el filtro. Tienen que decir lo mismo que el motor
   * (`engine/crece.ts`); lo vigila `crece-tabla.test.ts`.
   */
  const TABLA_CRECE = [
    { tier: 'oportunidad_fuerte', lectura: 'Oportunidad Fuerte', estrellas: 3, huecas: 0, umbral: '25% o más por debajo' },
    { tier: 'oportunidad', lectura: 'Oportunidad', estrellas: 2, huecas: 0, umbral: 'entre 20% y 25%' },
    { tier: 'interesante', lectura: 'Interesante', estrellas: 1, huecas: 0, umbral: 'entre 10% y 20%' },
    { tier: 'abajo_mercado', lectura: 'Abajo del Mercado', estrellas: 0, huecas: 1, umbral: 'menos del 10%' },
    { tier: 'mercado_borde_bajo', lectura: 'Ligeramente por debajo del mercado', estrellas: 0, huecas: 0 },
    { tier: 'mercado', lectura: 'Precio de Mercado', estrellas: 0, huecas: 0 },
  ];
  const POR_ENCIMA = 'Por encima del mercado';
  /** Todas las categorías, también las que no se ofrecen para filtrar. */
  const CATEGORIAS = new Map([
    ...TABLA_CRECE.map((t) => [t.tier, t]),
    ['limite_superior', { lectura: 'Precio de Mercado', estrellas: 0, huecas: 0 }],
    ...['arriba_mercado', 'sobreprecio', 'sobrevalorado', 'fuera_mercado']
      .map((tier) => [tier, { lectura: POR_ENCIMA, estrellas: 0, huecas: 0 }]),
  ]);

  /** Qué se dice cuando no hay comparación. El motivo lo manda el servidor (`server/parecidos.ts`). */
  const SIN_COMPARAR = new Map([
    ['parecidos', { nombre: 'Sin comparables suficientes', linea: 'Faltan avisos parecidos en su sector' }],
    ['parte', { nombre: 'Precio por verificar', linea: 'El banco tiene solo una parte' }],
    ['area', { nombre: 'Sin área publicada', linea: 'El aviso no trae el área' }],
    ['datos', { nombre: 'Datos por verificar', linea: 'El área o el precio no cuadran' }],
  ]);
  const motivoDe = (p) => SIN_COMPARAR.get(p?._sin_comparar) ?? SIN_COMPARAR.get('parecidos');

  const MIN_DESCUENTO_MOSTRABLE = 8;
  const CASI_IGUAL_PCT = 7;
  const MILLON = 1e6;

  const escapar = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const numero = (n, decimales = 0) => Number(n).toLocaleString('es-CO', { maximumFractionDigits: decimales });
  const pesos = (n) => `$${numero(Math.round(n))}`;

  /* ── Precio ── */

  /** [cifra, unidad]: «$470» y «millones». Un precio de menos de un millón se escribe entero. */
  function partesDelPrecio(n) {
    const valor = Number(n);
    if (!(valor > 0)) return ['Sin precio', ''];
    if (valor < MILLON) return [pesos(valor), ''];
    const cifra = `$${numero(valor / MILLON, valor < 1000 * MILLON ? 1 : 0)}`;
    return [cifra, cifra === '$1' ? 'millón' : 'millones'];
  }
  const millones = (n) => partesDelPrecio(n).filter(Boolean).join(' ');
  function millonesHTML(n) {
    const [cifra, unidad] = partesDelPrecio(n);
    return `<b>${cifra}</b>${unidad ? ` ${unidad}` : ''}`;
  }

  /* ── Diferencia y valoración ── */

  const redondo = (d) => (d == null || d === '' || !Number.isFinite(Number(d)) ? null : Math.round(Number(d)));

  /** «53% menos», «129% más» o «Casi igual al medio». En el 7 no se escribe nada: lo dice la categoría. */
  function diferencia(porcentaje) {
    const d = redondo(porcentaje);
    if (d == null) return null;
    const cuanto = Math.abs(d);
    if (cuanto < CASI_IGUAL_PCT) return { texto: 'Casi igual al medio', clase: 'igual' };
    if (cuanto < MIN_DESCUENTO_MOSTRABLE) return null;
    return d > 0 ? { texto: `${cuanto}% menos`, clase: 'menos' } : { texto: `${cuanto}% más`, clase: 'mas' };
  }
  function diferenciaHTML(porcentaje) {
    const d = diferencia(porcentaje);
    return d ? `<span class="dif dif-${d.clase}">${d.texto}</span>` : '';
  }

  function valoracion(p) {
    const c = CATEGORIAS.get(p?.crece_tier);
    if (!c) return { nombre: motivoDe(p).nombre, estrellas: 0, huecas: 0, fuerte: false };
    return { nombre: c.lectura, estrellas: c.estrellas, huecas: c.huecas, fuerte: p.crece_tier === 'oportunidad_fuerte' };
  }

  const ESTRELLA = 'M12 1.7l3.1 6.7 7.3.9-5.4 5 1.4 7.2L12 17.9l-6.4 3.6L7 14.3l-5.4-5 7.3-.9L12 1.7Z';
  /** Las estrellas solas, para quien ve. El nombre de la categoría va siempre escrito al lado. */
  function estrellasHTML(llenas, huecas = 0) {
    if (!llenas && !huecas) return '';
    const una = `<svg viewBox="0 0 24 24"><path d="${ESTRELLA}"/></svg>`;
    return `<span class="estrellas${llenas ? '' : ' es-hueca'}" aria-hidden="true">${una.repeat(llenas || huecas)}</span>`;
  }
  function valoracionHTML(p) {
    const v = valoracion(p);
    return `${estrellasHTML(v.estrellas, v.huecas)}<span class="valor-nombre">${v.nombre}</span>`;
  }

  /* ── Contra qué se comparó ── */

  const nivelDe = (nivel) => ({ ciudad: 'ciudad', zona_ampliada: 'zona' }[nivel] ?? 'sector');

  /** Lo que costaría este inmueble al precio por m² de sus parecidos. */
  function precioMedio(p) {
    const d = Number(p?.discount_pct);
    const precio = Number(p?.price);
    if (p?.discount_pct == null || !Number.isFinite(d) || d >= 100 || !(precio > 0)) return null;
    const medio = precio / (1 - d / 100);
    // Es una estimación: por encima de cien millones, los decimales prometen una precisión que no tiene.
    const paso = medio >= 100 * MILLON ? MILLON : MILLON / 10;
    return Math.round(medio / paso) * paso;
  }
  function lineaDelMedio(p) {
    if (!CATEGORIAS.has(p?.crece_tier)) return motivoDe(p).linea;
    const medio = precioMedio(p);
    const nivel = nivelDe(p.cascada_nivel);
    return medio ? `Precio medio de su ${nivel}: <b>${millones(medio)}</b>` : `Precio medio de su ${nivel}`;
  }

  /* ── La regla pequeña: de 70% por debajo a 30% por encima. La raya siempre cae en el mismo sitio. ── */

  const RAYA_PCT = 70;
  /** Más caro que esto no cabe, y sale una flecha. */
  const FUERA_PCT = 28;

  function chica(p) {
    const d = CATEGORIAS.has(p?.crece_tier) ? redondo(p.discount_pct) : null;
    if (d == null) return `<div class="regla es-nada" role="img" aria-label="${motivoDe(p).nombre}"></div>`;
    const cerca = Math.abs(d) < CASI_IGUAL_PCT;
    const lado = d < 0 ? 'por encima' : 'por debajo';
    const nivel = nivelDe(p.cascada_nivel);
    const dice = cerca ? `Casi igual al precio medio de su ${nivel}` : `${Math.abs(d)}% ${lado} del precio medio de su ${nivel}`;
    const clases = ['regla', d < 0 && 'es-mas', cerca && 'es-cerca', d < -FUERA_PCT && 'es-fuera'].filter(Boolean).join(' ');
    const x = Math.max(2, Math.min(100, RAYA_PCT - d));
    return `<div class="${clases}" style="--x:${x}%" role="img" aria-label="${dice}">`
      + '<span class="regla-tramo"></span><span class="regla-raya"></span><span class="regla-punto"></span></div>';
  }

  /* ── La regla grande ── */

  const EN_FEMENINO = new Set(['house', 'farm', 'office', 'warehouse']);
  const SE_COMPARAN = new Set(['apartment', 'commercial', 'lot', 'parking', 'building', ...EN_FEMENINO]);
  const esDeTabla = (tipo) => SE_COMPARAN.has(tipo);
  /** «apartamentos parecidos», «casas parecidas». */
  const losParecidos = (tipo) => (esDeTabla(tipo)
    ? `${global.RadarNombres.enPlural(tipo)} ${EN_FEMENINO.has(tipo) ? 'parecidas' : 'parecidos'}` : 'inmuebles parecidos');
  /** «un apartamento parecido», «una casa parecida». */
  function unParecido(tipo) {
    if (!esDeTabla(tipo)) return 'un inmueble parecido';
    const nombre = global.RadarNombres.tipo(tipo).toLowerCase();
    return EN_FEMENINO.has(tipo) ? `una ${nombre} parecida` : `un ${nombre} parecido`;
  }

  function fraseDeParecidos({ tipo, total, ninguno_pide_menos: ninguno }) {
    if (!ninguno) return `Radar lo comparó con ${numero(total)} ${losParecidos(tipo)}.`;
    return `De ${numero(total)} ${losParecidos(tipo)}, ${EN_FEMENINO.has(tipo) ? 'ninguna' : 'ninguno'} pide menos por\u00a0m².`;
  }

  const ALTO_LINEA = 124;
  const ALTO_TOTAL = ALTO_LINEA + 48;
  /** Por encima de aquí van los rótulos: ningún punto sube más. */
  const TECHO_DE_PUNTOS = 40;
  const ALTURA_COTA = 54;
  const ANCHO_CELULAR = 700;
  /** Lo que ocupa una letra de los rótulos. Tirando a ancho, para que nunca se pisen. */
  const LETRA = 7.6;
  const TRAMOS = [{ de: -70, a: -25, estrellas: 3 }, { de: -25, a: -20, estrellas: 2 }, { de: -20, a: -10, estrellas: 1 }, { de: -10, a: 0, estrellas: 0 }];

  const f1 = (n) => n.toFixed(1);
  const linea = (clase, x, y1, y2) => `<line class="${clase}" x1="${f1(x)}" x2="${f1(x)}" y1="${y1}" y2="${y2}"/>`;

  const LO_MAS_BARATO = -70;
  /** Dónde cae cada diferencia. Lo que se sale de la regla se queda en su borde. */
  const posicionEn = (ancho, hasta) => (v) => (
    (Math.max(LO_MAS_BARATO + 1, Math.min(hasta - 1, v)) - LO_MAS_BARATO) / (hasta - LO_MAS_BARATO)) * ancho;

  /** Reparte los puntos en columnas. Si una se llena, el siguiente va a la de al lado con sitio. */
  function colocar(parecidos, { ancho, radio, cero, px, medio }) {
    const paso = 2 * radio + 1;
    const pisos = Math.floor((ALTO_LINEA - radio - 2 - TECHO_DE_PUNTOS - radio) / paso) + 1;
    const primera = Math.ceil((radio - cero) / paso - 0.5);
    const ultima = Math.floor((ancho - radio - cero) / paso - 0.5);
    const ocupados = new Map();
    const conSitio = (columna) => {
      for (let salto = 0; salto <= ultima - primera; salto += 1) {
        for (const c of salto ? [columna - salto, columna + salto] : [columna]) {
          if (c >= primera && c <= ultima && (ocupados.get(c) ?? 0) < pisos) return c;
        }
      }
      return columna;
    };
    return parecidos
      .map(([area, precio]) => ({ area, precio, ppm2: precio / area }))
      .sort((a, b) => a.ppm2 - b.ppm2)
      .map((p) => {
        const quiere = Math.floor((px((p.ppm2 / medio - 1) * 100) - cero) / paso);
        const columna = conSitio(Math.max(primera, Math.min(ultima, quiere)));
        const piso = ocupados.get(columna) ?? 0;
        ocupados.set(columna, piso + 1);
        return { ...p, x: cero + (columna + 0.5) * paso, y: ALTO_LINEA - radio - 2 - piso * paso };
      });
  }

  /** Debajo de la línea: las estrellas en el centro de su tramo y el porcentaje en la marca que los separa. */
  function escala(ancho, celular, px) {
    const tamano = ancho < 860 ? 0.46 : 0.56;
    const tramos = TRAMOS.filter((t) => !celular || t.estrellas === 3).map(({ de, a, estrellas }) => {
      const cuantas = estrellas || 1;
      const centro = (px(de) + px(a)) / 2;
      const dibujo = Array.from({ length: cuantas }, (_, i) => `<path class="regla-estrella${estrellas ? '' : ' es-hueca'}" `
        + `transform="translate(${f1(centro + (i - cuantas / 2) * 25 * tamano)} ${ALTO_LINEA + 12}) scale(${tamano})" d="${ESTRELLA}"/>`).join('');
      const corte = a ? `${linea('regla-corte', px(a), ALTO_LINEA, ALTO_LINEA + 28)}`
        + `<text class="regla-dato" x="${f1(px(a))}" y="${ALTO_LINEA + 43}" text-anchor="middle">${-a}%</text>` : '';
      return dibujo + corte;
    }).join('');
    return `${tramos}<text class="regla-dato" x="0" y="${ALTO_LINEA + 43}">Más barato</text>`
      + `<text class="regla-dato" x="${ancho}" y="${ALTO_LINEA + 43}" text-anchor="end">Más caro</text>`;
  }

  /** El nombre y el precio por m², a un lado u otro de `x`. */
  function rotulo(clase, x, aLaIzquierda, nombre, ppm2) {
    const ancla = aLaIzquierda ? ' text-anchor="end"' : '';
    return `<g class="${clase}"><text class="regla-nombre" x="${f1(x)}" y="12"${ancla}>${nombre}</text>`
      + `<text class="regla-dato" x="${f1(x)}" y="31"${ancla}>${pesos(ppm2)} por m²</text></g>`;
  }

  /** La distancia hasta el precio medio, acotada como en un plano: raya, dos cortes y la medida en medio. */
  function cota(desde, hasta, texto, celular) {
    const letra = celular ? 17 : 22;
    const hueco = texto.length * letra * 0.49 + 20;
    if (!texto || hasta - desde <= hueco + 24) return '';
    const centro = (desde + hasta) / 2;
    return `<g class="regla-cota"><path d="M${f1(desde)} ${ALTURA_COTA}H${f1(centro - hueco / 2)}M${f1(centro + hueco / 2)} ${ALTURA_COTA}H${f1(hasta)}"/>`
      + `<path d="M${f1(desde - 5)} ${ALTURA_COTA + 5}l10-10M${f1(hasta - 5)} ${ALTURA_COTA + 5}l10-10"/>`
      + `<text x="${f1(centro)}" y="${f1(ALTURA_COTA + letra * 0.34)}" text-anchor="middle">${texto}</text></g>`;
  }

  /**
   * El dibujo entero a un ancho dado, y dónde quedó cada punto para poder señalarlo.
   *
   * `datos`: `tipo`, `nivel` (el de la cascada del motor), `diferencia` en %, `medio` y `propio` por m²,
   * `total` y `puntos` ([área, precio]) de los parecidos, y `ninguno_pide_menos`.
   */
  function grande(datos, ancho) {
    const celular = ancho < ANCHO_CELULAR;
    const px = posicionEn(ancho, celular ? 45 : 60);
    const cero = px(0);
    const d = Number(datos.diferencia);
    const x = px(-d);
    const caro = d < 0;
    const radio = celular ? 3.4 : 5;
    const nivel = nivelDe(datos.nivel);
    // Los nombres largos de la ficha no caben en un celular: ahí van escritos debajo.
    const [suyoSeLlama, medioSeLlama] = (!celular && datos.nombres)
      || ['Este inmueble', celular ? 'Precio medio' : `Precio medio de su ${nivel}`];

    const puntos = colocar(datos.puntos ?? [], { ancho, radio, cero, px, medio: datos.medio });

    // El rótulo de este inmueble va al lado de su raya que tenga sitio. Si no cabe en ninguno, sube al borde
    // y la raya empieza debajo.
    const largo = Math.max(suyoSeLlama.length, `${pesos(datos.propio)} por m²`.length * 0.88) * LETRA + 14;
    const hueco = Math.abs(cero - x);
    const cabeDerecha = caro ? x + largo <= ancho : hueco > largo;
    const cabeIzquierda = caro ? hueco > largo : x >= largo;
    let suyo;
    if (cabeDerecha) suyo = { x: x + 10, izquierda: false, techo: 0 };
    else if (cabeIzquierda) suyo = { x: x - 10, izquierda: true, techo: 0 };
    else suyo = { x: caro ? ancho : 0, izquierda: caro, techo: TECHO_DE_PUNTOS };

    const dif = diferencia(d);
    const medida = dif && dif.clase !== 'igual' ? dif.texto : '';
    const cuanto = Math.abs(Math.round(d));
    const frase = datos.total ? ` ${fraseDeParecidos(datos)}` : '';
    const dice = cuanto < CASI_IGUAL_PCT
      ? `Pide casi lo mismo por metro cuadrado que el precio medio de su ${nivel}.${frase}`
      : `Pide ${cuanto}% ${caro ? 'más' : 'menos'} por metro cuadrado que el precio medio de su ${nivel}.${frase}`;

    const svg = `<svg viewBox="0 0 ${ancho} ${ALTO_TOTAL}" height="${ALTO_TOTAL}" role="img" aria-label="${escapar(dice)}">`
      + `<line class="regla-eje" x1="0" x2="${ancho}" y1="${ALTO_LINEA}" y2="${ALTO_LINEA}"/>`
      + escala(ancho, celular, px)
      + linea('regla-media', cero, 0, ALTO_LINEA + 28)
      + rotulo('regla-rotulo', cero + (caro ? -10 : 10), caro, medioSeLlama, datos.medio)
      + puntos.map((p, i) => `<circle class="regla-parecido" data-i="${i}" cx="${f1(p.x)}" cy="${f1(p.y)}" r="${radio}" `
        + `style="--espera:${(0.15 + (1 - p.x / ancho) * 0.95).toFixed(2)}s"/>`).join('')
      + `<line class="regla-barrido" x1="0" x2="0" y1="0" y2="${ALTO_LINEA}" style="--ancho:${ancho}px"/>`
      + linea('regla-suya', x, suyo.techo, ALTO_LINEA)
      + cota(Math.min(x, cero), Math.max(x, cero), medida, celular)
      + `<circle class="regla-este" cx="${f1(x)}" cy="${ALTO_LINEA}" r="${celular ? 8 : 9}"/>`
      + rotulo('regla-rotulo es-suyo', suyo.x, suyo.izquierda, suyoSeLlama, datos.propio)
      + '</svg>';
    return { svg, puntos, dice };
  }

  /**
   * Hasta tres inmuebles en la misma regla, cada uno frente al precio medio de SU sector.
   *
   * `lista`: `{ numero, diferencia }`. El más barato va más arriba, y así ninguna raya cruza el rótulo de otro.
   */
  function comparada(lista, ancho) {
    const px = posicionEn(ancho, 60);
    const cero = px(0);
    const LARGO = 100;
    const marcas = lista
      .map(({ numero: n, diferencia: d }) => ({ n, x: px(-Number(d)), texto: diferencia(d)?.texto ?? 'Casi igual al medio' }))
      .sort((a, b) => a.x - b.x)
      .map((m, i) => ({ ...m, y: 16 + i * 32 }));
    const dibujos = marcas.map(({ n, x, y, texto }, i) => {
      const cabe = x < cero ? x + LARGO + 20 < cero : x + LARGO + 20 < ancho;
      const alLado = cabe || marcas.slice(0, i).some((otra) => otra.x > x - LARGO - 20);
      return `${linea('regla-suya', x, y, ALTO_LINEA)}<circle class="regla-pie" cx="${f1(x)}" cy="${ALTO_LINEA}" r="4"/>`
        + `<circle class="regla-numero" cx="${f1(x)}" cy="${y}" r="13"/><text class="regla-cual" x="${f1(x)}" y="${y + 5}" text-anchor="middle">${n}</text>`
        + `<text class="regla-nombre" x="${f1(x + (alLado ? 21 : -21))}" y="${y + 6}"${alLado ? '' : ' text-anchor="end"'}>${texto}</text>`;
    }).join('');
    const dice = [...marcas].sort((a, b) => a.n - b.n).map(({ n, texto }) => `${n}: ${texto}`).join('. ');
    return `<svg viewBox="0 0 ${ancho} ${ALTO_TOTAL}" height="${ALTO_TOTAL}" role="img" aria-label="Frente al precio medio de su sector. ${dice}.">`
      + `<line class="regla-eje" x1="0" x2="${ancho}" y1="${ALTO_LINEA}" y2="${ALTO_LINEA}"/>${escala(ancho, ancho < 800, px)}`
      + `${linea('regla-media', cero, 0, ALTO_LINEA + 28)}<text class="regla-nombre" x="${f1(cero + 10)}" y="${ALTO_LINEA + 25}">Precio medio de su sector</text>`
      + `${dibujos}</svg>`;
  }

  global.RadarRegla = {
    TABLA_CRECE, MIN_DESCUENTO_MOSTRABLE,
    millones, millonesHTML, pesos, diferencia, diferenciaHTML, valoracion, valoracionHTML, estrellasHTML,
    nivelDe, precioMedio, lineaDelMedio, chica, grande, comparada, fraseDeParecidos, unParecido,
  };
})(globalThis);
