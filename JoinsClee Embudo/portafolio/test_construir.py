"""Lo que decide qué se publica. Se ejecuta con: python3 -m unittest -v"""
import re
import unittest

import catalogo
import construir


class Bloque(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = construir.bloque(construir.rutas_locales())

    def test_lo_vetado_no_se_nombra_en_el_bloque(self):
        pagina = catalogo.llano(self.html)
        for i in catalogo.inventario():
            if i.get("publico") is False:
                self.assertNotIn(catalogo.llano(i["name"]), pagina)

    def test_sin_comentarios_internos(self):
        self.assertNotIn("<!--", self.html)
        self.assertNotIn("/*", self.html)

    def test_sin_marcas_por_rellenar(self):
        self.assertNotRegex(self.html, r"\{\{[\w:-]+\}\}")

    def test_todos_los_negocios_tienen_sus_dos_pantallas(self):
        for n in construir.CONTENIDO["negocios"]:
            for lado in ("cliente", "equipo"):
                self.assertIn(f"{n['id']}-{lado}.webp", self.html)

    def test_enlaces_https_y_ninguno_local(self):
        enlaces = re.findall(r'<a [^>]*href="([^"]+)"', construir.marcado(construir.rutas_locales()))
        self.assertTrue(enlaces)
        for e in enlaces:
            self.assertRegex(e, r"^(https://|#)")

    def test_la_llamada_va_directa_a_la_agenda(self):
        self.assertIn(construir.CONTENIDO["agenda"], self.html)


class ParaGHL(unittest.TestCase):
    def test_se_niega_si_falta_una_imagen_en_el_cdn(self):
        with self.assertRaises(construir.FaltanImagenes):
            construir.rutas_cdn({"logo-blanco.png": "https://assets.cdn.filesafe.space/x/logo.png"}, construir.usadas(catalogo.inventario()))

    def test_con_todas_no_queda_ninguna_ruta_relativa(self):
        usadas = construir.usadas(catalogo.inventario())
        cdn = {n: f"https://assets.cdn.filesafe.space/x/{n}" for n in usadas}
        rutas = re.findall(r'(?:src|data-src)="([^"]+)"', construir.marcado(construir.rutas_cdn(cdn, usadas)))
        self.assertGreater(len(rutas), 16)
        for r in rutas:
            self.assertTrue(r.startswith("https://"), r)

    def test_sin_javascript_queda_presentacion_y_reserva(self):
        antes = construir.bloque(construir.rutas_locales()).split("<script>")[0]
        self.assertIn("¿Qué negocio tienes?", antes)
        self.assertIn(construir.CONTENIDO["agenda"], antes)


if __name__ == "__main__":
    unittest.main()
