/**
 * Las ciudades que guarda una cuenta: la de sus alertas y la de sus preferencias.
 *
 * La consulta que arma el correo compara letra por letra con la ciudad de los
 * inmuebles, que está sin tildes. Una alerta para «medellín» quedaba activa, se
 * revisaba cada semana y no encontraba nada.
 */
import { normalizeCity } from '../lib/types.js';

/** Lo que no se ve: espacios de ancho cero y marcas de dirección del texto. */
const INVISIBLES = /\p{Cf}/gu;
/** El departamento entre paréntesis que traen algunos avisos: «pitalito (huila)». */
const ACLARACION = /\([^()]*\)/g;

/**
 * La ciudad tal como está escrita en los inmuebles.
 *
 * No junta las distintas formas de una ciudad ni corrige faltas: «currumani» existe
 * así en la base y, escrita bien, la alerta no la encontraría.
 */
export function ciudadParaGuardar(ciudad: string): string {
  return normalizeCity(ciudad.replace(INVISIBLES, '').replace(ACLARACION, ' '));
}

export interface CambioDeCiudad {
  campo: 'alerta' | 'preferencias';
  /** El identificador de la alerta. Las preferencias son una sola y no llevan. */
  id?: string;
  antes: string;
  despues: string;
}

type Bolsa = Record<string, unknown>;

const esObjeto = (valor: unknown): valor is Bolsa =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor);

/** Cambia la ciudad de cada alerta y de las preferencias con la regla que se le pase. */
export function cambiarCiudades(
  metadatos: Bolsa,
  nueva: (ciudad: string, campo: CambioDeCiudad['campo'], id?: string) => string,
): { metadatos: Bolsa; cambios: CambioDeCiudad[] } {
  const cambios: CambioDeCiudad[] = [];
  const cambiar = (guardado: unknown, campo: CambioDeCiudad['campo']): unknown => {
    if (!esObjeto(guardado) || typeof guardado.city !== 'string') return guardado;
    const id = campo === 'alerta' && typeof guardado.id === 'string' ? guardado.id : undefined;
    const antes = guardado.city;
    const despues = nueva(antes, campo, id);
    if (!despues || despues === antes) return guardado;
    cambios.push({ campo, ...(id ? { id } : {}), antes, despues });
    // Solo la ciudad: con otro `updatedAt` la alerta vencería en el acto.
    return { ...guardado, city: despues };
  };

  const alertas = Array.isArray(metadatos.radar_alerts)
    ? { radar_alerts: metadatos.radar_alerts.map((alerta) => cambiar(alerta, 'alerta')) }
    : {};
  const preferencias = esObjeto(metadatos.radar_preferences)
    ? { radar_preferences: cambiar(metadatos.radar_preferences, 'preferencias') }
    : {};
  return { metadatos: { ...metadatos, ...alertas, ...preferencias }, cambios };
}

/** Deja las ciudades de una cuenta como las guarda hoy el Radar. */
export function corregirCiudades(metadatos: Bolsa): { metadatos: Bolsa; cambios: CambioDeCiudad[] } {
  return cambiarCiudades(metadatos, ciudadParaGuardar);
}
