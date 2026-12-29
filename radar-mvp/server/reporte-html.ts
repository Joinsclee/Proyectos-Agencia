/**
 * Cómo se ve el reporte de un inmueble: el mismo orden de la ficha, con su regla, en una hoja para guardar
 * o imprimir.
 *
 * Función pura: recibe datos ya resueltos y devuelve texto. Lo que viene de la base pasa por `escaparHtml`,
 * salvo lo que ya trae escapado `public/ficha.js` (la comparación y la fecha de la audiencia).
 */
import { escaparHtml, hojaDePapel, pares, seccion, urlSegura } from './papel.js';
import { enCifras, enPesos, type ArriendoReporte, type Comparacion, type DatosReporte, type Par, type RemateReporte } from './reporte.js';

const { RadarRegla } = globalThis as unknown as {
  RadarRegla: { grande(datos: Record<string, unknown>, ancho: number): { svg: string }; millonesHTML(n: number): string; millones(n: number): string };
};

/** Lo que mide la regla en la hoja y en un celular. */
const ANCHO_DE_HOJA = 764;
const ANCHO_DE_CELULAR = 340;

const escapados = (lista: readonly Par[]): Par[] => lista.map(([rotulo, valor]) => [rotulo, escaparHtml(valor)] as const);

function regla(c: Comparacion): string {
  if (!c.regla) return '';
  const datos = c.regla;
  return ([['es-ancha', ANCHO_DE_HOJA], ['es-angosta', ANCHO_DE_CELULAR]] as const)
    .map(([clase, ancho]) => `<div class="papel-regla regla-grande es-clara ${clase}">${RadarRegla.grande(datos, ancho).svg}</div>`).join('');
}

const precio = (n: number | null, alLado = ''): string => (
  n === null ? '' : `<p class="precio"><span>${RadarRegla.millonesHTML(n)}</span> ${alLado}</p>`);

const foto = (d: DatosReporte): string => (d.foto ? `<img class="papel-foto" src="${escaparHtml(d.foto)}" alt="">` : '');

function abre(d: DatosReporte, dentro: string): string {
  return `<div class="papel-abre${d.foto ? ' con-foto' : ''}">${foto(d)}<div>${dentro}</div></div>`;
}

function arriendo(a: ArriendoReporte | null): string {
  if (!a) return '';
  const avisos = `${enCifras(a.n)} ${a.n === 1 ? 'aviso parecido' : 'avisos parecidos'}`;
  return `${pares('papel-datos', [
    ['Al mes', enPesos(a.mensual)],
    ['La mitad de los avisos pide', a.bajo !== null && a.alto !== null && `entre ${enPesos(a.bajo)} y ${enPesos(a.alto)}`],
    ['Por m²', a.porM2 !== null && enPesos(a.porM2)],
  ])}<p class="papel-nota">Es el medio de ${avisos}${a.donde ? ` (${escaparHtml(a.donde)})` : ''}. Son arriendos que se ofrecen, no contratos
    firmados, y pueden incluir o no la administración.</p>`;
}

const identificacion = (d: DatosReporte): string => {
  const enlace = urlSegura(d.enlace);
  return pares('papel-datos', [
    [d.kind === 'banco' ? 'Publicado por' : 'Publicado en', escaparHtml(d.fuente)],
    ['Dirección', d.direccion && escaparHtml(d.direccion)],
    ['Contacto', d.contacto && escaparHtml(d.contacto)],
    ['Aviso original', enlace && `<a class="enlace" href="${escaparHtml(enlace)}">${escaparHtml(enlace)}</a>`],
  ]);
};

function inmueble(d: DatosReporte, c: Comparacion): string {
  return `${abre(d, `<p class="valor">${c.valor}</p><h1>${escaparHtml(d.titulo)}</h1><p class="papel-detalle">${escaparHtml(d.detalle)}</p>
    ${precio(d.precio, c.diferencia)}<p class="papel-frases">${c.frases}</p>`)}
  ${regla(c)}${c.nota ? `<div class="papel-nota">${c.nota}</div>` : ''}
  ${seccion('Qué se vende', pares('papel-hechos', escapados(d.hechos)) + pares('papel-datos', escapados(d.caracteristicas)))}
  ${seccion('Valor de arrendamiento estimado', arriendo(d.arriendo))}
  ${seccion('Dónde está publicado', identificacion(d))}`;
}

/** El aviso jurídico va siempre: comprar en remate es comprar con un proceso judicial detrás. */
const RIESGO_JURIDICO = `<p class="papel-alerta"><strong>Antes de participar.</strong> El inmueble puede estar ocupado o arrendado, y la entrega
  puede demorar. Puede tener embargos, hipotecas o servidumbres que el aviso no menciona. La postura mínima no es el precio final: súmale el
  registro, los impuestos y lo que cueste recibirlo. Haz un estudio de títulos y consulta a un abogado. Este reporte no los sustituye.</p>`;

function contraElAvaluo(r: RemateReporte, postura: number | null): string {
  if (!r.posturaPct || !r.avaluo || !postura) return '<p class="papel-nota">El aviso no trae el avalúo del juzgado.</p>';
  return `<div class="papel-avaluo"><p><b>${r.posturaPct}%</b> Postura mínima, ${RadarRegla.millones(postura)}</p>
      <p>Avalúo del juzgado, ${RadarRegla.millones(r.avaluo)}</p></div>
    <div class="papel-avaluo-eje"><span style="--x:${Math.min(100, r.posturaPct)}%"></span></div>
    <p class="papel-nota">${r.base ?? ''}</p>`;
}

function remate(d: DatosReporte, r: RemateReporte): string {
  const parte = r.cuotaParte !== null && r.cuotaParte !== 100
    ? `<p class="papel-alerta"><strong>Se remata solo el ${enCifras(r.cuotaParte, 2)}% del bien.</strong> No se adjudica la propiedad completa:
       quien remate quedaría como copropietario del resto. Lee el aviso del juzgado con detalle antes de ofertar.</p>` : '';
  const { nivel, senales } = r.analisis;
  const lista = senales.length ? `<section><h2>Análisis preliminar automático: ${escaparHtml(nivel)}</h2>
    <ul class="papel-lista">${senales.map((dice) => `<li>${escaparHtml(dice)}</li>`).join('')}</ul></section>` : '';
  return `${abre(d, `<h1>${escaparHtml(d.titulo)}</h1><p class="papel-detalle">${escaparHtml([d.detalle, 'Remate judicial'].filter(Boolean).join(', '))}</p>
    <p class="papel-rotulo">Postura mínima</p>${precio(d.precio, r.posturaPct ? `<span>${r.posturaPct}% del avalúo</span>` : '')}
    <p class="papel-frases">${r.audiencia}</p>`)}
  <section>${parte}${contraElAvaluo(r, d.precio)}</section>
  ${seccion('Datos de la subasta', pares('papel-datos', escapados(r.datos)))}
  ${lista}
  <section>${RIESGO_JURIDICO}</section>
  ${seccion('El inmueble', pares('papel-hechos', escapados(d.hechos)) + pares('papel-datos', escapados(d.caracteristicas)))}
  ${seccion('Dónde está publicado', identificacion(d))}`;
}

const PIE = `<p><strong>Información orientativa.</strong> Los datos vienen de avisos de portales, bancos y juzgados, y pueden estar desactualizados
  o traer errores de la fuente. Las comparaciones usan precios de oferta: no son avalúos ni ofertas de compra. Verifica todo con la fuente
  original antes de decidir. Este documento no sustituye un avalúo, un estudio de títulos ni asesoría profesional.</p>`;

export function construirReporte(d: DatosReporte): string {
  return hojaDePapel({
    que: d.remate ? 'Reporte de la subasta' : 'Reporte del inmueble',
    titulo: `${d.titulo}, reporte`, generadoEn: d.generadoEn, pie: PIE,
    cuerpo: d.remate ? remate(d, d.remate) : d.comparacion ? inmueble(d, d.comparacion) : '',
  });
}
