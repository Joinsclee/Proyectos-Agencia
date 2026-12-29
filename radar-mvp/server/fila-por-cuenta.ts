/**
 * Lo que se escribe en una cuenta va de uno en uno.
 *
 * Una cuenta se lee, se cambia y se devuelve. Con dos escrituras a la vez, la segunda
 * partía de lo que había antes de la primera: desaparecía un favorito recién guardado, o
 * la última ficha del cupo se entregaba dos veces.
 *
 * Vale dentro de un proceso, y la web corre en uno solo. El envío de avisos y los guiones
 * corren aparte; por eso, además, cada uno escribe solo las claves que cambia.
 */
const filas = new Map<string, Promise<unknown>>();

/** Hace `tarea` cuando termina lo que ya se estaba escribiendo en esa cuenta, saliera bien o mal. */
export function enFila<T>(userId: string, tarea: () => Promise<T>): Promise<T> {
  const turno = (filas.get(userId) ?? Promise.resolve()).then(tarea, tarea);
  filas.set(userId, turno);
  const soltar = () => { if (filas.get(userId) === turno) filas.delete(userId); };
  turno.then(soltar, soltar);
  return turno;
}

const PAUSAS_MS = [500, 2_000];

/** Lo mismo, y si falla lo intenta otras dos veces. Para lo que no se puede perder: anotar que un correo ya salió. */
export async function enFilaInsistiendo<T>(userId: string, tarea: () => Promise<T>): Promise<T> {
  for (const pausa of PAUSAS_MS) {
    try {
      return await enFila(userId, tarea);
    } catch {
      await new Promise((listo) => { setTimeout(listo, pausa); });
    }
  }
  return enFila(userId, tarea);
}
