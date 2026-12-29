"""Qué piezas del inventario salen a la calle. Se ejecuta con: python3 -m unittest"""
import html
import re
import unittest

import catalogo
import construir


class Catalogo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.items = catalogo.inventario()
        cls.publicas = catalogo.publicas(cls.items)
        cls.rutas = construir.rutas_locales()
        cls.pagina = construir.marcado(cls.rutas)

    def test_solo_sale_lo_que_tiene_ficha_publica(self):
        self.assertTrue(self.publicas)
        for i in self.publicas:
            self.assertIn("web", i)
            self.assertIsNot(i.get("publico"), False)

    def test_una_pieza_vetada_no_sale_aunque_tenga_ficha(self):
        vetada = {**self.publicas[0], "publico": False}
        self.assertEqual(catalogo.publicas([vetada]), [])

    def test_nada_de_lo_interno_llega_a_la_pagina(self):
        """Lo vetado no aparece en ningún sitio; lo que no tiene ficha, al menos no en el catálogo."""
        permitidas = {i.get("url", "").rstrip("/") for i in self.publicas}
        lista = self.pagina.split('id="catalogo"')[1].split('class="noche cierre"')[0]
        for i in self.items:
            url = i.get("url", "").rstrip("/")
            if i in self.publicas or not url or url in permitidas:
                continue
            donde = self.pagina if i.get("publico") is False else lista
            self.assertFalse(f'"{url}"' in donde or f'"{url}/"' in donde, i["id"])

    def test_lo_vetado_no_se_nombra(self):
        """Los nombres salen del inventario, que no está en el repositorio público."""
        vetadas = [i["name"] for i in self.items if i.get("publico") is False]
        self.assertTrue(vetadas)
        pagina = catalogo.llano(html.unescape(self.pagina))
        for nombre in vetadas:
            self.assertNotIn(catalogo.llano(nombre), pagina)

    def test_ninguna_ruta_del_mac(self):
        self.assertNotRegex(self.pagina, r"/Users/|file://|localhost|127\.0\.0\.1")
        for i in self.items:
            if i.get("path"):
                self.assertNotIn(i["path"], self.pagina, i["id"])

    def test_el_buscador_solo_guarda_texto_publico(self):
        for i in self.publicas:
            w, fila = i["web"], catalogo.fila(i, 0, self.rutas, "", construir.CONTENIDO["sinonimos"])
            visible = catalogo.llano(" ".join((w["n"], w["de"], w["l"], dict(catalogo.GRUPOS)[w["g"]], construir.CONTENIDO["sinonimos"].get(w["de"], ""))))
            busca = html.unescape(re.search(r'data-b="([^"]*)"', fila)[1])
            self.assertLessEqual(set(busca.split()), set(visible.split()), i["id"])

    def test_cada_ficha_esta_completa(self):
        for i in self.publicas:
            w = i["web"]
            self.assertIn(w["g"], dict(catalogo.GRUPOS), i["id"])
            self.assertIn(w["e"], catalogo.ESTADOS, i["id"])
            self.assertTrue(w["n"] and w["l"] and w["de"], i["id"])

    def test_en_desarrollo_no_lleva_enlace_y_lo_demas_si(self):
        for i in self.publicas:
            if i["web"]["e"] == "desarrollo":
                self.assertNotIn("<a ", catalogo.fila(i, 0, self.rutas, "", construir.CONTENIDO["sinonimos"]), i["id"])
            else:
                self.assertRegex(i.get("url", ""), r"^https://", i["id"])

    def test_salen_todas_y_ninguna_dos_veces(self):
        filas = re.findall(r'<li data-g="', self.pagina)
        self.assertEqual(len(filas), len(self.publicas))
        self.assertEqual(len({i["id"] for i in self.publicas}), len(self.publicas))
        trabajos = [i for i in self.publicas if i["web"]["g"] != "canal"]
        self.assertIn(f"{len(trabajos)} páginas", self.pagina)


if __name__ == "__main__":
    unittest.main()
