#!/usr/bin/env python3
"""Saca de las capturas originales los recortes de la portada, en WebP.

    python3 recortar.py            # escribe capturas/<pieza>-<lado>.webp
    python3 recortar.py --prueba x.jpg  # hoja con los aros dibujados, para revisar
"""
import json
import pathlib
import sys

from PIL import Image, ImageDraw

AQUI = pathlib.Path(__file__).parent
DATOS = json.loads((AQUI / "recortes.json").read_text(encoding="utf-8"))
ANCHO_PANTALLA = {"cliente": 390, "equipo": 1440, "muro": 1440}
CALIDAD = 82


def caja_de(pieza: str, lado: str) -> dict:
    return (DATOS["radar"] if pieza == "radar" else DATOS["piezas"][pieza])[lado]


def recorte(pieza: str, lado: str) -> Image.Image:
    medida, caja = DATOS[lado], caja_de(pieza, lado)
    original = Image.open(AQUI / "capturas/originales" / f"{pieza}-{lado}.png").convert("RGB")
    escala = original.width / ANCHO_PANTALLA[lado]
    x, y = caja["ventana"]
    if (y + medida["alto"]) * escala > original.height + 1 or (x + medida["ancho"]) * escala > original.width + 1:
        raise ValueError(f"{pieza}-{lado}: el recorte se sale de la captura")
    zona = [round(v * escala) for v in (x, y, x + medida["ancho"], y + medida["alto"])]
    alto = round(medida["salida"] * medida["alto"] / medida["ancho"])
    return original.crop(zona).resize((medida["salida"], alto), Image.LANCZOS)


def aro(pieza: str, lado: str) -> list[float]:
    """El aro en tanto por ciento del recorte: x, y, ancho, alto."""
    medida, caja = DATOS[lado], caja_de(pieza, lado)
    (vx, vy), (x, y, w, h) = caja["ventana"], caja["aro"]
    return [round(100 * v / t, 2) for v, t in
            ((x - vx, medida["ancho"]), (y - vy, medida["alto"]), (w, medida["ancho"]), (h, medida["alto"]))]


def recorte_movil(pieza: str) -> Image.Image:
    """La misma lista del equipo en su celular, a tres píxeles por punto."""
    caja = DATOS["piezas"][pieza]["equipo_movil"]
    (x, y), (ancho, alto) = caja["ventana"], caja["medida"]
    original = Image.open(AQUI / "capturas/originales" / f"{pieza}-equipo-movil.png").convert("RGB")
    escala = original.width / ANCHO_PANTALLA["cliente"]
    return original.crop([round(v * escala) for v in (x, y, x + ancho, y + alto)]).resize((ancho * 3, alto * 3), Image.LANCZOS)


def aro_movil(pieza: str) -> list[float]:
    caja = DATOS["piezas"][pieza]["equipo_movil"]
    (vx, vy), (ancho, alto), (x, y, w, h) = caja["ventana"], caja["medida"], caja["aro"]
    return [round(100 * v / t, 2) for v, t in ((x - vx, ancho), (y - vy, alto), (w, ancho), (h, alto))]


def aro_caso(nombre: str) -> list[float]:
    caso = DATOS["casos"][nombre]
    (ancho, alto), (x, y, w, h) = caso["medida"], caso["aro"]
    return [round(100 * v / t, 2) for v, t in ((x, ancho), (y, alto), (w, ancho), (h, alto))]


def imagen_caso(nombre: str) -> Image.Image:
    """Los originales de los casos ya vienen recortados a su medida: solo cambia el tamaño."""
    caso = DATOS["casos"][nombre]
    ancho, alto = caso["medida"]
    original = Image.open(AQUI / "capturas/originales" / f"{nombre}.png").convert("RGB")
    return original.resize((caso["salida"], round(caso["salida"] * alto / ancho)), Image.LANCZOS)


def prueba(salida: str) -> None:
    hoja = Image.new("RGB", (4 * 850, 2 * 420), "#333")
    for i, pieza in enumerate(DATOS["piezas"]):
        x0, y0 = (i % 4) * 850, (i // 4) * 420
        for lado, dx, alto in (("cliente", 0, 410), ("equipo", 256, 400)):
            im = recorte(pieza, lado)
            px, py, w, h = aro(pieza, lado)
            caja = [px * im.width / 100, py * im.height / 100, (px + w) * im.width / 100, (py + h) * im.height / 100]
            ImageDraw.Draw(im).rounded_rectangle(caja, 14, outline="#E3A046", width=max(4, im.width // 220))
            im.thumbnail((590, alto))
            hoja.paste(im, (x0 + dx, y0))
    hoja.save(salida, quality=88)


if __name__ == "__main__":
    if "--prueba" in sys.argv:
        prueba(sys.argv[-1])
    else:
        imagenes = {f"{p}-{lado}": recorte(p, lado) for p in DATOS["piezas"] for lado in ("cliente", "equipo")}
        imagenes.update({f"{p}-equipo-movil": recorte_movil(p) for p, d in DATOS["piezas"].items() if "equipo_movil" in d})
        imagenes["radar-muro"] = recorte("radar", "muro")
        imagenes["radar-ficha"] = Image.open(AQUI / "capturas/originales/radar-ficha.png").convert("RGBA")
        imagenes.update({f"caso-{n}": imagen_caso(n) for n in DATOS["casos"]})
        for nombre, imagen in imagenes.items():
            destino = AQUI / "capturas" / f"{nombre}.webp"
            imagen.save(destino, quality=CALIDAD, method=6)
            print(destino.name, imagen.size, round(destino.stat().st_size / 1024), "KB")
