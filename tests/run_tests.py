"""Pruebas automáticas. Uso: python tests/run_tests.py"""
import io, json, sys, zipfile, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import sepa_fetch as sf, build_data as bd, online_fetch as of

STORES = json.loads((ROOT / "data/stores.json").read_text(encoding="utf-8"))["stores"]

PH = ("id_comercio|id_bandera|id_sucursal|id_producto|productos_ean|productos_descripcion|productos_cantidad_presentacion|"
      "productos_unidad_medida_presentacion|productos_marca|productos_precio_lista|productos_precio_referencia|"
      "productos_cantidad_referencia|productos_unidad_medida_referencia|productos_precio_unitario_promo1|"
      "productos_leyenda_promo1|productos_precio_unitario_promo2|productos_leyenda_promo2")


def fake_zip(path):
    """Arma un SEPA en miniatura: Coto con 3 sucursales (2 en CABA, 1 en Córdoba) y una cadena que no seguimos."""
    def comercio(idc, bandera, sucs, prods):
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("comercio.csv", f"id_comercio|id_bandera|comercio_cuit|comercio_razon_social|comercio_bandera_nombre\n{idc}|1|1|X|{bandera}\nÚltima actualización: 2026-11-07\n")
            z.writestr("sucursales.csv", "id_comercio|id_bandera|id_sucursal|sucursales_nombre|sucursales_provincia\n" +
                       "".join(f"{idc}|1|{s}|S{s}|{p}\n" for s, p in sucs))
            z.writestr("productos.csv", PH + "\n" + "".join(r + "\n" for r in prods))
        return b.getvalue()
    coto = comercio("10", "COTO CICSA", [("1", "AR-C"), ("2", "AR-B"), ("3", "AR-X")], [
        "10|1|1|a|7790000000011|Leche Entera 1 L|1|lt|La Serenisima|1800|1800|1|lt|900|2x1||",
        "10|1|2|a|7790000000011|Leche Entera 1 L|1|lt|La Serenisima|1900|1900|1|lt|950|2x1||",
        "10|1|3|a|7790000000011|Leche Entera 1 L|1|lt|La Serenisima|100|100|1|lt|||",      # Córdoba: se ignora
        "10|1|1|b|7790000000028|Yerba 1 Kg|1|kg|Playadito|5000|5000|1|kg|||",              # 1 sola sucursal: no se publica
        "10|1|1|c|0|Pan del dia|1|un|Coto|900|900|1|un|||",                                  # sin EAN: no se compara
    ])
    otra = comercio("99", "OTRA CADENA", [("1", "AR-C")], ["99|1|1|a|7790000000011|Leche|1|lt|X|10|10|1|lt|||"])
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("__MACOSX/sepa_sabado/._coto.zip", b"no es un zip")    # archivo oculto de macOS
        z.writestr("sepa_sabado/roto.zip", b"PK\x03\x04 truncado")        # zip dañado: se saltea
        z.writestr("sepa_sabado/coto.zip", coto)
        z.writestr("sepa_sabado/otra.zip", otra)


def test_sepa_resumen():
    with tempfile.TemporaryDirectory() as t:
        p = Path(t) / "s.zip"; fake_zip(p)
        items = sf.summarize(p, STORES)
    assert len(items) == 1, items
    it = items[0]
    assert it["store"] == "coto" and it["ean"] == "7790000000011"
    assert it["price"] == 1850 and it["price_min"] == 1800 and it["price_max"] == 1900 and it["branches"] == 2
    assert it["promo"]["txt"] == "2x1" and it["promo"]["pu"] == 925


def test_diarco_barrio_y_mayorista():
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("comercio.csv", "id_comercio|id_bandera|comercio_bandera_nombre\n5|1|DIARCO\n")
        z.writestr("sucursales.csv", "id_comercio|id_bandera|id_sucursal|sucursales_nombre|sucursales_provincia\n"
                   "5|1|1|DIARCO BARRIO RAMOS|AR-B\n5|1|2|DIARCO BARRIO MORON|AR-B\n5|1|3|DIARCO MAYORISTA LANUS|AR-B\n5|1|4|DIARCO AVELLANEDA|AR-B\n")
        z.writestr("productos.csv", PH + "\n" + "".join(f"5|1|{i}|a|7790000000011|Leche 1 L|1|lt|X|{p}|{p}|1|lt|||\n" for i, p in [(1, 2000), (2, 2100), (3, 1500), (4, 1600)]))
    with tempfile.TemporaryDirectory() as t:
        path = Path(t) / "s.zip"
        with zipfile.ZipFile(path, "w") as z:
            z.writestr("diarco.zip", b.getvalue())
        items = {i["store"]: i for i in sf.summarize(path, STORES)}
    assert items["diarcobarrio"]["price"] == 2050 and items["diarco"]["price"] == 1550, items


def test_diarco_se_completa_en_la_base_de_mayoristas():
    """Diarco Mayorista informa en la base de mayoristas. Si el archivo más nuevo no lo trae, se lo busca en los días
    anteriores de ESA base (el 20/12/2026 quedó en 0 porque se lo buscaba en la de supermercados)."""
    st = {s["id"]: s for s in STORES}
    assert st["diarco"].get("sepa_base") == "mayoristas"
    for s in STORES:   # toda cadena que solo informa como mayorista tiene que estar en la base de mayoristas
        if s["id"] in ("diarco", "maxiconsumo", "nini", "yaguar", "vital"):
            assert s.get("sepa_base") == "mayoristas", s["id"]


def test_formato_real_sepa():
    """Formato real: el código de barras va en id_producto y productos_ean es 1 (EAN) o 0 (código interno)."""
    r = {"id_producto": "7790580136260", "productos_ean": "1"}
    assert sf.barcode(r) == "7790580136260"
    assert sf.barcode({"id_producto": "0000000003136", "productos_ean": "0"}) is None
    assert sf.qty_from_name("ENERGIZ MONSTER ANANA 473 cc") == ("473", "CC")
    assert bd.size_of({"qty": 0.27, "unit": "gr.", "name": "jabon REXONA 3x90g PAS-270-gr."}) == (0.27, "kg")
    assert bd.size_of({"qty": 1, "unit": "uni", "name": "BASTONITOS KRACHITOS X 60 GRS"}) == (0.06, "kg")
    assert bd.nice_name("ALIM.P/GATOS SAB.CARNE WHISKAS BSA 8 KGM").startswith("Alim.p/gatos")
    assert bd.classify("NOODLES SABOR POLLO PICANTE KNORR X 72 GRS") == "almacen"
    assert bd.classify("ALIM.P/GATOS ADULTOS CARNE Y POLLO CAT CHOW BSA 8 KGM") == "bebes_mascotas"
    assert bd.classify("JABON E/POLVO MATIC FRAG.ROSAS GRANBY PAQ 3 KGM") == "limpieza"


def test_unidades_y_promos():
    assert bd.base_qty(500, "g") == (0.5, "kg") and bd.base_qty(2.25, "lt") == (2.25, "l") and bd.base_qty(900, "cc") == (0.9, "l")
    assert bd.promo_min_qty("3x2") == 3 and bd.promo_min_qty("Llevando 2, la 2da al 70%") == 2 and bd.promo_min_qty("2do al 50%") == 2
    assert bd.promo_min_qty("25% de descuento") == 1


def test_packs_y_bultos():
    q = bd.qty_from_name
    assert q("Aceite Gulf Max 15w 40 x 1l") == (1.0, "l")             # viscosidad, no pack
    assert q("Ades Anana Multi10 12x1l") == (1.0, "l")                 # bulto de mayorista: precio por unidad
    assert q("Grisines Sésamo RIERA 20 X 160g") == (160.0, "g")
    assert q("Prot Sol Rayito Fp50 X100g") == (100.0, "g")             # factor de protección
    assert q("Pimienta Jamaica 1854 x50gr")[0] == 50.0                 # marca, no cantidad
    assert q("Jabon Rexona 3x90g") == (270.0, "g")                     # pack chico: se suma
    assert q("Sapito 24x10gr") == (240.0, "gr")
    assert q("Sal Fina Sobre 1000 x 0.5 grm") == (500.0, "grm")
    assert bd.sin_bulto_en_nombre("Yerba Playadito 10x500g", 10) == "Yerba Playadito 500g"
    assert bd.sin_bulto_en_nombre("Fernet 1882 x 750cc", 10) == "Fernet 1882 x 750cc"


def test_promos_cantidad_minima():
    assert bd.promo_min_qty("$1049 desde 12 un") == 12
    assert bd.promo_min_qty("LLeva 4 Paga 3") == 4
    assert "antidad" not in bd.clean_promo_txt("Paga solo Cantidad maxima 0.00 UN")


def test_categorias():
    assert bd.classify("Detergente Magistral limón 500 ml") == "limpieza"
    assert bd.classify("Desodorante Rexona aerosol") == "perfumeria"
    assert bd.classify("Pañales Pampers G") == "bebes_mascotas"
    assert bd.classify("Yerba mate Playadito 1 kg") == "almacen"
    assert bd.classify("Leche entera 1 l") == "lacteos"



def test_electro_y_hogar():
    # pedido del 14/12/2026: los electrodomésticos van aparte del súper, en «Electro y hogar»
    import electro as el
    assert el.rubro("Heladera Gafa 282l Hgf358afb Blanca") == "e-heladeras"
    assert el.rubro("Aire Acond Split Rca Inverter 3300w") == "e-aires"          # antes caía en Perfumería
    assert el.rubro("Lavarropas Cs Whirlpool 6.5k Wwi06 Silver.") == "e-lavado"   # antes caía en Limpieza
    assert el.rubro("Smart Tv 43 Noblex Roku Fhd Db43x3100") == "e-tv"
    assert el.rubro("Celular Libre Motorola G15 4gb 128gb") == "e-tecno"
    assert el.rubro("Lavavajillas Magistral Limón 500 ml") is None             # el detergente sigue en el súper
    assert el.rubro("Tableta Milka Aireado Mixto 25 g") is None
    assert el.rubro("Molinillo Pimienta Negra 1854", 5000) is None
    assert el.rubro("Cera Depilatoria Microondas Vegetal") is None
    assert el.rubro("Sandwichera Carrefour Tras 1l", 2990) is None              # un táper, no un aparato
    assert el.rubro("Afeitadora Bic Flex", 1416) is None
    d = {"cats": [{"id": "otros"}], "cats_i": ["almacen", "otros"], "O": [[[0, 800000]], [[0, 1500]]],
         "P": {"name": ["Freezer Gafa Fghi202b-m", "Yerba Playadito 1 kg"], "cat": [1, 0]}}
    el._reclasificar_productos(d)
    el._reclasificar_productos(d)   # se puede correr dos veces
    assert [d["cats_i"][i] for i in d["P"]["cat"]] == ["e-heladeras", "almacen"]
    assert [c["id"] for c in d["cats"]][:2] == ["otros", "e-tv"] and len(d["cats"]) == 1 + len(el.RUBROS)

def test_cambio_e_inusual():
    hist = {"dates": [], "series": {}}
    base = {"store": "dia", "ean": "E1", "name": "Aceite 1,5 l", "brand": "N", "qty": 1.5, "unit": "l"}
    for d, p in [("2026-11-05", 4000), ("2026-11-06", 4000), ("2026-11-07", 1500)]:
        snap = {"date": d, "items": [dict(base, price=p)]}
        bd.update_history(hist, snap)
    prods = bd.build(snap, hist, STORES)
    o = prods[0]["offers"][0]
    assert o["chg"]["pct"] == -62.5 and o.get("anom") is True
    assert prods[0]["bu"] == "l"


def test_vtex_precio_online():
    prods = [{"linkText": "yerba-x", "items": [
        {"ean": "7790000000011", "itemId": "123", "images": [{"imageUrl": "https://img/x.jpg"}],
         "sellers": [{"sellerId": "1", "commertialOffer": {"Price": 1799.9, "ListPrice": 2200, "AvailableQuantity": 50}}]},
        {"ean": "7790000000999", "itemId": "9", "sellers": [{"commertialOffer": {"Price": 10, "AvailableQuantity": 0}}]}]}]
    d = of.parse_vtex(prods, "www.tienda.com")
    x = d["7790000000011"]
    assert x["price"] == 1800 and x["list"] == 2200 and x["sku"] == "123" and x["url"] == "https://www.tienda.com/yerba-x/p" and x["img"]
    assert "7790000000999" not in d   # sin stock


def test_precio_online_y_app():
    hist = {"dates": [], "series": {}}
    snap = {"date": "2026-11-08", "items": [
        {"store": "coto", "ean": "E2", "name": "Yerba 1 kg", "brand": "X", "qty": 1, "unit": "kg", "price": 5000, "price_online": 4600},
        {"store": "rappi", "ean": "E2", "name": "Yerba 1 kg", "brand": "X", "qty": 1, "unit": "kg", "price": None, "price_online": 5600}]}
    bd.update_history(hist, snap)
    offers = {o["s"]: o for o in bd.build(snap, hist, STORES)[0]["offers"]}
    assert offers["coto"]["p"] == 5000 and offers["coto"]["po"] == 4600
    assert "p" not in offers["rappi"] and offers["rappi"]["po"] == 5600


def test_historial_base_vieja_online_hoy():
    """Si la base oficial quedó en el 15/11, los precios online leídos el 22/11 van al 22/11 (no pisan el 15/11)."""
    hist = {"dates": ["2026-11-14"], "series": {}}
    snap = {"date": "2026-11-15", "items": [{"ean": "1", "store": "coto", "price": 100},
                                            {"ean": "1", "store": "dia", "price": None, "price_online": 90}]}
    bd.update_history(hist, snap, "2026-11-15")
    snap["items"][1]["price_online"] = 95
    bd.update_history(hist, snap, "2026-11-22")
    assert hist["dates"] == ["2026-11-14", "2026-11-15", "2026-11-22"], hist["dates"]
    assert hist["series"]["1"]["coto"][1] == 100 and len(hist["series"]["1"]["coto"]) == 2   # sucursal: solo su fecha
    assert hist["series"]["1"]["dia"] == [None, 90, 95]                                          # online: cada día el suyo
    manual = {"date": "2026-11-20", "items": [{"ean": "1", "store": "coto", "price": 110}]}
    bd.update_history(hist, manual)   # carga manual de un día anterior: va en su lugar, sin correr los demás
    assert hist["dates"] == ["2026-11-14", "2026-11-15", "2026-11-20", "2026-11-22"], hist["dates"]
    assert hist["series"]["1"]["coto"] == [None, 100, 110] and hist["series"]["1"]["dia"] == [None, 90, None, 95]
    # cada cadena va en la fecha de SUS precios (mayoristas cargados aparte, con otra fecha)
    mix = {"date": "2026-11-20", "fechas": {"coto": "2026-11-20", "makro": "2026-11-21"},
           "items": [{"ean": "1", "store": "coto", "price": 111}, {"ean": "1", "store": "makro", "price": 80}]}
    bd.update_history(hist, mix)
    assert hist["dates"] == ["2026-11-14", "2026-11-15", "2026-11-20", "2026-11-21", "2026-11-22"], hist["dates"]
    assert hist["series"]["1"]["coto"] == [None, 100, 111] and hist["series"]["1"]["makro"] == [None, None, None, 80]
    assert hist["series"]["1"]["dia"] == [None, 90, None, None, 95]
    bd.update_history(hist, {"date": "2026-11-01", "items": [{"ean": "1", "store": "coto", "price": 1}]})   # anterior a todo: no
    assert "2026-11-01" not in hist["dates"]


def test_promos_del_dia():
    """Correo de promos bancarias del día: día de la semana como la web (0 = domingo), vigencia, zona y medios."""
    import datetime as _dt
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    import enviar_avisos as ea
    datos = {"medios": [{"id": "bna", "name": "Banco Nación"}, {"id": "modo", "name": "MODO"}], "formas_pago": {}, "promos": [
        {"id": "a", "medio": "bna", "stores": ["coto"], "dias": [3], "pct": 25, "tope": 10000, "desde": "2026-11-01", "hasta": "2026-11-30"},
        {"id": "b", "medio": "modo", "bancos": ["galicia"], "stores": ["dia", "lejos"], "dias": [3], "pct": 20},
        {"id": "c", "medio": "bna", "stores": ["coto"], "dias": [4], "pct": 30},                          # jueves: no
        {"id": "d", "medio": "bna", "stores": ["coto"], "dias": [3], "pct": 40, "hasta": "2026-11-20"},  # vencida
        {"id": "e", "medio": "anses", "stores": ["coto"], "dias": [3], "pct": 15, "requiere": ["jubilado"]},
        {"id": "f", "medio": "bna", "stores": ["coto"], "dias": [3], "pct": 0, "cuotas": 6}]}           # solo cuotas: no
    tiendas = {"coto": "Coto", "dia": "Día"}
    mie = _dt.date(2026, 11, 25)   # miércoles = 3
    todos = ea.promos_de_hoy(datos, tiendas, [], mie)
    assert [p["id"] for p in todos] == ["a", "b"], [p["id"] for p in todos]   # sin medios: todas menos las con requisitos
    assert todos[1]["stores"] == ["dia"]                                      # solo comercios de la zona
    assert [p["id"] for p in ea.promos_de_hoy(datos, tiendas, ["galicia"], mie)] == ["b"]   # banco que participa en MODO
    assert [p["id"] for p in ea.promos_de_hoy(datos, tiendas, ["anses", "jubilado"], mie)] == ["e"]
    assert ea.promos_de_hoy(datos, tiendas, ["bna"], _dt.date(2026, 11, 26))[0]["id"] == "c"   # jueves
    assert [p["id"] for p in ea.promos_de_hoy(datos, tiendas, [], mie, {"dia"})] == ["b"]   # solo «mis comercios»
    html_, titulo = ea.correo_promos(todos, datos, tiendas, [], mie)
    assert "2 descuentos para hoy miércoles 25/11" in titulo and "25%" in html_ and "Banco Nación" in html_ and "tope $" in html_


def test_nutricion_lectura():
    """Ficha de Jumbo y Open Food Facts -> registro para la web (tabla, ingredientes con abreviaturas, aptitudes)."""
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
    import nutricion as nu
    p = {"Ingredientes": ["'agua carbonatada', 'azúcar', 'jmaf', 'col 150 d', 'aci 338', 'aro', 'edu sucralosa'"],
         "Tabla Nutricional": ["{'basic_unit_name': 'ml', 'portion_text': '1 vaso', 'portion_value': 200, 'portion_unit_name': 'ml', "
                               "'energy_value': 60, 'energy_value_per_portion': 120, 'energy_unit_name': 'kCal', 'sugars_value': 15, "
                               "'sugars_value_per_portion': 30, 'sugars_unit_name': 'g', 'sodium_value': 12, 'sodium_value_per_portion': 24}"],
         "Condiciones Alimentarias": ["'cafeína'"],
         "Sellos": ["[{'certification_type_code': 'vegan', 'certification_type_name': 'Vegano'}]"]}
    r = nu.para_web(nu.parse_jumbo(p))
    assert nu.expandir("cons ins 202") == "conservante (INS 202)" and nu.expandir("rai: (ins 500ii)") == "leudante químico (INS 500ii)"
    assert nu.expandir("ac reg bicarbonato de sodio") == "regulador de acidez (bicarbonato de sodio)" and nu.expandir("sal") == "sal"
    assert r["ing"] == "agua carbonatada, azúcar, jarabe de maíz de alta fructosa, colorante (150 d), acidulante (338), aromatizante, edulcorante (sucralosa)", r["ing"]
    assert r["tab"]["base"] == "ml" and r["tab"]["porcion"] == 200 and r["tab"]["filas"][0] == ["Valor energético", 60, 120, "kcal"]
    assert ["Sodio", 12, 24, "mg"] in r["tab"]["filas"] and r["cond"] == ["cafeína"] and r["apto"] == ["Vegano"]
    assert nu.parse_jumbo({"Sellos": ["[]"]}) is None                         # sin tabla ni ingredientes: nada
    o = nu.parse_off({"ingredients_text": "harina de trigo,  azúcar", "nutriments": {"energy-kcal_100g": 450, "sugars_100g": 30,
                      "fat_100g": "20", "sodium_100g": 0.25, "proteins_100g": 6}})
    assert o["ing"] == "harina de trigo, azúcar" and ["Sodio", 250.0, None, "mg"] in o["tab"]["filas"]
    assert nu.parse_off({"nutriments": {"energy-kcal_100g": 1}}) is None       # tabla incompleta y sin ingredientes


# escenarios del monitoreo de la actualización (tests/test_monitor.py)
sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_monitor as TM  # noqa: E402
globals().update({k: v for k, v in vars(TM).items() if k.startswith("test_")})


def test_control_compara_con_ayer():
    """Auditoría 18/12 · S12: check_data.py frena una caída fuerte respecto de ayer, pero no una actualización normal."""
    import shutil, subprocess, os
    def prods(n, tiendas=("coto", "dia"), fecha="2026-12-17"):
        return {"updated": fecha, "stores": [{"id": t} for t in ("coto", "dia")],
                "products": [{"id": str(i), "name": f"Producto {i}", "brand": "X", "cat": "almacen",
                              "offers": [{"s": t, "p": 1000 + i} for t in tiendas]} for i in range(n)]}
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        shutil.copytree(ROOT / "scripts", t / "scripts", ignore=shutil.ignore_patterns("__pycache__", "og-fuentes"))
        (t / "data").mkdir(); (t / "site/data").mkdir(parents=True); (t / "ayer/site/data").mkdir(parents=True)
        for f in ("stores.json", "promos_pago.json", "promos_acumulable.json", "promos_regionales.json"):
            if (ROOT / "data" / f).exists():
                shutil.copy(ROOT / "data" / f, t / "data" / f)
        (t / "ayer/site/data/products.json").write_text(json.dumps(prods(300, fecha="2026-12-16")), encoding="utf-8")
        def control(hoy, aceptar=False):
            (t / "site/data/products.json").write_text(json.dumps(hoy), encoding="utf-8")
            env = dict(os.environ, CONTROL_ACEPTAR_CAMBIO="1" if aceptar else "")
            r = subprocess.run([sys.executable, str(t / "scripts/check_data.py"), "--anterior", str(t / "ayer")],
                               capture_output=True, text=True, env=env)
            return r.returncode, json.loads((t / "data/estado_control.json").read_text(encoding="utf-8"))
        assert control(prods(290))[0] == 0                                   # día normal: unos productos menos
        cod, est = control(prods(150))                                        # el catálogo cae a la mitad
        assert cod == 1 and any("catálogo bajó de 300 a 150" in e for e in est["errores"]), est
        cod, est = control(prods(300, tiendas=("dia",)))                      # un comercio desaparece
        assert cod == 1 and any(e.startswith("coto: pasó de 300 a 0") for e in est["errores"]), est
        cod, est = control(prods(300, fecha="2026-12-10"))                    # la fecha va para atrás
        assert cod == 1 and any("va para atrás" in e for e in est["errores"]), est
        cod, est = control(prods(300, tiendas=("dia",)), aceptar=True)        # cambio a propósito, aceptado a mano
        assert cod == 0 and est["avisos"] and not est["errores"], est
        # 30/12/2026: una cadena que sepa_fetch.py sacó por no informar a SEPA hace más de 10 días no frena la actualización
        (t / "data/estado_sepa.json").write_text(json.dumps({"etapas": {"importacion": {"ok": True, "fecha": "2026-12-17"}},
                                                             "sin_informar": {"coto": "2026-12-06"}}), encoding="utf-8")
        cod, est = control(prods(300, tiendas=("dia",)))
        assert cod == 0 and not est["errores"] and any("no informa a SEPA desde el 2026-12-06" in a for a in est["avisos"]), est
        # un estado de otra lectura (viejo) no disculpa nada
        (t / "data/estado_sepa.json").write_text(json.dumps({"etapas": {"importacion": {"ok": True, "fecha": "2026-12-01"}},
                                                             "sin_informar": {"coto": "2026-11-20"}}), encoding="utf-8")
        cod, est = control(prods(300, tiendas=("dia",)))
        assert cod == 1 and any(e.startswith("coto: pasó de 300 a 0") for e in est["errores"]), est


def test_exclusiones():
    import exclusiones
    fs = exclusiones.frases_de("Promo válida martes. Se excluyen de la promoción los vinos, las carnes y los electrodomésticos. "
                               "No aplica a pagos con billeteras virtuales. Tope $10.000.")
    assert exclusiones.rubros(fs) == ["Carnes", "Vinos y bebidas con alcohol", "Electrodomésticos"], exclusiones.rubros(fs)
    assert len(exclusiones.de_productos(fs)) == 1        # la de billeteras habla de medios de pago, no de productos
    promos = [{"id": "x1", "medio": "bna", "stores": ["makro"]}, {"id": "x2", "medio": "bna", "stores": ["makro", "coto"]}]
    exclusiones.aplicar(promos)
    assert promos[0].get("excluye") and promos[0]["excluye"]["no"][0] == "Carnes"
    assert "excluye" not in promos[1]                    # promo de varios comercios: la regla de Makro no vale para Coto


def test_paginas_fijas_al_dia():
    """site/privacidad.html se arma con scripts/legal_estatico.js: tiene que tener la misma fecha que la web."""
    import re
    leg = (ROOT / "site" / "js" / "legal.js").read_text(encoding="utf-8")
    fij = (ROOT / "site" / "privacidad.html").read_text(encoding="utf-8")
    f = re.search(r"Última actualización: ([^<.]+)", leg).group(1)
    assert f in fij, "Volvé a correr: node scripts/legal_estatico.js"


def test_paginas_de_producto_no_desaparecen():
    """Aviso de Search Console (26/11/2026, 404 en el sitemap): las páginas ya publicadas se recuerdan."""
    import os, make_pages as mp
    viejo = os.environ.pop("PREV_INDICE", None)
    try:
        sm = ('<urlset><url><loc>https://x.ar/</loc></url><url><loc>https://x.ar/p/7790000000011.html</loc></url>'
              '<url><loc>https://x.ar/p/../malo.html</loc></url></urlset>')
        def falsa(u, timeout=30):
            if u.endswith("indice.json"):
                raise OSError("todavía no existe")
            assert u == "https://x.ar/sitemap.xml", u
            return sm
        orig, mp.leer_web = mp.leer_web, falsa
        try:
            prev = mp.indice_anterior("https://x.ar/", "2026-12-12")      # primera vez: toma el sitemap publicado
        finally:
            mp.leer_web = orig
        assert prev == {"7790000000011": ["2026-12-12", ""]}, prev
        with tempfile.TemporaryDirectory() as t:
            f = Path(t) / "i.json"
            f.write_text(json.dumps({"ids": {"1": ["2026-12-01", "Leche"], "<x>": ["2026-12-01", ""], "2": ["ayer", ""]}}), encoding="utf-8")
            os.environ["PREV_INDICE"] = str(f)
            assert mp.indice_anterior("https://x.ar/", "2026-12-12") == {"1": ["2026-12-01", "Leche"]}
        os.environ["PREV_INDICE"] = "-"
        assert mp.indice_anterior("https://x.ar/", "2026-12-12") == {}
        h = mp.pagina_retirada("https://x.ar/", "1", "Leche <b>")
        assert 'name="robots" content="noindex, follow"' in h and "Leche &lt;b&gt;" in h and "canonical" not in h
    finally:
        os.environ.pop("PREV_INDICE", None)
        if viejo is not None:
            os.environ["PREV_INDICE"] = viejo


def test_paginas_de_descuentos():
    """Pedido del 14/12/2026: «Descuentos de hoy» y una página por banco, con título, descripción y sitemap propios."""
    import make_descuentos as md
    P = {"tipos": {"banco": "Bancos", "billetera": "Billeteras virtuales"},
         "formas_pago": {"qr_modo": {"t": "QR con MODO"}},
         "medios": [{"id": "bna", "name": "Banco Nación", "tipo": "banco"}, {"id": "modo", "name": "MODO", "tipo": "billetera"},
                    {"id": "galicia", "name": "Galicia", "tipo": "banco"}, {"id": "todos", "name": "Cualquier medio", "tipo": "general"}],
         "promos": [
             {"id": "a", "medio": "bna", "stores": ["coto"], "dias": [1], "pct": 25, "tope": 10000, "periodo_tope": "mes", "minimo": 0, "canal": "tienda",
              "pago": ["qr_modo"], "reintegro": "reintegro", "nota": "Solo <b>QR</b>", "desde": "2026-12-01", "hasta": "2026-12-31",
              "fuente": "https://x.ar/a", "fuente_tipo": "oficial", "verificado": "2026-12-01"},
             {"id": "b", "medio": "modo", "stores": ["dia"], "dias": [1, 3], "pct": 20, "tope": None, "canal": "ambos", "pago": ["qr_modo"],
              "desde": "2026-12-01", "hasta": "2026-12-31", "bancos": ["bna"], "fuente": "javascript:x", "fuente_tipo": "prensa"},
             {"id": "e", "medio": "bna", "stores": ["dia"], "dias": [3, 1], "pct": 20, "tope": None, "canal": "ambos", "pago": ["qr_modo"],   # el mismo que b
              "nota": "Con tarjeta del Nación", "desde": "2026-12-01", "hasta": "2026-12-31", "fuente": "https://x.ar/e", "fuente_tipo": "prensa"},
             {"id": "c", "medio": "galicia", "stores": ["coto"], "dias": [1], "pct": 30, "desde": "2026-11-01", "hasta": "2026-11-30"},
             {"id": "d", "medio": "bna", "stores": ["coto"], "dias": [1], "pct": 50, "ejemplo": True, "desde": "2026-12-01", "hasta": "2026-12-31"}]}
    a = md.Armado(P, {"coto": "Coto", "dia": "Día"}, __import__("datetime").date(2026, 12, 14), "https://x.ar/")   # lunes
    assert a.slugs == {"bna": "banco-nacion", "modo": "modo", "galicia": "galicia"}, a.slugs
    assert [p["id"] for p in a.del_dia(1)] == ["a", "b"]          # vencida y de ejemplo, afuera; de mayor a menor
    assert [p["id"] for p in a.de("bna")] == ["a", "b"]           # los de MODO en los que participa el banco
    h = a.indice()
    assert "<title>Descuentos de hoy en supermercados" in h and 'href="https://x.ar/descuentos/"' in h and "Lunes 14/12: 2 descuentos" in h
    assert "Solo &lt;b&gt;QR&lt;/b&gt;" in h and "javascript:" not in h and 'href="banco-nacion.html"' in h
    p, ok = a.de_medio("bna")
    assert ok and "Descuentos Banco Nación en supermercados: diciembre 2026" in p and "Hasta 25%" in p and "(solo con" not in p and "Tope</dt><dd>$10.000 por mes" in p
    assert p.count("<tr>") == 7 and "pagando con <a href=\"modo.html\">MODO</a>" in p
    # pedido del 14/12/2026 («Solo juntar repetidos»): el de MODO y el del banco son uno solo, con las dos fuentes
    assert p.count("20% en Día") == 4 and p.count('class="promo"') == 2   # «hoy», la tabla (lunes y miércoles) y una sola tarjeta
    assert "También lo informa" in p and "Banco Nación: Con tarjeta del Nación" in p
    otro = dict(P["promos"][2], id="f", tope=5000)                  # mismo día y %, pero otro tope: no es el mismo
    assert len(md.juntar_repetidos([P["promos"][1], otro])) == 2
    p, ok = a.de_medio("galicia")                                  # sin descuentos vigentes: noindex, sin canónica
    assert not ok and 'content="noindex, follow"' in p and "canonical" not in p


def test_precio_habitual():
    """Revisión del 16/12/2026: la lista decía «Precio más bajo en 60 días» y la ficha «Precio normal». Ahora las dos
    usan el mismo precio habitual (build_data.habitual + app.js veredicto)."""
    known = {"coto", "dia", "makro"}
    # 20 días: el más barato de cada día es Día a 1000 (Makro vende por bulto y no cuenta); hoy, 800
    ser = {"dia": [1000] * 19 + [800], "coto": [1100] * 20, "makro": [500] * 20, "otra": [10] * 20}
    hab = bd.habitual(ser, 20, {"makro"}, known)
    assert hab == [1000, 19], hab
    assert bd.habitual({"dia": [1000] * 10}, 10, set(), known) is None       # menos de 14 días: no se sabe
    sube = {"dia": [1000] * 15 + [1300, 1300, 1000, 1000, 1000]}                 # subió hace poco y volvió
    assert bd.habitual(sube, 20, set(), known) == [1000, 19, 1]
    prods = [{"id": "E1", "name": "A", "brand": "", "cat": "almacen", "bq": 1, "bu": "u", "hab": [1000, 19], "offers": [{"s": "dia", "p": 800}]},
             {"id": "E2", "name": "B", "brand": "", "cat": "almacen", "bq": 1, "bu": "u", "offers": [{"s": "dia", "p": 900}]}]
    d = bd.columnas({}, prods)
    assert d.get("v") == 2 and d["P"]["hab"] == [[1000, 19], 0]
    vuelta = bd.descolumnar(d)
    assert vuelta[0]["hab"] == [1000, 19] and "hab" not in vuelta[1]
    # build() lo calcula con el mismo historial que lee la web
    hist = {"dates": [], "series": {}}
    base = {"store": "dia", "ean": "E9", "name": "Arroz 1 kg", "brand": "N", "qty": 1, "unit": "kg"}
    for i in range(16):
        snap = {"date": f"2026-11-{i + 1:02d}", "items": [dict(base, price=1000 if i < 15 else 900)]}
        bd.update_history(hist, snap)
    assert bd.build(snap, hist, STORES)[0]["hab"] == [1000, 15]


def test_descuentos_unificados():
    """Revisión del 16/12/2026: la web, «Descuentos por día» y /descuentos/ mostraban 3 números distintos el mismo día.
    Ahora los tres salen del mismo archivo: los de CABA y los de la provincia de Buenos Aires, juntos."""
    import unificar_promos as up, make_descuentos as md
    pr = lambda i, **k: dict({"id": i, "medio": "bna", "stores": ["dia"], "dias": [3], "pct": 20, "desde": "2026-12-01", "hasta": "2026-12-31"}, **k)
    c = {"promos": [pr("a"), pr("c", stores=["coto"])], "relevado": "2026-12-15"}
    b = {"promos": [pr("a", stores=["dia", "coto"]), pr("b", pct=10, requiere=["x"])], "relevado": "2026-12-16"}
    u = up.sumar_amba(c, b)
    ids = {p["id"]: p for p in u["promos"]}
    assert set(ids) == {"a", "b", "c"} and sorted(ids["a"]["stores"]) == ["coto", "dia"] and "provincias" not in ids["a"]
    assert ids["b"]["provincias"] == ["AR-B"] and ids["c"]["provincias"] == ["AR-C"]
    assert md.Armado.cuenta(u["promos"]) == "3 descuentos (2 sin requisitos y 1 con requisitos o en cuotas)"
    with tempfile.TemporaryDirectory() as tmp:
        dd = Path(tmp)
        for x, doc in (("c", c), ("b", b)):
            (dd / "p" / x).mkdir(parents=True)
            (dd / "p" / x / "promos.json").write_text(json.dumps(doc), encoding="utf-8")
        up.main(dd)
        assert {p["id"] for p in json.loads((dd / "promos.json").read_text(encoding="utf-8"))["promos"]} == {"a", "b", "c"}
    # MODO solo reemplaza a la manual del mismo banco o billetera, y solo los días que cubre
    import promos_prov as pp
    modo = [dict(pr("m1", medio="modo", bancos=["bna"]), dias=[5, 6])]
    man = [dict(pr("x1", medio="bna"), dias=[5, 6]), dict(pr("x2", medio="cuentadni"), dias=[1, 6]), dict(pr("x3", medio="bna"), dias=[1, 5])]
    assert [(q["id"], q["dias"]) for q in pp.sacar_repetidas(man, modo)] == [("x2", [1, 6]), ("x3", [1])]
    # si la de MODO vence antes que la manual (enero cargado a mano, MODO todavía hasta el 31/12), la manual se queda
    m_dic = [dict(pr("m2", medio="modo", bancos=["bna"]), dias=[2, 4], hasta="2026-12-31")]
    m_ene = [dict(pr("e2", medio="modo"), dias=[2, 4], desde="2027-01-01", hasta="2027-01-31")]
    assert [q["id"] for q in pp.sacar_repetidas(m_ene, m_dic)] == ["e2"]
    assert pp.sacar_repetidas(m_ene, [dict(m_dic[0], hasta="2027-02-28")]) == []
    # y al unir repetidos para la web, la de enero no se junta con la de MODO que vence el 31/12 (si no, desaparecía el 1/1)
    from make_descuentos import juntar_repetidos as jr
    uno = dict(pr("m3", medio="modo", bancos=["bna"]), dias=[2, 4], desde="2026-11-01", hasta="2026-12-31", fuente_tipo="oficial")
    dos = dict(pr("e3", medio="modo", bancos=["bna"]), dias=[2, 4], desde="2027-01-01", hasta="2027-01-31", fuente_tipo="oficial")
    assert sorted(p["id"] for p in jr([uno, dos])) == ["e3", "m3"]
    assert [p["id"] for p in jr([uno, dict(dos, desde="2026-12-01")])] == ["e3"]
    # la web usa la misma regla para contar (sin requisitos = con porcentaje y sin pedir nada más)
    app = (ROOT / "site/js/app.js").read_text(encoding="utf-8")
    assert "const sinReq = pr => pr.pct > 0 && !needs(pr).length;" in app and "con requisitos o en cuotas" in app
    # /descuentos/ decía «En CABA valen 22» y la web en CABA mostraba 21: la web no muestra en CABA las cadenas sin
    # sucursales cerca (La Coope). La página ahora usa la misma regla (fueraDe en app.js).
    a = md.Armado({"promos": []}, {}, __import__("datetime").date(2026, 12, 16), "https://x.ar/", {"coope"})
    ps = [pr("a"), pr("k", stores=["coope"]), pr("m", stores=["coope", "dia"]), pr("n", stores=["coope"], provincias=["AR-B"])]
    assert a.por_zona(ps) == " En CABA valen 2 y en la provincia de Buenos Aires 4.", a.por_zona(ps)
    with tempfile.TemporaryDirectory() as tmp:
        dd = Path(tmp)
        (dd / "meta.json").write_text(json.dumps({"stores": [{"id": "coope"}, {"id": "dia"}, {"id": "toledo"}, {"id": "x"}]}), encoding="utf-8")
        (dd / "sucursales.json").write_text(json.dumps({
            "coope": [[-38.0, -57.55, "Mar del Plata", "", "AR-B"]], "dia": [[-34.60, -58.38, "Centro", "", "AR-C"]],
            "x": [[-34.60, -58.38, "Depósito", "", "AR-C"]]}), encoding="utf-8")
        assert md.lejos_de_caba(dd) == {"coope", "toledo", "x"}, md.lejos_de_caba(dd)


def test_inicio_con_canonica():
    s = (ROOT / "site" / "index.html").read_text(encoding="utf-8")
    assert '<link rel="canonical" href="https://superbarato.com.ar/">' in s


def test_telegram_bajas():
    """Canal de Telegram (16/12/2026): solo bajas reales contra la mediana de 30 días, sin electro ni mayoristas por bulto,
    sin repetir, y sin mandar nada si falta el bot, el canal o la variable TELEGRAM_ENVIAR=1."""
    import telegram_bajas as tg
    n = 20
    dates = [f"2026-11-{d:02d}" for d in range(10, 10 + n)]
    d = {"stores": [{"id": "coto", "name": "Coto"}, {"id": "dia", "name": "Día"}, {"id": "may", "name": "Mayorista"}],
         "sids": ["coto", "dia", "may"], "cats_i": ["almacen", "e-heladeras"],
         "P": {"id": ["1", "2", "3", "4"], "name": ["Yerba 1 Kg", "Arroz 1 Kg", "Heladera Gafa 282l", "Aceite 1,5 L"], "brand": ["", "", "", ""],
               "cat": [0, 0, 0, 0], "bq": [None] * 4, "bu": [-1] * 4, "img": [0] * 4},
         "O": [[[0, 800], [1, 1000]], [[0, 800], [1, 900]], [[0, 400000], [1, 500000]], [[2, 500, None, None, None, 12], [0, 1500]]]}
    series = {"1": {"coto": [0, 1000, n - 1, 800], "dia": [0, 1000]},          # bajó hoy 20 %: entra
              "2": {"coto": [0, 800], "dia": [0, 900]},                         # siempre igual: no entra
              "3": {"coto": [0, 500000, n - 1, 400000], "dia": [0, 500000]},    # heladera: no entra
              "4": {"may": [0, 1500, n - 1, 500], "coto": [0, 1500]}}           # solo bajó el mayorista por bulto: no entra
    nombres = {s["id"]: s["name"] for s in d["stores"]}
    rows = tg.candidatos(tg.descolumnar(d), dates, series, nombres)
    assert [r["id"] for r in rows] == ["1"] and rows[0]["tienda"] == "Coto" and rows[0]["precio"] == 800 and round(rows[0]["bajo"], 2) == -0.2
    m = tg.mensaje(rows, dates[-1])
    assert "Yerba 1 Kg" in m and "$800 en Coto (antes $1.000)" in m and "20% menos" in m and "#p-1" in m and "29/11" in m
    assert tg.filtrar_repetidos(rows, {"enviados": {"1": ["2026-11-27", 800]}}, "2026-11-29") == []        # ya salió hace 2 días
    assert len(tg.filtrar_repetidos(rows, {"enviados": {"1": ["2026-11-27", 900]}}, "2026-11-29")) == 1   # salvo que bajó otro 3 %
    assert len(tg.filtrar_repetidos(rows, {"enviados": {"1": ["2026-11-10", 800]}}, "2026-11-29")) == 1   # o pasó una semana
    pedidos = []
    class R:
        def __init__(self, req): pedidos.append(req)
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return b'{"ok": true}'
    tg.enviar(m, "TOKEN", "@canal", abrir=lambda req, timeout: R(req))
    assert "sendMessage" in pedidos[0].full_url and b"chat_id=%40canal" in pedidos[0].data and b"parse_mode=HTML" in pedidos[0].data
    with tempfile.TemporaryDirectory() as tmp:   # sin la variable TELEGRAM_ENVIAR=1 no se manda, aunque estén el bot y el canal
        dd = Path(tmp) / "data"; (dd / "hist").mkdir(parents=True)
        hoy = tg.dt.datetime.now(tg.ZoneInfo("America/Argentina/Buenos_Aires")).date()
        fechas = [(hoy - tg.dt.timedelta(days=n - 1 - i)).isoformat() for i in range(n)]
        (dd / "products.json").write_text(json.dumps(d), encoding="utf-8")
        (dd / "hist" / "01.json").write_text(json.dumps({"v": 2, "dates": fechas, "series": series}), encoding="utf-8")
        enviados = []
        viejo, tg.enviar = tg.enviar, lambda *a, **k: enviados.append(a)
        try:
            env = {"TELEGRAM_BOT_TOKEN": "x", "TELEGRAM_CHAT_ID": "@c"}
            assert tg.main(["--enviar", "--datos", str(dd), "--estado", str(Path(tmp) / "e.json")], env=env) == 0 and not enviados
            assert tg.main(["--enviar", "--datos", str(dd), "--estado", str(Path(tmp) / "e.json")], env=dict(env, TELEGRAM_ENVIAR="1")) == 0 and len(enviados) == 1
            assert tg.main(["--enviar", "--datos", str(dd), "--estado", str(Path(tmp) / "e.json")], env=dict(env, TELEGRAM_ENVIAR="1")) == 0 and len(enviados) == 1   # una vez por día
        finally:
            tg.enviar = viejo



def test_catalogo_sospechosos():
    """Revisión 16/12/2026: el detector marca duplicados al doble de precio, precios 40% por debajo del siguiente y marcas vacías."""
    import sospechosos as sp
    ps = [{"name": "Sal celusal entrefina", "brand": "Celusal", "bq": 0.5, "bu": "kg", "offers": [{"s": "a", "p": 2890}, {"s": "b", "p": 3000}]},
          {"name": "Sal CELUSAL entrefina x 500 g", "brand": "Celusal", "bq": 0.5, "bu": "kg", "offers": [{"s": "a", "p": 6590}]},
          {"name": "Pila Duracell AA x 2", "brand": "Duracell", "bq": 1, "bu": "u", "offers": [{"s": "a", "p": 6660}]},
          {"name": "Pila Duracell AA x 4", "brand": "Duracell", "bq": 1, "bu": "u", "offers": [{"s": "a", "p": 10680}]},
          {"name": "Heladera", "brand": "S/D", "bq": 1, "bu": "u", "offers": [{"s": "a", "p": 500000}, {"s": "b", "po": 900000}]}]
    r = sp.revisar(ps)
    assert r["n_duplicados"] == 1 and "celusal" in r["duplicados"][0].lower(), r
    assert r["n_raros"] == 1 and r["raros"][0].startswith("Heladera"), r
    assert r["n_sin_marca"] == 1 and "Para revisar: 1 posibles duplicados" in sp.resumen(r)


# ---------- auditoría 18/12/2026 · S1: una sola regla de «el más barato» ----------
def _regla_fixtures():
    """Productos de prueba con todos los casos de la regla (más los de site/data, datos reales del 11/11)."""
    stores = [{"id": "coto", "fecha": "2026-12-17", "online": {"envio": 5000}}, {"id": "dia", "fecha": "2026-12-17", "online": {"envio": 4999}},
              {"id": "makro", "fecha": "2026-12-17"}, {"id": "nini", "fecha": "2026-12-17"},
              {"id": "unicoop", "fecha": "2026-11-11"},          # congelada: vieja
              {"id": "toledo", "fecha": "2026-12-17"},           # sin sucursales cargadas y lejos de CABA
              {"id": "lejana", "fecha": "2026-12-17"}]           # sucursales solo en Mendoza
    suc = {"coto": [[-34.60, -58.40, "Av. Siempre Viva 1", "Palermo", "AR-C"]], "dia": [[-34.62, -58.45, "Calle 2", "Flores", "AR-C"]],
           "makro": [[-34.70, -58.50, "Ruta 3", "La Matanza", "AR-B"]], "nini": [[-34.65, -58.52, "Depósito central", "", "AR-B"], [-34.66, -58.55, "Av. 4", "Morón", "AR-B"]],
           "unicoop": [[-34.61, -58.41, "Calle 5", "Almagro", "AR-C"]], "lejana": [[-32.89, -68.84, "San Martín 1", "Mendoza", "AR-M"]]}
    P = lambda i, *ofs: {"id": i, "name": i, "brand": "", "cat": "almacen", "bq": 1, "bu": "u", "offers": list(ofs)}
    prods = [
        P("barato-lejos", {"s": "toledo", "p": 500}, {"s": "lejana", "p": 600}, {"s": "coto", "p": 1000}, {"s": "dia", "p": 1100}),
        P("congelada", {"s": "unicoop", "p": 400}, {"s": "coto", "p": 1000}),
        P("solo-vieja", {"s": "unicoop", "p": 400}),
        P("bulto", {"s": "nini", "p": 300, "bulto": 6}, {"s": "coto", "p": 1000}),
        P("solo-bulto", {"s": "nini", "p": 300, "bulto": 6}),
        P("anom", {"s": "makro", "p": 100, "anom": True}, {"s": "coto", "p": 1000}, {"s": "dia", "p": 1050}),
        P("envio", {"s": "coto", "po": 900}, {"s": "dia", "p": 1200}),
        P("promo1", {"s": "coto", "p": 1000, "promo": {"txt": "Oferta", "pu": 800, "n": 1}}, {"s": "dia", "p": 900}),
        P("promo2", {"s": "coto", "p": 1000, "promo": {"txt": "2x1", "pu": 500, "n": 2}}, {"s": "dia", "p": 900}),
        P("segunda", {"s": "coto", "p": 1000, "promo": {"txt": "70% en la 2da", "pu": 300, "n": 1}}, {"s": "dia", "p": 900}),
        P("rebaja-online", {"s": "dia", "po": 1000, "pon": 700}, {"s": "coto", "p": 6000}),
        P("empate", {"s": "coto", "p": 1000}, {"s": "dia", "p": 1000}),
        P("promo-vencida", {"s": "coto", "p": 1000, "promo": {"txt": "Oferta hasta 17/12", "pu": 700, "n": 1}}, {"s": "dia", "p": 900}),   # S5
        P("promo-enero", {"s": "coto", "p": 1000, "promo": {"txt": "Oferta hasta 05/01", "pu": 700, "n": 1}}, {"s": "dia", "p": 900}),
    ]
    d = json.loads((ROOT / "site/data/products.json").read_text(encoding="utf-8"))
    reales = bd.descolumnar(d)[::7]   # una muestra de los datos reales (unos 4.000)
    sr = json.loads((ROOT / "site/data/sucursales.json").read_text(encoding="utf-8"))
    return stores, suc, prods, d, reales, sr


def _comparar_regla(stores, suc, prods, updated, online_updated=None, hoy="2026-12-18"):
    import subprocess, copy, regla_precio as RP
    with tempfile.TemporaryDirectory() as td:
        f = Path(td) / "e.json"
        f.write_text(json.dumps({"stores": stores, "updated": updated, "online_updated": online_updated, "suc": suc, "products": prods, "hoy": hoy}), encoding="utf-8")
        js = json.loads(subprocess.run(["node", str(ROOT / "tests/regla/mas_barato.mjs"), str(f)], capture_output=True, text=True, check=True).stdout)
    fuera = RP.fuera_caba([s["id"] for s in stores], suc)
    viejas = RP.viejas(stores, updated, online_updated)
    envios = {s["id"]: ((s.get("online") or {}).get("envio") or 0) for s in stores}
    assert sorted(fuera) == js["fuera"], (sorted(fuera), js["fuera"])
    assert sorted(viejas) == js["viejas"], (sorted(viejas), js["viejas"])
    py = {}
    for p in copy.deepcopy(prods):
        if not [o for o in p["offers"] if o["s"] not in fuera]:
            continue
        py[p["id"]] = [[e, v, s, c] for e, v, s, c in RP.candidatos(RP.preparar(p, hoy), viejas, envios, fuera)]
    assert set(py) == set(js["productos"]), set(py) ^ set(js["productos"])
    for i, c in py.items():
        cj = js["productos"][i]["cand"]
        assert len(c) == len(cj) and all(a[2:] == b[2:] and abs(a[0] - b[0]) < 0.01 and abs(a[1] - b[1]) < 0.01 for a, b in zip(c, cj)), (i, c, cj)
        if c:   # el primero es «el más barato» de la ficha (best)
            assert [c[0][1], c[0][2], c[0][3]] == js["productos"][i]["best"], (i, c[0], js["productos"][i]["best"])
    return py, fuera, viejas


def test_regla_mas_barato_igual_en_python_y_js():
    """S1: las páginas /p/ y /precios/ (Python) y la web (app.js) eligen el mismo «más barato», con los mismos filtros."""
    stores, suc, prods, d, reales, sr = _regla_fixtures()
    py, fuera, viejas = _comparar_regla(stores, suc, prods, "2026-12-17", "2026-12-18")
    assert fuera == {"toledo", "lejana"} and viejas == {"unicoop"}, (fuera, viejas)
    assert "barato-lejos" in py and py["barato-lejos"][0][2] == "coto"          # sin cadenas que en CABA no se ven
    assert py["congelada"][0][2] == "coto" and py["solo-vieja"][0][2] == "unicoop"   # vieja: solo si no hay otra
    assert py["bulto"][0][2] == "coto" and py["solo-bulto"] == []                 # el bulto no compite
    assert py["anom"][0][2] == "coto"
    assert py["envio"][0][2] == "dia"                                             # 900 + 5000 de envío > 1200
    assert py["promo1"][0][1] == 800 and py["promo2"][0][2] == "dia" and py["segunda"][0][2] == "dia"
    assert py["rebaja-online"][0][1] == 700
    assert [x[2] for x in py["empate"]] == ["coto", "dia"]
    # con los datos reales del repositorio (muestra): mismos candidatos y mismo orden en las dos
    st = [{"id": s["id"], "fecha": s.get("fecha"), "online": s.get("online")} for s in d["stores"]]
    _comparar_regla(st, sr, reales, d["updated"], d.get("online_updated"))


def test_cadena_congelada():
    """S1: Unicoop mandaba los mismos 6.418 precios todos los días desde el 11/11 con la fecha del archivo nueva."""
    import regla_precio as RP
    dates = [f"2026-11-{d:02d}" for d in range(1, 31)]
    series = {f"E{i}": {"cong": [1000 + i] * 30, "viva": [1000 + i] * 29 + ([1100 + i] if i == 3 else [1000 + i])} for i in range(150)}
    assert RP.fecha_real(series, "cong", dates, "2026-11-30") == "2026-11-01"      # nunca cambió: «al menos desde»
    assert RP.fecha_real(series, "viva", dates, "2026-11-30") == "2026-11-30"      # con un solo cambio ya no está congelada
    series2 = {f"E{i}": {"x": [1000] * 20 + [1200] * 10} for i in range(120)}       # cambió el día 21 y nunca más
    assert RP.fecha_real(series2, "x", dates, "2026-11-30") == "2026-11-21"
    assert RP.ultimo_cambio(series2, "x", dates) == ("2026-11-21", 120)
    pocos = {f"E{i}": {"y": [1000] * 30} for i in range(50)}                        # pocos productos: no se decide
    assert RP.fecha_real(pocos, "y", dates, "2026-11-30") == "2026-11-30"
    huecos = {f"E{i}": {"z": ([None, 1000] * 15)} for i in range(120)}             # días sin dato no son cambios
    assert RP.fecha_real(huecos, "z", dates, "2026-11-30") == "2026-11-02"


def test_habitual_por_zona():
    """S1: el habitual no se calcula con cadenas que en CABA no se ven ni con cadenas viejas (Cindor 200 ml: «70% más
    caro que lo habitual» por un precio de Unicoop)."""
    known = {"coto", "dia", "unicoop", "toledo"}
    ser = {"coto": [2900] * 20, "dia": [3000] * 20, "unicoop": [1585] * 20, "toledo": [2500] * 20}
    assert bd.habitual(ser, 20, set(), known)[0] == 1585                                   # antes
    assert bd.habitual_zona(ser, 20, set(), known, {"unicoop"}, {"unicoop", "toledo"}) == [2900, 19, 0, 2500]
    assert bd.habitual_zona(ser, 20, set(), known, {"unicoop"}, set()) == [2500, 19]
    solo_reg = {"toledo": [2500] * 20, "coto": [2900] * 5}
    assert bd.habitual_zona(solo_reg, 20, set(), known, set(), {"toledo"}) == [0, 19, 0, 2500]   # en CABA no hay datos
    prods = [{"id": "E1", "name": "A", "brand": "", "cat": "almacen", "bq": 1, "bu": "u", "hab": [2900, 19, 0, 2500], "offers": [{"s": "dia", "p": 800}]}]
    assert bd.descolumnar(bd.columnas({}, prods))[0]["hab"] == [2900, 19, 0, 2500]


def test_paginas_con_la_regla_de_la_web():
    """S1: /p/ y /precios/ no nombran cadenas que en CABA no se ven («desde $1.585 en Unicoop») ni precios viejos."""
    import regla_precio as RP
    d = {"stores": [{"id": "coto", "fecha": "2026-12-17"}, {"id": "unicoop", "fecha": "2026-11-11"}, {"id": "toledo", "fecha": "2026-12-17"}],
         "updated": "2026-12-17", "regionales": ["toledo", "unicoop"]}
    viejas, envios, fuera = RP.contexto_caba(d)
    p = {"offers": [{"s": "unicoop", "p": 1585}, {"s": "toledo", "p": 1600}, {"s": "coto", "p": 2700}]}
    assert RP.por_comercio(RP.candidatos(RP.preparar(p), viejas, envios, fuera)) == [(2700, "coto")]
    for f in ("make_pages.py", "make_guias.py"):
        t = (ROOT / "scripts" / f).read_text(encoding="utf-8")
        assert "RP.candidatos(" in t and "contexto_caba" in t, f


def test_tamanos_y_packs_mezclados():
    """S4 (auditoría 18/12): "18+2 kg" es 20 kg, el nombre no puede decir otro tamaño que el leído y un pack o un precio
    de otro artículo bajo el mismo código se marca raro aunque solo haya 3 comercios. No se borra ningún producto."""
    q = bd.qty_from_name
    assert q("ALIMENTO PERRO SABROSITOS ADULTO MIX C P C 18+2KG") == (20.0, "kg")
    assert q("SABROSITOS p/adulto mix c/p/c +2kg 18 kg") == (20.0, "kg")
    assert q("Dog Chow 15 kg + 2 kg") == (17.0, "kg")
    assert q("Pedigree Senior +7 3 kg") == (3.0, "kg")          # el 7 es la edad, no un regalo
    assert q("Gaseosa 1.5 l + 500 ml") == (2.0, "l")
    assert bd.size_of({"name": "SABROSITOS 18KG 2KG", "qty": 20.0, "unit": "kg"}) == (20.0, "kg")
    # el vaso Rigolleau: pack de 24 en Carrefour bajo el código de la unidad
    offs = [{"s": "nini", "p": 1399, "bulto": 48}, {"s": "changomas", "p": 2499}, {"s": "carrefour", "po": 59999}]
    bd.marcar_raros(offs)
    assert [o["s"] for o in offs if o.get("anom")] == ["carrefour"]
    # el espumante de ChangoMás a $3.845 contra $12.429 y $17.149
    offs = [{"s": "changomas", "p": 3845}, {"s": "diarco", "p": 12429, "bulto": 6}, {"s": "toledo", "p": 17149}]
    bd.marcar_raros(offs)
    assert [o["s"] for o in offs if o.get("anom")] == ["changomas"]
    # Pedigree: Jumbo, Disco y Vea dicen "0.5kg" en el nombre de una bolsa de 1,5 kg
    it = lambda s, n, q, u, p: {"store": s, "ean": "7797453001526", "name": n, "brand": "Pedigree", "qty": q, "unit": u, "price": p}
    snap = {"date": "2026-12-17", "items": [it("jumbo", "alim perro PEDIGREE adul M/G C,PyC 0.5kg", 0.5, "kg", 7500),
            it("vea", "alim perro PEDIGREE adul M/G C,PyC 0.5kg", 0.5, "kg", 7240),
            it("carrefour", "ALIMENTO PERROS PEDIGREE ADULTOS C.P.C 1.5KG", 1, "uni", 6900),
            it("coto", "ALIM. PERROS ADULTO PEDIGREE 1.5 KGM", 1.5, "kgm", 6959), it("dia", "ALIM PERRO CAR/PO/CE", 1.5, "kg", 6959)]}
    hist = {"dates": [], "series": {}}
    bd.update_history(hist, snap)
    p = bd.build(snap, hist, STORES)[0]
    assert p["bq"] == 1.5 and "1.5" in p["name"] and "0.5" not in p["name"] and len(p["offers"]) == 5, p["name"]


def test_ofertas_vencidas():
    """S5 (auditoría 18/12): «Oferta hasta 17/12» no cuenta el 18/12 (ni en la web ni en las páginas), y tampoco
    entra en los datos si ya estaba vencida el día de la lectura."""
    import regla_precio as RP
    v = RP.vencida
    assert v("Oferta hasta 17/12", "2026-12-18") and not v("Oferta hasta 17/12", "2026-12-17")
    assert not v("Oferta hasta 05/01", "2026-12-18") and v("Oferta hasta 31/12", "2027-01-03")
    assert v("Vigente hasta el 2026-12-22  hasta agotar stock", "2026-12-23") and not v("2x1", "2026-12-18")
    stores, suc, prods, *_ = _regla_fixtures()
    py, _, _ = _comparar_regla(stores, suc, [p for p in prods if p["id"].startswith("promo-")], "2026-12-17")
    assert py["promo-vencida"][0][2] == "dia" and py["promo-enero"][0][1] == 700
    it = {"store": "dia", "ean": "E9", "name": "Arroz 1 kg", "brand": "N", "qty": 1, "unit": "kg", "price": 1000,
          "promo": {"txt": "Oferta hasta 16/12", "pu": 800}}
    hist = {"dates": [], "series": {}}
    snap = {"date": "2026-12-17", "items": [it]}
    bd.update_history(hist, snap)
    assert "promo" not in bd.build(snap, hist, STORES)[0]["offers"][0]



def _conviene(ent, app=None):
    """Corre «¿Dónde conviene?» de app.js (tests/regla/conviene.mjs) sobre un carrito de ejemplo."""
    import subprocess
    with tempfile.TemporaryDirectory() as td:
        f = Path(td) / "e.json"
        f.write_text(json.dumps(ent), encoding="utf-8")
        cmd = ["node", str(ROOT / "tests/regla/conviene.mjs"), str(f)] + ([app] if app else [])
        return json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)


def _caso_dia():
    """El caso medido el 27/12 (juez 10), con precios de ejemplo que dan los mismos totales: sábado, MODO 20 % en Día con
    tope de $20.000 y compra mínima de $35.000. Día no tiene el arroz; Disco es más caro en todo."""
    P = lambda i, **pr: {"id": i, "name": i, "offers": [{"s": s, "p": v} for s, v in pr.items()]}
    return {"stores": [{"id": "dia", "name": "Día", "tipo": "super"}, {"id": "disco", "name": "Disco", "tipo": "super"},
                       {"id": "carrefourmaxi", "name": "Carrefour Maxi", "tipo": "super"}],
            "promos": [{"id": "d004", "medio": "modo", "stores": ["dia"], "dias": [5, 6], "pct": 20, "tope": 20000, "periodo_tope": "mes",
                        "minimo": 35000, "canal": "ambos", "pago": ["qr_modo"], "reintegro": "reintegro", "nota": "", "requiere": [], "bancos": [], "acumulable": "banco"}],
            "medios": ["modo"], "day": 6, "exhaustivo": True,
            "products": [P("leche", dia=1850, disco=2313, carrefourmaxi=2000), P("panales", dia=17000, disco=21250, carrefourmaxi=23536),
                         P("yerba", dia=6000, disco=7500, carrefourmaxi=4800), P("aceite", dia=4898, disco=6123, carrefourmaxi=3999),
                         P("detergente", dia=10000, disco=12500, carrefourmaxi=7800), P("fideos", dia=2310, disco=2888, carrefourmaxi=1700),
                         P("arroz", disco=3900, carrefourmaxi=3200)],
            "items": [[i, 1] for i in ("leche", "panales", "yerba", "aceite", "detergente", "fideos", "arroz")]}


def test_conviene_mezcla_con_descuento_minimo():
    """Mejoras 27/12 · 1: la mezcla de dos comercios repartía los productos ANTES del descuento del banco. Con MODO en Día
    (mínimo $35.000) recomendaba Día + Disco $37.546 cuando Día + Carrefour Maxi salía $36.698."""
    import subprocess
    r = _conviene(_caso_dia())
    sp = r["split"]
    assert sp["total"] == 36698, sp
    assert sorted(x["s"] for x in sp["parts"]) == ["carrefourmaxi", "dia"], sp
    dia = next(x for x in sp["parts"] if x["s"] == "dia")
    assert sorted(dia["ids"]) == ["aceite", "detergente", "leche", "panales", "yerba"] and dia["desc"] == 7950, dia
    assert r["exhaustivo"]["total"] == sp["total"]            # es la mejor de todas las formas de repartir entre dos
    assert r["multi"]["total"] <= sp["total"]                  # ③ nunca más caro que ②
    assert r["uno"]["s"] == "carrefourmaxi" and r["uno"]["total"] == 47035
    # la pantalla: la respuesta primero, con los nombres; la condición del descuento; la ganadora con su etiqueta
    import re
    ent = _caso_dia(); ent["html"] = True; ent["exhaustivo"] = False
    h = _conviene(ent)["html"]
    t = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", h))
    assert "Te conviene comprar en Día y Carrefour Maxi: $ 36.698 en total. Si vas solo a Carrefour Maxi pagás $ 47.035 ($ 10.337 más)." in t, t[:400]
    assert "es un reintegro: te lo devuelven después, no en la caja · tope $ 20.000 por mes · pide gastar al menos $ 35.000 en Día (con esta lista, $ 39.748)" in t
    assert h.index("cvgana") < h.index("sumgrid") and '<div class="sumc win"><div class="wtag">' in h and "② Mezclando" in h.split('class="wtag"')[1][:300]
    assert "no encontramos nada más barato que la opción ②" in t and "no baja el total" not in t
    # la versión anterior (antes de este cambio) daba Día + Disco $37.546: así se ve que la prueba reproduce el error
    antes = subprocess.run(["git", "-C", str(ROOT), "show", "6af5a76:site/js/app.js"], capture_output=True, text=True)
    if antes.returncode == 0:
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / "app.js"; f.write_text(antes.stdout, encoding="utf-8")
            v = _conviene(_caso_dia(), str(f))["split"]
        assert v["total"] == 37546 and sorted(x["s"] for x in v["parts"]) == ["dia", "disco"], v


def test_conviene_contra_todas_las_formas():
    """Mejoras 27/12 · 1: con carritos de ejemplo (descuentos con mínimo y tope, envío, mínimo online) la opción ② queda a
    menos de 2 % de la mejor forma posible de repartir entre dos comercios, y la ③ nunca sale más cara que la ②."""
    import random
    rnd = random.Random(27)
    for n in (6, 11, 11, 12):
        stores = [{"id": f"s{i}", "name": f"S{i}", "tipo": "super", **({"online": {"envio": rnd.randint(0, 5000), "gratis_desde": rnd.choice([0, 30000]),
                   "minimo": rnd.choice([0, 0, 15000])}} if rnd.random() < .3 else {})} for i in range(4)]
        promos = [{"id": f"p{i}", "medio": "modo", "stores": [s["id"]], "dias": [6], "pct": rnd.choice([10, 15, 20, 25, 30]),
                   "tope": rnd.choice([None, rnd.randint(2000, 12000)]), "minimo": rnd.choice([0, rnd.randint(5000, 40000)]), "canal": "ambos",
                   "pago": [], "requiere": [], "bancos": [], "acumulable": rnd.choice([True, True, False])} for i, s in enumerate(stores) if rnd.random() < .6]
        prods = []
        for k in range(n):
            b = rnd.randint(1000, 16000)
            ofs = []
            for s in stores:
                if rnd.random() < .85:
                    o = {"s": s["id"], "p": round(b * rnd.uniform(.8, 1.3))}
                    if "online" in s: o["po"] = round(b * rnd.uniform(.8, 1.3))
                    ofs.append(o)
            prods.append({"id": f"x{k}", "name": f"Producto {k}", "offers": ofs})
        r = _conviene({"stores": stores, "promos": promos, "medios": ["modo"], "day": 6, "exhaustivo": True, "products": prods,
                       "items": [[p["id"], 1] for p in prods]})
        if not r["exhaustivo"]:
            continue
        assert r["split"]["total"] <= r["exhaustivo"]["total"] * 1.02, (n, r["split"], r["exhaustivo"])
        assert r["multi"]["total"] <= r["split"]["total"], (r["multi"], r["split"])


def test_conviene_textos_y_fechas():
    """Mejoras 27/12 · 1 y 7: la respuesta dice los comercios; no se afirma «Ir a más comercios no baja el total»;
    «hoy» solo con precios de hoy o de ayer; el aviso amarillo vuelve si los precios siguen envejeciendo."""
    import subprocess
    app = (ROOT / "site/js/app.js").read_text(encoding="utf-8")
    assert "no baja el total: lo más barato" not in app and "Te conviene comprar" in app and "es un reintegro" in app
    assert "Más barato hoy" not in app and "Ofertas destacadas de hoy" not in app
    assert "${hace(D.updated)}" in app.split("function avisoArmar")[1].split("\n")[1]   # la clave del aviso cerrado cambia cada día
    js = r"""
const fs = require("fs"), vm = require("vm"), app = fs.readFileSync(process.argv[1], "utf8");
const linea = n => app.match(new RegExp("^const " + n + " = .*$", "m"))[0].replace(/^const /, "var ");
const ctx = { Math, JSON, Date: class extends Date { constructor(...a) { super(...(a.length ? a : [Date.parse("2026-12-26T21:00:00Z")])); } static now() { return Date.parse("2026-12-26T21:00:00Z"); } } };
vm.createContext(ctx); vm.runInContext(["fechaDM", "hoyAR", "hace", "alDia"].map(linea).join("\n"), ctx);
console.log(JSON.stringify([ctx.hoyAR(), ctx.hace("2026-12-23"), ctx.alDia("2026-12-23"), ctx.alDia("2026-12-25"), ctx.alDia("2026-12-26"), ctx.alDia(null)]));
"""
    out = json.loads(subprocess.run(["node", "-e", js, str(ROOT / "site/js/app.js")], capture_output=True, text=True, check=True).stdout)
    assert out == ["2026-12-26", 3, "· precios del 23/12", "", "", ""], out   # 21 h del 26/12 en UTC = 18 h del 26/12 en Argentina


def test_navegacion_letra_foco_y_fotos():
    """Mejoras 27/12 · 3, 4 y 6: letra de la navegación de 13 px o más (y «Aa» la agranda), foco blanco sobre el verde,
    aviso en un renglón en el celular, y el dibujito del producto mientras la foto carga o si llega vacía."""
    import re
    css = (ROOT / "site/css/app.css").read_text(encoding="utf-8")
    bloque = css.split("/* ---- mejoras 27/12 ----")[1]
    tam = lambda sel: [float(x) for x in re.findall(r"(?:^|[}\n] *)" + re.escape(sel) + r"\{font-size:([\d.]+)px\}", bloque)]
    assert tam("header.site .hin .hbtn .hl") == [13] and tam(".bnav a,.bnav button") == [13] and tam(".atajos a b") == [13]
    assert "html.letra2 header.site .hin .hbtn .hl{font-size:14.5px}" in css and tam("html.letra2 .bnav a,html.letra2 .bnav button")[0] > 13
    assert "html.letra2 .atajos a b{font-size:16px}" in bloque
    assert "header.site :focus-visible,.hero2 :focus-visible,.win :focus-visible{outline-color:#fff" in bloque
    assert ".avisodatos .avl{display:none}" in bloque and ".hasimg::before{content:attr(data-e)" in bloque
    app = (ROOT / "site/js/app.js").read_text(encoding="utf-8")
    pi = app.split("function prodImg(p, cls) {")[1].split("\n}")[0]
    assert 'data-e="${e}"' in pi and 'onload="fotoOk(this)"' in pi and "window.fotoOk = img =>" in app
    assert '<span class="avl"> (hace ${atraso} días)' in app
def test_mejora8_veredicto_igual_en_paginas_y_web():
    """mejoras 27/12 · 8 y 11: las páginas a las que llega la gente desde Google (/p/ y /precios/) dicen si el precio está
    bien, con la misma regla y la misma frase corta que la ficha de la web (veredicto y verTxt de app.js)."""
    import subprocess, regla_precio as RP
    casos = [{"hab": [1000, 30], "ahora": 880, "oferta": False}, {"hab": [1000, 30], "ahora": 1080, "oferta": False},
             {"hab": [1000, 19], "ahora": 1020, "oferta": False}, {"hab": [4800, 30, 1], "ahora": 4800, "oferta": False},
             {"hab": [4800, 30, 0], "ahora": 4790, "oferta": True}, {"hab": [1000, 30], "ahora": 950, "oferta": False},
             {"hab": [1000, 30], "ahora": 1050, "oferta": False}, {"hab": [1000, 30], "ahora": 1045, "oferta": False},
             {"hab": [1000, 30], "ahora": 1125, "oferta": False}, {"hab": [0, 30], "ahora": 900, "oferta": False}, {"hab": None, "ahora": 900, "oferta": False}]
    with tempfile.TemporaryDirectory() as td:
        f = Path(td) / "c.json"; f.write_text(json.dumps(casos), encoding="utf-8")
        js = json.loads(subprocess.run(["node", str(ROOT / "tests/regla/veredicto.mjs"), str(f)], capture_output=True, text=True, check=True).stdout)
    for c, j in zip(casos, js):
        v = RP.veredicto(c["hab"], c["ahora"])
        if j is None:
            assert v is None, c; continue
        t, k = RP.veredicto_txt(v, c["oferta"])
        assert k == j[1] and t == j[0].replace("$\xa0", "$").replace("$ ", "$"), (c, t, j)   # la web pone «$ 4.800», las páginas «$4.800»
    assert "habitual" not in json.dumps(js)   # la frase vieja repetía «habitual» dos veces
    assert RP.veredicto_txt(RP.veredicto([1000, 30], 880))[0] == "<b>Buen precio:</b> 12% menos que lo normal en el último mes ($1.000)"
    assert "últimos 19 días" in RP.veredicto_txt(RP.veredicto([1000, 19], 1020))[0]   # con menos de 4 semanas no dice «el último mes»


def test_mejora8_paginas_y_guias_enlazadas():
    """mejoras 27/12 · 8: las páginas /p/ y las 10 guías «Precio de … hoy» tienen enlaces que Google puede seguir."""
    import re, make_pages as MP, make_guias as MG
    # la portada enlaza todas las guías (antes solo la de yerba) y cada guía siempre tiene página
    idx = (ROOT / "site/index.html").read_text(encoding="utf-8")
    for a, *_ in MG.GUIAS:
        assert f'href="precios/{a}.html"' in idx, a
    assert MG.enlaces_guias("", "yerba").count("<a ") == len(MG.GUIAS) - 1 and "yerba.html" not in MG.enlaces_guias("", "yerba")
    g = (ROOT / "scripts/make_guias.py").read_text(encoding="utf-8")
    assert "indexar=False" in g   # con pocos productos la guía existe igual (sin indexar), así el enlace no da error
    assert "guias_pie(prefijo)" in (ROOT / "scripts/make_descuentos.py").read_text(encoding="utf-8")
    # las tarjetas de la web enlazan p/<código>.html con el mismo mínimo de comercios con que se arman las páginas
    app = (ROOT / "site/js/app.js").read_text(encoding="utf-8")
    assert int(re.search(r"\bPAG_MIN = (\d+)", app).group(1)) == MP.MIN_COMERCIOS
    assert "${nomA(p, conTam(p))}" in app and 'closest("a.plink")) e.preventDefault()' in app
    # guía y parecidos de cada página
    mk = lambda i, n, cat, k: {"id": i, "name": n, "cat": cat, "offers": [{"s": f"s{j}"} for j in range(k)]}
    prods = [mk("1", "Yerba Playadito 1 kg", "almacen", 9), mk("2", "Yerba Taragui 500 g", "almacen", 8), mk("3", "Yerba Amanda 1 kg", "almacen", 7),
             mk("4", "Galletitas Oreo 118 g", "almacen", 9), mk("5", "Galletitas Toddy 200 g", "almacen", 6), mk("6", "Mate cocido saquitos", "almacen", 6)]
    guia, par = MP.enlaces_entre_paginas(prods)
    assert guia["1"] == ("yerba", "la yerba") and "4" not in guia and "6" not in guia   # «mate cocido» no es yerba
    assert [x["id"] for x in par["1"]] == ["2", "3"] and [x["id"] for x in par["4"]] == ["5"] and par["6"] == []


def test_mejora10_portada_sin_esperar_el_catalogo():
    """mejoras 27/12 · 10: el archivo chico de portada (scripts/make_inicio.py) tiene lo que la portada muestra en
    «Ofertas destacadas» y «Lo más buscado»: con las funciones de la propia web (tests/regla/inicio.mjs) elige los mismos
    productos que con el catálogo entero, sin cadenas sacadas y sin las que en CABA no se ven. Y pesa poco."""
    import subprocess, gzip, make_inicio as MI, regla_precio as RP
    from build_data import descolumnar
    src = ROOT / "site/data/products.json"
    d = json.loads(src.read_text(encoding="utf-8"))
    assert len(MI.canasta_de_app()) >= 10   # la lista de búsquedas se lee de app.js (una sola fuente)
    with tempfile.TemporaryDirectory() as td:
        for f in ("products.json", "sucursales.json", "sucursales_extra.json"):   # con las sucursales, como al publicar
            (Path(td) / f).write_text((ROOT / "site/data" / f).read_text(encoding="utf-8"), encoding="utf-8")
        out, n = MI.armar(td, MI.canasta_de_app())
        assert n <= 2 * (MI.N_OFERTAS + MI.N_CANASTA * len(MI.canasta_de_app())), n
        assert len(gzip.compress(out.read_bytes(), 9)) < 20_000, "el archivo de portada tiene que ser chico"
        regionales = ",".join(sorted(RP.contexto_caba(d)[2]))
        for fuera in ("", regionales):
            r = json.loads(subprocess.run(["node", str(ROOT / "tests/regla/inicio.mjs"), str(src), str(out), fuera], capture_output=True, text=True, check=True).stdout)
            assert r["ofertas"][0] == r["ofertas"][1] and len(r["ofertas"][0]) == min(8, len(r["ofertas"][1])), (fuera, r["ofertas"])
            assert r["canasta"][0] == r["canasta"][1] and r["canasta"][0], (fuera, r["canasta"])
    app = (ROOT / "site/js/app.js").read_text(encoding="utf-8")
    assert 'fetch(DIR() + "inicio.json")' in app and "destacadasTodas(L)" in app and "canasta(L)" in app
    wf = (ROOT / ".github/workflows/publicar.yml").read_text(encoding="utf-8")
    assert wf.count("python3 scripts/make_inicio.py") == 2   # al publicar y en las pruebas


def test_mejora10_sin_senal_abre_lo_guardado():
    """mejoras 27/12 · 10: sin señal (o con «una rayita») la página principal y el código se abren desde lo guardado
    (StaleWhileRevalidate) y no esperan a la red; si se publicó una versión nueva, la web lo avisa."""
    sw = (ROOT / "site/sw.js").read_text(encoding="utf-8")
    assert 'VERSION = "cs-v20"' in sw   # versión de caché nueva, para que se instale el service worker nuevo
    i = sw.index("new StaleWhileRevalidate({ cacheName: APP")
    assert "raiz(url)" in sw[sw.rfind("registerRoute(", 0, i):i] and "woff2" in sw[sw.rfind("registerRoute(", 0, i):i]
    assert "networkTimeoutSeconds: 2," in sw and "networkTimeoutSeconds: 3.5" not in sw
    assert 'c.postMessage({ t: "nueva" })' in sw
    assert 'e.data.t === "nueva") nuevaVer()' in (ROOT / "site/js/app.js").read_text(encoding="utf-8")


def test_mejora13_iconos_de_linea():
    """mejoras 27/12 · 13: los íconos que más se ven (categorías del inicio, etiquetas de oferta y de descuento,
    ficha del producto, carrito, ubicación) son íconos de línea del sprite y no emojis; cada ícono pedido existe."""
    import re
    html = (ROOT / "site/index.html").read_text(encoding="utf-8")
    js = {f: (ROOT / "site/js" / f).read_text(encoding="utf-8") for f in ("app.js", "secciones.js")}
    hay = set(re.findall(r'<symbol id="i-([\w-]+)"', html))
    usados = set()
    for t in js.values():
        usados |= set(re.findall(r'\bic\("([\w-]+)"\)', t))
    cic = re.search(r"const CIC = \{(.*?)\};", js["app.js"]).group(1)
    chips = next(l for l in js["app.js"].split("\n") if l.startswith("const canalChips"))   # chips de «Dónde comprar»
    usados |= set(re.findall(r'\["[a-z]+", "[^"]+", "([\w-]+)"\]', chips))
    usados |= set(re.findall(r':\s*"([\w-]+)"', cic))
    assert usados - hay == set(), usados - hay
    for k in ("bebes_mascotas", "limpieza", "perfumeria", "bebidas", "lacteos", "almacen", "otros"):
        assert f"{k}:" in cic, k
    app = js["app.js"]
    app = app[:app.index("function vConviene(")] + app[app.index("function bindPlanner("):]   # ¿Dónde conviene? no se tocó
    assert '<span class="e" aria-hidden="true">${catIc(c)}</span>' in app
    for emo in ("🏷️ ${esc(", "💳 Hoy", "🛒 Online", "🏬 En el local", "📍 Cerca de", "⚠️ Desactualizado"):
        assert emo not in app, emo
    assert '<span class="lg-ic" aria-hidden="true"><svg class="ic">' in html



def test_emojis_a_iconos():
    """27/12 (Bruno: «Cambiar los emojis»): en lo que se ve en la página ya no quedan emojis, son íconos de línea del
    sprite. Quedan a propósito: el dibujito de los productos sin foto, el texto que se manda por WhatsApp o correo,
    el título del evento de calendario y el lector de tickets (saca las tildes ✅ de una lista pegada)."""
    import re
    emo = re.compile("[\U0001F300-\U0001FAFF\u2600-\u26FF\u2700-\u27BF\u2B50\u23F0-\u23FA\u2B07]")
    sigue = ("✕", "✓", "↗", "➤", "☰", "✔", "✖")
    permitido = ("const EMO = ", "const emoji = ", "let t = `🛒 Mi carrito", "t += `\\n", "calendar.google.com", "SUMMARY:🛒", "✅☑️🔲⬜")
    malos = []
    for f in sorted((ROOT / "site").rglob("*")):
        if f.suffix not in (".js", ".html", ".css") or "vendor" in f.parts or "data" in f.parts:
            continue
        t = re.sub(r"/\*.*?\*/|<!--.*?-->", "", f.read_text(encoding="utf-8"), flags=re.S)
        for n, l in enumerate(t.split("\n"), 1):
            l2 = re.sub(r"^\s*//.*|\s//\s.*$", "", l)
            if any(e for e in emo.findall(l2) if e not in sigue) and not any(k in l2 for k in permitido):
                malos.append(f"{f.name}: {l2.strip()[:80]}")
    assert not malos, malos
    html = (ROOT / "site/index.html").read_text(encoding="utf-8")
    hay = set(re.findall(r'<symbol id="i-([\w-]+)"', html))
    usados = set()
    for f in (ROOT / "site/js").glob("*.js"):
        usados |= set(re.findall(r'\bic\("([\w-]+)"\)', f.read_text(encoding="utf-8")))
    app = (ROOT / "site/js/app.js").read_text(encoding="utf-8")
    usados |= set(re.findall(r':\s*"([\w-]+)"', re.search(r"const FPI = \{(.*?)\};", app).group(1)))
    usados |= set(re.findall(r':\s*"([\w-]+)"', re.search(r"const CIC = \{(.*?)\};", app, re.S).group(1)))
    assert usados - hay == set(), usados - hay
    for k in ("e-heladeras", "e-lavado", "e-aires", "e-cocina", "e-clima", "e-pequenos", "e-cuidado", "e-tecno"):
        assert f'"{k}":' in app, k
    assert 'pz.innerHTML = BAN.pausa ? ic("play")' in app and "⏸" not in app


def test_mejoras_27_12_marca_en_mayusculas():
    """mejoras 27/12 · 2 (Bruno eligió hacerlo): la marca en MAYÚSCULAS dentro del nombre pasa a letra normal; el resto
    del nombre no cambia (ni palabras, ni orden, ni lo que lleva números)."""
    m = bd.marca_en_nombre
    assert m("Leche UAT Entera LA SERENISIMA 3% Bot 1L", "LA SERENISIMA") == "Leche UAT Entera La Serenisima 3% Bot 1L"
    assert m("Agua ECO DE LOS ANDES Sin Gas 2lt", "Eco De Los Andes") == "Agua Eco de los Andes Sin Gas 2lt"
    assert m("PAMPERS baby dry M 26 un (z)", "PAMPERS") == "Pampers baby dry M 26 un (z)"
    assert m("Vino SANTA JULIA RESERVA chardonnay", "Santa Julia") == "Vino Santa Julia RESERVA chardonnay"   # solo la marca
    assert m("Licuadora BGH 600W", "BGH") == "Licuadora BGH 600W"   # sigla sin vocales: igual
    assert m("Fideos Sin Marca SPAGHETTI", "Sin Marca") == "Fideos Sin Marca SPAGHETTI"
    assert m("Yerba Taragui 1kg", "Taragui") == "Yerba Taragui 1kg"   # ya bien escrita: igual
    assert m("Té INTI ZEN en saquitos", "INTI ZEN") == "Té Inti Zen en saquitos"


def test_cadena_que_no_vino_se_conserva_con_su_fecha():
    """28/12/2026: Diarco y Makro no vinieron en ningún archivo del día y el control frenó toda la publicación.
    Ahora se conservan de la lectura anterior con SU fecha (sin la parte online), salvo que tengan más de 10 días."""
    with tempfile.TemporaryDirectory() as t:
        raw = Path(t)
        ant = {"date": "2026-12-23", "fechas": {"makro": "2026-12-22"}, "items": [
            {"store": "makro", "ean": "1", "price": 100, "price_online": 90, "url": "x"},
            {"store": "diarco", "ean": "1", "price": 110},
            {"store": "dia", "ean": "1", "price": 120},
            {"store": "coto", "ean": "1", "price_online": 130}]}
        (raw / "sepa-2026-12-23.json").write_text(json.dumps(ant), encoding="utf-8")
        (raw / "sepa-2026-12-28.json").write_text(json.dumps({"date": "2026-12-28", "items": []}), encoding="utf-8")  # la de hoy no cuenta
        st = [{"id": "makro", "sepa_banderas": ["MAKRO"]}, {"id": "diarco", "sepa_banderas": ["DIARCO"]},
              {"id": "dia", "sepa_banderas": ["DIA"]}, {"id": "coto", "sepa_banderas": ["COTO"]}, {"id": "web", "sepa_banderas": []}]
        items, fechas = [{"store": "dia", "ean": "1", "price": 125}], {"dia": "2026-12-28"}
        c = sf.conservar_faltantes(items, fechas, "2026-12-28", st, raw_dir=raw)
        assert c == {"makro": 1, "diarco": 1}, c
        assert fechas == {"dia": "2026-12-28", "makro": "2026-12-22", "diarco": "2026-12-23"}, fechas
        mk = next(i for i in items if i["store"] == "makro")
        assert mk == {"store": "makro", "ean": "1", "price": 100}, mk   # sin precio online ni enlace
        assert [i["price"] for i in items if i["store"] == "dia"] == [125]   # la que vino hoy no se toca
        # más de 10 días: no se conserva (que el control avise)
        items2, f2 = [], {}
        assert sf.conservar_faltantes(items2, f2, "2027-01-03", st, raw_dir=raw) == {} and items2 == []
        # y quedan anotadas para que el control (check_data.py) no frene toda la actualización por ellas (30/12/2026)
        (raw / "sepa-2026-12-28.json").unlink()   # la lectura anterior es la del 23/12, con Diarco y Makro
        sf.ESTADO.pop("sin_informar", None)
        items3, f3 = [], {}
        assert sf.conservar_faltantes(items3, f3, "2027-01-03", st, raw_dir=raw) == {} and items3 == [], items3
        assert sf.ESTADO.get("sin_informar", {}).get("diarco") == "2026-12-23", sf.ESTADO.get("sin_informar")
        assert sf.ESTADO["sin_informar"].get("makro") == "2026-12-22", sf.ESTADO["sin_informar"]

if __name__ == "__main__":
    fails = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            try:
                fn(); print("ok  ", name)
            except Exception as e:
                fails += 1; print("FALLA", name, repr(e))
    sys.exit(1 if fails else 0)
