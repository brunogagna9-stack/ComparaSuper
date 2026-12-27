"""Auditoría 18/12/2026 · S1: UNA SOLA REGLA de «el más barato» para toda la web.

La web (site/js/app.js, candidatos y best) y las páginas que se arman en Python (/p/ con make_pages.py y /precios/
con make_guias.py) tienen que decir lo mismo. Antes las páginas tomaban el mínimo de todas las ofertas y nombraban
cadenas que en CABA no se ven (Unicoop, Toledo, La Coope, La Anónima), y el «precio habitual» se calculaba con ellas.

Reglas del dueño que se respetan acá:
  - un precio con más de 3 días de antigüedad no puede figurar como el más barato (DIAS_VIEJO);
  - (los descuentos bancarios no se usan en estas páginas: son precios sin descuentos de medios de pago).

Qué cuenta como candidato a «el más barato» (igual que candidatos() en app.js):
  - sin cadenas lejanas: en CABA, las que no tienen sucursal a menos de 45 km del Obelisco (fuera_caba, igual que
    fueraDe en app.js);
  - sin precios mal cargados (anom), salvo que no haya otros;
  - sin precios por bulto de los mayoristas (bulto > 1);
  - sin precios de sucursal de cadenas que no actualizan hace más de 3 días (si hay precios al día);
  - con la oferta del comercio si vale llevando 1 unidad (price1), y lo online compite sumando el envío.
tests/regla/ compara esta función con la de app.js sobre los mismos productos.

Cadena «congelada» (Unicoop desde el 11/11): manda todos los días a la base oficial exactamente los mismos precios.
La fecha del archivo es nueva, pero los precios no. Si una cadena con muchos productos no cambió NI UN precio en 7
días, su fecha pasa a ser la del último cambio real (ultimo_cambio) y la regla de los 3 días la deja afuera.
"""
import math
import os
import re
import datetime as dt

# Valores por defecto: al importar se leen de site/js/app.js (_de_app_js), para que haya una sola fuente.
DIAS_VIEJO = 3                       # igual que DIAS_VIEJO en site/js/app.js
CONGELADA_DIAS, CONGELADA_MIN = 7, 100   # 7 días sin ningún cambio, en una cadena con 100 productos o más
OBELISCO, RADIO_CABA = (-34.6037, -58.3816), 45
LEJOS_SIN_DATOS = {"toledo", "unicoop", "comodin", "california", "marianomax"}   # igual que en app.js
VIRTUAL = re.compile(r"online|e-?commerce|virtual|dep[oó]sito|centro de dist|oficina|administraci", re.I)
CABA_POLY = [[-58.531, -34.615], [-58.529, -34.651], [-58.461, -34.705], [-58.42, -34.668], [-58.392, -34.66], [-58.359, -34.647], [-58.335, -34.628],
             [-58.35, -34.58], [-58.368, -34.567], [-58.406, -34.548], [-58.462, -34.527], [-58.505, -34.546], [-58.531, -34.57]]


def _de_app_js():
    """Las constantes se leen de site/js/app.js (la web), así no hay dos copias que puedan quedar distintas.
    Si no se puede leer, quedan los valores de arriba (los mismos al 18/12/2026) y se avisa."""
    global DIAS_VIEJO, OBELISCO, RADIO_CABA, LEJOS_SIN_DATOS, VIRTUAL, CABA_POLY
    import json
    from pathlib import Path
    try:
        src = (Path(__file__).resolve().parent.parent / "site" / "js" / "app.js").read_text(encoding="utf-8")
        val = lambda n: re.search(r"\b" + n + r"\s*=\s*(.+?)[;,]\s", src).group(1)
        DIAS_VIEJO = int(val("DIAS_VIEJO"))
        OBELISCO = tuple(json.loads(re.search(r"\bOBELISCO\s*=\s*(\[[^\]]+\])", src).group(1)))
        RADIO_CABA = float(re.search(r"\bRADIO_CABA\s*=\s*([\d.]+)", src).group(1))
        LEJOS_SIN_DATOS = set(json.loads(re.search(r"\bLEJOS_SIN_DATOS\s*=\s*new Set\((\[[^\]]*\])\)", src).group(1)))
        VIRTUAL = re.compile(re.search(r"\bVIRTUAL\s*=\s*/(.+)/i;", src).group(1), re.I)
        CABA_POLY = json.loads(re.search(r"\bCABA_POLY\s*=\s*(\[\[.+?\]\]);", src).group(1))
    except Exception as ex:
        print("AVISO: regla_precio no pudo leer las constantes de site/js/app.js; usa las suyas:", ex)


_de_app_js()


def dist(a, b, c, d):
    """Distancia en km (la misma fórmula que dist() en app.js)."""
    R, r = 6371, math.radians
    dl, dn = r(c - a), r(d - b)
    h = math.sin(dl / 2) ** 2 + math.cos(r(a)) * math.cos(r(c)) * math.sin(dn / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def en_caba(lat, lon):
    ins, j = False, len(CABA_POLY) - 1
    for i in range(len(CABA_POLY)):
        xi, yi = CABA_POLY[i]
        xj, yj = CABA_POLY[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            ins = not ins
        j = i
    return ins


def suc_valida(b):
    return not VIRTUAL.search(f"{b[2] if len(b) > 2 and b[2] else ''} {b[3] if len(b) > 3 and b[3] else ''}") and \
        not (len(b) > 4 and b[4] == "AR-B" and en_caba(b[0], b[1]))


def sucursales_amba(suc, extra=None):
    """Como loadSuc() en app.js para CABA: las sucursales con ubicación, más las «extra» (Makro) de CABA y Buenos Aires
    para las cadenas que no tienen ninguna."""
    a = dict(suc or {})
    for sid, l in (extra or {}).items():
        if isinstance(l, list) and not a.get(sid):
            m = [b for b in l if len(b) > 4 and b[4] in ("AR-C", "AR-B")]
            if m:
                a[sid] = m
    return a


def fuera_caba(store_ids, suc):
    """Cadenas que en CABA (sin ubicación cargada) no se muestran: igual que fueraDe() en app.js con PROV = AR-C."""
    out = set()
    if not suc:
        return out
    for sid in store_ids:
        lista = suc.get(sid) or []
        if not lista:
            if sid in LEJOS_SIN_DATOS:
                out.add(sid)
            continue
        if not any(suc_valida(b) and dist(OBELISCO[0], OBELISCO[1], b[0], b[1]) <= RADIO_CABA for b in lista):
            out.add(sid)
    return out


def ultimo_cambio(series, sid, dates):
    """Fecha (AAAA-MM-DD) del último cambio de precio de la cadena en el historial expandido, y cuántos productos tiene
    con precio en el último día. Si nunca cambió ninguno, la primera fecha en que tuvo precios ("al menos desde")."""
    ult, primero, n = -1, None, 0
    last = len(dates) - 1
    for por in series.values():
        lst = por.get(sid)
        if not lst:
            continue
        if len(lst) > last and lst[last]:
            n += 1
        # de atrás para adelante: el último valor y dónde empezó (salteando los días sin dato)
        k = len(lst) - 1
        while k >= 0 and not lst[k]:
            k -= 1
        if k < 0:
            continue
        v, ini = lst[k], k
        k -= 1
        while k >= 0:
            x = lst[k]
            if x:
                if x != v:
                    break
                ini = k
            k -= 1
        if k >= 0:
            ult = max(ult, ini)   # cambió en ini
        else:
            primero = ini if primero is None else min(primero, ini)
    if ult >= 0:
        return dates[ult], n
    return (dates[primero] if primero is not None else None), n


def fecha_real(series, sid, dates, fecha):
    """La fecha de los precios de sucursal de una cadena: la del archivo, salvo que esté «congelada» (7 días o más sin
    ningún cambio de precio, con 100 productos o más): entonces la del último cambio real."""
    if not dates or not fecha:
        return fecha
    u, n = ultimo_cambio(series, sid, dates)
    if u and n >= CONGELADA_MIN and (dt.date.fromisoformat(fecha) - dt.date.fromisoformat(u)).days >= CONGELADA_DIAS:
        return min(u, fecha)
    return fecha


def viejas(stores, *refs):
    """Cadenas con precios de sucursal de más de DIAS_VIEJO días, contando hasta la lectura más nueva (como app.js)."""
    ref = max((r for r in refs if r), default=None)
    if not ref:
        return set()
    hoy = dt.date.fromisoformat(ref)
    return {s["id"] for s in stores if s.get("fecha") and (hoy - dt.date.fromisoformat(s["fecha"])).days > DIAS_VIEJO}


_SEGUNDA = (re.compile(r"(\d{1,2})\s*%[^\d]{0,25}?\b2\s*(?:da|do|°|º|a)\b", re.I), re.compile(r"\b2\s*(?:da|do|°|º)\b[^\d]{0,20}?(\d{1,2})\s*%", re.I))


def hoy_ar():
    """Fecha de Argentina (o la de la variable HOY=AAAA-MM-DD, para probar)."""
    if os.environ.get("HOY"):
        return os.environ["HOY"]
    return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=3)).date().isoformat()


_HASTA = re.compile(r"hasta\D{0,12}?(?:(\d{4})-(\d\d)-(\d\d)|(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?)", re.I)


def vencida(txt, hoy=None):
    """Igual que vencida() de site/js/datos.js (auditoría 18/12 · S5): «Oferta hasta 17/12» ya no vale el 18/12.
    Sin año, el más cercano a hoy (en diciembre, «hasta 05/01» es de enero que viene)."""
    hoy = hoy or hoy_ar()
    m = _HASTA.search(txt or "")
    if not m:
        return False
    if m.group(1):
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" < hoy
    mm, dd, ma = int(m.group(5)), int(m.group(4)), int(hoy[5:7])
    y = int(m.group(6)) % 100 + 2000 if m.group(6) else int(hoy[:4]) + (-1 if mm - ma > 6 else 1 if mm - ma < -6 else 0)
    return 1 <= mm <= 12 and 1 <= dd <= 31 and f"{y}-{mm:02d}-{dd:02d}" < hoy


def preparar(p, hoy=None):
    """Lo mismo que hace site/js/datos.js al leer cada oferta: saca las ofertas vencidas, rebaja online como oferta y
    «70% en la 2da» corregido."""
    for o in p["offers"]:
        if o.get("promo") and vencida(o["promo"].get("txt"), hoy):
            del o["promo"]
        if o.get("pon") and o.get("po") and "promoo" not in o:
            o["promoo"] = {"txt": "", "pu": o["pon"], "n": 1}
        pr = o.get("promo")
        if pr and o.get("p") and not pr.get("_ok"):
            m = _SEGUNDA[0].search(pr.get("txt") or "") or _SEGUNDA[1].search(pr.get("txt") or "")
            if m:
                x = int(m.group(1)) / 100
                if 0 < x <= 1 and abs(pr["pu"] - o["p"] * (1 - x)) <= o["p"] * 0.02:
                    pr["pu"] = math.floor(o["p"] * (1 - x / 2) + 0.5)   # como Math.round de JS (round de Python redondea .5 al par)
                    pr["n"] = max(pr.get("n") or 0, 2)
            pr["_ok"] = True
    return p


def _price1(o, c):
    pr = o.get("promoo") if c == "online" else o.get("promo")
    if pr and (pr.get("n") or 0) <= 1:
        return pr["pu"]
    return o.get("po") if c == "online" else o.get("p")


def candidatos(p, viejas=frozenset(), envios=None, fuera=frozenset()):
    """Igual que candidatos() en app.js (con canal «ambos»): lista de (e, v, comercio, canal) del más barato al más caro.
    e = precio + envío si es online (para ordenar); v = el precio que se muestra."""
    envios = envios or {}
    ofs = [o for o in p["offers"] if o["s"] not in fuera]
    chans = lambda o: [c for c in ("tienda", "online") if (o.get("po") if c == "online" else o.get("p"))]
    viejo = lambda o, c: c == "tienda" and o["s"] in viejas
    sanos = any(not o.get("anom") for o in ofs)
    frescos = any(not viejo(o, c) for o in ofs for c in chans(o))
    out = []
    for o in ofs:
        if o.get("anom") and sanos:
            continue
        for c in chans(o):
            if (c == "tienda" and (o.get("bulto") or 0) > 1) or (frescos and viejo(o, c)):
                continue
            v = _price1(o, c)
            out.append((v + (envios.get(o["s"], 0) if c == "online" else 0), v, o["s"], c))
    out.sort(key=lambda x: x[0])   # sort estable, como Array.sort de JS
    return out


def por_comercio(cands):
    """Un precio por comercio (el mejor de sus canales), en el orden de candidatos()."""
    vistos, out = set(), []
    for e, v, s, c in cands:
        if s not in vistos:
            vistos.add(s)
            out.append((v, s))
    return out


def contexto_caba(d, carpeta=None):
    """Para las páginas que se arman en Python (make_pages.py, make_guias.py), que hablan de CABA y GBA: (cadenas viejas,
    envío de cada tienda online, cadenas que en CABA no se ven). d = site/data/products.json (trae la lista de comercios)."""
    import json
    from pathlib import Path
    stores = d.get("stores") or []
    vj = viejas(stores, d.get("updated"), d.get("online_updated"))
    envios = {s["id"]: ((s.get("online") or {}).get("envio") or 0) for s in stores}
    if "regionales" in d:
        fuera = set(d["regionales"])
    else:   # datos armados antes de este cambio: se calcula con las sucursales, como la web
        c = Path(carpeta) if carpeta else Path(__file__).resolve().parent.parent / "site" / "data"
        leer = lambda f: json.loads((c / f).read_text(encoding="utf-8")) if (c / f).exists() else {}
        fuera = fuera_caba([s["id"] for s in stores], sucursales_amba(leer("sucursales.json"), leer("sucursales_extra.json")))
    return vj, envios, fuera & {s["id"] for s in stores}


def veredicto(hab, ahora):
    """mejoras 27/12 · 8: «¿está bien de precio?» con la misma regla que veredicto() en app.js, para las páginas a las que
    llega la gente desde Google (/p/ y /precios/). hab = [habitual, días, subió hace poco y volvió, habitual con
    regionales]; en estas páginas (CABA y GBA) se usa el habitual sin las cadenas regionales, como la web en CABA.
    ±5 % del habitual es «normal». Devuelve None si no hay historial suficiente."""
    if not hab or not isinstance(hab, list) or not hab[0] or not ahora or ahora <= 0:
        return None
    med, dias = hab[0], hab[1] if len(hab) > 1 else 0
    d = (ahora - med) / med
    return {"med": med, "dias": dias, "sube": bool(len(hab) > 2 and hab[2]), "q": math.floor(abs(d) * 100 + 0.5),   # como Math.round de JS
            "k": "dn" if d <= -0.05 else "up" if d >= 0.05 else ""}


def veredicto_txt(v, oferta=False):
    """mejoras 27/12 · 11: la frase corta del veredicto, igual a verTxt() de app.js (tests/regla/veredicto.mjs compara las
    dos). Devuelve (html, clase)."""
    per = "el último mes" if (v["dias"] or 0) >= 28 else f"los últimos {v['dias']} días"
    m = "$" + f"{math.floor(v['med'] + 0.5):,}".replace(",", ".")
    if v["k"] == "dn":
        return f"<b>Buen precio:</b> {v['q']}% menos que lo normal en {per} ({m})", "dn"
    if v["k"] == "up":
        return f"<b>Más caro que lo normal:</b> {v['q']}% más que lo normal en {per} ({m})", "up"
    cola = ". Lo anuncian como oferta, pero es lo que suele costar" if oferta else ". Si lo ves anunciado como oferta, no es una rebaja real" if v["sube"] else ""
    return f"<b>Precio normal:</b> en {per} costó parecido ({m}){cola}", ""
