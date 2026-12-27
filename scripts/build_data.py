"""Arma los archivos que usa la web (site/data/*.json) a partir de las lecturas diarias.

Entrada:  data/raw/*.json   (una lectura por día: sepa-AAAA-MM-DD.json o demo-AAAA-MM-DD.json)
          data/history.json (historial acumulado; se actualiza acá)
          data/stores.json, data/promos_pago.json
Salida:   site/data/products.json, site/data/history.json, site/data/promos.json

Uso: python scripts/build_data.py
"""
from zoneinfo import ZoneInfo
import json, re, datetime as dt, statistics, unicodedata
from collections import Counter
from pathlib import Path
import acumulable
import regla_precio
import exclusiones
import electro

ROOT = Path(__file__).resolve().parent.parent
RAW, OUT = ROOT / "data" / "raw", ROOT / "site" / "data"
TOP_N = 5000   # productos del archivo chico products-top.json
HIST_DAYS = 90               # días de historial que se guardan
ANOM_DOWN, ANOM_UP = -50, 80
MIN_PRECIO = 50      # pesos: debajo de esto es un error de carga
MIN_OFERTAS = 2      # con datos reales solo se publican productos que se venden en 2 o más comercios (si no, no hay qué comparar)  # % de cambio diario a partir del cual se avisa "precio inusual"

CATS = [  # id, nombre, emoji, palabras clave. Se comparan con el nombre sin tildes ni signos: una palabra clave de 4+ letras
          # también reconoce abreviaturas que empiezan igual ("galle" → galletitas). El orden importa: gana la primera categoría.
    ("bebes_mascotas", "Bebés y mascotas", "🐾", ["panal", "pañal", "toallitas humedas", "toallas humedas", "mamadera", "chupete", "perro", "perros",
        "gato", "gatos", "cachorro", "pedigree", "whiskas", "dog chow", "cat chow", "piedras sanitarias", "mascota"]),
    ("limpieza", "Limpieza", "🧽", ["detergente", "lavavajilla", "lavandina", "suavizante", "quitamanchas", "limpiador", "limpia", "desinfectante",
        "desengrasante", "jabon ropa", "jabon para ropa", "jabon e polvo", "jabon en polvo", "jabon liquido para ropa", "para ropa", "papel higienico",
        "rollo de cocina", "rollo cocina", "servilleta", "esponja", "fibra", "trapo", "guante", "bolsa residuo", "bolsas residuo", "residuos",
        "insecticida", "matamoscas", "aromatizante", "aromatiz", "desodorante ambiente", "desodorante de ambiente", "inodoro", "canasta liquida", "cera", "lustramuebles",
        "repelente", "espiral", "lavarropas", "prelavado", "blanqueador", "toalla de papel"]),
    ("perfumeria", "Perfumería e higiene", "🧴", ["shampoo", "shamp", "acondicionador", "enjuague", "pasta dental", "crema dental", "hilo dental",
        "cepillo dental", "jabon de tocador", "jabon tocador", "jabon d tocad", "jabon de toca", "jabon liquido", "jabon liq", "jabon", "desodorante",
        "antitranspirante", "toalla femenina", "toallas femeninas", "toalla femeni", "toallitas femeninas", "protector diario", "protectores diarios",
        "tampon", "afeitar", "maquina desechable", "after shave", "coloracion", "tintura", "crema corporal", "crema de manos", "protector solar",
        "algodon", "hisopo", "panuelos", "alcohol en gel", "preservativo", "gel", "talco", "maquillaje", "esmalte", "depilar", "cotonete", "colonia",
        "perfume", "locion", "serum", "limpieza facial", "crema facial", "eau de", "micelar", "quitaesmalte", "acond", "repuesto",
        "maquina de afeitar", "cepillo de dientes", "toallitas desmaquillantes"]),
    ("bebidas", "Bebidas", "🥤", ["gaseosa", "agua", "jugo", "cerveza", "vino", "espumante", "champagne", "sidra", "soda", "fernet", "aperitivo",
        "gin", "vodka", "whisky", "ron", "licor", "oporto", "energizante", "isotonica", "bebida", "beb", "amargo", "tonica", "malbec", "cabernet",
        "torrontes", "vermouth", "cafe frio", "te frio", "agua saborizada", "bitter", "cerv"]),
    ("lacteos", "Lácteos, fiambres y frescos", "🥛", ["leche", "yogur", "yog", "queso", "quesos", "manteca", "dulce de leche", "crema de leche",
        "huevo", "huevos", "postre", "ricota", "muzzarella", "mozzarella", "jamon", "salame", "salamin", "mortadela", "fiambre", "salchicha",
        "hamburguesa", "medallon", "milanesa", "tapa", "tapas", "pascualina", "noquis", "ñoquis", "ravioles", "sorrentinos", "capelettis", "prepizza",
        "pizza", "helado", "congelado", "congeladas", "pollo", "carne", "cerdo", "bife", "nalga", "vacio", "asado", "ensalada", "verdura", "fruta",
        "papa", "papas", "cebolla", "tomate perita", "zanahoria", "lechuga", "banana", "manzana", "naranja", "limon", "puerro", "queso rallado",
        "crema", "flan", "leches", "lacteo", "untable", "margarina", "dulce de batata", "dulce de membrillo", "pan lactal", "lactal"]),
    ("almacen", "Almacén", "🥫", ["yerba", "cafe", "azucar", "harina", "aceite", "aceitunas", "arroz", "fideo", "fideos", "spaghetti", "tallarin",
        "mostachol", "tirabuzon", "polenta", "lenteja", "poroto", "garbanzo", "arveja", "pure", "tomate", "salsa", "aderezo", "mayonesa", "ketchup",
        "mostaza", "vinagre", "sal", "pimienta", "condimento", "oregano", "caldo", "sopa", "risotto", "noodles", "galletita", "galle", "galleta",
        "bizcocho", "bizcochos", "tostada", "pan", "budin", "torta", "magdalena", "alfajor", "chocolate", "tableta", "caramelo", "caramelos",
        "chicle", "golosina", "gomitas", "cereal", "avena", "mermelada", "dulce", "miel", "edulcorante", "atun", "caballa", "sardina", "conserva",
        "choclo", "durazno", "mani", "almendra", "nuez", "frutos secos", "mix", "snack", "chizito", "palitos", "rebozador", "premezcla",
        "bizcochuelo", "gelatina", "te", "mate cocido", "cacao", "tortilla", "tortillas", "chimichurri", "pickles", "grisines", "barra de cereal",
        "pochoclo", "copos", "granola", "levadura", "polvo de hornear", "esencia", "cacao", "leche en polvo", "maicena", "fecula", "semola"]),
]
OTROS = ("otros", "Hogar y otros", "🛒")


def norm(s):
    s = unicodedata.normalize("NFD", (s or "").lower())
    return "".join(c for c in s if unicodedata.category(c) != "Mn") + " "


def _tokens(name):
    return re.sub(r"[^a-z0-9ñ]+", " ", norm(name)).split()


def classify(name):
    """Gana la palabra clave que aparece primero en el nombre (el tipo de producto suele ir adelante:
    'Noodles sabor pollo' es almacén, no carnes). Si empatan, gana la categoría que está antes en CATS."""
    toks = _tokens(name)
    best = None
    for order, (cid, _, _, words) in enumerate(CATS):
        for w in words:
            wt = _tokens(w)
            if not wt:
                continue
            for i, t in enumerate(toks):
                if len(wt) > 1:
                    hit = toks[i:i + len(wt)] == wt
                elif len(wt[0]) >= 4:
                    hit = t.startswith(wt[0])
                else:
                    hit = t in (wt[0], wt[0] + "s", wt[0] + "es")
                if hit:
                    if best is None or (i, order) < best[:2]:
                        best = (i, order, cid)
                    break
    return best[2] if best else OTROS[0]


CODE_SUFFIX = re.compile(r"\s+[A-Za-z]{2,4}-\d+(?:[.,]\d+)?-[A-Za-z]+\.?\s*$")   # ej. " BOT-1350-ml." que agregan algunas cadenas
SMALL = {"de", "del", "con", "sin", "y", "x", "en", "la", "el", "p", "c", "s", "d", "a", "al"}
UNITS = {"g", "gr", "grs", "grm", "kg", "kgm", "ml", "cc", "cm3", "l", "lt", "lts", "un", "uni", "u"}


def nice_name(raw):
    """Saca códigos internos del final y pasa a 'Tipo Oración' los nombres escritos todo en mayúsculas."""
    n = CODE_SUFFIX.sub("", (raw or "").strip()).lstrip(".,;:-_*#' ")
    n = re.sub(r"\s+", " ", n).strip()
    letters = [c for c in n if c.isalpha()]
    if letters and sum(c.isupper() for c in letters) / len(letters) > 0.7:
        out = []
        for i, w in enumerate(n.lower().split(" ")):
            if i and (w in SMALL or w.rstrip(".") in UNITS or re.match(r"^[a-z]/", w)):
                out.append(w)
            else:
                out.append(w[:1].upper() + w[1:])
        n = " ".join(out)
    else:
        n = n[:1].upper() + n[1:]
    return n

_CHICAS = {"de", "del", "la", "las", "el", "los", "y", "e", "con", "sin", "en", "a", "al", "o"}


def _sin_tildes(s):
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def marca_en_nombre(nombre, marca):
    """mejoras 27/12 · 2 (Bruno): la marca escrita en MAYÚSCULAS dentro del nombre pasa a letra normal, como marca
    («Agua ECO DE LOS ANDES Sin Gas» → «Agua Eco de los Andes Sin Gas»). No cambia ninguna otra palabra; lo que lleva
    números y las siglas sin vocales (BGH) quedan igual."""
    m = (marca or "").strip()
    base = _sin_tildes(nombre)
    if len(re.sub(r"[^a-z]", "", _sin_tildes(m))) < 2 or _sin_tildes(m) in ("sin marca", "generico", "generica") or len(base) != len(nombre):
        return nombre
    pat = re.compile(r"(?<!\w)" + r"\s+".join(re.escape(_sin_tildes(w)) for w in m.split()) + r"(?!\w)")
    for x in pat.finditer(base):
        trozo = nombre[x.start():x.end()]
        letras = [c for c in trozo if c.isalpha()]
        if not letras or not all(c.isupper() for c in letras):
            continue
        out = []
        for i, w in enumerate(trozo.split()):
            if any(c.isdigit() for c in w) or not re.search(r"[AEIOUÁÉÍÓÚ]", w):
                out.append(w)
            elif i and _sin_tildes(w) in _CHICAS:
                out.append(w.lower())
            else:
                out.append("-".join(p[:1] + p[1:].lower() for p in w.split("-")))
        return nombre[:x.start()] + " ".join(out) + nombre[x.end():]
    return nombre


UNI_RE = r"(kgs?|kgm|grs?|grm|g|ml|cc|cm3|lts?|ltr|l)\b"


def pack_from_name(name):
    """(N, Q, unidad) si el nombre dice "N x Q" ("3x90g", "10 x 500 g"); si no, None.
    No cuenta la viscosidad de un aceite ("5w 40 x 1l"), el factor de protección ("Fps 50 x 40cc"), el número de
    un fideo ("N14 x500g") ni marcas o años que darían un pack absurdo ("Fernet 1882 x 750cc")."""
    t = norm(name)
    for m in re.finditer(r"(?<![\d.,/nx])(\d+)\s*x\s*(\d+(?:[.,]\d+)?)\s*" + UNI_RE, t):
        antes, n, q = t[:m.start()], int(m.group(1)), float(m.group(2).replace(",", "."))
        if re.search(r"\d\s*w\s*-?\s*$", antes) or re.search(r"\b(fps?|spf)\s*$", antes):
            continue
        if n > 100 and n * base_qty(q, m.group(3))[0] > 20:   # "Fernet 1882 x 750cc" (sí: "Sal 1000 x 0.5 g")
            continue
        return n, q, m.group(3)
    return None


def es_bulto(name, pack):
    """"Yerba 10 x 500g", "Tostadas 18 x 200g": el "N x" es el bulto del mayorista y se vende de a una unidad de Q.
    Se toma así cuando N va de 6 a 50 y cada unidad pesa 100 g / 100 ml o más (un pack de ese tamaño no se vende
    como un solo producto). Los packs chicos ("24x10 gr", "3x120g") o que dicen "pack" siguen siendo packs."""
    return bool(pack) and 6 <= pack[0] <= 50 and base_qty(pack[1], pack[2])[0] >= 0.1 and "pack" not in norm(name)


def suma_de_regalo(name):
    """"18+2 kg", "15 kg + 2 kg", "+2kg 18 kg": la bolsa trae los dos (auditoría 18/12 · S4: se leía 2 kg).
    Solo cuando la unidad está escrita (en "+7 3 kg" el 7 puede ser la edad del perro). Devuelve (cantidad, unidad) o None."""
    t, num, u = norm(name), r"(\d+(?:[.,]\d+)?)", UNI_RE[:-2]   # unidad sin el \b del final
    m = re.search(num + r"\s*" + u + r"?\s*\+\s*" + num + r"\s*" + UNI_RE, t)
    if m:
        a, ua, b, ub = m.groups()
    else:
        m = re.search(r"\+\s*" + num + r"\s*" + u + r"\s*" + num + r"\s*" + UNI_RE, t)
        if not m:
            return None
        b, ub, a, ua = m.groups()
    x, y = base_qty(float(a.replace(",", ".")), ua or ub), base_qty(float(b.replace(",", ".")), ub)
    return (round(x[0] + y[0], 4), y[1]) if x[1] == y[1] != "un" else None


def qty_from_name(name):
    pack = pack_from_name(name)
    if pack and es_bulto(name, pack):
        return pack[1], pack[2]
    if pack:   # multipack "3x90g" = 270 g
        return pack[0] * pack[1], pack[2]
    reg = suma_de_regalo(name)
    if reg:
        return reg
    m = re.findall(r"(\d+(?:[.,]\d+)?)\s*" + UNI_RE, norm(name))
    if not m:
        return None
    q, u = m[-1]
    try:
        return float(q.replace(",", ".")), u
    except ValueError:
        return None


def size_of(it):
    """(cantidad, unidad base) confiable: corrige '0.27 gr' (=270 g) y usa el nombre cuando la cadena informa '1 unidad'.
    "N x Q" en el nombre: ver es_bulto()."""
    try:
        q = float(it.get("qty") or 0)
    except (TypeError, ValueError):
        q = 0
    bq, bu = base_qty(q or 1, it.get("unit"))
    if bu in ("kg", "l") and q and q < 5 and (it.get("unit") or "").lower().strip(".") in ("g", "gr", "grs", "grm", "ml", "cc", "cm3", "mlt"):
        bq = q                      # vino en kg/l aunque diga gramos o mililitros
    named = qty_from_name(it.get("name", ""))
    if named:
        nb = base_qty(*named)
        if bu == "un" or abs(nb[0] - bq) / max(nb[0], 1e-9) > 0.2:
            # "SABROSITOS 18KG 2KG" con 20 kg informados: si el tamaño de la cadena es uno de los del nombre o su suma,
            # vale el de la cadena (auditoría 18/12 · S4)
            todos = [base_qty(float(q.replace(",", ".")), u) for q, u in re.findall(r"(\d+(?:[.,]\d+)?)\s*" + UNI_RE, norm(it.get("name", "")))]
            todos = [x for x, uu in todos if uu == bu]
            if bu != "un" and len(todos) > 1 and any(abs(x - bq) / bq <= 0.2 for x in todos + [sum(todos)]):
                return bq, bu
            return nb
    return bq, bu


def sin_bulto_en_nombre(name, n):
    """Saca el "N x " del nombre cuando el producto es una sola unidad ("Yerba 10 x 500g" → "Yerba 500g"),
    para que no parezca un pack de 10 al precio de uno."""
    return re.sub(r"(?<![\w.,/])" + str(n) + r"\s*[xX]\s*(?=\d)", "", name, count=1).strip()


def base_qty(qty, unit):
    """Lleva la presentación a kg, l o unidades para calcular el precio por unidad de medida."""
    qty = float(qty)
    u = (unit or "").lower().strip().strip(".")
    if u in ("g", "gr", "grs", "grm", "gramos"):
        return qty / 1000, "kg"
    if u in ("ml", "mlt", "cc", "cm3", "cmq"):
        return qty / 1000, "l"
    if u in ("kg", "kgs", "kgm", "kilo", "kilos"):
        return qty, "kg"
    if u in ("l", "lt", "lts", "ltr", "litro", "litros"):
        return qty, "l"
    if u in ("cl",):
        return qty / 100, "l"
    return qty, "un"


def clean_promo_txt(txt):
    """Pasa las leyendas de SEPA a algo legible.
    'Promo A valida desde el 01/09 hasta el 30/11' -> 'Oferta hasta 30/11'
    'Paga solo Cantidad minima 1 UN' -> 'Precio rebajado'
    '20% - Llevando promo precio x unidad Cantidad minima 2 UN' -> '20% llevando 2'"""
    t = (txt or "").strip()
    nt = norm(t)
    m = re.search(r"cantidad\s*minima\s*(\d+)", nt)
    n = int(m.group(1)) if m else 0
    hasta = re.search(r"hasta\s*(?:el\s*)?(\d{1,2})/(\d{1,2})", t, re.I)
    if re.match(r"promo\s*[a-z]?\s*valida", nt) or nt.startswith("valida desde"):
        return f"Oferta hasta {int(hasta.group(1)):02d}/{int(hasta.group(2)):02d}" if hasta else "Oferta del comercio"
    t = re.sub(r"\s*-?\s*llev(?:ando)?\s*promo.*$", "", t, flags=re.I)
    t = re.sub(r"\s*cantidad\s*m(?:[ií]nima|[aá]xima).*$", "", t, flags=re.I)
    t = re.sub(r"\s*\(?v[aá]lid[ao] desde.*$", "", t, flags=re.I).strip(" -.,#")
    if not t or re.fullmatch(r"paga\s*solo", norm(t).strip()):
        t = "Precio rebajado"
    if n > 1 and "llevando" not in norm(t) and not re.search(r"\d\s*x\s*\d|2da|2do", norm(t)):
        t += f" llevando {n}"
    if len(t) > 28 and ". " in t:
        t = t.split(". ")[0]
    return (t[:44] + "…") if len(t) > 45 else t


def promo_min_qty(txt):
    """Cantidad mínima para que aplique la promo, leída de la leyenda (ej. '3x2', 'llevando 2')."""
    t = norm(txt)
    m = (re.search(r"(\d+)\s*x\s*\d+", t) or re.search(r"llevando\s*(\d+)", t) or re.search(r"lleva\s*(\d+)\s*(?:y\s*)?paga", t)
         or re.search(r"(?:desde|a partir de|minimo|min\.?)\s*(\d+)\s*(?:u\b|un\b|unid|unidades\b|uds?\b)", t)
         or re.search(r"cantidad\s*minima\s*(\d+)", t))
    if m:
        return int(m.group(1))
    if re.search(r"\b2(da|do|°|º)\b", t):
        return 2
    return 1


def load_raw():
    files = sorted(RAW.glob("*.json"), key=lambda p: p.stem.split("-", 1)[-1])
    return [json.loads(f.read_text(encoding="utf-8")) for f in files]


def update_history(hist, snap, hoy=None):
    """Suma una lectura al historial. Los precios de sucursal (SEPA) van en la fecha de la base; los precios online
    van en la fecha en que se leyeron (hoy). Así, si la base oficial no se pudo actualizar, los precios online de hoy
    no quedan guardados con la fecha vieja de la base. Un día anterior al último guardado (carga manual) se inserta en su lugar."""
    def col(d):
        if d in hist["dates"]:
            return hist["dates"].index(d)
        if hist["dates"] and d < hist["dates"][0]:
            return None   # más viejo que todo el historial: no se agrega
        pos = sum(1 for x in hist["dates"] if x < d)   # una carga manual de un día anterior va en su lugar
        hist["dates"].insert(pos, d)
        for e in hist["series"].values():
            for l in e.values():
                if len(l) > pos:
                    l.insert(pos, None)
        return pos
    i_suc = col(snap["date"])
    i_onl = col(max(hoy or snap["date"], snap["date"]))
    fechas = snap.get("fechas") or {}
    for d in sorted(set(fechas.values())):   # cadenas con otra fecha (cargas manuales, mayoristas)
        col(d)
    # las inserciones pueden correr los índices: se calculan todos al final
    cols = {d: hist["dates"].index(d) for d in {snap["date"], *fechas.values()} if d in hist["dates"]}
    if i_onl is not None:
        i_onl = hist["dates"].index(max(hoy or snap["date"], snap["date"]))
    for it in snap["items"]:
        isuc = cols.get(fechas.get(it["store"], snap["date"]))
        idx, v = (isuc, it.get("price")) if it.get("price") else (i_onl, it.get("price_online"))
        if idx is None or not v:
            continue
        ser = hist["series"].setdefault(it["ean"], {}).setdefault(it["store"], [])
        ser.extend([None] * (idx + 1 - len(ser)))
        ser[idx] = v
    # recorta a los últimos HIST_DAYS días
    cut = max(0, len(hist["dates"]) - HIST_DAYS)
    if cut:
        hist["dates"] = hist["dates"][cut:]
        for e in hist["series"].values():
            for s in list(e):
                e[s] = e[s][cut:]
    return hist


NAME_PREF = {s: i for i, s in enumerate(["jumbo", "disco", "vea", "carrefour", "coto", "changomas", "dia", "carrefourmaxi", "makro"])}


RARO_BAJO, RARO_ALTO = 0.4, 2.5   # frente a la mediana de los demás comercios (auditoría 18/12 · S4: antes 0,35 y 2,8)


def marcar_raros(offers):
    """Precio muy distinto al del resto de los comercios (casi siempre un error de carga: el precio de la caja
    en vez de la unidad, o al revés). Se marca como "anom": la web lo muestra con un aviso pero no lo usa
    como "el más barato" ni en las cuentas de ¿Dónde conviene?. Hace falta que al menos otros 2 comercios lo vendan.
    Auditoría 18/12 · S4: con solo 2 comercios más alcanza con que esos 2 no se lleven más del doble y la misma
    distancia que con más comercios (antes 4 veces): así se marcan el vaso Rigolleau de Carrefour (pack de 24 a $59.999
    contra $2.499), la Prestobarba de Makro (pack de 8) y el espumante de ChangoMás a $3.845 contra $12.429 y $17.149."""
    import statistics
    if len(offers) < 3:
        return
    precios = [(o, o.get("p") or o.get("po")) for o in offers]
    for o, v in precios:
        otros = [x for oo, x in precios if oo is not o and x]
        if not v or len(otros) < 2:
            continue
        m = statistics.median(otros)
        if len(otros) >= 3:
            # si muchos comercios coinciden entre sí, alcanza con estar a menos de la mitad (Cindor 1 L a $3.592 contra $8.400)
            bajo = 0.5 if len(otros) >= 5 and max(otros) <= min(otros) * 1.5 else RARO_BAJO
            if v < m * bajo or v > m * RARO_ALTO:
                o["anom"] = True
        # con solo 2 comercios más: tienen que coincidir entre ellos (no más del doble)
        elif max(otros) <= min(otros) * 2 and (v < m * RARO_BAJO or v > m * RARO_ALTO):
            o["anom"] = True


# ---------- historial en formato compacto ----------
# Los precios casi nunca cambian de un día a otro, así que en disco se guarda solo cuándo cambia cada uno:
# {"v": 2, "dates": [...], "series": {ean: {comercio: [i0, v0, i1, v1, ...]}}}  → desde el día i0 vale v0, desde i1 vale v1…
# (antes del primer cambio no hay precio; un valor null marca que el comercio dejó de tenerlo). Así el archivo crece con
# los cambios de precio y no con los días: con el formato anterior, 90 días superaban el límite de 100 MB de GitHub.
def hist_comprimir(hist):
    n = len(hist["dates"])
    out = {}
    for ean, por in hist["series"].items():
        e = {}
        for sid, vals in por.items():
            pares, prev = [], None
            for i in range(n):
                v = vals[i] if i < len(vals) else None
                if v != prev:
                    pares += [i, v]
                    prev = v
            if pares:
                e[sid] = pares
        if e:
            out[ean] = e
    return {"v": 2, "dates": hist["dates"], "series": out}


def hist_expandir(h):
    if h.get("v") != 2:
        return h
    n = len(h["dates"])
    series = {}
    for ean, por in h["series"].items():
        e = series[ean] = {}
        for sid, pares in por.items():
            vals = [None] * n
            for k in range(0, len(pares), 2):
                fin = pares[k + 2] if k + 2 < len(pares) else n
                for i in range(pares[k], fin):
                    vals[i] = pares[k + 1]
            e[sid] = vals
    return {"dates": h["dates"], "series": series}


def habitual(ser, n, bulto, known):
    """Precio habitual de un producto: mediana del precio más barato de cada día (entre los comercios de known), en los
    últimos 30 días con precio, sin contar el último. Hacen falta 14 días. No cuentan los mayoristas que venden por
    bulto (su precio no es por unidad). Devuelve [mediana, días] (más un 1 si subió hace poco y volvió) o None.
    La web lo usa igual en la lista y en la ficha (site/js/app.js, veredicto), así nunca se contradicen.
    Auditoría 18/12 · S1: build() le pasa solo las cadenas que se ven (ver habitual_zona)."""
    serie = []
    for i in range(n):
        m = min((l[i] for s, l in ser.items() if s in known and s not in bulto and i < len(l) and l[i]), default=None)
        if m:
            serie.append(m)
    ult = serie[-31:-1]
    if len(ult) < 14:
        return None
    med = round(statistics.median(ult), 2)
    return [int(med) if med == int(med) else med, len(ult)] + ([1] if max(serie[-8:-1]) > med * 1.05 else [])


def habitual_zona(ser, n, bulto, known, viejas=frozenset(), regionales=frozenset()):
    """Auditoría 18/12 · S1 (1.445 falsos «70% más caro que lo habitual» en CABA): el habitual se calculaba con todas las
    cadenas, también las que en CABA no se ven (Unicoop, Toledo…) y las que no actualizan sus precios.
    Ahora: solo con las cadenas que hoy lo venden, sin cadenas viejas ni congeladas, y sin las regionales (las que no
    están cerca de CABA, regla_precio.fuera_caba).
    Si contando las regionales da otro valor, va como 4.º dato: [habitual, días, subió (0/1), habitual con regionales];
    la web usa ese cuando ve alguna regional (provincia de Buenos Aires sin ubicación, por ejemplo)."""
    base = known - set(viejas)
    h = habitual(ser, n, bulto, base - set(regionales))
    if not regionales:
        return h
    hr = habitual(ser, n, bulto, base)
    if not hr or (h and hr[0] == h[0]):
        return h
    if not h:
        return [0, hr[1], hr[2] if len(hr) > 2 else 0, hr[0]]   # sin regionales no alcanzan los días: solo para quien las ve
    return [h[0], h[1], h[2] if len(h) > 2 else 0, hr[0]]


def build(snap, hist, stores, min_offers=1, viejas=frozenset(), regionales=frozenset()):
    known = {s["id"] for s in stores}
    groups = {}
    for it in snap["items"]:
        if it["store"] not in known or not (it.get("price") or it.get("price_online")):
            continue
        groups.setdefault(it["ean"], []).append(it)
    products = []
    n = len(hist["dates"])
    for ean, its in groups.items():
        if len({i["store"] for i in its}) < min_offers:
            continue
        # nombre: el de la cadena con nombres más prolijos; tamaño: el que más se repite entre cadenas
        sizes = Counter((round(b, 3), u) for b, u in (size_of(i) for i in its))
        (bq, bu), _ = sizes.most_common(1)[0]
        # auditoría 18/12 · S4: si el nombre de la cadena preferida dice un tamaño muy distinto ("Pedigree 0.5kg" cuando
        # la bolsa es de 1,5 kg, "jugo 100 ml" cuando es de 1 l), se usa el de otra cadena de nombres prolijos que diga
        # el tamaño leído y más cadenas lo confirman. Una diferencia chica (peso escurrido de las aceitunas) no cambia el nombre.
        def tam_mal(it):
            q = qty_from_name(nice_name(it["name"]))
            nb = base_qty(*q) if q else None
            return bool(nb) and nb[1] == bu and bq > 0 and max(nb[0], bq) / max(min(nb[0], bq), 1e-9) >= 2.5
        first = min(its, key=lambda x: NAME_PREF.get(x["store"], 99))
        qn = qty_from_name(nice_name(first["name"]))
        votos_nombre = sizes.get((round(base_qty(*qn)[0], 3), base_qty(*qn)[1]), 0) if qn else 0
        if tam_mal(first) and sizes[(bq, bu)] > votos_nombre:   # solo si más cadenas dicen el otro tamaño
            first = min((i for i in its if i["store"] in NAME_PREF and not tam_mal(i)), key=lambda x: NAME_PREF[x["store"]], default=first)
        # precios absurdos (ej. $1 por un error de carga): fuera si valen menos de un cuarto de la mediana de las demás cadenas
        refs = sorted((i.get("price") or i.get("price_online")) for i in its)
        med = refs[len(refs) // 2]
        its = [i for i in its if (i.get("price") or i.get("price_online")) >= max(MIN_PRECIO, med * 0.25)]
        if len({i["store"] for i in its}) < min_offers or not its:
            continue
        offers = []
        for it in its:
            o = {"s": it["store"]}
            if it.get("price"):
                o["p"] = it["price"]                     # precio en el local
            if it.get("price_online"):
                o["po"] = it["price_online"]             # precio en la web / app
            if it.get("bulto"):
                o["bulto"] = it["bulto"]
            # enlace exacto (se guarda solo la parte final: https://<tienda>/<lk>/p) y código para el carrito online
            m = re.match(r"https://[^/]+/(.+)/p$", it.get("url") or "")
            if m:
                o["lk"] = m.group(1)
            elif it.get("url"):
                o["url"] = it["url"]
            if it.get("sku"):
                o["sku"] = it["sku"]
            if it.get("seller") and str(it["seller"]) != "1":
                o["seller"] = it["seller"]
            if it.get("price") and it.get("price_max") and it["price_max"] > it["price"] * 1.05:
                o["pmax"] = it["price_max"]
            po = it.get("promo_online")
            if po and po.get("list") and it.get("price_online") and po["pu"] < it["price_online"] * 0.5:
                o["po"] = po["pu"]   # "precio de lista" absurdo de la tienda: se usa el precio real
                po = None
            if po and po.get("list") and it.get("price_online") and po["pu"] < it["price_online"] and po["pu"] >= it["price_online"] * 0.5:
                o["pon"] = po["pu"]   # precio online rebajado (la web arma el texto de la rebaja)
                po = None
            for key, out in (("promo", "promo"), ("promo_online" if po else "_", "promoo")):
                pr = it.get(key)
                ref_p = it.get("price") if key == "promo" else it.get("price_online")
                if pr and regla_precio.vencida(pr.get("txt"), snap.get("date")):   # «Oferta hasta 16/12» leída el 17/12 (auditoría 18/12 · S5)
                    continue
                if pr and pr.get("pu") and ref_p and pr["pu"] < ref_p:   # una "promo" que no baja el precio no se muestra
                    o[out] = {"txt": clean_promo_txt(pr["txt"]), "pu": pr["pu"], "n": pr.get("n") or promo_min_qty(pr["txt"])}
            ref = o.get("p") or o.get("po")
            ser = hist["series"].get(ean, {}).get(it["store"], [])
            prev = next((v for v in reversed(ser[:-1]) if v), None) if len(ser) > 1 else None
            if prev and prev != ref:
                pct = round((ref - prev) / prev * 100, 1)
                o["chg"] = {"prev": prev, "pct": pct}
                if pct <= ANOM_DOWN or pct >= ANOM_UP:
                    o["anom"] = True
            vals = [v for v in ser if v]
            if len(vals) >= 20 and ref <= min(vals) and not o.get("anom"):
                o["low"] = True   # el precio más bajo del período guardado
            offers.append(o)
        marcar_raros(offers)
        offers.sort(key=lambda o: o.get("p") or o.get("po"))
        name = marca_en_nombre(nice_name(first["name"]), first.get("brand"))
        pk = pack_from_name(name)
        if es_bulto(name, pk) and abs(base_qty(pk[1], pk[2])[0] - bq) / bq <= 0.2:
            name = sin_bulto_en_nombre(name, pk[0])
        cat = next((c for c in (classify(i["name"]) for i in its) if c != OTROS[0]), OTROS[0])
        cat = electro.rubro(name, min((o.get("p") or o.get("po") for o in offers if o.get("p") or o.get("po")), default=None)) or cat   # Electro y hogar: apartado propio
        img = pack_img(IMGS.get(ean) or IMGS.get(ean.lstrip("0")))
        # solo las cadenas que hoy lo venden (de las otras no se sabe si su precio era por bulto: Nini a $294 un paquete de $1.839)
        hab = habitual_zona(hist["series"].get(ean, {}), n, {o["s"] for o in offers if (o.get("bulto") or 0) > 1}, known & {o["s"] for o in offers}, viejas, regionales)
        products.append({"id": ean, **({"img": img} if img else {}), "name": name, "brand": (first.get("brand") or "").title(), "cat": cat,
                         "bq": round(bq, 4), "bu": bu, **({"hab": hab} if hab else {}), "offers": offers})
    products.sort(key=lambda p: p["name"])
    return products


def public_online(o):
    if not o:
        return None
    return {k: o.get(k) for k in ("nombre", "envio", "gratis_desde", "minimo", "retiro", "solo_app", "vtex", "envio_estado", "envio_visto", "envio_fuente", "envio_url", "envio_nota") if o.get(k) is not None}


def active_promos(promos, today):
    t = today.isoformat()
    return [p for p in promos["promos"] if p["desde"] <= t <= p["hasta"]]


IMGS = {}


IMGHOSTS = []


def pack_img(u):
    """Foto comprimida: "h/id/archivo" (h = índice del servidor de fotos). La web la arma en tamaño miniatura."""
    if not u:
        return None
    m = re.match(r"https://([^/]+)/arquivos/ids/(\d+)(?:-\d+-\d+)?/([^?]+)", u)
    if not m:
        return u
    if m.group(1) not in IMGHOSTS:
        IMGHOSTS.append(m.group(1))
    return f"{IMGHOSTS.index(m.group(1))}/{m.group(2)}/{m.group(3)}"


def small_img(u):
    """Foto en tamaño miniatura (las tiendas VTEX la sirven achicada si se pide /ids/<n>-300-300/)."""
    if not u:
        return None
    u = u.split("?")[0]
    return re.sub(r"/arquivos/ids/(\d+)/", r"/arquivos/ids/\1-300-300/", u)


OFERTA_K = ["p", "po", "pon", "pmax", "bulto", "promo", "chg", "anom", "low"]


def columnas(meta, products):
    """Formato por columnas (v2): los nombres de campo no se repiten en cada producto. Pesa ~40% menos
    sin comprimir y la web lo lee ~2,5 veces más rápido. Lo decodifica site/js/datos.js.
    Si aparece un campo que este formato no conoce, se guarda en el formato de siempre."""
    if any(k not in OFERTA_K and k != "s" for p in products for o in p["offers"] for k in o) or \
       any(k not in ("id", "name", "brand", "cat", "bq", "bu", "img", "hab", "offers") for p in products for k in p):
        return dict(meta, products=products)
    sids = sorted({o["s"] for p in products for o in p["offers"]})
    si = {s: i for i, s in enumerate(sids)}
    cats = sorted({p["cat"] for p in products if p.get("cat")})
    ci = {c: i for i, c in enumerate(cats)}
    bus = sorted({p["bu"] for p in products if p.get("bu")})
    bi = {b: i for i, b in enumerate(bus)}

    def oferta(o):
        a = [si[o["s"]]] + [o.get(k) for k in OFERTA_K]
        if a[6] is not None:
            a[6] = [a[6]["txt"], a[6]["pu"], a[6]["n"]]
        if a[7] is not None:
            a[7] = [a[7]["prev"], a[7]["pct"]]
        while a and a[-1] is None:
            a.pop()
        return a
    return dict(meta, v=2, sids=sids, cats_i=cats, bus=bus,
                P={"id": [p["id"] for p in products], "name": [p["name"] for p in products], "brand": [p.get("brand", "") for p in products],
                   "cat": [ci.get(p.get("cat"), -1) for p in products], "bq": [p.get("bq") for p in products],
                   "bu": [bi[p["bu"]] if p.get("bu") else -1 for p in products], "img": [p.get("img") or 0 for p in products],
                   **({"hab": [p.get("hab") or 0 for p in products]} if any(p.get("hab") for p in products) else {})},
                O=[[oferta(o) for o in p["offers"]] for p in products])


def descolumnar(d):
    """Lo inverso de columnas(): devuelve la lista de productos en el formato de siempre."""
    if "products" in d:
        return d["products"]
    P, out = d["P"], []
    for i, pid in enumerate(P["id"]):
        offers = []
        for a in d["O"][i]:
            o = {"s": d["sids"][a[0]]}
            for k, v in zip(OFERTA_K, a[1:]):
                if v is None:
                    continue
                o[k] = {"txt": v[0], "pu": v[1], "n": v[2]} if k == "promo" else {"prev": v[0], "pct": v[1]} if k == "chg" else v
            offers.append(o)
        x = {"id": pid, "name": P["name"][i], "brand": P["brand"][i], "cat": d["cats_i"][P["cat"][i]] if P["cat"][i] >= 0 else "",
             "bq": P["bq"][i], "bu": d["bus"][P["bu"][i]] if P["bu"][i] >= 0 else None, "offers": offers}
        if P["img"][i]:
            x["img"] = P["img"][i]
        if P.get("hab") and P["hab"][i]:
            x["hab"] = P["hab"][i]
        out.append(x)
    return out


def main():
    ip = ROOT / "data" / "imagenes.json"
    if ip.exists():
        IMGS.update(json.loads(ip.read_text(encoding="utf-8")))
    stores = json.loads((ROOT / "data" / "stores.json").read_text(encoding="utf-8"))["stores"]
    promos = json.loads((ROOT / "data" / "promos_pago.json").read_text(encoding="utf-8"))
    mp = ROOT / "data" / "promos_modo.json"        # ¿se acumula con otras promos? (data/promos_acumulable.json y términos de MODO)
    acumulable.aplicar(promos["promos"], json.loads(mp.read_text(encoding="utf-8")).get("promos") if mp.exists() else [])
    exclusiones.aplicar(promos["promos"], json.loads(mp.read_text(encoding="utf-8")).get("promos") if mp.exists() else [])   # para qué productos no vale
    hp = ROOT / "data" / "history.json"
    hist = hist_expandir(json.loads(hp.read_text(encoding="utf-8"))) if hp.exists() else {"dates": [], "series": {}}
    snaps = load_raw()
    if not snaps:
        raise SystemExit("No hay lecturas en data/raw/. Corré sepa_fetch.py (datos reales) o make_demo.py (ejemplo).")
    hoy = dt.datetime.now(ZoneInfo("America/Argentina/Buenos_Aires")).date().isoformat()   # fecha de hoy en Argentina
    for s in snaps:
        update_history(hist, s, hoy if s is snaps[-1] and s.get("online_fecha") == hoy else None)
    last = snaps[-1]
    # auditoría 18/12 · S1: la fecha de cada cadena es la de su último cambio real de precios (una cadena «congelada»
    # que repite los mismos precios queda vieja) y las regionales (lejos de CABA) no cuentan para el habitual de CABA
    fechas = {s["id"]: regla_precio.fecha_real(hist["series"], s["id"], hist["dates"], (last.get("fechas") or {}).get(s["id"], last["date"])) for s in stores}
    for sid, f in fechas.items():
        if f != (last.get("fechas") or {}).get(sid, last["date"]):
            print(f"AVISO: {sid} repite los mismos precios desde el {f}: se marca como desactualizada")
    viejas = regla_precio.viejas([{"id": k, "fecha": v} for k, v in fechas.items()], last["date"], last.get("online_fecha"))
    sp, se = ROOT / "data" / "sucursales.json", ROOT / "site" / "data" / "sucursales_extra.json"
    suc = regla_precio.sucursales_amba(json.loads(sp.read_text(encoding="utf-8")) if sp.exists() else {},
                                       json.loads(se.read_text(encoding="utf-8")) if se.exists() else {})
    regionales = regla_precio.fuera_caba([s["id"] for s in stores], suc)
    products = build(last, hist, stores, min_offers=1 if last.get("source") == "demo" else MIN_OFERTAS, viejas=viejas, regionales=regionales)
    OUT.mkdir(parents=True, exist_ok=True)
    meta = {"imghosts": IMGHOSTS, "updated": last["date"], "online_updated": last.get("online_fecha"), "source": last.get("source", "sepa"), "region": last.get("region", ""),
            "demo": last.get("source") == "demo", "regionales": sorted(regionales),   # auditoría 18/12 · S1 (habitual con o sin ellas)
            "stores": [{k: s.get(k) for k in ("id", "name", "tipo", "color", "sigla", "web", "buscar", "nota", "promos_url")} | {"online": public_online(s.get("online"))}
                       | {"fecha": fechas[s["id"]]}   # de cuándo son sus precios de sucursal (último cambio real, ver arriba)
                       for s in stores if s["id"] in {o["s"] for p in products for o in p["offers"]}],
            "cats": [{"id": c[0], "name": c[1], "emoji": c[2]} for c in CATS] + [{"id": OTROS[0], "name": OTROS[1], "emoji": OTROS[2]}] + electro.cats_meta()}
    # Para que la web cargue rápido: meta.json (chico, se muestra el inicio enseguida), products.json sin los
    # enlaces de las tiendas, y links.json con los enlaces y códigos de carrito, que se bajan después.
    links = {}
    for p in products:
        for o in p["offers"]:
            lk = {k: o.pop(k) for k in ("lk", "url", "sku", "seller") if k in o}
            if lk:
                links.setdefault(p["id"], {})[o["s"]] = lk
    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (OUT / "products.json").write_text(json.dumps(columnas(meta, products), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    # los más comparados primero (archivo chico): la web los usa para buscar mientras baja el resto
    top = sorted(products, key=lambda p: -len(p["offers"]))[:TOP_N]
    (OUT / "products-top.json").write_text(json.dumps(columnas(meta, top), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (OUT / "links.json").write_text(json.dumps(links, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")   # entero (versiones viejas de la web)
    # partido igual que el historial: la ficha o el carrito bajan solo los pedazos de sus productos (~10 KB c/u)
    lpartes = {}
    for k, v in links.items():
        lpartes.setdefault(k.lstrip("0")[-2:].rjust(2, "0"), {})[k] = v
    ld = OUT / "lk"
    ld.mkdir(exist_ok=True)
    for f in ld.glob("*.json"):
        f.unlink()
    for nn in (f"{i:02d}" for i in range(100)):
        (ld / f"{nn}.json").write_text(json.dumps(lpartes.get(nn, {}), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    used = {p["id"] for p in products}
    hc = hist_comprimir({"dates": hist["dates"], "series": {k: v for k, v in hist["series"].items() if k in used}})
    (OUT / "history.json").write_text(json.dumps(hc, separators=(",", ":")), encoding="utf-8")   # entero (lo usan versiones viejas de la web)
    # partido en 100 pedazos según los dos últimos dígitos del código: la ficha baja ~20 KB en vez de 12 MB
    partes = {}
    for k, v in hc["series"].items():
        partes.setdefault(k.lstrip("0")[-2:].rjust(2, "0"), {})[k] = v
    hd = OUT / "hist"
    hd.mkdir(exist_ok=True)
    for f in hd.glob("*.json"):
        f.unlink()
    for nn in (f"{i:02d}" for i in range(100)):
        (hd / f"{nn}.json").write_text(json.dumps({"v": 2, "dates": hc["dates"], "series": partes.get(nn, {})}, separators=(",", ":")), encoding="utf-8")
    (OUT / "ranking.json").unlink(missing_ok=True)   # el ranking de cadenas se quitó de la web (26/11/2026)
    suc = ROOT / "data" / "sucursales.json"   # ubicación de las sucursales, para "comercios cerca de mí"
    if suc.exists():
        (OUT / "sucursales.json").write_text(suc.read_text(encoding="utf-8"), encoding="utf-8")
    (OUT / "promos.json").write_text(json.dumps({k: promos.get(k) for k in ("tipos", "formas_pago", "medios", "relevado")} | {"promos": active_promos(promos, dt.date.fromisoformat(hoy))},
                                                ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    hp.write_text(json.dumps(hist_comprimir(hist), separators=(",", ":")), encoding="utf-8")
    print(f"OK: {len(products)} productos, {len(hist['dates'])} días de historial, lectura del {last['date']}")


if __name__ == "__main__":
    main()
