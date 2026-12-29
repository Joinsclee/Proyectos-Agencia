# Radar CRECE — Runbook de producción

**Objetivo:** desplegar, verificar, contener incidentes y recuperar el Radar sin
depender de memoria o improvisación.

**Producción:** el dominio de la web. Los comandos de este documento lo leen de `RADAR_URL`:

```bash
export RADAR_URL='https://<dominio de la web>'
```

Para montar el Radar desde cero, ver [`INSTALACION.md`](./INSTALACION.md).

## 1. Servicios y responsabilidades

| Componente | Función | Panel |
|---|---|---|
| `radar` | Web, API, autenticación, comparables y envío canario | EasyPanel |
| `radar-cron` | Scrapers, motor CRECE y alertas programadas | EasyPanel |
| Supabase | PostgreSQL, Auth y Storage | Supabase |
| Resend | Correo transaccional | Resend |
| Wompi | Cobro de Radar Pro y avisos de pago, de prueba o reales según las llaves | Wompi |
| GitHub Actions | Calidad en PR y smoke diario de producción | GitHub |

El trabajo `alertas` de `radar_cron_jobs` debe permanecer deshabilitado hasta que
el responsable del producto apruebe expresamente los envíos automáticos.

## 2. Checklist previo a despliegue

Desde `radar-mvp`:

```bash
npm ci
npm run typecheck
npm test
npm run test:e2e
git diff --check
```

Condiciones de salida:

- TypeScript sin errores.
- `npm test` sin ningún fallo.
- Recorridos E2E sin ningún fallo. Uno está en pausa por decisión del cliente.
- Sin secretos, `.env`, sesiones o archivos de salida en el diff.
- PR revisado y checks remotos en verde.
- Commit de merge identificado antes de abrir EasyPanel.

## 3. Despliegue en EasyPanel

1. Fusionar el PR en `main`.
2. Abrir el servicio `radar`.
3. Pulsar **Implementar** y comprobar que el historial muestra el commit de
   merge con indicador verde.
4. Esperar a que `/ready` responda `200`.
5. Desplegar `radar-cron` únicamente cuando el cambio afecte `cron/`,
   `scrapers/`, `engine/`, `lib/`, `server/notifications.ts`, `server/correo*.ts`, `server/aviso-remates.ts`,
   `Dockerfile.cron` o dependencias compartidas.
6. Nunca activar un trabajo deshabilitado como parte incidental de un
   despliegue.

### Modos de uso y el interruptor de la puerta abierta

| Modo | Quién | Qué ve |
|---|---|---|
| Anónimo | sin registrar | fichas de oportunidad bloqueadas; se le pide crear cuenta |
| Explorador (free) | registrado | 20 fichas completas por mes calendario |
| Radar Pro | de pago | sin límite |

El cupo vive en `app_metadata.unlock_quota` y se reinicia solo al cambiar de mes,
sin ningún proceso programado. Una ficha ya abierta no vuelve a consumir cupo.

`RADAR_DEMO_PLAN=1` hace que el botón del plan de pago conceda el acceso completo
**sin cobrar nada**, marcando la cuenta con `subscription_source: 'demo'` para
poder separarla después de quien pagó de verdad. Es dinero regalado a propósito,
para poder enseñar el producto entero mientras la pasarela no está lista.
`/api/config` publica `demoPlanActivation` para que se note desde fuera si la
puerta está abierta.

**Antes de cobrar de verdad hay que ponerlo en `0`.** Es un cambio de variable de
entorno, sin desplegar código. Para revisar quién entró por ahí:
`subscription_source = 'demo'` en `app_metadata`.

### Límite de intentos

Lo que se puede hacer sin cuenta se limita por dirección: entrar o registrarse, 20
cada 15 minutos; pedir recuperar la contraseña, 5 por hora; cambiarla, 10; renovar la
sesión, 60; análisis de fichas, 30; y comparables, 40. Al pasarse, la web contesta
`429`. Los contadores viven en la memoria del proceso: reiniciar los pone a cero, y con
varias réplicas cada una lleva los suyos.

La dirección se lee de `X-Forwarded-For`, contando desde el final tantos puestos como
proxies haya delante, que es lo que dice `RADAR_PROXIES_DELANTE`:

| Montaje | Qué hacer |
|---|---|
| EasyPanel solo (producción hoy) | Nada: vale `1`, el valor por defecto |
| Cloudflare delante de EasyPanel | `RADAR_PROXIES_DELANTE=2` **y** que Traefik confíe en Cloudflare |

Lo segundo es poner los [rangos de Cloudflare](https://www.cloudflare.com/ips/) en
`forwardedHeaders.trustedIPs` del punto de entrada HTTPS. Sin eso Traefik, el proxy de
EasyPanel, tira la dirección del visitante que le manda Cloudflare y el `2` no sirve.

Si falta algo de esto, todas las visitas cuentan como una sola y en cuanto entran unas
cuantas personas empiezan a salir `429` a gente que no ha hecho nada. Si el número se
pasa, cualquiera puede inventarse la dirección y probar contraseñas sin límite. Hay que
revisarlo cada vez que cambie el dominio o el servidor.

### Cerrar el webhook del asistente (una sola vez)

El asistente vive en n8n. Su webhook contestaba a cualquiera que conociera la dirección,
y cada respuesta gasta OpenAI sin pasar por el tope de consultas del Radar. El flujo que
genera `scripts/n8n-asistente.ts` ya exige la cabecera `x-radar-asistente`, con el valor
de `RADAR_ASISTENTE_SECRETO`. Para ponerlo en marcha, en este orden:

1. Desplegar `radar`. La web empieza a mandar la cabecera; el flujo de antes la ignora.
2. Con `N8N_API_URL`, `N8N_API_KEY` y `RADAR_ASISTENTE_SECRETO` (el mismo valor que en
   EasyPanel) en el entorno, y además `RADAR_PUBLIC_URL`, `N8N_CREDENCIAL_OPENAI_ID` y los
   dos `RADAR_TUTOR_*_WEBHOOK` (sin ellos el flujo se sube **sin tutores**), crear la
   credencial y actualizar el flujo:

   ```bash
   npx tsx scripts/n8n-asistente.ts --actualizar
   ```

3. Comprobar que sin la cabecera contesta `403`, con la dirección que tiene `radar` en
   `RADAR_ASISTENTE_WEBHOOK`, y que el chat de la web sigue respondiendo:

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -X POST "$RADAR_ASISTENTE_WEBHOOK"
   ```

Al revés, el chat contesta «El asistente no pudo responder» hasta que se despliegue la
web. Para deshacerlo, en n8n: nodo Webhook → Authentication → None.

### Migraciones del 27/12/2026 (una sola vez)

Son tres y el orden importa. Antes de empezar, una copia (`npm run backup:create`). Cada
una se aplica con `psql` y el puerto 5432, no en el editor web, que corta a los dos minutos:

```bash
psql "$RADAR_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/ARCHIVO.sql
```

| Paso | Qué | Por qué ahí |
|---|---|---|
| 1 | `20261227000001_cerrar_permisos_publicos` | No depende de nada, y la clave pública puede leer y borrar hasta que se aplique |
| 2 | Desplegar `radar` y esperar a `/ready` | |
| 3 | `20261227000003_busqueda_por_ciudad` | Con la web anterior, «Precio mayor» iría más lento |
| 4 | `20261227000002_limpieza_por_fuente` | El `radar-cron` nuevo la necesita; el anterior sigue igual sin ella |
| 5 | Desplegar `radar-cron` | |
| 6 | `RADAR_AVISO_REMATES=1` en `radar`, con `alertas` ya habilitado | La web empieza a ofrecer el aviso de remates, que manda el `radar-cron` del paso 5 |

El paso 3, lejos del motor (de 9:50 a 10:35 UTC) y de las cargas: durante unos minutos nadie
puede escribir fichas y la web irá más lenta, aunque sigue funcionando.

Primero crea los índices nuevos y después quita los viejos, así que durante un rato conviven y
hacen falta unos 200 MB libres. Si alguien está leyendo justo cuando va a quitarlos, desiste a
los 3 segundos y termina con `lock timeout`: no se ha roto nada, se vuelve a pasar el archivo
entero hasta que acabe sin error.

Tras el paso 5, la primera carga de bancos borra lo que se sabe que ya no publica nadie: el
27/12/2026 eran unas 4.100 fichas y 23.900 arriendos. Otros 78.000 llevan el mismo tiempo sin
verse y se quedan, porque son de ciudades que no se leen hasta el final. Los detalles, en
[`vercel-y-cron-manual.md`](./vercel-y-cron-manual.md).

### Migración del 28/12/2026: ciudades y barrios completos

`20261228000002_ciudades_y_barrios_completos.sql` crea dos consultas de solo lectura con las que
los filtros ofrecen todas las ciudades y barrios del inventario. No toca datos, tarda un instante
y se puede aplicar antes o después de desplegar `radar`: sin ella, los filtros salen de una
muestra, como hasta ahora (82 ciudades de portales en vez de 138).

### Conceder o retirar el plan Pro a una cuenta

El panel `/admin` es el camino previsto, pero hoy no hay ninguna cuenta
administradora y crear una implicaría dar acceso al correo de todos los usuarios.
Mientras tanto:

```bash
npx tsx scripts/otorgar-plan.ts correo@ejemplo.com                  # simulacro
npx tsx scripts/otorgar-plan.ts correo@ejemplo.com --aplicar        # 365 días
npx tsx scripts/otorgar-plan.ts correo@ejemplo.com --dias=30 --aplicar
npx tsx scripts/otorgar-plan.ts correo@ejemplo.com --retirar --aplicar
```

Escribe en `app_metadata` **y** en `user_metadata` a propósito, para que el permiso
valga tanto en la producción actual como tras desplegar el arreglo de privilegios.
Queda registrado en el historial de suscripción de la cuenta, visible en `/cuenta`.

`--admin` concede además el rol de administrador. Va aparte del plan porque no es
«el plan más alto»: el panel expone el correo de todas las cuentas y permite
cambiarle la suscripción a terceros.

### Quién aceptó recibir correos con oportunidades

La casilla «Quiero recibir las mejores oportunidades inmobiliarias en mi correo» guarda el permiso y su
fecha. **Radar no manda ese correo**: lo escribe y lo envía quien lleva la comunicación, con la herramienta
que use. Los que sí manda Radar (alertas guardadas, remates nuevos, contraseña) van aparte. Antes de cada
envío se saca la lista otra vez, porque la gente puede retirar el permiso en «Tu cuenta»:

```sql
select email, raw_user_meta_data #>> '{consents,emails,at}' as desde
  from auth.users
 where raw_user_meta_data #>> '{consents,emails,accepted}' = 'true' order by 2;
```

Son datos personales: el archivo no se sube al repositorio ni se comparte.

### Migración de privilegios a `app_metadata` (una sola vez)

Desde el 2026-07-27 el plan, el rol y el ciclo de la suscripción se leen de
`app_metadata`. Las cuentas creadas antes los tienen en `user_metadata` y, hasta
que se migren, **aparecen como `free` aunque hubieran pagado**. No al revés: nadie
gana permisos por no migrar.

Justo después de desplegar:

```bash
npx tsx scripts/migrar-privilegios-app-metadata.ts            # simulacro
npx tsx scripts/migrar-privilegios-app-metadata.ts --aplicar  # escribe
```

Es idempotente. Al terminar debe reportar `0 errores`, y una segunda corrida debe
decir que todas las cuentas ya estaban migradas.

Para encender el cobro con Wompi, primero con llaves de prueba y después con las reales:

1. Aplicar `supabase/migrations/20261228000001_cobrar_con_wompi.sql`. Sin ella, la base
   rechaza los pagos reales y renovar antes de tiempo pierde los días que quedaban. Si dice
   `lock timeout`, la tabla de cuentas estaba ocupada: no cambió nada, se vuelve a aplicar.
2. En el panel de Wompi, registrar como URL de eventos
   `https://<dominio de la web>/api/payments/wompi/events`. Wompi tiene una para pruebas y
   otra para producción: hay que ponerla en las dos.
3. Configurar en `radar` las tres llaves del mismo entorno: `WOMPI_PUBLIC_KEY`,
   `WOMPI_INTEGRITY_SECRET` y `WOMPI_EVENTS_SECRET`. Mezcladas, la web no arranca.
4. Mantener fuera de `radar-cron` las llaves de pago: ese servicio no las usa.
5. Poner `RADAR_DEMO_PLAN=0`. Mientras valga `1`, Radar Pro se regala y no se cobra.
6. Con las llaves de prueba, entrar con una cuenta de administrador que no tenga Radar Pro, pagar
   una vez con la tarjeta de prueba de Wompi y comprobar que queda en Radar Pro. A los demás no
   se les ofrece pagar, porque esa tarjeta es pública. Al poner las llaves reales, lo pagado de
   prueba deja de valer: repetirlo con un pago de verdad y anularlo.

Con el cobro encendido:

- **Pagos que no llegan.** Si `WOMPI_EVENTS_SECRET` está mal copiado se cobra, pero nadie queda en
  Radar Pro. En los registros de `radar` sale `aviso de Wompi rechazado`. Esta consulta enseña los
  pagos que llevan más de una hora sin respuesta; muchos son gente que no terminó, así que se
  comparan con el panel de Wompi:

  ```sql
  select reference, created_at from public.radar_payments
   where status = 'PENDING' and created_at < now() - interval '1 hour' order by created_at desc limit 20;
  ```

- **Cobros repetidos.** Si alguien paga dos veces la misma referencia, en los registros sale
  `se cobró dos veces` con la transacción que hay que devolver.
- **Devoluciones hechas fuera de Wompi,** por ejemplo por transferencia. Además de quitar el plan
  en el panel, hay que anular el pago. Si no, sus días se suman al siguiente:

  ```sql
  select status, valid_until from public.radar_payments where reference = 'RADAR-…';
  select r.* from public.radar_payments p, public.apply_wompi_payment_event(
    p.reference, p.transaction_id, 'VOIDED', null, p.amount_in_cents, p.currency::text,
    (extract(epoch from now()) * 1000)::bigint, md5(p.reference) || md5('devuelto a mano'), 30) r
   where p.reference = 'RADAR-…';
  ```

## 4. Verificación posterior

```bash
curl --fail --silent --show-error \
  "$RADAR_URL/health"

curl --fail --silent --show-error \
  "$RADAR_URL/ready"

curl --fail --silent --show-error \
  "$RADAR_URL/api/config"

E2E_BASE_URL="$RADAR_URL" \
  npm run test:e2e
```

Resultados esperados:

- `/health`: `200`, `ok: true`, estado `alive`.
- `/ready`: `200`, `ok: true`, estado `ready` y `catalogo: "accesible"`. Los otros dos
  valores, `vacío` y `no responde`, significan que la web abre pero sin fichas.
- `/api/config`: Supabase público válido, estado del correo y
  `paymentReady: true` cuando se puede pagar. `paymentSandbox: true` significa que es con
  dinero de mentira: con el cobro real encendido tiene que ser `false`.
- E2E: ningún fallo. Uno está en pausa por decisión del cliente.
- Sin incremento sostenido de respuestas `500` en los logs.

## 5. Rollback

Ejecutar rollback cuando ocurra cualquiera de estos casos:

- `/ready` no llega a `200` en cinco minutos.
- Dos o más recorridos E2E críticos fallan.
- Login, listados o fichas dejan de funcionar.
- Se observan datos financieros imposibles o exposición de información privada.
- El proceso entra en reinicios repetidos.

Procedimiento:

1. En **EasyPanel → radar → Implementaciones**, localizar el último despliegue
   verde anterior.
2. Abrir **Ver** y volver a desplegar esa revisión.
3. Confirmar `/health`, `/ready` y ejecutar el smoke E2E.
4. Si el cambio también afectó al planificador, repetir en `radar-cron`.
5. No revertir migraciones destructivamente. Restaurar datos solo desde una
   copia verificada y en un entorno separado antes de tocar producción.
6. Registrar commit defectuoso, commit restaurado, hora, impacto y responsable.

## 6. Respuesta a incidentes

| Nivel | Ejemplo | Primera acción |
|---|---|---|
| P0 | Datos privados expuestos, cobros erróneos | Contener acceso y rotar secretos |
| P1 | Login, Radar o API principal caídos | Rollback y revisar EasyPanel/Supabase |
| P2 | Estadísticas, imágenes o correo degradados | Mantener servicio y aislar dependencia |

Orden de diagnóstico:

1. `/health` y `/ready`. Con `/ready` en `200` pero `catalogo: "no responde"` el
   proceso está bien y falla la base: ir directamente a Supabase. Sigue en `200` a
   propósito, porque quitar la web de servicio no arregla la base.
2. Historial y logs del despliegue en EasyPanel.
3. Estado y latencia de Supabase.
4. Smoke E2E de producción.
5. Resend únicamente si el incidente afecta correo.

La portada está diseñada para seguir mostrando resultados cuando las
estadísticas estén temporalmente indisponibles. No convertir esa degradación en
un P1 si los listados y fichas continúan operativos.

## 7. Backups y restauración ensayada

La herramienta y el procedimiento versionados están en
[`docs/SUPABASE_RECOVERY_DRILL.md`](./SUPABASE_RECOVERY_DRILL.md).

Antes de migraciones o cambios masivos:

1. Confirmar que existe una copia reciente de PostgreSQL administrada por
   Supabase o generar una exportación lógica cifrada.
2. Guardar la copia fuera del contenedor del VPS.
3. Registrar fecha, tamaño, entorno y responsable sin incluir credenciales.
4. Restaurar primero en un proyecto Supabase separado de ensayo.
5. Validar conteos, constraints, autenticación, favoritos, alertas y motor.
6. Documentar duración real y resultado del ensayo.

Ejemplo de exportación lógica, usando una variable de entorno segura:

```bash
pg_dump "$RADAR_DATABASE_URL" \
  --format=custom \
  --no-owner \
  --file="radar-backup-$(date +%Y%m%d-%H%M).dump"
```

No guardar `RADAR_DATABASE_URL`, claves de servicio, tokens o contraseñas dentro
del repositorio, logs, PR o artefactos públicos.

Comandos operativos:

```bash
npm run backup:preflight
npm run backup:create
npm run backup:verify -- /ruta/segura/radar-fecha.dump
```

`backup:create` exige un directorio fuera del repositorio, verifica el archivo
con `pg_restore`, calcula SHA-256 y genera un manifiesto sin credenciales.

## 8. Monitor sintético e incidentes

```bash
MONITOR_BASE_URL="$RADAR_URL" npm run monitor:production
```

El monitor valida liveness, readiness, que el catálogo se pueda leer, contrato de
configuración y presupuestos de latencia. Solo conserva estado HTTP, duración y
diagnóstico mínimo; no guarda el cuerpo de Supabase ni información de usuarios.

GitHub Actions ejecuta el monitor antes del E2E, conserva el reporte por catorce
días y, en **cualquier** ejecución del smoke —push a `main`, programada o manual—:

- abre o actualiza un issue si producción falla;
- enlaza la ejecución y este runbook;
- cierra el issue automáticamente cuando producción se recupera.

Hasta el 2026-07-27 estos dos pasos filtraban por tipo de evento y el smoke rojo
posterior a un merge no abría incidente. Era justo el caso en el que hace falta:
el despliegue recién publicado es el sospechoso número uno.

Una alerta del monitor no autoriza por sí sola un rollback. Aplicar los criterios
de las secciones 5 y 6.

### Datos sin actualizar

La web puede ir bien con una sección vacía. Lo mira cada día un trabajo aparte, que abre
el aviso «[Radar CRECE] Datos sin actualizar» y lo cierra solo cuando los datos vuelven.
Avisa si una sección no tiene fichas, si la última carga falló o llegó incompleta, si
lleva el doble de su cadencia sin traer nada, o si la web no consigue recalcular sus
cifras. No pone la revisión en rojo: no es una avería de la web y no se arregla
desplegando. El aviso lo escribe `scripts/aviso-datos.sh`.

```bash
MONITOR_BASE_URL="$RADAR_URL" npm run monitor:production -- --datos
```

| Qué falta | Qué mirar |
|---|---|
| `remates` | Casi siempre, la sesión del portal: caduca y pide un captcha. `npm run remates:login` en un equipo con pantalla |
| `bancos` | El registro de `radar-cron` dice cuál faltó. Bancolombia y Davivienda gastan crédito de Firecrawl |
| `fincaraiz`, `motor`, `alertas` | El registro de `radar-cron`. Se reintentan solos al día siguiente |
| Las cifras son de hace días, o `/api/stats` no contesta | El registro de `radar` dice por qué no se recalculan. Casi siempre, la base no llega a contar a tiempo |

Para no esperar a su turno, con las variables de `radar-cron` y sabiendo que escribe en
la base: `npx tsx cron/scheduler.ts --forzar=remates`.

## 9. Rotación de secretos

Orden recomendado:

1. Crear la nueva credencial en el proveedor.
2. Guardarla en `radar` y, si aplica, `radar-cron`.
3. Desplegar y verificar `/ready`.
4. Ejecutar una operación canaria segura.
5. Revocar la credencial anterior.
6. Confirmar que no quedó en logs, historial del shell o archivos.

Secretos a controlar:

- `SUPABASE_SERVICE_ROLE_KEY`
- `RESEND_API_KEY`
- `ALERTS_CRON_SECRET`
- `RADAR_ASISTENTE_SECRETO`: a la vez en la web y en la credencial «Asistente Radar
  CRECE · webhook» de n8n. El guion reutiliza la credencial que encuentra, no la cambia
- `WOMPI_INTEGRITY_SECRET`
- `WOMPI_EVENTS_SECRET`
- credenciales de scrapers autenticados
- claves de proveedores externos

## 10. Evidencia mínima por cambio

Cada entrega debe conservar:

- PR y commit de merge.
- Resultado de typecheck, pruebas y E2E.
- despliegue verde en EasyPanel.
- respuesta de `/health` y `/ready`.
- resultado del smoke de producción.
- decisión explícita si el cambio toca alertas automáticas, pagos o datos.
