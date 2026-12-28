/**
 * Los nombres que lee una persona, para el servidor: correos, reportes y títulos.
 *
 * La tabla vive en `public/nombres.js` porque el navegador carga guiones clásicos,
 * sin empaquetador, y no puede importar un módulo. Aquí solo se le ponen tipos.
 */
import './public/nombres.js';

type Crudo = string | null | undefined;
type Mercado = { scope?: string; city?: Crudo; scope_label?: Crudo };

interface Nombres {
  ciudad(valor: Crudo): string;
  lugar(valor: Crudo): string;
  clave(valor: Crudo): string;
  tipo(valor: Crudo): string;
  tipos(valor: Crudo | string[]): string;
  fuente(valor: Crudo): string;
  inmueble(tipo: Crudo, ciudad: Crudo): string;
  ambito(mercado: Mercado | null | undefined): string;
  opciones(valores: Crudo[], propias?: Crudo[]): Array<{ valor: string; nombre: string }>;
  diferencia(porcentaje: number): string;
}

const nombres = (globalThis as unknown as { RadarNombres: Nombres }).RadarNombres;

/** «bogota d.c.» → «Bogotá». Vacío si no hay ciudad. */
export const nombreDeCiudad = nombres.ciudad;
/** Un barrio o un departamento. Lo que ya trae mayúsculas no se toca. */
export const nombreDeLugar = nombres.lugar;
/** Para agrupar y comparar, nunca para enseñar. */
export const claveDeCiudad = nombres.clave;
export const nombreDeTipo = nombres.tipo;
export const nombreDeTipos = nombres.tipos;
export const nombreDeFuente = nombres.fuente;
/** «Casa en Medellín», o solo «Casa» si no hay ciudad. */
export const nombreDeInmueble = nombres.inmueble;
/** «Bogotá (toda la ciudad)», «barrio Chapinero»: contra qué se comparó un inmueble. */
export const nombreDelAmbito = nombres.ambito;
/** Las ciudades de una lista desplegable, por nombre y sin repetir. */
export const opcionesDeCiudad = nombres.opciones;
/** Cuánto se aparta un precio del medio de su zona: negativo es más barato. */
export const diferenciaConElMedio = nombres.diferencia;
