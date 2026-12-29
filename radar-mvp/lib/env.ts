import 'dotenv/config';
import { z } from 'zod';

const EnvSchema = z.object({
  // Firecrawl — SOLO lo usan los scrapers de bancos. Es opcional a propósito: el
  // servidor web no scrapea nada, y exigirlo aquí hacía que el despliegue (donde
  // sólo se sirve el dashboard) ni siquiera arrancara. Quien lo necesita lo valida
  // al usarlo (requireFirecrawlKey).
  FIRECRAWL_API_KEY: z.string().min(5).optional(),
  FIRECRAWL_API_URL: z.string().url().optional(),    // vacío = cloud; set si self-host

  // Supabase
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  // Cuánto se espera a la base antes de darla por no disponible. Va por encima de
  // los 30 s a los que Postgres corta sus propias consultas (`statement_timeout`
  // de service_role): por debajo se taparía ese aviso, y con él los reintentos más
  // baratos que dependen de reconocerlo.
  RADAR_SUPABASE_LIMITE_MS: z.coerce.number().int().positive().default(40_000),

  // Cuántos proxies hay entre el visitante y el Radar: 1 es el de EasyPanel; con
  // Cloudflare delante son 2. De él sale por qué dirección se cuentan los intentos.
  RADAR_PROXIES_DELANTE: z.coerce.number().int().min(1).max(5).default(1),

  // Defaults
  DEFAULT_COUNTRY_CODE: z.string().length(2).default('CO'),
  SCRAPE_LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

  // Fase 2
  REMATES_USERNAME: z.string().optional(),
  REMATES_PASSWORD: z.string().optional(),
  RESEND_API_KEY: z.string().min(10).optional(),
  ALERTS_FROM_EMAIL: z.string().email().optional(),
  ALERTS_CRON_SECRET: z.string().min(16).optional(),
  APP_BASE_URL: z.string().url().default('http://localhost:8787'),

  // Cobro con Wompi. Hacen falta las tres, y las tres del mismo entorno: con las de
  // prueba no se mueve dinero y con las de producción se cobra de verdad.
  WOMPI_PUBLIC_KEY: z.string().regex(/^pub_(test|prod)_[A-Za-z0-9_-]+$/).optional(),
  WOMPI_INTEGRITY_SECRET: z.string().regex(/^(test|prod)_integrity_[A-Za-z0-9_-]+$/).optional(),
  WOMPI_EVENTS_SECRET: z.string().regex(/^(test|prod)_events_[A-Za-z0-9_-]+$/).optional(),

  // Activación de demostración del plan de pago.
  //
  // Con esto en '1', pulsar el botón del plan de pago concede el acceso completo
  // SIN COBRAR NADA. Existe para poder enseñar el producto entero antes de tener
  // la pasarela de pagos operativa, y es literalmente dinero regalado: ponerlo en
  // '0' es el único cambio necesario para cerrarlo, sin desplegar código nuevo.
  RADAR_DEMO_PLAN: z.enum(['0', '1']).default('0'),

  /**
   * Modo demo: el Radar lee de un volcado local y NO toca Supabase.
   *
   * Nació el 10/10/2026, con el proyecto de Supabase restringido por cuota
   * (402 en todo, datos y login) y una demo a un cliente encima. Sirve también
   * para enseñar el producto sin depender de que la base esté sana.
   *
   * Es solo para el contenedor WEB. Si se activa en el del cron, los scrapers
   * escribirían al vacío en silencio: `cron/scheduler.ts` lo rechaza al
   * arrancar en vez de fingir que corrió.
   */
  RADAR_DEMO_DATOS: z.enum(['0', '1']).default('0'),
  /**
   * Quién mira en el modo demo. Sin `RADAR_DEMO_DATOS=1` no hace nada.
   *
   * 'pro' es la demo de siempre: se entra sin cuenta y todo está abierto.
   * 'elegir' sirve para COMPROBAR el Radar desde cada sitio —sin cuenta, gratis,
   * sin fichas, Pro— con cuentas y datos inventados. Nunca lee la base.
   */
  RADAR_DEMO_QUIEN: z.enum(['pro', 'elegir']).default('pro'),

  // ── Comunidad ──
  //
  // El botón de la barra superior existe solo si esto existe. Un icono que lleva
  // a ninguna parte es peor que no tener icono, así que sin URL configurada el
  // botón no se pinta: mismo trato que el asistente y que el acceso con
  // Microsoft. Cambiar de plataforma —o abrir la comunidad más adelante— es
  // poner esta variable, sin desplegar código.
  RADAR_COMUNIDAD_URL: z.string().url().optional(),

  // ── Ayuda ──
  //
  // A quién escribirle si algo falla: `https://wa.me/57…` o `mailto:…`. Sale en el pie de
  // todas las páginas y en la confirmación de pago; sin ella no se enseña nada en su lugar.
  // Solo esas dos formas, porque acaba en el `href` de un enlace.
  RADAR_AYUDA_URL: z.string().url()
    .refine((url) => /^(https|mailto):/i.test(url), 'Tiene que empezar por https:// o por mailto:')
    .optional(),

  // ── Formación: «Aprende con Andrés Giraldo» ──
  //
  // Los tres destinos del menú de la barra. El botón entero no se pinta si no hay
  // ninguno: un menú que se abre y no ofrece nada es peor que no tener menú.
  // Van por variable y no escritos en el código porque son landings de campaña —
  // cambian de URL cada lanzamiento, y no debería hacer falta desplegar por eso.
  //
  // Las dos de mentoría están publicadas y comprobadas (200 el 2026-09-09):
  //   RADAR_FORMACION_1A1_URL = https://sistemacrece.com/1_a_1   (Sesión de Despegue)
  //   RADAR_FORMACION_3A1_URL = https://sistemacrece.com/3_a_1   (Mentoría de Transformación)
  // La del kit —el low ticket de $89.000— no tiene ruta propia en ese dominio;
  // hay que pedirla antes de encenderla.
  RADAR_FORMACION_KIT_URL: z.string().url().optional(),
  RADAR_FORMACION_1A1_URL: z.string().url().optional(),
  RADAR_FORMACION_3A1_URL: z.string().url().optional(),

  // El aviso semanal de remates lo manda `radar-cron`. En 1, la web lo ofrece: solo cuando ese servicio
  // ya está publicado con `server/aviso-remates.ts`, o prometería un correo que nadie manda.
  RADAR_AVISO_REMATES: z.enum(['0', '1']).default('0'),

  // ── Asistente (workflow «Asistente Radar CRECE» en n8n) ──
  //
  // Sin webhook configurado el asistente no existe: el botón no se pinta y la
  // ruta responde que no está disponible. Es opcional a propósito, para que el
  // Radar siga arrancando en local y en cualquier despliegue donde n8n no esté.
  RADAR_ASISTENTE_WEBHOOK: z.string().url().optional(),
  // Secreto compartido con el workflow. Va en los dos sentidos: el Radar lo manda
  // al llamar a n8n, y n8n lo devuelve al pedirnos una búsqueda de propiedades.
  // Sin él, `/api/asistente/buscar` quedaría abierta a cualquiera que adivinara
  // la ruta, y esa ruta consulta el inventario en nombre de un usuario concreto.
  // Mínimo 24 caracteres porque es lo único que separa esa ruta de internet.
  RADAR_ASISTENTE_SECRETO: z.string().min(24).optional(),

  // Auditoría de comparables: enseña, por ficha, contra qué inmuebles se calculó
  // el veredicto. Es una herramienta de VERIFICACIÓN mientras se comprueba el
  // motor, no una función del producto — apagada, la ruta no existe.
  //
  // Cuesta lo que cuesta: recalcular la cascada de un inmueble exige el pool de su
  // ciudad. El cliente lo señaló («si hay 100 personas al tiempo y todas
  // consultando comparables, va a tener impacto de procesamiento») y por eso está
  // detrás de un interruptor en vez de siempre disponible.
  RADAR_AUDITORIA_COMPARABLES: z.enum(['0', '1']).default('0'),
}).refine(({ WOMPI_PUBLIC_KEY, WOMPI_INTEGRITY_SECRET, WOMPI_EVENTS_SECRET }) => {
  const entornos = [WOMPI_PUBLIC_KEY, WOMPI_INTEGRITY_SECRET, WOMPI_EVENTS_SECRET]
    .flatMap((llave) => llave?.match(/test|prod/)?.[0] ?? []);
  return new Set(entornos).size <= 1;
}, { path: ['WOMPI_PUBLIC_KEY'], message: 'Las llaves de Wompi mezclan pruebas y producción: con eso se cobra y no se activa el plan' });

/**
 * Una variable que existe pero está vacía cuenta como ausente.
 *
 * `.optional()` de Zod solo acepta `undefined`, nunca `''`. Y en un panel de
 * despliegue lo normal es crear la variable y dejarla en blanco hasta tener el
 * valor: en EasyPanel, `RESEND_API_KEY=` (vacía) hacía que el servidor ENTERO
 * no arrancara —«Configuración .env incompleta»— cuando lo único que pasaba era
 * que el correo todavía no estaba configurado, que es un caso contemplado y que
 * el código ya sabe degradar (`emailDeliveryReady()` devuelve false).
 *
 * Se limpia antes de validar y no en cada campo para que no haya que acordarse
 * de ponerlo en el siguiente campo opcional que alguien añada.
 */
function sinVacias(fuente: NodeJS.ProcessEnv): Record<string, string> {
  const limpio: Record<string, string> = {};
  for (const [clave, valor] of Object.entries(fuente)) {
    if (typeof valor === 'string' && valor.trim() !== '') limpio[clave] = valor;
  }
  return limpio;
}

export const env = (() => {
  const parsed = EnvSchema.safeParse(sinVacias(process.env));
  if (!parsed.success) {
    console.error('Variables de entorno inválidas:', parsed.error.format());
    throw new Error('Configuración .env incompleta. Revisa .env.example.');
  }
  return parsed.data;
})();

/** ¿Está publicado sin saber su dirección? No impide arrancar: la web funciona, los enlaces que manda no. */
export function sinDireccionPublica(produccion = process.env.NODE_ENV === 'production', direccion = env.APP_BASE_URL): boolean {
  return produccion && ['localhost', '127.0.0.1'].includes(new URL(direccion).hostname);
}
