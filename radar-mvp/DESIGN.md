# Diseño de Radar

Lo que hay que respetar al tocar una pantalla. El sistema vive en `server/public/sistema.css`, que cada
página carga antes que su propia hoja; `server/sistema.test.ts` falla si algo se sale de él.

**Todas las pantallas están en el sistema.** Las piezas comunes viven en `sistema.css`; cada hoja guarda solo lo suyo:
`listados.css` (Inicio, Portales, Bancos, Remates y Guardados), `ficha.css`, `capas.css` (Mateo y el recorrido guiado),
`paginas.css` (Planes, crear cuenta, Tu cuenta, el comparador, el pago y los términos), `admin.css` y `cookies.css`.
La cabecera y el pie se escriben una vez, en `server/partes/`, y el servidor los pone en cada página.

**Fuera de la web** hay dos cosas más que son Radar:

- **El papel** (reporte de un inmueble y resumen de la cuenta): `server/papel.ts` y `partes/papel/papel.css`, detrás de
  `sistema.css`. Todo va dentro del archivo, letras incluidas, porque se abre sin conexión. Mismo orden que la ficha.
- **Los correos**: `server/correo.ts` pone el marco y `correo-alerta.ts`, `aviso-remates.ts` y `recuperar-password.ts`, lo
  suyo. Con tablas, estilos en línea y Arial: casi ningún programa de correo carga otra letra. Los colores están escritos en
  `COLOR` y son los de `sistema.css`. Cada botón abre su inmueble, y siempre se dice por qué llega y cómo dejar de recibirlo.

## La idea

Radar enseña cuánto menos pide un inmueble que otros parecidos. Esa distancia se ve siempre igual: una regla
con el precio medio como raya y el inmueble como punto dorado. Verde a la izquierda, ladrillo a la derecha, y
siempre con la palabra al lado («53% menos»). Nada se dice solo con color.

- **Grande** (portada y ficha): `RadarRegla.grande` la dibuja y `RadarReglaViva.montar` la pone en la página.
- **Pequeña** (tarjetas y filas): `RadarRegla.chica`.
- Las categorías salen de `TABLA_CRECE` en `regla.js`, copia vigilada de la del motor (`engine/crece.ts`).

## Letras, colores y formas

- **Tilt Warp** para el nombre de Radar y el título de la página. **Barlow Semi Condensed** (400, 500 y 600) para todo lo demás.
- Once tamaños, de `--t-13` a `--t-72`, en `rem`. En el celular ningún campo baja de 16 px, porque el iPhone amplía la página.
- Donde no hay sitio para que la letra crezca (barras fijas, dibujos), `min(var(--t-15), 17px)`: hasta 2 px más.
- Morado, la acción principal. Dorado, solo crear cuenta y la acción principal sobre oscuro. De línea, el resto.
- Botones de 48 px; los compactos, 38 en computador y 44 en celular. Nada que se toque baja de 44 en celular.
- Redondeos de 8 y 6. Una sola sombra, para lo que flota. Sin degradados, sin cajas dentro de cajas, sin iconos de adorno.
- El foco es un aro de 3 px: morado sobre claro, dorado sobre oscuro.
- Un momento animado, el de la regla de la portada: menos de dos segundos, una vez, y nada con «reducir movimiento».

## Lo que decidió Andrés

- Dos barras: la cuenta arriba y las secciones debajo; en el celular las secciones van abajo. «Aprende con Andrés Giraldo», a la derecha, también en celular.
- El buscador, solo en Inicio, con «Todas las fuentes». Sin contadores en el encabezado.
- «Oportunidades Inmobiliarias» en dorado. «Información actualizada semanalmente» cerca del buscador.
- Borde dorado solo para Oportunidad Fuerte. El filtro llega hasta «Precio de Mercado».
- No se enseñan el Índice CRECE ni las palabras «mediana», «decil» o «cuartil». Al comparar se dice «sector», no «barrio».
- La hoja del banco nunca sale en una lista: solo su foto recortada (`server/foto-banco.ts`), y ante la duda, ninguna.
- Sin cuenta no se ofrece guardar ni personalizar. Los listados empiezan por el precio menor.
- Durante el piloto, Pro se anuncia gratis. El recorrido guiado está en pausa.

## Antes de dar una pantalla por buena

- Sin desbordes a 320, 360, 390, 600, 768, 1024, 1280 y 1440, y con la letra al 200%.
- Sin cuenta, con cuenta gratis, sin cupo y Pro. Vacía, cargando y con error.
- Solo con teclado, y con Atrás.
- A 1440×789 los inmuebles empiezan en 364 px (Portales) y 406 px (Bancos) o antes.

Los identificadores y clases que usan las pruebas de `e2e/` (`#grid`, `#filters`, `article.card`, `.opp-badge`,
`.home-bloque`…) no se renombran sin cambiarlas también.
