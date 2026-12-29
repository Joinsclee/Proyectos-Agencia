"""Catálogo, clientes y testimonios del portafolio. Las piezas salen del inventario; aquí solo se filtran y se pintan."""
import html
import json
import pathlib
import re
import subprocess
import unicodedata

AQUI = pathlib.Path(__file__).parent
GRUPOS = [("app", "Apps"), ("landing", "Páginas"), ("herramienta", "Herramientas"), ("demo", "Demos por sector"),
          ("prototipo", "Prototipos"), ("canal", "Canales")]
ESTADOS = {"abre": "Abre sin cuenta", "cuenta": "Pide cuenta", "codigo": "Pide código", "datos": "Datos de ejemplo",
           "desarrollo": "En desarrollo", "canal": ""}
CLASES = {"demo": "Demo", "prototipo": "Prototipo"}
AL_PRINCIPIO = 14
RETRATOS = {"@daniel": "daniel-96.jpg", "@nico": "nico-96.jpg", "@lina": "lina-96.jpg", "@huerta": "huerta-96.png"}
FECHA_CIFRAS = "sept. de 2026"


class PiezaVetada(Exception):
    pass


def inventario() -> list[dict]:
    salida = subprocess.run(["node", str(AQUI / "inventario.mjs")], capture_output=True, text=True, check=True)
    return json.loads(salida.stdout)


def publicas(items: list[dict]) -> list[dict]:
    """Solo lo que lleva ficha `web` y no está vetado con publico:false."""
    return [i for i in items if "web" in i and i.get("publico") is not False]


def por_id(items: list[dict]) -> dict[str, dict]:
    return {i["id"]: i for i in publicas(items)}


def autorizada(clave: str, permitidas: dict[str, dict]) -> dict:
    if clave not in permitidas:
        raise PiezaVetada(f"«{clave}» se nombra en la página, pero el inventario no la deja publicar")
    return permitidas[clave]


def sin_permiso(items: list[dict]) -> list[dict]:
    return [i for i in publicas(items) if i["web"].get("permiso")]


def en_orden(items: list[dict], primeras: list[str]) -> list[dict]:
    puesto = {g: n for n, (g, _) in enumerate(GRUPOS)}
    delante = [next(i for i in items if i["id"] == p) for p in primeras]
    resto = [i for i in items if i["id"] not in primeras]
    return delante + sorted(resto, key=lambda i: puesto[i["web"]["g"]])


def llano(texto: str) -> str:
    """Para buscar sin tildes, mayúsculas ni signos: lo mismo que `llano` en buscar.js."""
    partes = unicodedata.normalize("NFD", texto.lower())
    sin_tildes = "".join(c for c in partes if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", sin_tildes).strip()


def estado(w: dict) -> str:
    if "cifra" in w:
        return f'{w["cifra"]}, {FECHA_CIFRAS}'
    texto = ESTADOS[w["e"]]
    return f"{CLASES[w['g']]}, {texto[0].lower()}{texto[1:]}" if w["g"] in CLASES else texto


def imagen(w: dict, rutas: dict[str, str]) -> str:
    clave = w.get("img")
    if not clave:
        return ""
    if clave in RETRATOS:
        return f'<img class="mini cara" data-src="{rutas[RETRATOS[clave]]}" width="96" height="96" alt="">'
    return f'<img class="mini" data-src="{rutas[f"cat-{clave}.webp"]}" width="1120" height="700" alt="">'


def fila(item: dict, n: int, rutas: dict[str, str], flecha: str, sinonimos: dict[str, str]) -> str:
    w, url = item["web"], item.get("url")
    grupo = dict(GRUPOS)[w["g"]]
    busca = llano(" ".join((w["n"], w["de"], w["l"], grupo, sinonimos.get(w["de"], ""))))
    dentro = (f'{imagen(w, rutas)}<span class="que"><b>{html.escape(w["n"])}</b><span>{html.escape(w["l"])}</span></span>'
              f'<span class="est"><b>{html.escape(w["de"])}</b> {html.escape(estado(w))}</span>')
    cuerpo = (f'<a class="fila" href="{html.escape(url)}" target="_blank" rel="noopener">{dentro}{flecha}</a>' if url
              else f'<div class="fila">{dentro}</div>')
    tarde = ' class="tarde"' if n >= AL_PRINCIPIO else ""
    return f'<li data-g="{w["g"]}" data-b="{html.escape(busca)}"{tarde}>{cuerpo}</li>'


def filtros(items: list[dict]) -> str:
    cuenta = {g: sum(i["web"]["g"] == g for i in items) for g, _ in GRUPOS}
    botones = [("", "Todo", len(items))] + [(g, nombre, cuenta[g]) for g, nombre in GRUPOS]
    return "".join(f'<button type="button" data-g="{g}" aria-pressed="{"false" if g else "true"}">{nombre} <span>{n}</span></button>'
                   for g, nombre, n in botones)


def cliente(c: dict, rutas: dict[str, str], flecha: str) -> str:
    return (f'<li><img data-src="{rutas[c["foto"]]}" width="96" height="96" alt="" decoding="async"><div class="quien"><h3>{html.escape(c["n"])}</h3>'
            f'<p>{html.escape(c["q"])}</p></div><p class="hecho">{html.escape(c["hicimos"])}</p>'
            f'<a href="{html.escape(c["url"])}" target="_blank" rel="noopener" aria-label="{html.escape(c["n"])}: ver su {c["ver"]}">Ver su {c["ver"]}{flecha}</a></li>')


def testimonio(t: dict, rutas: dict[str, str]) -> str:
    nombre = html.escape(t["n"])
    return (f'<figure class="voz"><button type="button" class="video" data-loom="{t["id"]}" aria-label="Ver el video de {nombre}, dura {t["d"]}">'
            f'<img data-src="{rutas[t["foto"]]}" width="270" height="480" alt="" decoding="async">'
            f'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.500v13l10.500-6.500Z"/></svg></button>'
            f'<blockquote><p>«{html.escape(t["dice"])}»</p><footer><b>{nombre}</b> <span>{html.escape(t["q"])}. Video de {t["d"]}</span></footer></blockquote></figure>')
