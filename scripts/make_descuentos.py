"""Páginas de descuentos que Google puede encontrar (pedido del 14/12/2026):
  - site/descuentos/index.html: «Descuentos de hoy en supermercados» (los del día y el resto de la semana).
  - site/descuentos/<banco>.html: una por banco, billetera, tarjeta o club, con sus descuentos en supermercados.
Cada página tiene dirección, título y descripción propios y va al sitemap (lo escribe make_pages.py, que llama a
generar()). Usa los mismos datos que la web (site/data/promos.json, CABA y GBA). Se corre al publicar; los archivos no
se guardan en el repositorio.

Para que una dirección nunca dé 404: cada medio de pago de la lista tiene su página aunque hoy no tenga descuentos;
en ese caso dice que no hay descuentos cargados, lleva noindex y no va al sitemap.
Como la web se publica todos los días, «hoy» es el día de Argentina en que se arma. Si alguien la abre otro día
(por ejemplo, si una publicación falló), un pedacito de código le avisa y le abre el día correcto.
Para probar con otra fecha: HOY=AAAA-MM-DD python scripts/make_descuentos.py
"""
import datetime as dt
import html
import json
import os
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"]
MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
CANAL = {"tienda": "En el local", "online": "Online", "ambos": "En el local y online"}
FUENTE = {"oficial": "página oficial", "relevamiento": "relevamiento de sitios oficiales", "prensa": "nota periodística"}
ORDEN_TIPO = ["banco", "billetera", "tarjeta", "programa"]
ZONA = {"AR-C": "en CABA", "AR-B": "en la provincia de Buenos Aires"}
e = html.escape


def slug(nombre):
    s = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-") or "medio"


def money(v):
    return "$" + f"{round(v):,}".replace(",", ".")


def fecha_dm(iso):
    return "/".join(reversed(iso.split("-")))


def hoy_ar():
    if os.environ.get("HOY"):
        return dt.date.fromisoformat(os.environ["HOY"])
    return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=3)).date()


def dia_semana(fecha):
    """0 = domingo, como en la web."""
    return (fecha.weekday() + 1) % 7


def leer_datos():
    P = json.loads((SITE / "data" / "promos.json").read_text(encoding="utf-8"))
    tiendas = {}
    try:
        d = json.loads((SITE / "data" / "products.json").read_text(encoding="utf-8"))
        tiendas = {s["id"]: s["name"] for s in d.get("stores", [])}
    except Exception:
        pass
    for k, c in (P.get("comercios") or {}).items():
        tiendas.setdefault(k, c.get("name") or k)
    return P, tiendas


def _js_const(src, nombre):
    """El valor de una constante de site/js/app.js, para usar la misma regla que la web sin copiarla a mano."""
    m = re.search(r"\b" + nombre + r"\s*=\s*(.+?);", src)
    return m.group(1) if m else None


def lejos_de_caba(data=None):
    """Cadenas que la web no muestra en CABA (fueraDe en site/js/app.js, sin ubicación cargada): las que no tienen ninguna
    sucursal de verdad a menos de RADIO_CABA km del Obelisco. Revisión 16/12/2026: /descuentos/ decía «En CABA valen 22»
    y la web en CABA mostraba 21 (el de La Coope no se ve en CABA)."""
    data = Path(data) if data else SITE / "data"
    try:
        src = (SITE / "js" / "app.js").read_text(encoding="utf-8")
        poly = json.loads(_js_const(src, "CABA_POLY"))
        sin_datos = set(json.loads(_js_const(src, "LEJOS_SIN_DATOS").removeprefix("new Set(").removesuffix(")")))
        virtual = re.compile(re.search(r"\bVIRTUAL\s*=\s*/(.+)/i;", src).group(1), re.I)
        lat0, lon0 = json.loads(re.search(r"\bOBELISCO\s*=\s*(\[[^\]]+\])", src).group(1))
        radio = float(re.search(r"\bRADIO_CABA\s*=\s*([\d.]+)", src).group(1))
        meta = json.loads((data / "meta.json").read_text(encoding="utf-8"))
        suc = json.loads((data / "sucursales.json").read_text(encoding="utf-8"))
    except Exception as ex:   # sin datos de sucursales: no se saca ninguna (como la web)
        print("AVISO: no se pudo saber qué cadenas quedan lejos de CABA:", ex)
        return set()
    try:
        extra = json.loads((data / "sucursales_extra.json").read_text(encoding="utf-8"))
    except Exception:
        extra = {}
    for sid, l in extra.items():
        if isinstance(l, list) and not suc.get(sid):
            m = [b for b in l if len(b) > 4 and b[4] in ("AR-C", "AR-B")]
            if m:
                suc[sid] = m

    def en_caba(lat, lon):
        ins, j = False, len(poly) - 1
        for i in range(len(poly)):
            (xi, yi), (xj, yj) = poly[i], poly[j]
            if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
                ins = not ins
            j = i
        return ins

    def dist(a, b, c, d):
        import math
        r = math.radians
        h = math.sin(r(c - a) / 2) ** 2 + math.cos(r(a)) * math.cos(r(c)) * math.sin(r(d - b) / 2) ** 2
        return 2 * 6371 * math.asin(math.sqrt(h))

    def valida(b):
        return not virtual.search(f"{b[2] if len(b) > 2 and b[2] else ''} {b[3] if len(b) > 3 and b[3] else ''}") and \
            not (len(b) > 4 and b[4] == "AR-B" and en_caba(b[0], b[1]))

    out = set()
    for st in meta.get("stores", []):
        l = suc.get(st["id"]) or []
        if not l:
            if st["id"] in sin_datos:
                out.add(st["id"])
            continue
        if not any(valida(b) and dist(lat0, lon0, b[0], b[1]) <= radio for b in l):
            out.add(st["id"])
    return out


def _clave(p):
    """Lo que tiene que coincidir para que dos descuentos sean el mismo."""
    return (tuple(sorted(p.get("stores") or [])), p.get("pct") or 0, p.get("cuotas") or 0, tuple(sorted(p.get("dias") or [])),
            p.get("tope") or 0, (p.get("periodo_tope") or "") if p.get("tope") else "", p.get("minimo") or 0,
            tuple(sorted(p.get("requiere") or [])), p.get("canal") or "")


def _relacionados(a, b):
    """Mismo banco o billetera, o un banco que participa del descuento de MODO o Cuenta DNI del otro."""
    return a["medio"] == b["medio"] or a["medio"] in (b.get("bancos") or []) or b["medio"] in (a.get("bancos") or [])


def juntar_repetidos(promos):
    """Une los descuentos repetidos (el mismo descuento cargado desde dos fuentes, o una vez por MODO y otra por el banco).
    Queda uno solo, con la fuente oficial primero, y en las páginas de cada banco sigue apareciendo."""
    grupos = []
    for p in promos:
        for g in grupos:
            if _clave(g[0]) == _clave(p) and any(_relacionados(p, q) for q in g):
                g.append(p)
                break
        else:
            grupos.append([p])
    salida = []
    for g in grupos:
        if len(g) == 1:
            salida.append(g[0])
            continue
        g = sorted(g, key=lambda p: (p.get("fuente_tipo") != "oficial", -len(p.get("bancos") or []), p["id"]))
        m = dict(g[0])
        bancos = list(m.get("bancos") or [])
        pago = list(m.get("pago") or [])
        notas, fuentes = [], []
        for o in g[1:]:
            for b in [o["medio"]] + list(o.get("bancos") or []):
                if b != m["medio"] and b not in bancos:
                    bancos.append(b)
            pago += [k for k in o.get("pago") or [] if k not in pago]
            if o.get("nota") and o["nota"] != m.get("nota") and (o["medio"], o["nota"]) not in notas:
                notas.append((o["medio"], o["nota"]))
            if o.get("fuente") and o["fuente"] != m.get("fuente") and o["fuente"] not in [f["fuente"] for f in fuentes]:
                fuentes.append({k: o.get(k) for k in ("fuente", "fuente_tipo", "verificado")})
            if o.get("reintegro") != m.get("reintegro"):
                m["reintegro"] = "varía" if (o.get("reintegro") and m.get("reintegro")) else (m.get("reintegro") or o.get("reintegro"))
            if o.get("hasta") and (not m.get("hasta") or o["hasta"] < m["hasta"]):
                m["hasta"] = o["hasta"]
        m.update(bancos=bancos, pago=pago, notas_extra=notas, fuentes_extra=fuentes, juntados=[p["id"] for p in g])
        salida.append(m)
    return salida


class Armado:
    def __init__(self, P, tiendas, hoy, url, lejos=frozenset()):
        self.P, self.tiendas, self.hoy, self.url = P, tiendas, hoy, url
        self.lejos = set(lejos)   # cadenas que la web no muestra en CABA
        self.hoy_iso = hoy.isoformat()
        self.medios = {m["id"]: m for m in P.get("medios", [])}
        self.promos = [p for p in P.get("promos", []) if not p.get("ejemplo") and (p.get("pct") or p.get("cuotas"))
                       and (p.get("desde") or "") <= self.hoy_iso and (not p.get("hasta") or self.hoy_iso <= p["hasta"])]
        self.promos = juntar_repetidos(self.promos)
        self.slugs = {}
        usados = set()
        for m in P.get("medios", []):
            if m["id"] == "todos" or m.get("tipo") == "general":
                continue
            s = slug(m["name"])
            while s in usados or s == "index":
                s += "-" + slug(m["id"])
            usados.add(s)
            self.slugs[m["id"]] = s

    # ---------- textos de una promo ----------
    def tienda(self, s):
        return self.tiendas.get(s) or s.replace("_", " ").title()

    def nombre(self, mid):
        return (self.medios.get(mid) or {"name": mid})["name"]

    def de(self, mid):
        """Los descuentos de un medio: los propios y, para un banco, los de MODO o Cuenta DNI en los que participa."""
        return [p for p in self.promos if p["medio"] == mid or mid in (p.get("bancos") or [])]

    def del_dia(self, d):
        # primero los que no piden nada más (como en la web), de mayor a menor
        return sorted((p for p in self.promos if d in p.get("dias", [])),
                      key=lambda p: (bool(p.get("requiere")), -(p.get("pct") or 0), -(p.get("cuotas") or 0), p["id"]))

    @staticmethod
    def cuenta(ps):
        """«22 descuentos (20 sin requisitos y 2 con requisitos o en cuotas)», con la misma regla que la web
        (site/js/app.js, cuentaTxt): sin requisitos = con porcentaje y sin pedir nada más."""
        a = sum(1 for p in ps if p.get("pct") and not p.get("requiere"))
        b = len(ps) - a
        t = f"{len(ps)} {'descuento' if len(ps) == 1 else 'descuentos'}"
        return t + (f" ({a} sin requisitos" + (f" y {b} con requisitos o en cuotas" if b else "") + ")" if ps else "")

    def por_zona(self, ps):
        """Cuántos valen en CABA y cuántos en la provincia de Buenos Aires (lo que ve la web al elegir provincia)."""
        if not any(p.get("provincias") for p in ps):
            return ""
        n = {k: sum(1 for p in ps if (not p.get("provincias") or k in p["provincias"]) and
                    (k != "AR-C" or not p.get("stores") or set(p["stores"]) - self.lejos)) for k in ZONA}
        return f" En CABA valen {n['AR-C']} y en la provincia de Buenos Aires {n['AR-B']}."

    def corto(self, p):
        """«25% en Coto», con el requisito si lo tiene (por ejemplo, solo jubilados)."""
        req = " y ".join(self.nombre(r) for r in p.get("requiere") or [])
        return f"{self.valor(p)} en {', '.join(self.tienda(s) for s in p.get('stores', []))}" + (f" (solo con {req})" if req else "")

    @staticmethod
    def valor(p):
        return f"{p['pct']}%" if p.get("pct") else f"{p['cuotas']} cuotas"

    @staticmethod
    def dias_txt(p):
        ds = sorted(p.get("dias", []), key=lambda d: (d + 6) % 7)   # de lunes a domingo
        return "Todos los días" if len(ds) == 7 else ", ".join(DIAS[d] for d in ds).capitalize()

    def link_medio(self, mid, prefijo=""):
        s = self.slugs.get(mid)
        n = e(self.nombre(mid))
        return f'<a href="{prefijo}{s}.html">{n}</a>' if s else n

    def tarjeta(self, p, prefijo="", para=None):
        """Una promo, con todo lo que hace falta para que aplique. prefijo: dónde están las páginas de los medios."""
        fp = self.P.get("formas_pago") or {}
        tiendas = ", ".join(e(self.tienda(s)) for s in p.get("stores", []))
        filas = []
        req = [self.nombre(r) for r in p.get("requiere") or []]
        if req:
            filas.append(("Solo para", f"<mark>{e(', '.join(req))}</mark>"))
        if para and p["medio"] != para:
            filas.append(("Cómo", f"Con tu cuenta o tarjeta de {e(self.nombre(para))}, pagando con {self.link_medio(p['medio'], prefijo)}"))
        if p.get("provincias") and len(p["provincias"]) == 1 and p["provincias"][0] in ZONA:
            filas.append(("Vale en", f"<mark>Solo {e(ZONA[p['provincias'][0]])}</mark>"))
        filas.append(("Días", e(self.dias_txt(p))))
        if p.get("pct"):
            t = f"{money(p['tope'])}" + (f" por {e(p['periodo_tope'])}" if p.get("periodo_tope") else "") if p.get("tope") else "Sin tope"
            filas.append(("Tope", t))
        if p.get("minimo"):
            filas.append(("Compra mínima", money(p["minimo"])))
        pago = " o ".join(e((fp.get(k) or {"t": k})["t"]) for k in p.get("pago", []))
        if pago:
            filas.append(("Cómo pagar", pago))
        if p.get("reintegro"):
            filas.append(("Te lo devuelven", e({"en la caja": "En el momento, en la caja", "reintegro": "Después, como reintegro en tu cuenta o resumen",
                                                         "varía": "Depende de cómo pagues (mirá las notas)"}.get(p["reintegro"], p["reintegro"]))))
        filas.append(("Dónde", e(CANAL.get(p.get("canal"), "—"))))
        bancos = [self.nombre(b) for b in p.get("bancos") or [] if b in self.medios]
        if bancos and not para:
            filas.append(("Bancos", e(", ".join(bancos))))
        if p.get("hasta"):
            filas.append(("Vigencia", f"Hasta el {fecha_dm(p['hasta'])}"))
        fuente = ""
        if p.get("fuente", "").startswith("https://"):
            fuente = (f'<p class="fte">Fuente: <a href="{e(p["fuente"])}" target="_blank" rel="noopener nofollow">{e(FUENTE.get(p.get("fuente_tipo"), "ver fuente"))}</a>'
                      + (f", revisada el {fecha_dm(p['verificado'])}" if p.get("verificado") else "") + "."
                      + (" Confirmá en la página del banco o del comercio antes de pagar." if p.get("fuente_tipo") != "oficial" else "") + "</p>")
        for f in p.get("fuentes_extra") or []:
            if f.get("fuente", "").startswith("https://"):
                fuente += (f'<p class="fte">También lo informa: <a href="{e(f["fuente"])}" target="_blank" rel="noopener nofollow">{e(FUENTE.get(f.get("fuente_tipo"), "otra fuente"))}</a>'
                           + (f", revisada el {fecha_dm(f['verificado'])}" if f.get("verificado") else "") + ".</p>")
        nota = f'<p class="nota">{e(p["nota"])}</p>' if p.get("nota") else ""
        for mid, n in p.get("notas_extra") or []:
            nota += f'<p class="nota">{e(n) if mid == p["medio"] else e(self.nombre(mid)) + ": " + e(n)}</p>'

        quien = "" if para else f"Con {self.link_medio(p['medio'], prefijo)}"
        dl = "".join(f"<dt>{k}</dt><dd>{v}</dd>" for k, v in filas)
        return (f'<article class="promo" data-hasta="{e(p.get("hasta") or "")}"><div class="pt"><span class="pct">{e(self.valor(p))}</span>'
                f'<div><h3>{e(self.valor(p))} en {tiendas}</h3>{f"<p class=quien>{quien}</p>" if quien else ""}</div></div>'
                f"<dl>{dl}</dl>{nota}{fuente}</article>")

    # ---------- página ----------
    def pagina(self, titulo, desc, canon, cuerpo, prefijo, migas, indexar=True, extra_head=""):
        ld = {"@context": "https://schema.org", "@type": "BreadcrumbList",
              "itemListElement": [{"@type": "ListItem", "position": i + 1, "name": n, "item": u} for i, (n, u) in enumerate(migas)]}
        ldj = json.dumps(ld, ensure_ascii=False).replace("</", "<\\/")
        robots = "" if indexar else '<meta name="robots" content="noindex, follow">'
        canonica = f'<link rel="canonical" href="{e(canon)}">' if indexar else ""
        return f"""<!DOCTYPE html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(titulo)}</title><meta name="description" content="{e(desc)}">{robots}{canonica}
<link rel="icon" href="{prefijo}../img/icon-192.png"><meta name="theme-color" content="#0e7a55">
<meta property="og:type" content="website"><meta property="og:site_name" content="SuperBarato"><meta property="og:title" content="{e(titulo)}">
<meta property="og:description" content="{e(desc)}"><meta property="og:url" content="{e(canon)}"><meta property="og:image" content="{e(self.url)}img/og.jpg">
<meta name="twitter:card" content="summary_large_image">{extra_head}
<script type="application/ld+json">{ldj}</script>
<style>{CSS}</style></head>
<body data-hoy="{self.hoy_iso}"><a class="saltar" href="#contenido">Ir al contenido</a>
<header><a class="logo" href="{prefijo}../">🛒 Super<span>Barato</span></a><nav aria-label="Secciones"><a href="{prefijo}./">Descuentos de hoy</a><a href="{prefijo}../#pagos">Todos los descuentos</a><a href="{prefijo}../">Comparar precios</a></nav></header>
<main id="contenido">{cuerpo}
<p class="aviso">Descuentos de supermercados de CABA y GBA que muestra SuperBarato, con la fuente de cada uno. Pueden cambiar o terminar antes: confirmalos en la página del banco o del comercio antes de pagar. SuperBarato no tiene relación comercial con los bancos, las billeteras ni los comercios. Página armada el {fecha_dm(self.hoy_iso)}.</p>
</main>
<footer><a href="{prefijo}../">SuperBarato</a> · <a href="{prefijo}./">Descuentos de hoy</a> · <a href="{prefijo}../#nosotros-datos">De dónde salen los datos</a> · <a href="{prefijo}../privacidad.html">Privacidad</a></footer>
<script>{JS}</script></body></html>"""

    def lista_medios(self, prefijo=""):
        grupos = []
        tipos = self.P.get("tipos") or {}
        for t in ORDEN_TIPO:
            ms = [m for m in self.P.get("medios", []) if m.get("tipo") == t and m["id"] in self.slugs and self.de(m["id"])]
            if not ms:
                continue
            items = "".join(f'<li><a href="{prefijo}{self.slugs[m["id"]]}.html">{e(m["name"])}<small>{len(self.de(m["id"]))} '
                            f'{"descuento" if len(self.de(m["id"])) == 1 else "descuentos"}</small></a></li>'
                            for m in sorted(ms, key=lambda m: (-len(self.de(m["id"])), m["name"])))
            grupos.append(f'<h3>{e(tipos.get(t, t))}</h3><ul class="medios">{items}</ul>')
        return "".join(grupos)

    def indice(self):
        d = dia_semana(self.hoy)
        hoy = self.del_dia(d)
        mes = f"{MESES[self.hoy.month - 1]} {self.hoy.year}"
        cab = f"{DIAS[d].capitalize()} {fecha_dm(self.hoy_iso)[:5]}"
        mejores = ", ".join(f"{self.valor(p)} en {self.tienda(p['stores'][0])} con {self.nombre(p['medio'])}" for p in hoy[:2] if p.get("stores") and not p.get("requiere"))
        titulo = "Descuentos de hoy en supermercados con bancos y billeteras · SuperBarato"
        desc = (f"{cab}: {len(hoy)} descuentos en supermercados de CABA y GBA" + (f", como {mejores}" if mejores else "")
                + ". Tope, días y cómo pagar para que aplique.")
        otros = []
        for k in range(1, 7):
            od = (d + k) % 7
            ps = self.del_dia(od)
            otros.append(f'<details class="dia" id="dia-{od}" data-dia="{od}"><summary>{DIAS[od].capitalize()} <small>{len(ps)} '
                         f'{"descuento" if len(ps) == 1 else "descuentos"}</small></summary>'
                         + ("".join(self.tarjeta(p) for p in ps) or '<p class="vacio">No hay descuentos cargados para ese día.</p>') + "</details>")
        cuerpo = f"""<h1>Descuentos de hoy en supermercados</h1>
<p class="intro" id="cuenta-hoy"><b>{e(cab)}</b>: hay {self.cuenta(hoy)} con bancos, billeteras y tarjetas en supermercados de CABA y GBA, de mayor a menor.{self.por_zona(hoy)}</p>
<p class="cambio" id="otrodia" hidden></p>
<section id="dia-{d}" data-dia="{d}" class="hoy" aria-labelledby="th"><h2 id="th">Hoy, {e(DIAS[d])}</h2>
{"".join(self.tarjeta(p) for p in hoy) or '<p class="vacio">Hoy no hay descuentos cargados.</p>'}</section>
<a class="btn" href="../#conviene">Ver en qué súper te conviene comprar hoy »</a>
<section aria-labelledby="ts"><h2 id="ts">El resto de la semana</h2>{"".join(otros)}</section>
<section aria-labelledby="tm"><h2 id="tm">Descuentos por banco y billetera · {e(mes)}</h2>{self.lista_medios()}</section>"""
        migas = [("SuperBarato", self.url), ("Descuentos de hoy", f"{self.url}descuentos/")]
        return self.pagina(titulo, desc, f"{self.url}descuentos/", cuerpo, "", migas)

    def de_medio(self, mid):
        m = self.medios[mid]
        n = m["name"]
        ps = sorted(self.de(mid), key=lambda p: (min(((x + 6) % 7) for x in p.get("dias") or [0]), -(p.get("pct") or 0), p["id"]))
        mes = f"{MESES[self.hoy.month - 1]} {self.hoy.year}"
        canon = f"{self.url}descuentos/{self.slugs[mid]}.html"
        migas = [("SuperBarato", self.url), ("Descuentos de hoy", f"{self.url}descuentos/"), (n, canon)]
        if not ps:
            cuerpo = (f"<h1>Descuentos de {e(n)} en supermercados</h1><p class=\"intro\">Hoy no hay descuentos de {e(n)} en supermercados cargados en SuperBarato. "
                      f"Pueden volver a aparecer con las promociones del mes.</p><a class=\"btn\" href=\"./\">Ver los descuentos de hoy »</a>"
                      f"<section><h2>Otros bancos y billeteras</h2>{self.lista_medios()}</section>")
            return self.pagina(f"Descuentos de {n} en supermercados · SuperBarato", f"Descuentos de {n} en supermercados de CABA y GBA.",
                               canon, cuerpo, "", migas, indexar=False), False
        semana = []
        for dd in [1, 2, 3, 4, 5, 6, 0]:
            del_d = [p for p in ps if dd in p.get("dias", [])]
            txt = "; ".join(dict.fromkeys(self.corto(p) for p in sorted(del_d, key=lambda p: (bool(p.get("requiere")), -(p.get("pct") or 0))))) or "—"
            semana.append(f"<tr><th scope=\"row\">{DIAS[dd].capitalize()}</th><td>{e(txt)}</td></tr>")
        mejor = max(ps, key=lambda p: (not p.get("requiere"), p.get("pct") or 0, p.get("cuotas") or 0))
        tiendas = sorted({self.tienda(s) for p in ps for s in p.get("stores", [])})
        lista_t = ", ".join(tiendas[:5]) + (f" y {len(tiendas) - 5} más" if len(tiendas) > 5 else "")
        titulo = f"Descuentos {n} en supermercados: {mes} · SuperBarato"
        desc = (f"{len(ps)} {'descuento' if len(ps) == 1 else 'descuentos'} de {n} en {lista_t}. "
                f"Hasta {self.valor(mejor)}. Días, tope y cómo pagar para que aplique. Actualizado el {fecha_dm(self.hoy_iso)}.")
        hoy_d = dia_semana(self.hoy)
        de_hoy = sorted((p for p in ps if hoy_d in p.get("dias", [])), key=lambda p: (bool(p.get("requiere")), -(p.get("pct") or 0)))
        hoy_txt = (f"Hoy, {DIAS[hoy_d]}, tiene {len(de_hoy)}: " + "; ".join(dict.fromkeys(self.corto(p) for p in de_hoy)) + "."
                   if de_hoy else f"Hoy, {DIAS[hoy_d]}, no tiene descuentos en supermercados.")
        tipo = (self.P.get("tipos") or {}).get(m.get("tipo"), "")
        cuerpo = f"""<p class="migas"><a href="./">Descuentos de hoy</a> › {e(tipo)}</p>
<h1>Descuentos de {e(n)} en supermercados</h1>
<p class="intro">En {e(mes)}, {e(n)} tiene {len(ps)} {"descuento" if len(ps) == 1 else "descuentos"} en supermercados de CABA y GBA. {e(hoy_txt)}</p>
<section aria-labelledby="tsem"><h2 id="tsem">La semana de un vistazo</h2><table class="sem"><tbody>{"".join(semana)}</tbody></table></section>
<section aria-labelledby="tdet"><h2 id="tdet">Cada descuento, con lo que hace falta para que aplique</h2>{"".join(self.tarjeta(p, "", para=mid) for p in ps)}</section>
<a class="btn" href="../#pagos">Ver todos los descuentos en SuperBarato »</a>
<section aria-labelledby="tot"><h2 id="tot">Otros bancos y billeteras</h2>{self.lista_medios()}</section>"""
        return self.pagina(titulo, desc, canon, cuerpo, "", migas), True


CSS = """*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#f4f7f5;color:#14231c;font-size:17px;line-height:1.5}
a{color:#0b6345}.saltar{position:absolute;left:-999px}.saltar:focus{left:8px;top:8px;background:#fff;padding:8px;z-index:9}
header{background:#0e7a55;color:#fff;padding:12px 18px;display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;justify-content:space-between}
header .logo{color:#fff;text-decoration:none;font-weight:800;font-size:23px}header .logo span{color:#ffc72c}
header nav{display:flex;flex-wrap:wrap;gap:4px 14px}header nav a{color:#fff;font-weight:600;padding:8px 2px;min-height:44px;display:inline-flex;align-items:center}
main{max-width:760px;margin:0 auto;padding:18px 16px 30px}h1{font-size:27px;line-height:1.25;margin:6px 0 10px}h2{font-size:22px;margin:30px 0 12px}h3{font-size:19px;margin:0}
.intro{font-size:18px}.migas{font-size:15px;margin:0}.cambio{background:#fff4cc;border:1px solid #e8c95a;border-radius:12px;padding:12px 14px}
.promo{background:#fff;border:1px solid #dfe8e3;border-radius:14px;padding:16px;margin:0 0 12px}
.pt{display:flex;gap:12px;align-items:center;margin-bottom:8px}.pct{flex:none;background:#0e7a55;color:#fff;font-weight:800;font-size:20px;border-radius:12px;padding:8px 10px;min-width:72px;text-align:center}
.quien{margin:2px 0 0;font-size:16px;color:#33443b}dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;margin:8px 0 0;font-size:16px}dt{color:#4b5a53}dd{margin:0;font-weight:600}
.nota{font-size:15px;color:#33443b;margin:10px 0 0}.fte{font-size:14px;color:#4b5a53;margin:8px 0 0}
.dia{background:#fff;border:1px solid #dfe8e3;border-radius:14px;margin:0 0 10px;padding:0 14px}.dia summary{cursor:pointer;font-weight:700;font-size:19px;padding:14px 0;min-height:48px}
.dia summary small{font-weight:500;color:#4b5a53;font-size:15px;margin-left:6px}.dia[open]{padding-bottom:10px}.dia .promo{border-color:#e5ece8}
.medios{list-style:none;padding:0;margin:0 0 14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}
.medios a{display:flex;flex-direction:column;background:#fff;border:1px solid #dfe8e3;border-radius:12px;padding:12px 14px;font-weight:700;text-decoration:none;min-height:48px}
.medios small{font-weight:500;color:#4b5a53;font-size:14px}h3+.medios{margin-top:8px}
.sem{width:100%;border-collapse:collapse;background:#fff;border:1px solid #dfe8e3;border-radius:12px;overflow:hidden}.sem th,.sem td{padding:10px 12px;border-top:1px solid #e5ece8;text-align:left;vertical-align:top}
.sem th{width:8.5em}.btn{display:block;text-align:center;background:#ffc72c;color:#14231c;font-weight:800;text-decoration:none;border-radius:999px;padding:15px;margin:18px 0 6px;font-size:18px}
.vacio{color:#4b5a53}mark{background:#fff0b3;color:#14231c;padding:0 4px;border-radius:4px}.aviso{font-size:14px;color:#4b5a53;margin-top:30px}footer{text-align:center;padding:18px;font-size:15px;border-top:1px solid #dfe8e3}
footer a{display:inline-block;padding:8px 4px}@media(max-width:480px){h1{font-size:24px}dl{grid-template-columns:1fr;gap:0}dd{margin-bottom:6px}}"""

# Si la página se abre otro día (fecha de Argentina): avisa, abre ese día y oculta los descuentos vencidos.
JS = """(function(){var D=["domingo","lunes","martes","miércoles","jueves","viernes","sábado"],t=new Date(Date.now()-108e5),h=t.toISOString().slice(0,10),b=document.body.dataset.hoy;
if(!b||h<=b)return;document.querySelectorAll(".promo[data-hasta]").forEach(function(p){if(p.dataset.hasta&&p.dataset.hasta<h)p.hidden=true});
var d=t.getUTCDay(),x=document.getElementById("dia-"+d),c=document.getElementById("otrodia");if(!c)return;
c.textContent="Esta lista se armó el "+b.split("-").reverse().join("/")+". Hoy es "+D[d]+": abrimos sus descuentos más abajo.";c.hidden=false;if(x&&x.tagName==="DETAILS")x.open=true})();"""


def generar(url=None):
    """Arma las páginas y devuelve las direcciones que van al sitemap."""
    if url is None:
        cfg = json.loads((SITE / "config.json").read_text(encoding="utf-8"))
        url = (cfg.get("sitio_url") or "").rstrip("/") + "/"
    P, tiendas = leer_datos()
    a = Armado(P, tiendas, hoy_ar(), url, lejos_de_caba())
    out = SITE / "descuentos"
    out.mkdir(exist_ok=True)
    (out / "index.html").write_text(a.indice(), encoding="utf-8")
    urls = [f"{url}descuentos/"]
    con, sin = 0, 0
    for mid in a.slugs:
        pagina, indexar = a.de_medio(mid)
        (out / f"{a.slugs[mid]}.html").write_text(pagina, encoding="utf-8")
        if indexar:
            urls.append(f"{url}descuentos/{a.slugs[mid]}.html")
            con += 1
        else:
            sin += 1
    print(f"Páginas de descuentos: hoy ({len(a.del_dia(dia_semana(a.hoy)))} descuentos) y {con} de bancos y billeteras "
          f"(más {sin} sin descuentos vigentes, con noindex)")
    return urls


if __name__ == "__main__":
    generar()
