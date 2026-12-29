# La web en Vercel, el cron a mano

Decidido el 11/11/2026, cuando el host de EasyPanel murió. Sustituye al
despliegue en contenedores descrito en `docs/despliegue-base-nueva.md` para la
parte web; el resto de ese documento (base de datos, correo, OAuth) sigue
vigente.

---

## Por qué el cron no va a Vercel

No es una preferencia, son tres bloqueos medidos:

| | |
|---|---|
| `fincaraiz` tarda **71 minutos** (3.988 s en su última corrida) | El máximo de una función es 300 s en Hobby y 800 s en Pro, 1.800 en beta |
| Los scrapers de BBVA y AVAL necesitan `poppler-utils` por `apt` | En una función no se instalan paquetes de sistema. Sin eso mueren en 3,5 s con `pdfinfo: not found` — ya pasó, doce días sin traer un registro |
| El de remates entra con sesión y Cloudflare | Necesita Chromium de verdad |

Así que el cron se corre **a mano desde el Mac**, donde las tres cosas ya
funcionan. El calendario sigue viviendo en `radar_cron_jobs`, así que el estado
y los cerrojos no cambian.

---

## Desplegar la web en Vercel

El proyecto vive en el subdirectorio `radar-mvp/` de un repo con varios
clientes, así que hay que decírselo a Vercel.

1. **Importar el repo** `Joinsclee/Proyectos-Agencia`, rama
   `claude/radar-supabase-cuota`.
2. **Root Directory**: `radar-mvp`.
3. **Framework Preset**: `Other`. No hay framework: es un servidor `node:http`.
4. Dejar Build Command vacío. No hay build: Vercel compila `api/index.ts` solo.
5. Pegar las variables de entorno (abajo) y desplegar.

`vercel.json` ya fija lo demás: región `iad1` (que es us-east-1, donde está la
base), `maxDuration` 60 s, 1 GB de memoria, los 44 ficheros de `server/public`
dentro del paquete, y el *rewrite* que manda todas las rutas al handler.

### Variables de entorno

Las mismas de `docs/despliegue-base-nueva.md`, con dos diferencias:

- `PORT` **no** se pone. En Vercel no hay puerto.
- `APP_BASE_URL` pasa a ser el dominio de Vercel. Y hay que añadir ese dominio
  en Supabase → Authentication → URL Configuration, o el login con Google
  devuelve a la dirección antigua.

`RADAR_DEMO_DATOS` no se pone (o va a `0`).

### Lo que cambia respecto a un contenedor

Las cachés de ciudad (`engine/zone-comps.ts`) viven en la memoria del proceso.
En un contenedor son **una sola** y se precalientan al arrancar; en Vercel son
**una por instancia** y no hay arranque donde precalentar — importar el módulo
en cada instancia fría para precalentar se cobraría en la primera petición, que
es justo lo que no se quiere.

Efecto práctico: la **primera** ficha de cada ciudad en cada instancia nueva
paga la carga de su pool. Con la base recortada son 1-2 s; con la base inflada
eran 10. Si algún día molesta, la solución es mover esos pools a un Redis
externo (Upstash), no volver a precalentar.

El resto del código no se enteró del cambio: `server/index.ts` exporta
`manejarPeticion` y los dos caminos usan la misma función. `server/entrada-vercel.test.ts`
fija ese contrato.

---

## Correr el cron a mano

```bash
cd "/Users/cristhian/Downloads/Paginas Web/radar-mvp"

npx tsx cron/scheduler.ts --once              # lo que toque según la cadencia
npx tsx cron/scheduler.ts --forzar=motor      # uno concreto, ignorando la cadencia
```

Las cinco tareas y lo que cuestan, medido:

| tarea | cada | dura | se corta a las | si no trae nada, se repite | qué necesita |
|---|---|---|---|---|---|
| `fincaraiz` | 7 días | ~66 min | 5 h | al día siguiente | nada especial |
| `bancos` | 7 días | ~7 min | 2 h | a los 3 días (gasta Firecrawl) | Firecrawl + `poppler-utils` |
| `remates` | 7 días | ~22 min | 2 h | al día siguiente | sesión viva (ver abajo) |
| `motor` | 1 día, y tras cada carga | ~41 min | 3 h | al día siguiente | nada especial |
| `alertas` | 7 días, con el motor al día | segundos | 1 h | al día siguiente | Resend configurado |

Van en ese orden y de una en una, cada una en su propio proceso: si una se cuelga o
agota la memoria, cae ella y las demás siguen. En `radar_cron_jobs`, `ultima_corrida`
solo avanza cuando entra algo; el último intento, saliera como saliera, es
`actualizado_en`.

`poppler-utils` en el Mac: `brew install poppler`.

### La sesión de remates caduca

`remates` lleva en error desde octubre: *«Sesión premium caducada»*. Se arregla
a mano porque hay un reCAPTCHA:

```bash
npx playwright install chromium     # solo la primera vez
npm run remates:login               # abre una ventana; marcas el reCAPTCHA tú
```

Al terminar publica la sesión en `radar_sesiones_scraper`, así que vale para
cualquier sitio desde donde corra el scraper. No hay que copiar ficheros.

### Después de cada corrida

Mirar el tamaño de la base. Es lo que se descuidó en octubre y costó la caída:

```bash
psql "$RADAR_DATABASE_URL" -c "select pg_size_pretty(pg_database_size(current_database()))"
```

Si se acerca a los 500 MB del plan gratuito:
`bash scripts/recuperar-espacio/recortar.sh`.

### La limpieza corre sola al final de cada carga de bancos

Desactivar una ficha no libera espacio, así que al terminar los bancos se borra lo
que ya no enseña ninguna fuente (`purgar_no_vistos`, en
`supabase/migrations/20261229000001_carga_rapida.sql`). Borra lo que lleva
45 días sin verse, y además:

- **Si la ficha sigue activa, su ciudad tiene que haberse leído entera cuatro veces
  desde entonces**, hasta la última página. Va por ciudad y no por fuente porque
  FincaRaíz nunca recorre todas en una carga: una ciudad que nadie ha vuelto a leer no
  pierde nada, y una fuente parada tampoco. Cuáles son lo dice
  `ciudades_comprobadas('fincaraiz')`.
- **De las ciudades grandes no borra nada activo.** Solo se leen sus 120 primeras páginas
  (en Bogotá, 2.520 avisos de 42.363), así que no salir no quiere decir nada. El
  27/12/2026 se miraron una a una en el portal: de las que esta regla borra, 59 de 60 ya
  no estaban; de las de ciudades grandes, 18 de 30 seguían publicadas. Para limpiarlas
  hay que leerlas enteras o comprobar cada ficha.
- **De un banco no borra nada activo.** Sus bajas las decide su propia carga.
- **Lo que alguien guardó no se borra nunca:** favoritos, simulaciones y fichas
  desbloqueadas.

La base corta al servidor a los 30 s, así que cada llamada busca lo caducado una vez y
borra durante 15 s, y se repite hasta que devuelve 0. La primera versión lo intentaba todo
de una vez y estuvo semanas sin borrar nada; la segunda iba de 1.000 en 1.000, buscaba
otra vez en cada tanda y el 29/12/2026 se quedó a medias. Si falla, el trabajo `bancos`
queda en error.

A mano, si hace falta, repitiendo hasta que devuelva 0:

```bash
psql "$RADAR_DATABASE_URL" -c "select purgar_no_vistos(45, p_tabla => 'inmuebles')"
psql "$RADAR_DATABASE_URL" -c "select purgar_no_vistos(45, p_tabla => 'rental_listings')"
```

Rechaza menos de 15 días, así que un número mal escrito no vacía la tabla. Borrar no
reduce el archivo, solo deja huecos reutilizables: para devolver el espacio al disco hace
falta `vacuum full analyze inmuebles` (y `rental_listings`), que bloquea la tabla mientras
dura.

---

## Lo que de verdad tumbó el Radar en noviembre

No fue el host. La base pasó de 402 MB a 1.033 en tres semanas porque los
recortes de `eb533d4` **nunca se desplegaron**: el cron siguió un mes
escribiendo arriendos con 28 claves e inmuebles con 30 fotos. Al pasarse de
cuota, Supabase puso el proyecto en solo-lectura, y entonces ni el Radar podía
guardar un favorito.

La lección operativa: un arreglo que no está desplegado no existe. Comprobar en
los datos, no en el repo:

```sql
-- los arriendos recientes deben traer 6 claves, no 28
select (select count(*) from jsonb_object_keys(features)) as claves
  from rental_listings order by scraped_at desc limit 5;

-- los inmuebles recientes, 6 fotos como máximo
select jsonb_array_length(features->'images') as fotos
  from inmuebles where features ? 'images' order by scraped_at desc limit 5;
```
