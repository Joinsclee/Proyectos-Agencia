"""Qué imágenes se suben y cuáles se dan por buenas. No toca la red. python3 -m unittest"""
import unittest

import subir


class Subida(unittest.TestCase):
    def test_una_imagen_cambiada_se_vuelve_a_subir_con_otro_nombre(self):
        self.assertEqual(subir.vigentes({"a.webp": {"url": "https://x/a", "huella": "viejo"}}, {"a.webp": "nuevo"}), {})
        self.assertNotEqual(subir.nombre_en_ghl("a.webp", "1111"), subir.nombre_en_ghl("a.webp", "2222"))

    def test_lo_ya_subido_no_se_repite(self):
        cdn = {"a.webp": {"url": "https://x/a", "huella": "h1"}}
        self.assertEqual(subir.pendientes(cdn, {"a.webp": "h1", "b.webp": "h2"}), ["b.webp"])

    def test_solo_entran_las_que_usa_la_pagina(self):
        self.assertNotIn("caso-clee.webp", subir.huellas())
        self.assertIn("radar-ficha.webp", subir.huellas())

    def test_una_respuesta_sin_direccion_segura_es_un_fallo(self):
        for mala in ("", "<html>", '{"message":"Unauthorized"}', '{"url":"http://x/a.webp"}'):
            with self.assertRaises(subir.FalloDeSubida):
                subir.direccion(mala)
        self.assertEqual(subir.direccion('{"url":"https://x/a.webp"}'), "https://x/a.webp")


if __name__ == "__main__":
    unittest.main()
