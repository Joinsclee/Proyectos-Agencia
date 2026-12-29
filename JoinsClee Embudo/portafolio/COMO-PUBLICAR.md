# Portafolio de JoinsClee: cómo se actualiza

Página: https://joinsclee.com/lintree-page
En GoHighLevel: subcuenta «JoinsClee (Funnels & CRM)», embudo «Lintree», paso «Lintree», un solo bloque de código.
Última publicación: 28/12/2026.

1. Cambia la pieza en `../sala-de-maquinas-fuente.html` (campo `web`) o los textos en `contenido.json`.
2. `python3 -m unittest` y `python3 construir.py`; mira `vista-previa.html`.
3. `python3 subir.py` dice qué imágenes faltan; `python3 subir.py --subir` las sube a la carpeta «Portafolio JoinsClee».
4. `python3 construir.py --ghl` escribe `../carta-de-presentacion-GHL.html`. Ese archivo no se edita a mano.
5. En el editor de GoHighLevel, reemplaza el código entero, guarda (queda en borrador), mira la vista previa y publica.
   Antes de guardar, mira que lo pegado sea el bloque: una vez entró otra cosa que estaba en el portapapeles.

«Agendar una llamada» abre el calendario «JC | Consultoría sistema comercial | Cristhian» (campo `agenda` de `contenido.json`).
El anterior, «Llamada de consultoría (SAAS)», se quitó el 28/12/2026 porque no tenía horas configuradas ni huecos libres.

Para volver a la versión de octubre: está en el primer commit de la rama `claude/portafolio-joinsclee`, idéntica a la que
estaba publicada.

## Qué falta en GitHub

El repositorio es público. El inventario (`../sala-de-maquinas-fuente.html`), `PRODUCT.md`, los respaldos y las capturas sin
recortar solo están en la Mac, y `../.gitignore` evita que se suban por descuido. Sin el inventario, `construir.py` y las
pruebas no funcionan. Lo que no se publica está marcado ahí con `publico:false`, con su motivo.
