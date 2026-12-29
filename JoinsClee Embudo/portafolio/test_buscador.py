"""El buscador, con la misma función que usa la página. python3 -m unittest"""
import html
import json
import pathlib
import re
import subprocess
import unittest

import catalogo
import construir

AQUI = pathlib.Path(__file__).parent
CONSULTAS = ["Taller", "reservas", "jabones", "consultorio", "arquitecto", "arquitectos", "escuela de conducción", "latonería",
             "páginas de venta", "GIMNASIOS", "psicóloga", "contador", "hotel", "finca raíz", "¿jabón?", "autoescuela"]


def cuantas(consultas: list[str]) -> dict[str, int]:
    pagina = construir.marcado(construir.rutas_locales())
    textos = [html.unescape(t) for t in re.findall(r'data-b="([^"]*)"', pagina)]
    codigo = (AQUI / "buscar.js").read_text(encoding="utf-8") + """
      const {textos, consultas} = JSON.parse(require('fs').readFileSync(0, 'utf8'));
      console.log(JSON.stringify(Object.fromEntries(consultas.map(c => [c, textos.filter(t => coincide(t, palabrasDe(c))).length]))));"""
    datos = json.dumps({"textos": textos, "consultas": consultas})
    return json.loads(subprocess.run(["node", "-e", codigo], input=datos, capture_output=True, text=True, check=True).stdout)


class Buscador(unittest.TestCase):
    def test_lo_que_escribiria_un_cliente_encuentra_algo(self):
        for consulta, n in cuantas(CONSULTAS).items():
            self.assertGreater(n, 0, consulta)

    def test_lo_que_no_existe_da_cero_y_lo_vacio_da_todo(self):
        r = cuantas(["zzz", "submarino", "de la", " "])
        total = len(catalogo.publicas(catalogo.inventario()))
        self.assertEqual((r["zzz"], r["submarino"], r["de la"], r[" "]), (0, 0, total, total))


if __name__ == "__main__":
    unittest.main()
