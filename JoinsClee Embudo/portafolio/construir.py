#!/usr/bin/env python3
"""Construye el portafolio público de JoinsClee (joinsclee.com/lintree-page).

    python3 construir.py         # escribe vista-previa.html, con las imágenes de esta carpeta
    python3 construir.py --ghl   # escribe ../carta-de-presentacion-GHL.html; pide todas las imágenes en cdn.json

Piezas del catálogo: la ficha `web` de cada una en ../sala-de-maquinas-fuente.html.
Textos en contenido.json y plantilla.html, recortes en recortes.json, diseño en estilos.css y casos.css, interacción en
interaccion.js, buscar.js y catalogo.js.
"""
import base64
import html
import json
import pathlib
import re
import sys

import catalogo
from recortar import DATOS, aro, aro_caso, aro_movil

AQUI = pathlib.Path(__file__).parent
CONTENIDO = json.loads((AQUI / "contenido.json").read_text(encoding="utf-8"))
SALIDA_GHL = AQUI.parent / "carta-de-presentacion-GHL.html"
FLECHA = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8.5 7H17v8.5"/></svg>'


class FaltanImagenes(Exception):
    pass


class FaltaPermiso(Exception):
    pass


def leer(nombre: str) -> str:
    return (AQUI / nombre).read_text(encoding="utf-8")


def rutas_locales() -> dict[str, str]:
    capturas = {p.name: f"capturas/{p.name}" for p in sorted((AQUI / "capturas").glob("*.webp"))}
    medios = {p.name: str(p.relative_to(AQUI)) for d in ("avatares", "testi") for p in sorted((AQUI / "medios" / d).glob("*.*"))}
    return {**capturas, **medios, "logo-blanco.png": "medios/logo-blanco.png"}


def rutas_cdn(cdn: dict[str, str], usadas: set[str]) -> dict[str, str]:
    faltan = sorted(n for n in usadas if n not in cdn)
    if faltan:
        raise FaltanImagenes("Sin subir al CDN: " + ", ".join(faltan))
    return {n: cdn[n] for n in usadas}


def usadas(items: list[dict]) -> set[str]:
    """Las imágenes que de verdad salen en la página: las demás de la carpeta no hace falta subirlas."""
    rutas = rutas_locales()
    pagina = marcado(rutas, items)
    return {n for n, ruta in rutas.items() if f'"{ruta}"' in pagina}


def estilo_aro(pieza: str, lado: str) -> str:
    x, y, w, h = aro(pieza, lado)
    return f"left:{x}%;top:{y}%;width:{w}%;height:{h}%"


def foco(pieza: str) -> str:
    """En el celular la pantalla del equipo se ve por una ventana: aquí va hacia dónde mira, en px de la captura."""
    caja, medida = DATOS["piezas"][pieza]["equipo"], DATOS["equipo"]
    x = caja["aro"][0] - caja["ventana"][0]
    y = caja["aro"][1] - caja["ventana"][1] + caja["aro"][3] / 2
    ancho_visto, alto_visto = 480, 417
    fx = min(max(x - 22, 0), medida["ancho"] - ancho_visto)
    fy = min(max(y - alto_visto * 0.45, 0), medida["alto"] - alto_visto)
    return f"--fx:{fx / medida['ancho']:.4f};--fy:{fy / medida['alto']:.4f}"


def pestana(n: dict, i: int) -> str:
    activa = "true" if i == 0 else "false"
    return (f'<button type="button" role="tab" id="t-{n["id"]}" aria-controls="p-{n["id"]}" aria-selected="{activa}"'
            f' tabindex="{0 if i == 0 else -1}">{html.escape(n["nombre"])}</button>')


def pantalla(n: dict, lado: str, i: int, rutas: dict[str, str]) -> str:
    medida = DATOS[lado]
    ancho = medida["salida"]
    alto = round(ancho * medida["alto"] / medida["ancho"])
    ruta = rutas[f'{n["id"]}-{lado}.webp']
    fuente = f'src="{ruta}" fetchpriority="high"' if i == 0 else f'data-src="{ruta}"'
    # Donde el hilo tacharía otra ficha, entra por el borde de arriba del aro, que cae en el hueco entre fichas.
    entra = ' data-entra="arriba"' if DATOS["piezas"][n["id"]][lado].get("entra") == "arriba" else ""
    titulo = "Lo que ve tu cliente" if lado == "cliente" else "Lo que ve tu equipo"
    return (f'<figure class="{lado}"><figcaption>{titulo}</figcaption><div class="vidrio"><div class="hoja">'
            f'<img {fuente} width="{ancho}" height="{alto}" alt="{html.escape(n[f"alt_{lado}"])}" decoding="async">'
            f'<span class="aro"{entra} style="{estilo_aro(n["id"], lado)}"></span></div></div></figure>')


def pantalla_movil(n: dict, rutas: dict[str, str]) -> str:
    """Donde la pantalla grande no deja leer el dato en un teléfono, se enseña la misma lista en el celular del equipo."""
    ancho, alto = DATOS["piezas"][n["id"]]["equipo_movil"]["medida"]
    x, y, w, h = aro_movil(n["id"])
    return (f'<figure class="equipo en-celular"><figcaption>Lo que ve tu equipo en el celular</figcaption><div class="vidrio"><div class="hoja">'
            f'<img data-src="{rutas[n["id"] + "-equipo-movil.webp"]}" data-solo="movil" width="{ancho * 3}" height="{alto * 3}"'
            f' alt="{html.escape(n["alt_equipo"])}" decoding="async">'
            f'<span class="aro" style="left:{x}%;top:{y}%;width:{w}%;height:{h}%"></span></div></div></figure>')


def par(n: dict, i: int, rutas: dict[str, str], permitidas: dict[str, dict]) -> str:
    oculto = "" if i == 0 else " hidden"
    url = html.escape(permitidas[n["pieza"]]["url"])
    con_movil = "equipo_movil" in DATOS["piezas"][n["id"]]
    equipo = pantalla(n, "equipo", i, rutas)
    if con_movil:
        equipo = equipo.replace('class="equipo"', 'class="equipo en-grande"', 1).replace("<img ", '<img data-solo="grande" ', 1) + pantalla_movil(n, rutas)
    return (f'<div class="par" role="tabpanel" id="p-{n["id"]}" aria-labelledby="t-{n["id"]}" style="{foco(n["id"])}"{oculto}>'
            f'{pantalla(n, "cliente", i, rutas)}{equipo}'
            f'<div class="nota"><p>{html.escape(n["nota"])}</p>'
            f'<p class="abre"><a class="linea" href="{url}" target="_blank" rel="noopener">Abrir {html.escape(n["demo"])}{FLECHA}</a>'
            f'<span>{html.escape(n["estado"])}</span></p></div></div>')


def exige_permisos(items: list[dict]) -> None:
    """Todo lo publicable sale en el catálogo, así que un solo permiso pendiente basta para no preparar la versión pública."""
    faltan = [f'{i["name"]} ({i["web"]["permiso"]})' for i in catalogo.sin_permiso(items)]
    if faltan:
        raise FaltaPermiso("Falta permiso para publicar: " + "; ".join(faltan))


def enlaces_ajenos(marcado_final: str, items: list[dict]) -> list[str]:
    """Direcciones que no vienen del inventario autorizado, de los clientes ni de las propias de JoinsClee."""
    propias = {CONTENIDO["agenda"], CONTENIDO["whatsapp"], "https://joinsclee.com", "#"}
    permitidas = propias | {c["url"] for c in CONTENIDO["clientes"]} | {i.get("url") for i in catalogo.publicas(items)}
    return [h for h in map(html.unescape, re.findall(r'href="([^"]*)"', marcado_final)) if h not in permitidas]


def agente(clave: str, nombre: str, hace: str, rutas: dict[str, str]) -> str:
    return (f'<li><img data-src="{rutas[f"cara-{clave}.webp"]}" width="168" height="168" alt="" decoding="async">'
            f"<span><b>{nombre}</b> {hace}</span></li>")


def conversacion(mensajes: list[list[str]]) -> str:
    """El último mensaje lleva la marca del dato: de ahí sale el hilo hacia la ficha."""
    filas = []
    for n, (quien, dice) in enumerate(mensajes):
        clases = ("ella" if quien == "Laura" else "agente") + (" dato" if n == len(mensajes) - 1 else "")
        filas.append(f'<li class="{clases}"><span class="fuera">{quien}: </span>{html.escape(dice)}</li>')
    return "".join(filas)


def marcado(rutas: dict[str, str], items: list[dict] | None = None) -> str:
    permitidas = catalogo.por_id(catalogo.inventario() if items is None else items)
    negocios = [n for n in CONTENIDO["negocios"] if n["pieza"] in permitidas]
    lista = catalogo.en_orden(list(permitidas.values()), [p for p in CONTENIDO["primeras"] if p in permitidas])
    for c in CONTENIDO["clientes"]:
        for pieza in c["piezas"]:
            catalogo.autorizada(pieza, permitidas)
    canales = sum(p["web"]["g"] == "canal" for p in lista)
    piezas = {
        "AGENDA": CONTENIDO["agenda"],
        "WHATSAPP": CONTENIDO["whatsapp"],
        "LOGO": rutas["logo-blanco.png"],
        "PESTANAS": "".join(pestana(n, i) for i, n in enumerate(negocios)),
        "PARES": "".join(par(n, i, rutas, permitidas) for i, n in enumerate(negocios)),
        "MURO": rutas["radar-muro.webp"],
        "FICHA": rutas["radar-ficha.webp"],
        "ARO_MURO": estilo_aro("radar", "muro"),
        "CONVERSACION": conversacion(CONTENIDO["conversacion"]),
        "AGENTES": "".join(agente(*a, rutas) for a in CONTENIDO["agentes"]),
        "HERRAMIENTAS": "".join(f"<li><b>{n}</b><span>{q}</span></li>" for n, q in CONTENIDO["herramientas_lina"]),
        "TRABAJOS": str(len(lista) - canales),
        "CANALES": str(canales),
        "RESTO": str(len(lista) - catalogo.AL_PRINCIPIO),
        "FILTROS": catalogo.filtros(lista),
        "FILAS": "".join(catalogo.fila(p, i, rutas, FLECHA, CONTENIDO["sinonimos"]) for i, p in enumerate(lista)),
        "CLIENTES": "".join(catalogo.cliente(c, rutas, FLECHA) for c in CONTENIDO["clientes"]),
        "FLECHA": FLECHA,
    }
    texto = leer("plantilla.html")
    texto = re.sub(r"\{\{URL:([\w-]+)\}\}", lambda m: html.escape(catalogo.autorizada(m[1], permitidas)["url"]), texto)
    texto = re.sub(r"\{\{CASO:([\w-]+)\}\}", lambda m: rutas[f"caso-{m[1]}.webp"], texto)
    texto = re.sub(r"\{\{VOZ:(\w+)\}\}", lambda m: catalogo.testimonio(CONTENIDO["testimonios"][m[1]], rutas), texto)
    texto = re.sub(r"\{\{ARO:([\w-]+)\}\}", lambda m: "left:{}%;top:{}%;width:{}%;height:{}%".format(*aro_caso(m[1])), texto)
    for clave, valor in piezas.items():
        texto = texto.replace("{{" + clave + "}}", valor)
    return re.sub(r">\s+<", "><", texto).strip()


def de_entrada() -> str:
    """Lo que se lee si el navegador no ejecuta el script: al montarse la página, esto deja de verse."""
    enlace = 'style="color:#F0B25C"'
    return ('<div style="background:#0B0C0E;color:#F6F3EC;font:18px/1.5 system-ui,sans-serif;padding:48px 24px">'
            '<h1 style="margin:0 0 12px;font-size:40px;line-height:1.05">¿Qué negocio tienes?</h1>'
            "<p>En JoinsClee hacemos páginas, apps y agentes de IA.</p>"
            f'<p><a {enlace} href="{CONTENIDO["agenda"]}">Agendar una llamada</a></p>'
            f'<p><a {enlace} href="{CONTENIDO["whatsapp"]}">Escribir por WhatsApp</a></p></div>')


def sin_comentarios(css_o_js: str) -> str:
    texto = re.sub(r"/\*.*?\*/", "", css_o_js, flags=re.S)
    return re.sub(r"^\s*//.*\n", "", texto, flags=re.M)


def texto_js(t: str) -> str:
    """Literal de JS seguro dentro de un <script>."""
    return json.dumps(t, ensure_ascii=False).replace("</", "<\\/")


def bloque(rutas: dict[str, str], items: list[dict] | None = None) -> str:
    items = catalogo.inventario() if items is None else items
    pagina = marcado(rutas, items)
    if ajenos := enlaces_ajenos(pagina, items):
        raise catalogo.PiezaVetada("Enlaces que no salen del inventario: " + ", ".join(ajenos))
    letra = base64.b64encode((AQUI / "medios/geist.woff2").read_bytes()).decode()
    js = sin_comentarios(leer("interaccion.js").replace("// @@CATALOGO@@", leer("buscar.js") + "\n" + leer("catalogo.js")))
    css = sin_comentarios(leer("estilos.css") + leer("casos.css"))
    for clave, valor in (("CSS", css), ("HTML", pagina),
                         ("LETRA", f"data:font/woff2;base64,{letra}")):
        js = js.replace(f'"@@{clave}@@"', texto_js(valor))
    return f"<div data-jc-carta>{de_entrada()}</div>\n<script>\n{js}\n</script>\n"


def vista_previa(cuerpo: str) -> str:
    return ('<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<meta name="robots" content="noindex"><title>Portafolio de JoinsClee · vista previa</title>'
            "<style>body{margin:0;background:#0B0C0E}</style></head><body>" + cuerpo + "</body></html>")


if __name__ == "__main__":
    if "--ghl" in sys.argv:
        piezas = catalogo.inventario()
        exige_permisos(piezas)
        import subir  # aquí y no arriba: subir.py también usa este módulo
        salida = bloque(rutas_cdn(subir.vigentes(subir.leer_cdn(), subir.huellas()), usadas(piezas)), piezas)
        SALIDA_GHL.write_text(salida, encoding="utf-8")
        print(SALIDA_GHL, len(salida.encode()) // 1024, "KB")
    else:
        salida = vista_previa(bloque(rutas_locales()))
        (AQUI / "vista-previa.html").write_text(salida, encoding="utf-8")
        print("vista-previa.html", len(salida.encode()) // 1024, "KB")
