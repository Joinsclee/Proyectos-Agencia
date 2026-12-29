#!/usr/bin/env python3
"""Sube a la biblioteca de medios de JoinsClee, en GoHighLevel, las imágenes que usa el portafolio.

    python3 subir.py            # ensayo: dice qué subiría, sin tocar nada
    python3 subir.py --subir    # crea la carpeta, sube lo que falta y apunta las direcciones en cdn.json

La clave sale de ~/.ghl/tokens.env y no se imprime. El CDN guarda copia un año: una imagen que cambia se sube con otro nombre.
"""
import concurrent.futures
import hashlib
import json
import pathlib
import subprocess
import sys

import catalogo
import construir

AQUI = pathlib.Path(__file__).parent
CDN = AQUI / "cdn.json"
CLAVES = pathlib.Path.home() / ".ghl/tokens.env"
API = "https://services.leadconnectorhq.com/medias"
CARPETA = "Portafolio JoinsClee"
A_LA_VEZ = 4
TIPOS = {".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png"}


class FalloDeSubida(Exception):
    pass


def leer_cdn() -> dict[str, dict]:
    return json.loads(CDN.read_text(encoding="utf-8")) if CDN.exists() else {}


def huellas() -> dict[str, str]:
    """Cada imagen que sale en la página, con la huella de su contenido."""
    rutas = construir.rutas_locales()
    return {n: hashlib.sha256((AQUI / rutas[n]).read_bytes()).hexdigest()[:10] for n in sorted(construir.usadas(catalogo.inventario()))}


def vigentes(cdn: dict[str, dict], actuales: dict[str, str]) -> dict[str, str]:
    return {n: cdn[n]["url"] for n, h in actuales.items() if cdn.get(n, {}).get("huella") == h}


def pendientes(cdn: dict[str, dict], actuales: dict[str, str]) -> list[str]:
    listas = vigentes(cdn, actuales)
    return [n for n in actuales if n not in listas]


def nombre_en_ghl(nombre: str, huella: str) -> str:
    ruta = pathlib.Path(nombre)
    return f"portafolio-{ruta.stem}-{huella}{ruta.suffix}"


def direccion(respuesta: str) -> str:
    try:
        url = json.loads(respuesta).get("url", "")
    except (json.JSONDecodeError, AttributeError) as error:
        raise FalloDeSubida(f"Respuesta que no se entiende: {respuesta[:120]!r}") from error
    if not url.startswith("https://"):
        raise FalloDeSubida(f"GoHighLevel no devolvió una dirección: {respuesta[:160]}")
    return url


def claves() -> tuple[str, str]:
    pares = dict(linea.split("=", 1) for linea in CLAVES.read_text(encoding="utf-8").splitlines() if "=" in linea and not linea.startswith("#"))
    limpio = {k.replace("export ", "").strip(): v.strip().strip("\"'") for k, v in pares.items()}
    return limpio["GHL_PIT_JOINSCLEE"], limpio["GHL_LOC_JOINSCLEE"]


def curl(clave: str, *argumentos: str) -> str:
    """La clave entra por la entrada estándar para que no se vea en la lista de procesos."""
    cabeceras = f'header = "Authorization: Bearer {clave}"\nheader = "Version: 2021-07-28"\n'
    r = subprocess.run(["curl", "-sS", "--max-time", "60", "-K", "-", *argumentos], input=cabeceras, capture_output=True, text=True)
    if r.returncode:
        raise FalloDeSubida(r.stderr.strip())
    return r.stdout


def crear_carpeta(clave: str, subcuenta: str) -> str:
    cuerpo = json.dumps({"altId": subcuenta, "altType": "location", "name": CARPETA})
    respuesta = curl(clave, "-X", "POST", f"{API}/folder", "-H", "Content-Type: application/json", "--data", cuerpo)
    datos = json.loads(respuesta)
    carpeta = datos.get("_id") or datos.get("id")
    if not carpeta:
        raise FalloDeSubida(f"No se creó la carpeta: {respuesta[:160]}")
    return carpeta


def sube(clave: str, carpeta: str, nombre: str, huella: str, ruta: pathlib.Path) -> str:
    url = direccion(curl(clave, "-X", "POST", f"{API}/upload-file", "-F", f"file=@{ruta};type={TIPOS[ruta.suffix]}",
                         "--form-string", "hosted=false", "--form-string", "fileUrl=", "--form-string", f"parentId={carpeta}",
                         "--form-string", f"name={nombre_en_ghl(nombre, huella)}"))
    estado = subprocess.run(["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "30", url], capture_output=True, text=True).stdout
    if estado != "200":
        raise FalloDeSubida(f"{nombre}: subida, pero su dirección responde {estado}")
    return url


def main() -> int:
    cdn, actuales, rutas = leer_cdn(), huellas(), construir.rutas_locales()
    faltan = pendientes(cdn, actuales)
    peso = sum((AQUI / rutas[n]).stat().st_size for n in faltan) / 1e6
    print(f"{len(actuales)} imágenes en la página, {len(faltan)} por subir ({peso:.1f} MB)")
    if "--subir" not in sys.argv or not faltan:
        return 0
    clave, subcuenta = claves()
    carpeta = cdn.get("_carpeta", {}).get("id") or crear_carpeta(clave, subcuenta)
    cdn = {**cdn, "_carpeta": {"id": carpeta}}
    fallos = []
    with concurrent.futures.ThreadPoolExecutor(A_LA_VEZ) as cola:
        tareas = {cola.submit(sube, clave, carpeta, n, actuales[n], AQUI / rutas[n]): n for n in faltan}
        for tarea in concurrent.futures.as_completed(tareas):
            nombre = tareas[tarea]
            try:
                cdn = {**cdn, nombre: {"url": tarea.result(), "huella": actuales[nombre]}}
            except FalloDeSubida as error:
                fallos.append(f"{nombre}: {error}")
            CDN.write_text(json.dumps(cdn, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(faltan) - len(fallos)} subidas, {len(fallos)} con fallo")
    print("\n".join(fallos))
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
