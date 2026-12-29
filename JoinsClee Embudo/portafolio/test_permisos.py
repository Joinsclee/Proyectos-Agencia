"""El freno de publicación, con piezas simuladas: no depende de qué permisos falten hoy. python3 -m unittest"""
import copy
import unittest

import catalogo
import construir

RUTAS = construir.rutas_locales()


def simulado(**cambios) -> list[dict]:
    """El inventario real sin permisos pendientes, y con los cambios que pida la prueba: {id: {campo: valor}}."""
    items = copy.deepcopy(catalogo.inventario())
    for i in items:
        i.get("web", {}).pop("permiso", None)
        i.update(cambios.get(i["id"].replace("-", "_"), {}))
    return items


class Freno(unittest.TestCase):
    def test_un_sector_vetado_desaparece_de_la_portada_y_del_catalogo(self):
        items = simulado(demo_app_gimnasio={"publico": False})
        pagina = construir.marcado(RUTAS, items)
        self.assertNotIn("prototipos-nicho.vercel.app/gimnasio", pagina)
        self.assertNotIn("gimnasio-cliente.webp", pagina)
        self.assertIn("taller-cliente.webp", pagina)

    def test_un_caso_vetado_impide_construir(self):
        with self.assertRaises(catalogo.PiezaVetada):
            construir.marcado(RUTAS, simulado(sw_folio={"publico": False}))

    def test_una_pieza_vetada_que_se_nombra_en_un_cliente_impide_construir(self):
        with self.assertRaises(catalogo.PiezaVetada):
            construir.marcado(RUTAS, simulado(sw_matriz={"publico": False}))

    def test_un_permiso_pendiente_frena_aunque_la_direccion_lleve_y_comercial(self):
        items = simulado(proto_edge={"url": "https://ejemplo.com/?a=1&b=2"})
        construir.exige_permisos(items)
        next(i for i in items if i["id"] == "proto-edge")["web"]["permiso"] = "Ana: usar la demo"
        with self.assertRaises(construir.FaltaPermiso):
            construir.exige_permisos(items)

    def test_un_enlace_que_no_sale_del_inventario_se_detecta(self):
        items = simulado()
        limpia = construir.marcado(RUTAS, items)
        self.assertEqual(construir.enlaces_ajenos(limpia, items), [])
        colado = limpia + '<a href="https://secreto.ejemplo.com/?a=1&amp;b=2">x</a>'
        self.assertEqual(construir.enlaces_ajenos(colado, items), ["https://secreto.ejemplo.com/?a=1&b=2"])

    def test_la_nota_del_permiso_no_se_publica(self):
        items = simulado()
        next(i for i in items if i["id"] == "proto-edge")["web"]["permiso"] = "nota interna de prueba"
        self.assertNotIn("nota interna de prueba", construir.marcado(RUTAS, items))


class Imagenes(unittest.TestCase):
    def test_solo_pide_al_cdn_las_que_usa(self):
        usadas = construir.usadas(simulado())
        self.assertIn("taller-cliente.webp", usadas)
        self.assertNotIn("caso-noche.webp", usadas)
        cdn = {n: f"https://assets.cdn.filesafe.space/x/{n}" for n in usadas}
        self.assertEqual(set(construir.rutas_cdn(cdn, usadas)), usadas)

    def test_se_niega_si_falta_una(self):
        with self.assertRaises(construir.FaltanImagenes):
            construir.rutas_cdn({}, {"logo-blanco.png"})


if __name__ == "__main__":
    unittest.main()
