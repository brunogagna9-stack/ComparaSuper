"""En qué productos NO vale un descuento: se lee de las bases y condiciones y se resume en rubros claros.

De dónde sale (el primero que sepa, gana):
  1. data/promos_excluye.json  - frases copiadas a mano de las bases oficiales (o de una nota periodística, y se aclara),
     por descuento ("ids"), por banco o billetera en ciertos comercios ("medio" + "stores") o por comercio ("stores").
  2. Los términos y condiciones de la propia promo en MODO (modo_fetch.py los pasa por frases_de()).
Nunca se inventa: si nada lo dice, el descuento queda sin dato y la web avisa que hay que mirar las bases.

Cada descuento con dato lleva "excluye":
  no      rubros excluidos, en palabras simples ("Carnes", "Vinos y bebidas con alcohol"...)
  frases  las frases tal cual están en las bases (se muestran como prueba)
  fuente  dirección de donde salieron;  tipo  "oficial" o "prensa";  fecha  cuándo se leyeron
"""
import json
import re
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"

CLAVE = re.compile(r"no (participa|participan|aplica|aplican|incluye|incluyen|v[aá]lid[oa]s? para|alcanza|alcanzan|comprende)|quedan? exclu|exclu(id|y)[eoa]s?|se exceptúa|excepto|con excepci[oó]n|no se encuentran? (incluid|alcanzad)", re.I)

# rubros, en el orden en que se muestran
RUBROS = [
    (r"carn(e|es|icer[ií]a)|cortes? (vacun|de cerdo|de carne)|novill|ternera|achura|\baves\b|pollo|\bcerdos?\b|porcin|bovin|ovin|cordero|menudencia", "Carnes"),
    (r"embutid", "Embutidos"),
    (r"fiambrer", "Fiambrería"),
    (r"pescad", "Pescados"),
    (r"frutas|verduras", "Frutas y verduras"),
    (r"bebidas? (con alcohol|alcoh)|\bvinos?\b|bodegas?|champa|espumante|cervezas?", "Vinos y bebidas con alcohol"),
    (r"leches? (infantil|maternizad)", "Leches infantiles"),
    (r"electrodom", "Electrodomésticos"),
    (r"celulares|tecnolog[ií]a|electr[oó]nica", "Celulares y tecnología"),
    (r"bazar|rubros? hogar|\bhogar\b", "Bazar y hogar"),
    (r"textil|indumentaria", "Textil"),
    (r"precios cuidados", "Precios Cuidados"),
    (r"tarjetas? de regalo|gift ?card", "Tarjetas de regalo"),
    (r"venta al bulto|packs? familiar|precios? de venta mayorista|venta mayorista|ventas a comerciantes|\bbultos?\b", "Compras por bulto o mayoristas"),
    (r"compras? (online|por internet|web)|\benv[ií]os\b|delivery|rappi|pedidos ?ya", "Compras online o con envío"),
]
RUBROS = [(re.compile(rx, re.I), nombre) for rx, nombre in RUBROS]
SOLO_PAGO = re.compile(r"billetera|tarjeta|qr\b|transferencia|mora|atraso|d[eé]bito|cr[eé]dito|pos m[oó]vil|efectivo|plataforma", re.I)


def limpiar(t):
    t = re.sub(r"<[^>]+>", " ", t or "")
    return re.sub(r"\s+", " ", t).strip()


def frases_de(texto, maximo=12):
    """Las frases del texto que dicen que algo no participa del descuento."""
    salida, vistas = [], set()
    for m in re.finditer(r"[^.;•\n]{0,200}(?:%s)[^.;•\n]{0,300}" % CLAVE.pattern, limpiar(texto), re.I):
        f = m.group(0).strip(" *-–·")
        k = f.lower()[:90]
        if len(f) < 25 or k in vistas:
            continue
        vistas.add(k)
        salida.append(f[:500])
    return salida[:maximo]


def rubros(frases):
    """Rubros excluidos que nombran las frases (sin contar las que hablan solo de medios de pago)."""
    hay = []
    for f in frases:
        sin_pago = SOLO_PAGO.sub(" ", f)
        for rx, nombre in RUBROS:
            if rx.search(sin_pago) and nombre not in hay:
                hay.append(nombre)
    return [n for _, n in RUBROS if n in hay]


def de_productos(frases):
    """Solo las frases que hablan de productos o rubros (las de medios de pago ya se muestran en otro lado)."""
    return [f for f in frases if rubros([f])]


def armar(frases, fuente, tipo, fecha):
    fs = de_productos(frases)
    if not fs:
        return None
    return {"no": rubros(fs), "frases": fs[:4], "fuente": fuente, "tipo": tipo, "fecha": fecha}


def aplicar(promos):
    """Agrega "excluye" a cada descuento que tenga dato (lo cargado a mano gana sobre lo leído en MODO)."""
    p = DATA / "promos_excluye.json"
    reglas = json.loads(p.read_text(encoding="utf-8")).get("reglas", []) if p.exists() else []

    def regla_para(pr):
        ss = set(pr.get("stores") or [])
        for nivel in ("ids", "medio", "stores"):
            for r in reglas:
                if nivel == "ids" and pr.get("id") in r.get("ids", []):
                    return r
                if nivel == "medio" and r.get("medio") == pr.get("medio") and ss and ss <= set(r.get("stores", [])) and not r.get("ids"):
                    return r
                if nivel == "stores" and not r.get("medio") and not r.get("ids") and ss and ss <= set(r.get("stores", [])):   # todos los comercios de la promo
                    return r
        return None

    for pr in promos:
        r = regla_para(pr)
        if r:
            x = armar(r["frases"], r.get("fuente"), r.get("tipo", "oficial"), r.get("verificado"))
            if x:
                if r.get("nota"):
                    x["nota"] = r["nota"]
                pr["excluye"] = x
    return promos
