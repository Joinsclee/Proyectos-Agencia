/** Lee una página del boletín de Aval: un inmueble por página, en texto de `pdftotext -layout`. */
import { parseAreaCO } from '../../../lib/numeros.js';

export interface AvalFields {
  type_raw: string;           // 'Apartamento', 'Casa Lote'…
  type: 'apartment' | 'house' | 'commercial' | 'office' | 'warehouse' | 'lot' | 'farm' | 'parking';
  price: number;
  price_raw: string;          // '$154.000.000' textual
  area_m2: number | null;
  area_raw: string | null;    // '52.30 m²' textual
  /** El banco solo tiene una parte: `area_m2` queda vacía, para que no se compare, y lo que mide va en `area_entera`. */
  solo_una_parte: boolean;
  area_entera: number | null;
  source_id: string;
  city: string;
  zone: string | null;
  address: string | null;
  description: string | null;
  observaciones: string | null;
}

/** `otra`: portadas y lo que el Radar no ofrece. `ilegible`: trae precio, así que era una ficha y no se entendió. */
export type PaginaDeAval =
  | { que: 'ficha'; campos: AvalFields }
  | { que: 'otra' }
  | { que: 'ilegible'; linea: string };

/**
 * Por la primera palabra, que el banco añade detrás lo que quiere: «Casa Lote», «Local - Isla», «Piso - oficinas».
 * Son los tipos de FincaRaíz, porque el motor solo compara con los del mismo: una oficina contra locales no vale.
 */
const TIPOS: Record<string, AvalFields['type'] | null> = {
  apartamento: 'apartment',
  casa: 'house',
  local: 'commercial',
  oficina: 'office',
  consultorio: 'office',
  piso: 'office',
  bodega: 'warehouse',
  lote: 'lot',
  finca: 'farm',
  parqueadero: 'parking',
  // Un cuarto útil suelto no tiene con qué compararse ni tipo en el Radar.
  'depósito': null,
};
const TIPO = new RegExp(`(?<![\\p{L}])(${Object.keys(TIPOS).join('|')})(?:e?s)?(?![\\p{L}])`, 'iu');

/** También publican inmuebles de sus filiales, y el Radar es de Colombia. */
const FUERA_DE_COLOMBIA = /[,\-–—]\s*(Ecuador|Panam[aá])\s*$/i;

/**
 * El banco dice que solo tiene una parte, o derechos. El precio puede ser el de esa parte y el área es la
 * del inmueble entero: un 6,64 % de dos lotes salía con un 99,9 % de descuento.
 */
const SOLO_UNA_PARTE = /participaci[oó]n|derechos\s+fiduciarios|\d\s?%\s+sobre/i;

const seguido = (texto: string): string => texto.replace(/\s+/g, ' ').trim();

/** Una sola cifra en metros. «24 Ha – 494 m²» o «30.677 m² / 15.498 m²» no dicen cuánto mide lo que se vende. */
function areaDe(ficha: string): { area_m2: number | null; area_raw: string | null } {
  const cifras = [...ficha.matchAll(/(?<![\w.,])(\d[\d.,]*)\s*m[²2]?(?![\p{L}\d])/giu)];
  if (cifras.length !== 1 || /\bHa\b/i.test(ficha)) return { area_m2: null, area_raw: null };
  return { area_m2: parseAreaCO(cifras[0]![1]!), area_raw: `${cifras[0]![1]} m²` };
}

/** La línea de encima de un rótulo: así van la dirección y la ciudad. */
const encimaDe = (rotulo: string, texto: string): string | null =>
  new RegExp(`^\\s*(.+?)\\s*\\r?\\n\\s*${rotulo}\\s*$`, 'im').exec(texto)?.[1]?.trim() ?? null;

const parrafoDe = (desde: string, hasta: string, texto: string, maximo: number): string | null => {
  const trozo = new RegExp(`${desde}\\s*\\n([\\s\\S]*?)(?=\\n\\s*(?:${hasta})|$(?![\\s\\S]))`, 'i').exec(texto)?.[1];
  return trozo ? seguido(trozo).slice(0, maximo) : null;
};

export function leerPagina(texto: string): PaginaDeAval {
  if (!/Precio de venta/i.test(texto)) return { que: 'otra' };
  const ciudad = encimaDe('Ciudad', texto) ?? '';
  if (FUERA_DE_COLOMBIA.test(ciudad)) return { que: 'otra' };

  // Entre el importe y su rótulo puede ir «Nuevo Valor ↓», en la misma línea o en la siguiente.
  const importe = /\$\s*([\d.,]+)[^$]*?Precio de venta/i.exec(texto)?.[1];
  // Tipo, área y código van encima de su cabecera, casi siempre en una línea y a veces en dos o tres.
  const ficha = seguido((/Precio de venta([\s\S]*?)Tipo de inmueble/i.exec(texto)?.[1] ?? '').replace(/Área[^\n\d]*/gi, ' '));
  const price = Number(importe?.replace(/,\d*$/, '').replace(/\D/g, ''));
  const tipo = TIPO.exec(ficha);
  const palabra = tipo?.[1]?.toLowerCase();
  const codigo = /(?<![\p{L}\d-])\p{Lu}{2}[\p{Lu}\d-]*/u.exec(ficha)?.[0];
  const type = palabra === undefined ? undefined : TIPOS[palabra];
  if (type === null) return { que: 'otra' };
  if (!price || !type || !codigo) return { que: 'ilegible', linea: `${importe ?? 'sin precio'} · ${ficha}`.slice(0, 120) };

  const { area_m2, area_raw } = areaDe(ficha);
  const solo_una_parte = SOLO_UNA_PARTE.test(texto);
  return {
    que: 'ficha',
    campos: {
      type_raw: seguido(ficha.slice(tipo!.index).split(/\d|m[²2]|(?<![\p{L}\d-])\p{Lu}{2}/u)[0]!),
      type,
      price,
      price_raw: `$${importe}`,
      area_m2: solo_una_parte ? null : area_m2,
      area_raw,
      solo_una_parte,
      area_entera: solo_una_parte ? area_m2 : null,
      source_id: codigo,
      // «Ciudad - Departamento», «Ciudad – Departamento» o «Ciudad, Departamento».
      city: /^([^,\-–—]+?)\s*[,\-–—]\s*.+$/.exec(ciudad)?.[1]?.trim() ?? ciudad,
      zone: null,
      address: encimaDe('Dirección', texto),
      description: parrafoDe('Descripción', 'Observaciones|El valor de venta', texto, 2000),
      observaciones: parrafoDe('Observaciones', 'El valor de venta', texto, 500),
    },
  };
}

/**
 * La ficha con un código que no tenga otra, o `null` si ya se leyó. El banco repite páginas enteras, y
 * también pone el mismo código a dos inmuebles del mismo edificio.
 */
export function sinRepetir(campos: AvalFields, vistas: Map<string, AvalFields>): AvalFields | null {
  const misma = (otra: AvalFields) => otra.address === campos.address && otra.area_raw === campos.area_raw && otra.price === campos.price;
  const previa = vistas.get(campos.source_id);
  const propia = previa && !misma(previa) ? { ...campos, source_id: `${campos.source_id}-${parseFloat(campos.area_raw ?? '') || campos.price}` } : campos;
  if (vistas.has(propia.source_id)) return null;
  vistas.set(propia.source_id, propia);
  return propia;
}
