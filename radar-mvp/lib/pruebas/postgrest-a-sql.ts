/**
 * Escribe en SQL lo que la web le pide a la base a través de PostgREST.
 *
 * Sirve para preguntarle a un Postgres de verdad cómo resolvería una petición de
 * verdad. Entiende solo lo que usan el buscador y los comparables; con cualquier otra
 * cosa falla, para que nadie mida una consulta que no es la que se manda.
 */
const COMPARADORES: Readonly<Record<string, string>> = { eq: '=', lt: '<', lte: '<=', gt: '>', gte: '>=' };
/** Parámetros que no son un filtro. */
const APARTE = new Set(['select', 'order', 'limit', 'offset', 'or']);

const texto = (valor: string): string => `'${valor.replaceAll("'", "''")}'`;

/** `features->>is_project` se escribe `features->>'is_project'`. */
const columna = (ruta: string): string => ruta.replace(/(->>?)(\w+)/g, (_, flecha, clave) => `${flecha}'${clave}'`);

/** `(cali,"cali, valle")` */
const separados = (valores: string): string[] => [...valores.slice(1, -1).matchAll(/"([^"]*)"|[^,]+/g)].map((v) => v[1] ?? v[0]);

function condicion(ruta: string, operacion: string): string {
  const [operador, valor] = [operacion.slice(0, operacion.indexOf('.')), operacion.slice(operacion.indexOf('.') + 1)];
  if (operador === 'is' && valor === 'null') return `${columna(ruta)} is null`;
  // La lista va sin tipo, como la manda PostgREST: toma el de la columna, sea texto o uuid.
  if (operador === 'in') return `${columna(ruta)} = any(${texto(`{${separados(valor).map((v) => JSON.stringify(v)).join(',')}}`)})`;
  if (!(operador in COMPARADORES)) throw new Error(`filtro sin traducir: ${ruta}=${operacion}`);
  return `${columna(ruta)} ${COMPARADORES[operador]} ${texto(valor)}`;
}

/** `(precio.is.null,precio.lte.70)` */
function alguna(lista: string): string {
  const partes = lista.slice(1, -1).split(',').map((parte) => {
    const punto = parte.indexOf('.');
    return condicion(parte.slice(0, punto), parte.slice(punto + 1));
  });
  return `(${partes.join(' or ')})`;
}

/** `lat:features->lat` es la columna `features->'lat'` con el nombre `lat`. */
function pedida(campo: string): string {
  const [, nombre, ruta] = /^(?:(\w+):)?(.+)$/.exec(campo.trim())!;
  return nombre ? `${columna(ruta!)} as ${nombre}` : columna(ruta!);
}

/** `price.asc.nullslast` */
function orden(campo: string): string {
  const [ruta, sentido = 'asc', nulos] = campo.split('.');
  return `${columna(ruta!)} ${sentido}${nulos ? ` nulls ${nulos.slice('nulls'.length)}` : ''}`;
}

export function comoSql(url: URL): string {
  const p = url.searchParams;
  const donde = [
    ...[...p].filter(([clave]) => !APARTE.has(clave)).map(([ruta, operacion]) => condicion(ruta, operacion)),
    ...p.getAll('or').map(alguna),
  ];
  return [
    `select ${(p.get('select') ?? '*').split(',').map(pedida).join(', ')} from public.${url.pathname.split('/').pop()}`,
    donde.length ? `where ${donde.join(' and ')}` : '',
    p.has('order') ? `order by ${p.get('order')!.split(',').map(orden).join(', ')}` : '',
    p.has('limit') ? `limit ${Number(p.get('limit'))}` : '',
    p.has('offset') ? `offset ${Number(p.get('offset'))}` : '',
  ].filter(Boolean).join(' ');
}
