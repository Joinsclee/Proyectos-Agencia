# Diseño de Radar

Lo que hay que respetar al tocar una pantalla. El sistema vive en `server/public/sistema.css`, que cada
página carga antes que su propia hoja; `server/sistema.test.ts` falla si algo se sale de él.

**Pasaron al sistema:** la cabecera, Inicio, Portales, Bancos, Remates, Guardados y Mi Radar.
**Siguen con `styles.css` y `portal.css`:** la ficha, Planes, Tu cuenta, el registro, el comparador y el reporte.
Cuando una pantalla pasa, sus reglas viejas se borran en el mismo cambio.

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
