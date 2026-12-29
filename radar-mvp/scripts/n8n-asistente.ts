/**
 * Construye y despliega el workflow del Asistente del Radar en n8n.
 *
 * El workflow NO se edita a mano en la interfaz de n8n. Se genera desde aquí y se
 * sube, por dos razones:
 *
 *  · El `systemMessage` del agente describe la aplicación —dónde está cada cosa,
 *    cómo funciona la calculadora, qué significa cada categoría CRECE—. Ese texto
 *    envejece cada vez que cambiamos la interfaz, así que vive en el repositorio
 *    (`docs/n8n/asistente-radar.prompt.md`), donde se revisa en el mismo sitio que
 *    el código que describe, y no dentro de una caja de texto de n8n donde nadie
 *    lo vuelve a mirar.
 *  · Un workflow editado a mano no se puede reproducir. Si mañana hay que
 *    levantarlo en otra instancia, esto lo hace en un comando.
 *
 * Uso:
 *   npx tsx scripts/n8n-asistente.ts --crear       crea el workflow (falla si ya existe)
 *   npx tsx scripts/n8n-asistente.ts --actualizar  sube el prompt y la configuración
 *   npx tsx scripts/n8n-asistente.ts --json        lo imprime sin tocar n8n
 *
 * De cada instalación: RADAR_PUBLIC_URL (o APP_BASE_URL), N8N_CREDENCIAL_OPENAI_ID y, si
 * hay tutores, RADAR_TUTOR_LEGAL_WEBHOOK y RADAR_TUTOR_TRIBUTARIO_WEBHOOK.
 *
 * Credenciales: N8N_API_URL y N8N_API_KEY. Son las mismas que ya usa el MCP de
 * n8n; en local se leen del `.env`. La primera vez hace falta también
 * RADAR_ASISTENTE_SECRETO, el mismo valor que tiene la web: con él se crea la
 * credencial que cierra el webhook. El orden para publicarlo está en
 * `docs/PRODUCTION_RUNBOOK.md`.
 */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const NOMBRE = 'Asistente Radar CRECE';

/** Los dos tutores de n8n que el asistente usa como herramientas. Van los dos o ninguno. */
interface Tutores {
  legal: string;
  tributario: string;
}

/** Lo que cambia de una instalación a otra. */
interface Instalacion {
  urlRadar: string;
  credencialOpenAi: Credencial;
  tutores: Tutores | null;
}

/**
 * Los tutores se llaman por su webhook en vez de copiar sus instrucciones aquí: copiadas,
 * se desincronizarían en cuanto se mejorase una de las dos.
 */
function tutoresDelEntorno(): Tutores | null {
  const legal = process.env.RADAR_TUTOR_LEGAL_WEBHOOK?.trim();
  const tributario = process.env.RADAR_TUTOR_TRIBUTARIO_WEBHOOK?.trim();
  if (!legal && !tributario) return null;
  if (!legal || !tributario) {
    throw new Error('Faltan RADAR_TUTOR_LEGAL_WEBHOOK o RADAR_TUTOR_TRIBUTARIO_WEBHOOK: van los dos o ninguno.');
  }
  return { legal, tributario };
}

/** La dirección a la que n8n llama para buscar. Desde fuera, `localhost` no es el Radar. */
function direccionPublica(url: string): string {
  if (!url || ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(new URL(url).hostname)) {
    throw new Error('Falta RADAR_PUBLIC_URL (o APP_BASE_URL) con la dirección pública del Radar; localhost no vale.');
  }
  return url.replace(/\/$/, '');
}

function instalacion(urlRadar: string): Instalacion {
  const id = process.env.N8N_CREDENCIAL_OPENAI_ID?.trim();
  if (!id) throw new Error('Falta N8N_CREDENCIAL_OPENAI_ID, el identificador de la credencial de OpenAI en n8n.');
  return {
    urlRadar: direccionPublica(urlRadar),
    credencialOpenAi: { id, name: 'OpenAI' },
    tutores: tutoresDelEntorno(),
  };
}

/** Ruta del webhook. Fija: el Radar la lleva en su configuración. */
const WEBHOOK_PATH = 'radar-asistente';

/** Cabecera con la que se identifican el uno ante el otro: el Radar al llamar aquí y este flujo al buscar. */
const CABECERA_SECRETO = 'x-radar-asistente';

interface Credencial {
  id: string;
  name: string;
}

interface Nodo {
  id: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  webhookId?: string;
  parameters: Record<string, unknown>;
  credentials?: Record<string, Credencial>;
  onError?: string;
}

function nodos(prompt: string, { urlRadar, credencialOpenAi, tutores }: Instalacion, credencialWebhook?: Credencial): Nodo[] {
  return [
    // Solo entra el Radar. Cada respuesta gasta OpenAI y el tope de consultas vive en
    // el Radar, no aquí: abierto, cualquiera que conociera la dirección preguntaba sin
    // límite. Sin credencial n8n contesta 500, así que un descuido no lo deja abierto.
    {
      id: 'webhook',
      name: 'Webhook',
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [-460, 0],
      // Fijo: si falta, hay versiones de n8n que publican el webhook en otra dirección.
      webhookId: WEBHOOK_PATH,
      parameters: {
        httpMethod: 'POST',
        path: WEBHOOK_PATH,
        authentication: 'headerAuth',
        responseMode: 'responseNode',
        options: {},
      },
      ...(credencialWebhook && { credentials: { httpHeaderAuth: credencialWebhook } }),
    },
    // El Radar manda el adjunto en base64 dentro del JSON. n8n necesita bytes de
    // verdad para poder extraer el texto de un PDF o enseñarle una imagen al
    // modelo, y este nodo es el que hace esa conversión. Si no viene adjunto, la
    // rama simplemente no se recorre.
    {
      id: 'hay-adjunto',
      name: '¿Trae adjunto?',
      type: 'n8n-nodes-base.if',
      typeVersion: 2,
      position: [-240, 0],
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
          conditions: [{
            id: 'c1',
            leftValue: '={{ $json.body.adjunto_base64 }}',
            rightValue: '',
            operator: { type: 'string', operation: 'notEmpty', singleValue: true },
          }],
          combinator: 'and',
        },
        options: {},
      },
    },
    {
      id: 'a-archivo',
      name: 'Base64 a archivo',
      type: 'n8n-nodes-base.convertToFile',
      typeVersion: 1.1,
      position: [-20, -120],
      parameters: {
        operation: 'toBinary',
        sourceProperty: 'body.adjunto_base64',
        options: { fileName: '={{ $json.body.adjunto_nombre }}', mimeType: '={{ $json.body.adjunto_mime }}' },
      },
    },
    // Cada tipo de adjunto va por su camino, y esto es lo que arregla el fallo de
    // las imágenes: antes TODO adjunto pasaba por el extractor de PDF, así que una
    // foto entraba en un nodo que no sabe leerla y llegaba al agente sin nada que
    // mirar. El síntoma era el peor posible —«por favor, adjunta la imagen»— con
    // el usuario viendo que sí la había adjuntado.
    //
    // El tipo se lee del Webhook y no del item actual: `Base64 a archivo` mueve el
    // contenido al espacio binario y deja el JSON sin los campos originales.
    {
      id: 'tipo-adjunto',
      name: '¿Qué tipo de adjunto?',
      type: 'n8n-nodes-base.switch',
      typeVersion: 3.2,
      position: [200, -120],
      parameters: {
        rules: {
          values: [
            {
              conditions: {
                options: { caseSensitive: false, leftValue: '', typeValidation: 'loose', version: 2 },
                conditions: [{
                  id: 'r-img',
                  leftValue: '={{ $(\'Webhook\').first().json.body.adjunto_mime }}',
                  rightValue: 'image/',
                  operator: { type: 'string', operation: 'startsWith' },
                }],
                combinator: 'and',
              },
              renameOutput: true,
              outputKey: 'imagen',
            },
            {
              conditions: {
                options: { caseSensitive: false, leftValue: '', typeValidation: 'loose', version: 2 },
                conditions: [{
                  id: 'r-pdf',
                  leftValue: '={{ $(\'Webhook\').first().json.body.adjunto_mime }}',
                  rightValue: 'pdf',
                  operator: { type: 'string', operation: 'contains' },
                }],
                combinator: 'and',
              },
              renameOutput: true,
              outputKey: 'pdf',
            },
          ],
        },
        // Todo lo demás —texto plano, Word— cae aquí en vez de perderse.
        options: { fallbackOutput: 'extra', renameFallbackOutput: 'otro' },
      },
    },
    // La imagen NO pasa por ningún extractor: llega al agente con sus bytes
    // intactos y el modelo la mira con `passthroughBinaryImages`. Extraerle texto
    // la convertiría en una cadena vacía justo antes de que pudiera verla.
    {
      id: 'extraer-pdf',
      name: 'Extraer texto del PDF',
      type: 'n8n-nodes-base.extractFromFile',
      typeVersion: 1,
      position: [430, -230],
      parameters: { operation: 'pdf', binaryPropertyName: 'data', options: {} },
      // Un PDF escaneado sin capa de texto devuelve vacío y hace fallar el nodo.
      // Eso no puede tumbar la conversación: se sigue sin el texto y el modelo
      // dirá que no pudo leerlo, que es información útil para el usuario.
      onError: 'continueRegularOutput',
    },
    {
      id: 'extraer-texto',
      name: 'Extraer texto plano',
      type: 'n8n-nodes-base.extractFromFile',
      typeVersion: 1,
      position: [430, -120],
      // `destinationKey: 'text'` para que los dos extractores dejen el contenido en
      // el MISMO sitio. El de PDF ya usa `text`; el de texto plano lo pondría en
      // `data`, y entonces el prompt tendría que preguntar por dos nombres
      // distintos según por dónde vino — o, más probable, olvidarse de uno.
      parameters: { operation: 'text', binaryPropertyName: 'data', destinationKey: 'text', options: {} },
      onError: 'continueRegularOutput',
    },
    {
      id: 'agente',
      name: 'AI Agent',
      type: '@n8n/n8n-nodes-langchain.agent',
      typeVersion: 2,
      position: [460, 0],
      onError: 'continueErrorOutput',
      parameters: {
        promptType: 'define',
        // La pregunta SIEMPRE, y el texto del documento cuando lo haya.
        //
        // Faltaba lo segundo y por eso un PDF adjunto no servía de nada: el
        // extractor sacaba el texto correctamente pero nadie se lo pasaba al
        // modelo, que respondía «por favor, adjunta el documento» a alguien que
        // acababa de adjuntarlo. Las imágenes no aparecen aquí porque no son
        // texto: el modelo las ve por `passthroughBinaryImages`.
        text: '=Pregunta: {{ $(\'Webhook\').first().json.body.pregunta }}\n'
          + '{{ $json.text ? "\\n--- Contenido del documento adjunto ("'
          + ' + $(\'Webhook\').first().json.body.adjunto_nombre + ") ---\\n" + $json.text : "" }}',
        options: {
          systemMessage: prompt,
          // El modelo puede VER las imágenes que suba el usuario: la foto de un
          // aviso o el pantallazo de un edicto son la mitad de los casos reales.
          passthroughBinaryImages: true,
          // El tope por defecto es de un dígito. Este agente encadena búsqueda +
          // consulta a un tutor en un mismo turno, así que se queda corto y el
          // síntoma es una respuesta vacía sin error visible.
          maxIterations: 15,
        },
      },
    },
    {
      id: 'modelo',
      name: 'OpenAI Chat Model',
      type: '@n8n/n8n-nodes-langchain.lmChatOpenAi',
      typeVersion: 1.2,
      position: [300, 220],
      parameters: { model: { __rl: true, value: 'gpt-4o', mode: 'list' }, options: { temperature: 0.2 } },
      credentials: { openAiApi: credencialOpenAi },
    },
    // La memoria se indexa por el USUARIO del Radar, no por la pestaña del
    // navegador. Los tutores usan un id de `sessionStorage`, que se pierde al
    // cerrar la pestaña; aquí el Radar manda el id de la cuenta, así que quien
    // vuelve mañana encuentra la conversación donde la dejó. Es lo que pidió el
    // cliente: que no haya que repetirle el contexto cada vez.
    {
      id: 'memoria',
      name: 'Memoria por usuario',
      type: '@n8n/n8n-nodes-langchain.memoryBufferWindow',
      typeVersion: 1.3,
      position: [440, 220],
      parameters: {
        sessionIdType: 'customKey',
        sessionKey: '={{ $(\'Webhook\').first().json.body.sessionId }}',
        contextWindowLength: 20,
      },
    },
    {
      id: 'tool-buscar',
      name: 'buscar_propiedades',
      type: '@n8n/n8n-nodes-langchain.toolHttpRequest',
      typeVersion: 1.1,
      position: [580, 220],
      parameters: {
        toolDescription:
          'Busca inmuebles reales en el inventario del Radar. Úsala siempre que la persona '
          + 'describa lo que busca (ciudad, tipo, presupuesto, fuente). Devuelve fichas con su '
          + 'enlace para abrirlas. Si no devuelve nada, dilo y sugiere ampliar zona o presupuesto; '
          + 'nunca inventes inmuebles ni precios.',
        url: `${urlRadar}/api/asistente/buscar`,
        sendQuery: true,
        parametersQuery: {
          values: [
            { name: 'ciudad', valueProvider: 'modelOptional', description: 'Ciudad en minúsculas y sin tildes, por ejemplo "envigado"' },
            { name: 'tipo', valueProvider: 'modelOptional', description: 'apartment, house, lot o commercial' },
            { name: 'fuente', valueProvider: 'modelOptional', description: 'portal, banco o remate. Omitir para buscar en las tres' },
            { name: 'precioMax', valueProvider: 'modelOptional', description: 'Precio máximo en pesos colombianos, sin puntos' },
            { name: 'precioMin', valueProvider: 'modelOptional', description: 'Precio mínimo en pesos colombianos, sin puntos' },
            { name: 'tier', valueProvider: 'modelOptional', description: 'Categoría CRECE: oportunidad_fuerte, oportunidad, interesante, abajo_mercado' },
          ],
        },
        sendHeaders: true,
        parametersHeaders: {
          values: [
            // El secreto identifica al workflow y el id de usuario decide QUÉ puede
            // ver esta búsqueda. Los pone n8n, nunca el modelo: si fueran
            // `modelOptional`, bastaría con pedirle al agente que buscara «como el
            // usuario tal» para leer el inventario con el plan de otro.
            // `valueProvider: 'fieldValue'` NO es opcional. Sin él, n8n da por hecho
            // que la cabecera la rellena el MODELO y descarta el valor declarado: el
            // nodo se guarda solo con el nombre, la cabecera viaja vacía y el Radar
            // responde 401. El síntoma que veía el usuario era «hubo un problema al
            // buscar propiedades», sin más pista.
            {
              name: CABECERA_SECRETO,
              valueProvider: 'fieldValue',
              value: '={{ $(\'Webhook\').first().json.body.secreto }}',
            },
            {
              name: 'x-radar-usuario',
              valueProvider: 'fieldValue',
              value: '={{ $(\'Webhook\').first().json.body.sessionId }}',
            },
          ],
        },
      },
    },
    ...(tutores ? herramientasDeTutores(tutores) : []),
    {
      id: 'responder',
      name: 'Respond to Webhook',
      type: 'n8n-nodes-base.respondToWebhook',
      typeVersion: 1.1,
      position: [900, 0],
      parameters: {
        respondWith: 'json',
        responseBody: '={{ { output: $(\'AI Agent\').item.json.output } }}',
        options: {},
      },
    },
    // Sin esto, un fallo del modelo deja la petición colgada hasta que el Radar
    // se cansa de esperar, y el usuario ve el chat congelado sin saber por qué.
    {
      id: 'responder-error',
      name: 'Respuesta Error',
      type: 'n8n-nodes-base.respondToWebhook',
      typeVersion: 1.1,
      position: [900, 180],
      parameters: {
        respondWith: 'json',
        responseBody:
          '={{ { output: \'Tuve un problema técnico procesando tu consulta. Vuelve a intentarlo en un momento.\' } }}',
        // Con un 200 el Radar la cobraría como una consulta contestada.
        options: { responseCode: 500 },
      },
    },
  ];
}

function herramientasDeTutores(tutores: Tutores): Nodo[] {
  return [
    {
      id: 'tool-legal',
      name: 'consultar_tutor_legal',
      type: '@n8n/n8n-nodes-langchain.toolHttpRequest',
      typeVersion: 1.1,
      position: [720, 220],
      parameters: {
        toolDescription:
          'Consulta al Tutor Legal CRECE, especialista en derecho inmobiliario colombiano: '
          + 'contratos, promesas de compraventa, certificados de tradición y libertad (CTL), '
          + 'propiedad horizontal, arrendamientos, estudio de títulos y procesos de remate. '
          + 'Pásale la pregunta completa y, si hay documento, su texto. Su respuesta ES la '
          + 'respuesta buena: entrégala completa, no la resumas.',
        method: 'POST',
        url: tutores.legal,
        sendBody: true,
        specifyBody: 'json',
        jsonBody:
          '={{ JSON.stringify({ pregunta: $fromAI(\'pregunta\', \'La consulta legal completa, con todo el contexto\', \'string\'), '
          + 'documentos_adicionales: $fromAI(\'documento\', \'Texto del documento adjunto, vacío si no hay\', \'string\'), '
          + 'sessionId: \'radar-\' + $(\'Webhook\').first().json.body.sessionId }) }}',
        options: {},
      },
    },
    {
      id: 'tool-tributario',
      name: 'consultar_tutor_tributario',
      type: '@n8n/n8n-nodes-langchain.toolHttpRequest',
      typeVersion: 1.1,
      position: [860, 220],
      parameters: {
        toolDescription:
          'Consulta al Tutor Tributario y Financiero CRECE: impuestos (predial, renta, ganancia '
          + 'ocasional, valorización), declaración de renta del inversionista, crédito hipotecario, '
          + 'abonos a capital, apalancamiento y finanzas personales. Su respuesta ES la respuesta '
          + 'buena: entrégala completa, no la resumas.',
        method: 'POST',
        url: tutores.tributario,
        sendBody: true,
        specifyBody: 'json',
        jsonBody:
          '={{ JSON.stringify({ pregunta: $fromAI(\'pregunta\', \'La consulta tributaria o financiera completa\', \'string\'), '
          + 'documentos_adicionales: $fromAI(\'documento\', \'Texto del documento adjunto, vacío si no hay\', \'string\'), '
          + 'sessionId: \'radar-\' + $(\'Webhook\').first().json.body.sessionId }) }}',
        options: {},
      },
    },
  ];
}

/**
 * Las conexiones. Las de los sub-nodos (modelo, memoria, herramientas) salen DEL
 * sub-nodo HACIA el agente, que es al revés de lo que uno esperaría, y todas las
 * herramientas entran por el mismo índice 0: se apilan, no se reparten.
 */
function conexiones(conTutores: boolean): Record<string, unknown> {
  const alAgente = (tipo: string) => ({ [tipo]: [[{ node: 'AI Agent', type: tipo, index: 0 }]] });
  return {
    Webhook: { main: [[{ node: '¿Trae adjunto?', type: 'main', index: 0 }]] },
    '¿Trae adjunto?': {
      main: [
        [{ node: 'Base64 a archivo', type: 'main', index: 0 }],   // sí
        [{ node: 'AI Agent', type: 'main', index: 0 }],           // no
      ],
    },
    'Base64 a archivo': { main: [[{ node: '¿Qué tipo de adjunto?', type: 'main', index: 0 }]] },
    // Tres salidas, en el mismo orden en que se declararon las reglas: imagen,
    // pdf y todo lo demás. La imagen va DIRECTA al agente —ese es el arreglo—;
    // las otras dos pasan por su extractor correspondiente.
    '¿Qué tipo de adjunto?': {
      main: [
        [{ node: 'AI Agent', type: 'main', index: 0 }],
        [{ node: 'Extraer texto del PDF', type: 'main', index: 0 }],
        [{ node: 'Extraer texto plano', type: 'main', index: 0 }],
      ],
    },
    'Extraer texto del PDF': { main: [[{ node: 'AI Agent', type: 'main', index: 0 }]] },
    'Extraer texto plano': { main: [[{ node: 'AI Agent', type: 'main', index: 0 }]] },
    'OpenAI Chat Model': alAgente('ai_languageModel'),
    'Memoria por usuario': alAgente('ai_memory'),
    buscar_propiedades: alAgente('ai_tool'),
    ...(conTutores && {
      consultar_tutor_legal: alAgente('ai_tool'),
      consultar_tutor_tributario: alAgente('ai_tool'),
    }),
    'AI Agent': {
      main: [
        [{ node: 'Respond to Webhook', type: 'main', index: 0 }],
        [{ node: 'Respuesta Error', type: 'main', index: 0 }],
      ],
    },
  };
}

/** Deja del prompt lo que va con esta instalación: los bloques de `con-tutores` o los de `sin-tutores`. */
function ajustarPrompt(prompt: string, conTutores: boolean): string {
  const [queda, sobra] = conTutores ? ['con-tutores', 'sin-tutores'] : ['sin-tutores', 'con-tutores'];
  return prompt
    .replace(new RegExp(`<!-- ${sobra} -->\\n[\\s\\S]*?<!-- /${sobra} -->\\n`, 'g'), '')
    .replace(new RegExp(`<!-- /?${queda} -->\\n`, 'g'), '');
}

export async function construirWorkflow(urlRadar: string, credencialWebhook?: Credencial) {
  const destino = instalacion(urlRadar);
  const prompt = await readFile(new URL('../docs/n8n/asistente-radar.prompt.md', import.meta.url), 'utf8');
  return {
    name: NOMBRE,
    nodes: nodos(ajustarPrompt(prompt, destino.tutores !== null), destino, credencialWebhook),
    connections: conexiones(destino.tutores !== null),
    // Las consultas traen lo que escribe cada persona y sus documentos: n8n no guarda las que salen bien.
    settings: { executionOrder: 'v1' as const, saveDataSuccessExecution: 'none' as const },
  };
}

// ─────────────────────────── despliegue ───────────────────────────

function credenciales() {
  const url = process.env.N8N_API_URL;
  const key = process.env.N8N_API_KEY;
  if (!url || !key) throw new Error('Faltan N8N_API_URL y N8N_API_KEY');
  return { url: url.replace(/\/$/, ''), key };
}

async function api(ruta: string, init: RequestInit = {}) {
  const { url, key } = credenciales();
  const res = await fetch(`${url}/api/v1${ruta}`, {
    ...init,
    headers: { 'X-N8N-API-KEY': key, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const cuerpo = await res.text();
  if (!res.ok) throw new Error(`n8n ${res.status} en ${ruta}: ${cuerpo.slice(0, 400)}`);
  return cuerpo ? JSON.parse(cuerpo) : null;
}

async function buscarExistente(): Promise<string | null> {
  const lista = await api('/workflows?limit=250');
  return lista.data?.find((w: { name: string; id: string }) => w.name === NOMBRE)?.id ?? null;
}

/**
 * La credencial con la que el webhook reconoce al Radar: la que ya tenga el flujo
 * publicado o, si no tiene, una nueva con el secreto del entorno. Sin ninguna de las
 * dos falla antes de subir nada.
 */
async function credencialDelWebhook(existente: string | null): Promise<Credencial> {
  const publicado: { nodes?: Nodo[] } | null = existente ? await api(`/workflows/${existente}`) : null;
  const actual = publicado?.nodes?.find((n) => n.name === 'Webhook')?.credentials?.httpHeaderAuth;
  if (actual) return { id: actual.id, name: actual.name };

  // Recortado porque HTTP quita los espacios de los extremos: con ellos nunca coincidiría.
  const secreto = process.env.RADAR_ASISTENTE_SECRETO?.trim();
  if (!secreto) {
    throw new Error('Falta RADAR_ASISTENTE_SECRETO, el mismo valor que tiene la web: sin él el webhook quedaría abierto.');
  }
  const creada = await api('/credentials', {
    method: 'POST',
    body: JSON.stringify({
      name: `${NOMBRE} · webhook`,
      type: 'httpHeaderAuth',
      data: { name: CABECERA_SECRETO, value: secreto },
    }),
  });
  console.log(`Creada la credencial «${creada.name}» · id ${creada.id}`);
  return { id: creada.id, name: creada.name };
}

async function main() {
  const args = process.argv.slice(2);
  // La misma variable con la que el servidor construye los enlaces de los correos.
  const urlRadar = process.env.RADAR_PUBLIC_URL?.trim() || process.env.APP_BASE_URL?.trim() || '';

  if (args.includes('--json')) {
    console.log(JSON.stringify(await construirWorkflow(urlRadar), null, 2));
    return;
  }

  // Antes de tocar n8n: que no quede creada una credencial de un flujo que no se va a subir.
  instalacion(urlRadar);
  const existente = await buscarExistente();
  if (args.includes('--crear')) {
    if (existente) throw new Error(`Ya existe «${NOMBRE}» (id ${existente}). Usa --actualizar.`);
    const workflow = await construirWorkflow(urlRadar, await credencialDelWebhook(null));
    const creado = await api('/workflows', { method: 'POST', body: JSON.stringify(workflow) });
    console.log(`Creado «${NOMBRE}» · id ${creado.id}`);
    console.log(`Webhook: ${credenciales().url}/webhook/${WEBHOOK_PATH}`);
    console.log('Queda INACTIVO: revísalo en n8n y actívalo desde la interfaz.');
    return;
  }
  if (args.includes('--actualizar') || args.includes('--actualizar-prompt')) {
    if (!existente) throw new Error(`No existe «${NOMBRE}». Usa --crear.`);
    const workflow = await construirWorkflow(urlRadar, await credencialDelWebhook(existente));
    await api(`/workflows/${existente}`, { method: 'PUT', body: JSON.stringify(workflow) });
    console.log(`Actualizado «${NOMBRE}» · id ${existente}`);
    return;
  }
  console.log('Uso: --crear | --actualizar | --json');
}

// `pathToFileURL` y no una plantilla `file://${argv[1]}`: la ruta de este
// proyecto lleva un espacio («Paginas Web»), que en la URL viaja como %20 y en
// argv no. Comparadas a pelo nunca coinciden y el script no ejecuta nada, sin
// dar ningún error — que es exactamente lo que pasó la primera vez.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(String(e instanceof Error ? e.message : e)); process.exitCode = 1; });
}
