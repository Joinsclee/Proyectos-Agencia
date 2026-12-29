# Instalar el Radar desde cero

Para un técnico que monta el Radar en su propio servidor, con sus propias cuentas. Se sigue de
arriba abajo. Cada paso dice qué hacer y cómo se sabe que salió bien.

Queda así:

```
Internet ──https──▶ proxy ──▶ contenedor «radar» (web, puerto 8787)
                                        │
                              Supabase  ┤  (base, cuentas, imágenes)
                                        │
                              contenedor «radar-cron» (cargas, motor y alertas; sin puertos)
```

En los ejemplos, `<dominio>` es el de la web (por ejemplo `radar.ejemplo.co`) y `<proyecto>` es
el identificador del proyecto de Supabase.

## 1. Cuentas que hay que contratar

| Servicio | Para qué | Qué plan |
|---|---|---|
| [Supabase](https://supabase.com/pricing) | Base de datos, cuentas de usuario e imágenes | **Pro**. La base ocupa unos 1,1 GB y el plan gratuito se queda en 500 MB, además de pausar el proyecto tras una semana sin uso. Pro incluye 8 GB y copias diarias |
| [Firecrawl](https://www.firecrawl.dev) | Cargas de Davivienda y Bancolombia | De pago. El consumo real no está medido: míralo tras la primera carga |
| [OpenAI](https://platform.openai.com) | Análisis de fichas y asistente | Por consumo. Necesita saldo |
| [Resend](https://resend.com) | Alertas y recuperación de contraseña | Con un dominio propio verificado |
| [rematandobienes.com](https://rematandobienes.com) | Remates judiciales | Cuenta **de pago**: sin ella los avisos no traen el demandante y la carga se rechaza |
| Google Cloud | Entrar con Google | Sin coste |
| Microsoft Azure (Entra ID) | Entrar con Microsoft | Sin coste. Opcional |
| n8n (propio o en la nube) | Asistente | Con la API pública activada |
| Wompi | Cobrar el plan de pago | Se explica en el paso 14 |

Además: un servidor con Docker y un dominio con su registro DNS apuntando a él. El tamaño mínimo
del servidor no está medido; el planificador abre un navegador y procesa PDF de 18 MB.

## 2. El equipo de quien administra

Los pasos de base, almacén, administrador y asistente se corren desde un equipo con pantalla (no
desde el servidor). Necesita Node 22, `git`, `curl` y el cliente de PostgreSQL (`psql`, `pg_dump`,
`pg_restore`) de una versión igual o superior a la de tu proyecto de Supabase.

```bash
cd radar-mvp
npm ci
cp .env.example .env
```

**Sale bien si:** `node -v` empieza por `v22`, `psql --version` responde y `npm ci` termina sin
errores.

## 3. Crear el proyecto de Supabase y la base

1. Crea el proyecto en Supabase y pásalo al plan Pro. Guarda la contraseña de la base.
2. En `.env`, rellena `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (Project Settings → API).
3. Botón **Connect** → **Session pooler** (puerto **5432**, no el 6543). Si la contraseña lleva
   `@`, se escribe `%40`.

```bash
export RADAR_DATABASE_URL='postgresql://postgres.<proyecto>:<clave>@<servidor>.pooler.supabase.com:5432/postgres'
bash scripts/instalar/instalar.sh
```

Aplica todas las migraciones, para en el primer error y deja las ciudades vigiladas, el calendario
y los porcentajes de gastos. Si la base ya tiene fichas, se niega.

**Sale bien si** termina con:

```
  Ciudades en venta: 138 (6 de nivel 1)
  Ciudades en arriendo: 138
  Trabajos: alertas apagado, bancos encendido, fincaraiz encendido, motor encendido, remates encendido
  Tablas o vistas abiertas a la clave pública: 0
```

No uses `scripts/restaurar-base/`: es para recuperar una copia antigua y necesita datos que no se
entregan. `scripts/instalar/tutores-n8n.sql` solo hace falta si vas a montar tus propios tutores de
n8n sobre este proyecto (usan `pgvector`); la web no usa esas tablas.

## 4. El almacén de imágenes

```bash
npx tsx scripts/setup-storage.ts
```

**Sale bien si** termina con `Storage listo`. Si el almacén no quedó creado o quedó privado,
termina con error.

## 5. Direcciones de Supabase y entrada con Google y Microsoft

En Supabase → Authentication → **URL Configuration**:

- **Site URL:** `https://<dominio>`
- **Redirect URLs:** `https://<dominio>/auth/callback`

Hay **dos redirecciones distintas** y las dos hacen falta:

| Dónde se escribe | Qué dirección |
|---|---|
| En Google Cloud y en Azure | `https://<proyecto>.supabase.co/auth/v1/callback` |
| En Supabase (arriba) | `https://<dominio>/auth/callback` |

**Google.** En Google Cloud Console configura la pantalla de consentimiento, publícala, y crea un
*ID de cliente de OAuth* de tipo aplicación web con la primera dirección. Copia el ID y el secreto
en Supabase → Authentication → Sign In / Providers → Google. El botón de Google sale siempre en la
web: sin este paso, da error al pulsarlo.

**Microsoft (opcional).** En Azure → App registrations crea la aplicación con la primera dirección
y un secreto. En Supabase → Providers → Azure pega el ID, el secreto y el *Tenant URL*. Después
pon `RADAR_OAUTH_MICROSOFT=1` en la web: sin eso el botón no se pinta.

**Sale bien si** (se comprueba en el paso 8) al pulsar el botón se llega a la pantalla del
proveedor y se vuelve a la web con la sesión iniciada.

## 6. Correo

En Resend, añade tu dominio, crea los registros DNS que pide y espera a que aparezca como
**Verified**. Crea una clave de API. Van en `RESEND_API_KEY` y `ALERTS_FROM_EMAIL` (una dirección
de ese dominio), en la web **y** en el planificador.

**Sale bien si** el dominio está verificado. El envío real se prueba en el paso 13.

## 7. Variables de los dos contenedores

[`.env.example`](../.env.example) dice de cada una qué deja de funcionar si falta. En el servidor
crea dos archivos:

- `.env.web`: los bloques «Web y planificador» y «Solo la web».
- `.env.cron`: los bloques «Web y planificador» y «Solo el planificador».

Lo mínimo:

| Variable | `.env.web` | `.env.cron` |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | sí | sí |
| `APP_BASE_URL=https://<dominio>` | sí | sí |
| `RESEND_API_KEY`, `ALERTS_FROM_EMAIL` | sí | sí |
| `OPENAI_API_KEY`, `ALERTS_CRON_SECRET` (`openssl rand -hex 32`) | sí | no |
| `RADAR_PUBLIC_URL=https://<dominio>`, `RADAR_DEMO_PLAN=0` | sí | no |
| `FIRECRAWL_API_KEY`, `REMATES_HEADLESS=1` | no | sí |

## 8. La web y el proxy

En el servidor, desde `radar-mvp`:

```bash
docker network create radar
docker build -t radar-web .
docker run -d --name radar --network radar --restart unless-stopped --env-file .env.web radar-web
```

Si no tienes ya un proxy con HTTPS, Caddy saca el certificado solo:

```bash
docker run -d --name proxy --network radar --restart unless-stopped -p 80:80 -p 443:443 \
  -v caddy_data:/data caddy caddy reverse-proxy --from <dominio> --to radar:8787
```

Con un solo proxy delante, `RADAR_PROXIES_DELANTE=1`. Si además pasa por Cloudflare, ver «Límite de
intentos» en el [runbook](./PRODUCTION_RUNBOOK.md#3-despliegue-en-easypanel).

Para cambiar una variable hay que recrear el contenedor: `docker rm -f radar` y repetir el
`docker run`.

**Sale bien si:**

```bash
curl --fail https://<dominio>/health   # "ok": true
curl --fail https://<dominio>/ready    # "ok": true y "catalogo": "vacío" (todavía no hay cargas)
docker logs radar 2>&1 | grep Falta    # no sale nada
```

Casi ninguna llave es obligatoria: sin ella la web arranca igual y lo suyo queda apagado. Al arrancar,
cada contenedor escribe una línea `Falta…` por cada llave que no tiene, con lo que deja de funcionar. Una
llave puesta pero equivocada no se detecta ahí: por eso cada servicio tiene su prueba en esta guía.

## 9. El primer administrador

La cuenta tiene que existir antes: regístrate en `https://<dominio>`. Después, en el equipo de
administración (con `.env` del paso 3):

```bash
npx tsx scripts/otorgar-plan.ts correo@tudominio.com --admin             # simulacro
npx tsx scripts/otorgar-plan.ts correo@tudominio.com --admin --aplicar
```

`--admin` da el rol de administrador, que ve el correo de todas las cuentas, y además concede el
plan Pro por 365 días.

**Sale bien si** dice `Aplicado` y, tras salir y volver a entrar, `https://<dominio>/admin` abre.

## 10. La sesión de remates

El portal pide un captcha, así que la sesión la abre una persona. En el equipo con pantalla, con
`REMATES_USERNAME` y `REMATES_PASSWORD` en `.env`:

```bash
npx playwright install chromium     # solo la primera vez
npm run remates:login               # se abre una ventana: resuelve el captcha y entra
```

**Sale bien si** el registro dice `Publicada: la corrida automática del servidor ya puede usarla`.
No te fíes solo de que el comando termine: si no aparece esa línea, la sesión no llegó a la base.

**Quién la renueva:** una persona del equipo que administra, repitiendo `npm run remates:login`
cuando el trabajo `remates` quede en error por «Sesión premium caducada». No se sabe cada cuánto
caduca.

## 11. El planificador y la primera carga

Haz antes el paso 10: al arrancar corre enseguida todo lo pendiente.

```bash
docker build -f Dockerfile.cron -t radar-cron .
docker run -d --name radar-cron --init --network radar --restart unless-stopped \
  --stop-timeout 30 --env-file .env.cron radar-cron
docker logs -f radar-cron
```

La primera carga va en este orden: `fincaraiz`, `bancos`, `remates` y `motor`. Con la base de
producción ya llena tardan unos 70 a 80, 7, 22 y 40 minutos, **unas dos horas y media** en total.
En una base vacía **no está medido**. Las oportunidades aparecen cuando termina el motor.

**Sale bien si** `docker ps` muestra `radar-cron` como `healthy` y, al acabar:

```bash
psql "$RADAR_DATABASE_URL" -c "select nombre, habilitado, ultimo_estado, ultima_corrida from radar_cron_jobs order by 1"
```

los cuatro trabajos encendidos están en `ok` y `/ready` dice `"catalogo": "accesible"`. Para
repetir uno sin esperar su turno:

```bash
docker exec radar-cron node --import tsx cron/scheduler.ts --forzar=remates
```

El contenedor se marca enfermo si no puede leer el calendario (claves mal puestas o calendario
vacío). Docker por sí solo no reinicia un contenedor enfermo.

## 12. El asistente en n8n

1. En n8n crea una credencial de **OpenAI**. Su identificador es lo que sale al final de la
   dirección al abrirla.
2. En Settings → n8n API crea una clave.
3. En el `.env` del equipo de administración:

   ```
   N8N_API_URL=https://<tu n8n>
   N8N_API_KEY=...
   N8N_CREDENCIAL_OPENAI_ID=...
   RADAR_PUBLIC_URL=https://<dominio>
   RADAR_ASISTENTE_SECRETO=...        # openssl rand -hex 32
   ```

   Los tutores legal y tributario son flujos aparte que **no vienen en esta entrega**. Si tienes
   los tuyos, pon sus webhooks en `RADAR_TUTOR_LEGAL_WEBHOOK` y `RADAR_TUTOR_TRIBUTARIO_WEBHOOK`
   (los dos). Sin ellos, el asistente se genera sin esas dos herramientas.

4. ```bash
   npx tsx scripts/n8n-asistente.ts --crear
   ```

   El flujo queda **inactivo**: ábrelo en n8n y actívalo. Más adelante, los cambios se suben con
   `--actualizar`.
5. En `.env.web` añade `RADAR_ASISTENTE_WEBHOOK=https://<tu n8n>/webhook/radar-asistente` y el
   mismo `RADAR_ASISTENTE_SECRETO`, y recrea el contenedor `radar`.

**Sale bien si** esto devuelve `403` y el botón del asistente contesta en la web:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<tu n8n>/webhook/radar-asistente
```

## 13. Probar las alertas y encenderlas

Las alertas envían correo a los usuarios y vienen apagadas. Con el motor ya corrido, entra con tu
cuenta, crea una alerta que tenga resultados y busca su identificador:

```bash
psql "$RADAR_DATABASE_URL" -c "select a->>'id' from auth.users, jsonb_array_elements(raw_user_meta_data->'radar_alerts') a where email = 'correo@tudominio.com'"
```

Envía solo esa:

```bash
curl -X POST https://<dominio>/api/internal/alerts/canary \
  -H "Authorization: Bearer <ALERTS_CRON_SECRET>" -H 'Content-Type: application/json' \
  -d '{"canaryEmail":"correo@tudominio.com","canaryAlertId":"<identificador>"}'
```

**Sale bien si** responde con `"sent": 1`, el correo llega y sus enlaces abren tu web. Solo
entonces:

```bash
psql "$RADAR_DATABASE_URL" -c "update radar_cron_jobs set habilitado = true where nombre = 'alertas'"
```

El mismo trabajo manda el aviso semanal de remates. Para que Tu cuenta lo ofrezca, pon `RADAR_AVISO_REMATES=1`
en la web y vuelve a desplegarla.

## 14. Cobrar con Wompi

Está en «encender el cobro», al final de la
[sección 3 del runbook](./PRODUCTION_RUNBOOK.md#3-despliegue-en-easypanel). La migración de su
primer punto ya la aplicó `instalar.sh`. Sin las tres llaves, Planes dice «Próximamente».

## 15. Copias de seguridad

Supabase Pro guarda copias diarias de la base. Para tener además una tuya, en el equipo de
administración:

```bash
export RADAR_DATABASE_URL='postgresql://...'
export RADAR_BACKUP_DIR='/ruta/fuera/del/repositorio'
npm run backup:preflight
npm run backup:create
```

**Sale bien si** el preflight dice `databaseConfigured: true` y `backupDirectoryConfigured: true`
(ojo: `ok: true` sale aunque falten) y `backup:create` devuelve el archivo y su manifiesto. Las
imágenes del almacén no van en la copia. Cómo ensayar la recuperación:
[`SUPABASE_RECOVERY_DRILL.md`](./SUPABASE_RECOVERY_DRILL.md).

## 16. Monitor

```bash
MONITOR_BASE_URL=https://<dominio> npm run monitor:production              # ¿la web funciona?
MONITOR_BASE_URL=https://<dominio> npm run monitor:production -- --datos   # ¿los datos están al día?
```

**Sale bien si** el comando termina sin error y el informe dice `"ok": true`. Prográmalo (con
`cron` o con lo que ya uses) para que te avise cuando falle: el monitor solo informa, no avisa.
