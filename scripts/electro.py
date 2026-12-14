"""Electro y hogar: separa los electrodomésticos del resto del súper.

Los súper que comparamos también venden heladeras, lavarropas, aires, televisores, etc. Antes quedaban
mezclados en "Hogar y otros" (y algunos mal: aires en Perfumería, lavarropas en Limpieza). Acá se les da
un rubro propio ("e-…"); la web los muestra en su propio apartado, "Electro y hogar", aparte del súper.

Se reconoce por cómo EMPIEZA el nombre (el tipo de producto va adelante: "Heladera Gafa 282l…"), para no
confundir "Tableta de chocolate" con una tablet ni "Lavavajillas Magistral 500 ml" con un lavavajillas.

Uso:
  - build_data.py y build_data_prov.py llaman a rubro() al armar los datos de cada día.
  - python3 scripts/electro.py site/data  → reclasifica archivos ya armados (products.json,
    products-top.json, meta.json y los de cada provincia en site/data/p/*). Se puede correr varias veces.
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

# id, nombre, emoji, cómo empieza el nombre (sin tildes, en minúscula)
RUBROS = [
    ("e-tv", "Televisores", "📺", r"(smart )?(led )?(tv|televisor)\b|smart tv|led tv|qled"),
    ("e-heladeras", "Heladeras y freezers", "🧊", r"heladera|freezer|refrigerador|exhibidora|cava (de )?vinos|frigobar"),
    ("e-lavado", "Lavarropas y secarropas", "🧺",
     r"lavarropa|lavasecarropa|secarropa|centrifugador|lava ?vajillas? (\w+ )*\d+ cubiertos"
     r"|lavavajillas (drean|whirlpool|electrolux|bgh|samsung|lg|patrick|philco|gafa|candy|ariston)"),
    ("e-aires", "Aires acondicionados", "❄️", r"aire (acondicionado|acond|split|portatil|inverter)|acondicionador de aire|split (inverter|frio)"),
    ("e-cocina", "Cocinas, hornos y microondas", "🍳",
     r"cocina (a gas|electrica|multigas|\w+ \d+ ?cm)|anafe|horno (electrico|el\b|de empotrar|empotrable)|microondas|purificador|extractor de aire"),
    ("e-clima", "Calefacción, ventiladores y termotanques", "🌀",
     r"ventilador|turbo ventilador|estufa|caloventor|calefactor|convector|panel calefactor|radiador|termotanque|calefon"
     r"|climatizador|deshumidificador|humidificador|loza radiante"),
    ("e-pequenos", "Pequeños electro", "🔌",
     r"pava (electrica|el\b|digital)|jarra electrica|cafetera (?!embolo|italiana)|tostadora|licuadora|minipimer|mixer|batidora"
     r"|procesadora|multiprocesadora|freidora|air ?fryer|sandwichera|waflera|exprimidor (electrico|de jugo)|juguera|yogurtera"
     r"|aspiradora|plancha (a vapor|vapor|de ropa|seca)|vaporizador|olla (electrica|multifuncion)|arrocera|grill electrico"
     r"|parrilla electrica|picadora|molinillo (electrico|oster|de cafe)|maquina de (cafe|pan)|fabrica de pastas"),
    ("e-cuidado", "Cuidado personal", "💇",
     r"secador (de pelo|pelo|de cabello)|plancha (de pelo|pelo|para pelo|alisadora|de cabello)|planchita|alisador|rizador"
     r"|ondulador|afeitadora (?!bic|desechable|gillette)|cortadora (de pelo|pelo|de barba|barba)|corta ?pelo|recortadora"
     r"|depiladora|cepillo (secador|alisador|electrico)|balanza (de bano|digital|personal)"),
    ("e-tecno", "Celulares, audio y computación", "📱",
     r"celular|smartphone|tablet\b|notebook|netbook|auricular|parlante|barra de sonido|smartwatch|reloj inteligente|consola"
     r"|joystick|impresora|camara (digital|de seguridad)|router|mouse|teclado|monitor\b|pendrive|tarjeta de memoria"
     r"|cargador|power ?bank|radio (?!control)|equipo de musica|microcomponente"),
]
BARATOS = {"e-pequenos", "e-cuidado"}   # si sale menos de esto, no es un aparato (un molinillo de pimienta, un táper)
PISO = 10000
_RX = [(cid, re.compile(r"^(?:(?:nuevo|nueva|combo|kit|set)\s+)?(?:" + rx + ")")) for cid, _, _, rx in RUBROS]
IDS = {r[0] for r in RUBROS}


def _norm(s):
    s = unicodedata.normalize("NFD", (s or "").lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return " ".join(re.sub(r"[^a-z0-9ñ]+", " ", s).split())


def rubro(name, precio=None):
    """Rubro de Electro y hogar ("e-tv", "e-heladeras"…) o None si no es un electrodoméstico."""
    n = _norm(name)
    for cid, rx in _RX:
        if rx.match(n):
            if cid in BARATOS and precio is not None and precio < PISO:
                return None
            return cid
    return None


def cats_meta():
    return [{"id": c[0], "name": c[1], "emoji": c[2], "grupo": "electro"} for c in RUBROS]


def _precio(oferta):
    """Precio más bajo de una oferta en el formato por columnas: [tienda, precio, precio online, …]."""
    vs = [v for v in oferta[1:3] if isinstance(v, (int, float)) and v > 0]
    return min(vs) if vs else None


def _reclasificar_productos(d):
    if "P" in d:   # formato por columnas (v2)
        P, cats = d["P"], list(d["cats_i"])
        viejos = [cats[i] if i >= 0 else "" for i in P["cat"]]
        nuevos = []
        for i, nom in enumerate(P["name"]):
            ps = [x for x in (_precio(o) for o in d["O"][i]) if x]
            c = viejos[i]
            if c in IDS:   # ya estaba clasificado: se vuelve a mirar por si cambió la lista
                c = "otros"
            nuevos.append(rubro(nom, min(ps) if ps else None) or c)
        orden = sorted({c for c in nuevos if c})
        ci = {c: i for i, c in enumerate(orden)}
        d["cats_i"] = orden
        P["cat"] = [ci.get(c, -1) for c in nuevos]
    elif "products" in d:
        for p in d["products"]:
            ps = [o.get("p") or o.get("po") for o in p.get("offers", []) if o.get("p") or o.get("po")]
            c = "otros" if p.get("cat") in IDS else p.get("cat")
            p["cat"] = rubro(p["name"], min(ps) if ps else None) or c
    if "cats" in d:
        d["cats"] = [c for c in d["cats"] if c.get("id") not in IDS] + cats_meta()
    return d


def aplicar(carpeta):
    base = Path(carpeta)
    dirs = [base] + sorted(x for x in (base / "p").glob("*") if x.is_dir()) if (base / "p").is_dir() else [base]
    n = 0
    for dd in dirs:
        for nombre in ("products.json", "products-top.json", "meta.json"):
            f = dd / nombre
            if not f.exists():
                continue
            d = json.loads(f.read_text(encoding="utf-8"))
            _reclasificar_productos(d)
            f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            n += 1
    return n


if __name__ == "__main__":
    carpeta = sys.argv[1] if len(sys.argv) > 1 else "site/data"
    n = aplicar(carpeta)
    print(f"Electro y hogar: {n} archivos revisados en {carpeta}")
