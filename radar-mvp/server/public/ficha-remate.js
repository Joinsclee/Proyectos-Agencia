'use strict';

/**
 * La página de un remate, escrita como HTML: cuánto falta para la audiencia, la postura frente al avalúo y
 * lo que hay que revisar antes de participar.
 *
 * No toca la página. Guion clásico: cuelga de `globalThis` y necesita `ficha.js` antes.
 */
(function (global) {
  const { esc, numero, llave, loQueQueda, pide, fija, datos, cerrado, reporte, herramientas, conCuentas, descripcion, galeria, mapa } = global.RadarFicha;
  const { millones, millonesHTML } = global.RadarRegla;
  const { diasHasta, titulo } = global.RadarTarjetas;

  /** Lo que la ley fija para la primera licitación. En la segunda o la tercera baja. */
  const POSTURA_HABITUAL_PCT = 70;
  /** Con menos días que estos no da tiempo a revisar los papeles y consignar. */
  const POCO_MARGEN_DIAS = 3;
  const LO_QUE_ABRE = 'ves el juzgado, el radicado, el secuestre y la publicación oficial.';

  const diaDe = (fecha) => new Date(`${fecha.slice(0, 10)}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  /** El portal escribe «No se menciona en el texto» donde falta un dato: no es un dato. */
  const hayDato = (v) => Boolean(v) && !/no se menciona|no se especific|no aparece|no se indica|no se identific/i.test(String(v));
  const posturaPct = (p) => (Number(p.minimum_bid) > 0 && Number(p.appraisal_value) > 0
    ? Math.round((p.minimum_bid / p.appraisal_value) * 100) : Number(p.minimum_bid_pct) || null);
  const esSoloUnaParte = (p) => p.cuota_parte != null && Number(p.cuota_parte) !== 100;

  /* ── Cuándo es ── */

  function cuando(p, hoy) {
    const dias = diasHasta(p.auction_date, hoy);
    if (dias == null) return { grande: 'Sin fecha', dice: 'El aviso no dice cuándo es la audiencia.', frase: 'La audiencia aún no tiene fecha publicada.' };
    const dia = diaDe(p.auction_date);
    const hora = p.auction_time ? ` a las ${esc(p.auction_time)}` : '';
    const cita = `el ${dia}${hora}${p.auction_mode ? `, ${esc(p.auction_mode)}` : ''}`;
    if (dias < 0) return { grande: 'Realizada', dice: `La audiencia fue ${cita}`, frase: `La audiencia ya se hizo, ${cita}.` };
    if (dias < 2) return { grande: dias ? 'Mañana' : 'Hoy', dice: 'es la audiencia', frase: `La audiencia es ${dias ? 'mañana' : 'hoy'}, ${cita}.` };
    return { grande: `${dias} <small>días</small>`, dice: 'para la audiencia', frase: `La audiencia es ${cita}.` };
  }
  const enLugarDeFotos = ({ grande, dice }) => `<div class="fic-fotos es-plazo"><p class="fic-plazo"><b${/\d/.test(grande) ? '' : ' class="es-frase"'}>${grande}</b><span>${dice}</span></p></div>`;

  /* ── La postura frente al avalúo ── */

  function laBase(pct) {
    const otra = Math.abs(pct - POSTURA_HABITUAL_PCT) >= 1 ? ` En esta subasta es el ${pct}%.` : '';
    return `La base de una subasta es el ${POSTURA_HABITUAL_PCT}% del avalúo que fijó el juzgado.${otra} No es un descuento: el avalúo puede estar por encima o por debajo del precio de mercado.`;
  }
  function contraElAvaluo(p) {
    const pct = posturaPct(p);
    const avaluo = Number(p.appraisal_value);
    if (!pct || !(avaluo > 0)) return '<p class="fic-base">El aviso no trae el avalúo del juzgado.</p>';
    return `<div class="fic-avaluo" style="--x:${Math.min(100, pct)}%" role="img" aria-label="La postura mínima es el ${pct}% del avalúo">
        <p class="fic-avaluo-suya"><b>${pct}%</b> Postura mínima, ${millones(p.minimum_bid)}</p>
        <div class="fic-avaluo-eje"><span></span></div>
        <p class="fic-avaluo-todo">Avalúo del juzgado, ${millones(avaluo)}</p></div>
      <p class="fic-base">${laBase(pct)}</p>`;
  }

  /* ── Lo que el aviso deja ver ── */

  /** Reglas sobre el texto del aviso. Cada señal dice qué revisar; ninguna promete nada. */
  function analisis(p, hoy) {
    const f = p.features ?? {};
    const texto = `${f.copia_publicacion ?? ''} ${p.description ?? ''} ${f.title_raw ?? ''}`.toLowerCase();
    const pct = posturaPct(p);
    const dias = diasHasta(p.auction_date, hoy);
    const unaParte = /proindiviso|cuota parte|derechos?\s+(de\s+cuota|herenciales|y\s+acciones)|cuota\s+proindiviso|porcentaje\s+del\s+derecho/;
    const senales = [
      pct && pct < POSTURA_HABITUAL_PCT && ['bien', `Postura al ${pct}% del avalúo: por debajo del ${POSTURA_HABITUAL_PCT}% habitual, porque esta subasta ya va en segunda o tercera licitación.`],
      f.is_bank_plaintiff && ['dato', 'El demandante es un banco, así que el proceso es una ejecución hipotecaria. Eso no garantiza que el inmueble esté libre de riesgos: revisa el expediente, la tradición y las condiciones de entrega antes de participar.'],
      /(remate|venta).{0,20}(del|sobre el)\s*100\s*%/.test(texto) && !/proindiviso|cuota parte/.test(texto) && ['bien', 'Se remata el 100% del inmueble, no una cuota parte.'],
      (unaParte.test(texto) || p.property_type === 'rights') && ['ojo', 'Podría rematarse solo una cuota o unos derechos, y no el 100%: confirma qué porcentaje se adjudica.'],
      /ocupad|arrendad|poseedor|habitad|inquilino|en posesi/.test(texto) && ['ojo', 'El inmueble podría estar ocupado o arrendado: la entrega puede demorar.'],
      dias != null && dias >= 0 && dias <= POCO_MARGEN_DIAS && ['ojo', `Audiencia ${dias === 0 ? 'hoy' : `en ${plural(dias, 'día', 'días')}`}: poco margen para revisar los documentos del inmueble y hacer el depósito bancario.`],
      (p.property_type === 'lot' || p.property_type === 'farm' || /\bbald[ií]o|predio rural|vereda\b/.test(texto)) && ['revisa', 'Bien rural o lote: menor liquidez y avalúo más variable.'],
      /servidumbre/.test(texto) && ['revisa', 'Menciona servidumbre: revisa las afectaciones al predio.'],
      (p.property_type === 'vehicle' || /\bautomotor|n[uú]mero de placa\b/.test(texto)) && ['revisa', 'Es un vehículo, no un inmueble.'],
    ].filter(Boolean);
    const cuantas = (cual) => senales.filter(([tipo]) => tipo === cual).length;
    const nivel = cuantas('ojo') ? 'Revisar detalladamente' : cuantas('bien') >= 2 && !cuantas('revisa') ? 'Oportunidad atractiva' : 'Requiere revisión';
    return { nivel, senales };
  }
  function senalesDelAviso(p, hoy) {
    const { nivel, senales } = analisis(p, hoy);
    if (!senales.length) return '';
    return `<div class="fic-senales"><h3>Análisis preliminar automático: ${nivel}</h3><ul>${senales.map(([tipo, dice]) => `<li class="es-${tipo}">${dice}</li>`).join('')}</ul></div>`;
  }

  /* ── El expediente ── */

  const LARGO_MAXIMO_DATO = 220;
  /** Un dato que ocupa media pantalla se pliega: el del secuestre trae a veces el aviso entero. */
  function valorLargo(texto) {
    const limpio = String(texto).replace(/^secuestre:?\s*/i, '').trim();
    if (limpio.length <= LARGO_MAXIMO_DATO) return esc(limpio);
    const corte = limpio.lastIndexOf(' ', LARGO_MAXIMO_DATO);
    return `<details class="fic-largo"><summary>${esc(limpio.slice(0, corte > 80 ? corte : LARGO_MAXIMO_DATO))}… <span class="enlace">Ver completo</span></summary><p>${esc(limpio)}</p></details>`;
  }
  function proceso(p) {
    const f = p.features ?? {};
    const lista = datos([
      ['Demandante', hayDato(p.plaintiff) && `${esc(p.plaintiff)}${f.bank_name ? ` <small>(${esc(f.bank_name)})</small>` : ''}`],
      ['Demandado', hayDato(p.defendant) && esc(p.defendant)], ['Juzgado', hayDato(p.court) && esc(p.court)],
      ['Radicado del proceso', hayDato(p.case_number) && esc(p.case_number)], ['Secuestre', hayDato(p.trustee) && valorLargo(p.trustee)],
      ['Matrícula inmobiliaria', hayDato(p.matricula_inmobiliaria) && esc(p.matricula_inmobiliaria)],
      ['Depósito para participar', Number(p.deposit_pct) > 0 && `${numero(p.deposit_pct, 1)}%`],
    ]);
    return lista && `<div id="fic-proceso" tabindex="-1"><h3>Datos del proceso</h3>${lista}</div>`;
  }
  const publicacion = (p) => (p.features?.copia_publicacion
    ? `<details class="fic-publicacion" id="fic-publicacion"><summary class="enlace">Ver copia exacta de la publicación</summary><p>${esc(p.features.copia_publicacion)}</p></details>` : '');

  const TERMINOS = [
    ['Postura mínima', 'La cantidad mínima con la que puedes participar. Otros participantes pueden ofrecer más.'],
    ['Avalúo del juzgado', 'Valor de referencia usado en el proceso. Puede ser distinto del precio actual de mercado.'],
    ['Audiencia', 'Fecha y hora en que se realiza la subasta.'],
    ['Radicado', 'Número que identifica el proceso judicial.'],
    ['Demandante', 'Persona o entidad que inició el proceso.'],
    ['Secuestre', 'Auxiliar designado para custodiar o administrar el bien mientras dura el proceso.'],
    ['Derechos', 'Que se subasta solo una participación del inmueble y no la propiedad completa.'],
    ['Título o dominio pleno', 'Los papeles que prueban quién es el dueño legal. Un título «más limpio» tiene menos riesgo de líos legales después de comprar.'],
    ['Estudio de títulos', 'Revisión legal de los papeles del inmueble para confirmar que no tiene deudas, embargos o dueños en disputa.'],
  ];
  const glosario = () => `<details class="fic-glosario"><summary class="enlace">Qué significa cada palabra</summary>
      <dl>${TERMINOS.map(([palabra, dice]) => `<div><dt>${palabra}</dt><dd>${dice}</dd></div>`).join('')}</dl></details>`;

  /* ── La página ── */

  function accion(p, c, tapado) {
    if (tapado) return llave(p, { ...c, abre: LO_QUE_ABRE });
    const nota = `Incluye el juzgado, el radicado y las condiciones para participar.${loQueQueda(p, c)}`;
    if (p.features?.copia_publicacion) return { boton: 'Ver la publicación oficial', corto: 'Ver la publicación', baja: 'fic-publicacion', nota };
    if (hayDato(p.court) || hayDato(p.case_number)) return { boton: 'Ver los datos del proceso', corto: 'Ver el proceso', baja: 'fic-proceso', nota };
    return { nota: `El aviso no trae los datos del proceso.${loQueQueda(p, c)}` };
  }

  function pagina(p, c) {
    // Lo que se cobra lo decide el servidor, no tener sesión. Sin cuenta, además, no manda nada del expediente.
    const tapado = Boolean(p._bloqueada || p._acceso?.sinExpediente) || !c.conCuenta;
    const audiencia = cuando(p, c.hoy);
    const a = accion(p, c, tapado);
    const pct = posturaPct(p);
    const sabeQueEs = p.property_type && !/^others?$/.test(p.property_type);
    const donde = p.department ? `${esc(global.RadarNombres.lugar(p.department))}<small>Remate judicial</small>` : '<small>Remate judicial</small>';
    const abierto = tapado
      ? `${cerrado(p, c, 'Los datos del proceso, la descripción del bien y la publicación oficial')}${p._bloqueada ? '' : `<ul class="fic-acciones">${reporte('remate', p, c)}</ul>`}`
      : `${proceso(p)}${descripcion(p.description, 'Descripción del bien')}${publicacion(p)}${herramientas(p, c)}`;
    return `<div class="noche">
        <section class="fic-abre" aria-labelledby="fic-titulo">${c.fotos.length ? galeria(p, c) : enLugarDeFotos(audiencia)}
          <div class="fic-lee">${esSoloUnaParte(p) ? `<p class="fic-alerta"><strong>Se remata solo el ${esc(numero(p.cuota_parte, 2))}% del bien</strong> No se adjudica la propiedad completa. Lee el aviso con detalle.</p>` : ''}
            <h1 id="fic-titulo">${esc(titulo(p))}</h1><p class="fic-detalle">${donde}</p>
            ${sabeQueEs ? '' : '<p class="fic-detalle"><small>Tipo por confirmar: el aviso del juzgado no dice qué clase de bien se subasta.</small></p>'}
            <p class="fic-rotulo">Postura mínima</p>
            <p class="precio"><span>${millonesHTML(p.minimum_bid)}</span>${pct ? ` <span class="fic-pct">${pct}% del avalúo</span>` : ''}</p>
            <p class="fic-texto">${audiencia.frase}</p>${pide(a)}</div></section>
        <div class="ancho fic-regla">${contraElAvaluo(p)}</div></div>
      ${conCuentas(p, c, {
        modo: 'remate', valor: p.minimum_bid,
        izquierda: `<section aria-labelledby="fic-que"><h2 class="titulo-2" id="fic-que">Lo que dice el aviso</h2>${senalesDelAviso(p, c.hoy)}${abierto}</section>`,
        tarde: `${glosario()}${mapa({ address: null, city: p.city })}${global.RadarPiezas.NOTA_DE_REMATES}
          <p class="nota">Fuente: Rama Judicial de Colombia, aviso de remate publicado por el juzgado.</p>`,
      })}
      ${fija(p.minimum_bid, audiencia.grande.includes('días') ? `Audiencia en ${audiencia.grande.replace(/<\/?small>/g, '')}` : 'Postura mínima', a)}`;
  }

  global.RadarFicha.remate = pagina;
  global.RadarFicha.analisisDeRemate = analisis;
  // Lo que el reporte dice con las mismas palabras (`server/reporte-html.ts`).
  global.RadarFicha.deRemate = { cuando, posturaPct, laBase, hayDato };
})(globalThis);
