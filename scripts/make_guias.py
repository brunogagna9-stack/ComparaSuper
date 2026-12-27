"""Guías fijas para Google (revisión 16/12/2026, punto 11):
  - site/precios/<producto>.html: «Precio de la yerba hoy en 13 súper», y lo mismo para aceite, leche, azúcar, etc.
    Muestra los productos de ese tipo que más comercios comparan, con su precio más bajo, y los más baratos por kilo o
    por litro.
  - site/precios/<temporada>.html solo mientras dura la temporada: fiestas (10/12 al 31/12) y vuelta al cole (1/2 al
    20/3). Fuera de fecha no se genera y no va al sitemap.
Todo sale de site/data/products.json (lo mismo que muestra la web): no se inventa nada. Usa la misma regla que la web y
las páginas de producto (scripts/regla_precio.py): sin cadenas que en CABA no se ven, sin precios mal cargados, sin
precios por bulto y sin cadenas con datos de más de 3 días. make_pages.py llama a generar() y suma las direcciones al sitemap. Si algo falla, el resto se publica igual.
Para probar con otra fecha: HOY=AAAA-MM-DD python scripts/make_guias.py
"""
import datetime as dt
import html
import json
import os
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
e = html.escape

# (archivo, cómo se dice, palabras que tiene que tener el nombre, palabras que no, rubro)
GUIAS = [
    ("yerba", "la yerba", r"\byerba\b", r"mate cocido|saquito|compuesta|hierbas|poleo|menta|boldo|peperina|cedron", "almacen"),
    ("aceite", "el aceite", r"\baceite\b", r"oliva en aerosol|aerosol|bebe|bebé|corporal|capilar|motor|almendras|repuesto", "almacen"),
    ("leche", "la leche", r"\bleche\b", r"dulce de leche|en polvo|chocolatada|condensada|crema|corporal|limpiadora|leche de (coco|almendras)|bebible", "lacteos"),
    ("azucar", "el azúcar", r"\bazucar\b", r"impalpable|sin azucar|0% azucar|edulcorante|cero azucar|azucarad", "almacen"),
    ("harina", "la harina", r"\bharina\b", r"premezcla|bizcochuelo|rebozador|pizza lista|leudante para", "almacen"),
    ("arroz", "el arroz", r"\barroz\b", r"galletas? de arroz|crocante|listo|risotto|con pollo|snack|vinagre", "almacen"),
    ("fideos", "los fideos", r"\bfideos?\b|\bspaghetti|\btallarin|\bmostachol|\bmo[nñ]o|\btirabuzon", r"instantaneo|sopa|caldo", "almacen"),
    ("cafe", "el café", r"\bcafe\b", r"cafetera|capsula|filtro|con leche lista|helado|bombon|licor|sabor cafe", "almacen"),
    ("papel-higienico", "el papel higiénico", r"papel higienico", r"humedo", "perfumeria"),
    ("lavandina", "la lavandina", r"\blavandina\b", r"gel|pastilla|aerosol", "limpieza"),
]
TEMPORADAS = [
    # (archivo, título, desde (mes, día), hasta (mes, día), palabras, intro)
    ("fiestas", "Para las fiestas: pan dulce, sidra y turrón", (12, 10), (12, 31),
     r"pan dulce|budin|turron|garrapi|sidra|anana fizz|espumante|champa[gn]|confites|mantecol|frutas? secas?|almendras|nueces",
     "Lo que más se compra para Navidad y Año Nuevo, en los comercios que comparamos: el precio más bajo de cada producto."),
    ("vuelta-al-cole", "Vuelta al cole: útiles escolares", (2, 1), (3, 20),
     r"cuaderno|lapiz|lapices|birome|boligrafo|carpeta|plasticola|cartuchera|repuesto (hojas|n ?3)|cuadernillo|goma de borrar|tijera escolar|marcadores|crayones|regla \d",
     "Útiles para empezar las clases, en los comercios que comparamos: el precio más bajo de cada producto."),
]


def norm(s):
    return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()


def money(v):
    return "$" + f"{round(v):,}".replace(",", ".")


def hoy_ar():
    if os.environ.get("HOY"):
        return dt.date.fromisoformat(os.environ["HOY"])
    return (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=3)).date()


def en_temporada(hoy, desde, hasta):
    md, a, b = (hoy.month, hoy.day), desde, hasta
    return a <= md <= b if a <= b else (md >= a or md <= b)


def enlaces_guias(base="", menos=None):
    """mejoras 27/12 · 8: enlaces a las guías «Precio de … hoy» (antes 9 de las 10 no tenían ningún enlace: la portada solo
    enlazaba la de yerba). Los usan cada guía («Otras guías»), las páginas /descuentos/ y la portada (site/index.html,
    tests/run_tests.py comprueba que tenga todas). Toda guía de GUIAS siempre tiene página (ver generar), así estos
    enlaces nunca dan error."""
    return " · ".join(f'<a href="{base}{a}.html">{e(d.split(" ", 1)[1].capitalize())}</a>' for a, d, *_ in GUIAS if a != menos)


def pagina(url, archivo, titulo, desc, h1, cuerpo, fecha, indexar=True):
    canon = f"{url}precios/{archivo}.html"
    ld = {"@context": "https://schema.org", "@type": "WebPage", "name": h1, "url": canon}
    otras = f'<p class="sub">Otras guías: {enlaces_guias("", archivo)}</p>' if any(a == archivo for a, *_ in GUIAS) else \
        f'<p class="sub">Precios de hoy: {enlaces_guias("")}</p>'
    return f"""<!DOCTYPE html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(titulo)} · SuperBarato</title><meta name="description" content="{e(desc)}">{"" if indexar else '<meta name="robots" content="noindex, follow">'}
<link rel="canonical" href="{canon}"><link rel="icon" href="../img/icon-192.png">
<meta property="og:type" content="website"><meta property="og:site_name" content="SuperBarato"><meta property="og:title" content="{e(titulo)}">
<meta property="og:description" content="{e(desc)}"><meta property="og:url" content="{canon}"><meta property="og:image" content="{url}img/og.png">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False).replace("</", "<\\/")}</script>
<style>body{{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#f4f7f5;color:#14231c;font-size:17px}}
header{{background:#0e7a55;color:#fff;padding:14px 18px}}header a{{color:#fff;text-decoration:none;font-weight:800;font-size:22px}}header span{{color:#ffc72c}}
main{{max-width:760px;margin:0 auto;padding:18px}}.card{{background:#fff;border:1px solid #dfe8e3;border-radius:14px;padding:18px;margin-bottom:14px}}
h1{{font-size:24px;margin:0 0 10px}}h2{{font-size:19px;margin:0 0 10px}}p{{line-height:1.55}}table{{width:100%;border-collapse:collapse;font-size:16px}}
td,th{{padding:9px 4px;border-top:1px solid #e5ece8;text-align:left;vertical-align:top}}th{{font-size:13px;color:#4b5a53;border-top:0}}td.pr{{text-align:right;font-weight:700;white-space:nowrap}}
td a{{color:#14231c}}.v{{display:block;font-size:14px;font-weight:600;color:#4b5a53}}.v.dn{{color:#0b6b47;font-weight:800}}.v.up{{color:#a4430e}}.btn{{display:block;text-align:center;background:#ffc72c;color:#14231c;font-weight:800;text-decoration:none;border-radius:999px;padding:14px;margin:16px 0 6px}}
.sub{{font-size:14px;color:#4b5a53;line-height:1.5}}.sub a{{color:#0e7a55}}</style></head>
<body><header><a href="../">🛒 Super<span>Barato</span></a></header>
<main><div class="card"><h1>{e(h1)}</h1>{cuerpo}
<a class="btn" href="../#inicio">Armá tu lista y mirá dónde te conviene »</a>
<p class="sub"><a href="../descuentos/">Descuentos de hoy con bancos y billeteras »</a> · <a href="../como-calculamos.html">Cómo calculamos</a></p>
{otras}
<p class="sub">Precio más bajo por comercio entre sucursales y tiendas online de CABA y GBA, sin descuentos de medios de pago ni envío. Precios de sucursales: base oficial SEPA (Precios Claros), del {e(fecha)}. Pueden cambiar: confirmalos en el comercio.</p>
</div></main></body></html>"""


def generar(url=None):
    """Arma las páginas y devuelve las direcciones que van al sitemap."""
    if url is None:
        cfg = json.loads((SITE / "config.json").read_text(encoding="utf-8"))
        url = (cfg.get("sitio_url") or "").rstrip("/") + "/"
    sys.path.insert(0, str(ROOT / "scripts"))
    from build_data import descolumnar
    d = json.loads((SITE / "data" / "products.json").read_text(encoding="utf-8"))
    stores = {s["id"]: s["name"] for s in d["stores"]}
    # auditoría 18/12 · S1: la misma regla que la web en CABA y que las páginas /p/ (scripts/regla_precio.py); antes las
    # guías nombraban cadenas que en CABA no se ven («$2.140 Unicoop»)
    import regla_precio as RP
    viejas, envios, fuera = RP.contexto_caba(d)
    fecha = "/".join(reversed((d.get("updated") or "").split("-")))
    publicadas = {p.stem for p in (SITE / "p").glob("*.html")} if (SITE / "p").exists() else set()

    def mejor(p):   # [(precio, comercio)], uno por comercio, del más barato al más caro (como la ficha)
        return RP.por_comercio(RP.candidatos(RP.preparar(p), viejas, envios, fuera))

    lista = []
    for p in descolumnar(d):
        pr = mejor(p)
        if pr:
            lista.append((p, pr, norm(p["name"])))
    link = lambda p: f"../p/{p['id']}.html" if p["id"] in publicadas else f"../#p-{p['id']}"
    por = lambda p: {"kg": "kilo", "l": "litro"}.get(p.get("bu"))
    fila = lambda p, pr: f'<tr><td><a href="{e(link(p))}">{e(p["name"])}</a></td><td class="pr">{money(pr[0][0])}{celda_ver(p, pr)}</td><td>{e(stores.get(pr[0][1], pr[0][1]))}</td></tr>'

    def celda_ver(p, pr):
        """mejoras 27/12 · 8: ¿está bien de precio? Debajo del precio, con la misma regla que la ficha de la web"""
        v = RP.veredicto(p.get("hab"), pr[0][0])
        if not v:
            return ""
        return f'<span class="v {v["k"]}">' + ("Buen precio" if v["k"] == "dn" else "Más caro" if v["k"] == "up" else "Precio normal") + \
            (f' ({"−" if v["k"] == "dn" else "+"}{v["q"]}%)' if v["k"] else "") + "</span>"
    cab = '<thead><tr><th>Producto</th><th class="pr">Desde</th><th>Dónde</th></tr></thead>'

    out = SITE / "precios"
    out.mkdir(exist_ok=True)
    for viejo in out.glob("*.html"):
        viejo.unlink()
    urls = []
    for archivo, dicho, si, no, cat in GUIAS:
        xs = [(p, pr) for p, pr, n in lista if re.search(si, n) and not re.search(no, n) and (not cat or p.get("cat") == cat)]
        if len(xs) < 5:
            # mejoras 27/12 · 8: la portada y las otras guías la enlazan: con pocos productos hay página igual (sin
            # indexar y fuera del sitemap), así el enlace nunca da error
            h1 = f"Precio de {dicho} hoy"
            cuerpo = f'<p>Hoy hay muy pocos productos de {e(dicho.split(" ", 1)[1])} con precio para comparar. Probá de nuevo en unos días o buscalos en la web.</p>'
            (out / f"{archivo}.html").write_text(pagina(url, archivo, h1, h1, h1, cuerpo, fecha, indexar=False), encoding="utf-8")
            continue
        com = sorted({s for p, pr in xs for _, s in pr})
        top = sorted(xs, key=lambda x: (-len(x[1]), x[1][0][0]))[:20]
        unit = [(p, pr, pr[0][0] / p["bq"]) for p, pr in xs if p.get("bq") and por(p) and len(pr) >= 2]
        umin = sorted(unit, key=lambda x: x[2])[:5]
        nombre = dicho.split(" ", 1)[1]
        h1 = f"Precio de {dicho} hoy en {len(com)} comercios"
        desc = f"Compará el precio de {dicho} en {len(com)} supermercados y mayoristas: {len(xs)} productos, desde {money(min(pr[0][0] for _, pr in xs))}. Precios del {fecha}."
        cuerpo = (f'<p>Hoy comparamos <b>{len(xs)}</b> productos de {e(nombre)} en <b>{len(com)}</b> comercios. Estos son los que están en más comercios, con su precio más bajo.</p>'
                  f'<table>{cab}<tbody>{"".join(fila(p, pr) for p, pr in top)}</tbody></table>')
        if len(umin) >= 3:
            cuerpo += (f'<h2 style="margin-top:22px">Los más baratos por {por(umin[0][0])}</h2><table><tbody>'
                       + "".join(f'<tr><td><a href="{e(link(p))}">{e(p["name"])}</a></td><td class="pr">{money(u)} el {por(p)}</td></tr>' for p, pr, u in umin) + "</tbody></table>")
        (out / f"{archivo}.html").write_text(pagina(url, archivo, h1, desc, h1, cuerpo, fecha), encoding="utf-8")
        urls.append(f"{url}precios/{archivo}.html")
    hoy = hoy_ar()
    for archivo, titulo, desde, hasta, si, intro in TEMPORADAS:
        if not en_temporada(hoy, desde, hasta):
            continue
        xs = [(p, pr) for p, pr, n in lista if re.search(si, n)]
        if len(xs) < 5:
            continue
        top = sorted(xs, key=lambda x: (-len(x[1]), x[1][0][0]))[:30]
        cuerpo = f'<p>{e(intro)} Precios del {e(fecha)}.</p><table>{cab}<tbody>{"".join(fila(p, pr) for p, pr in top)}</tbody></table>'
        desc = f"{titulo}: {len(xs)} productos comparados en supermercados y mayoristas, con el precio más bajo de cada uno. Precios del {fecha}."
        (out / f"{archivo}.html").write_text(pagina(url, archivo, titulo, desc, titulo, cuerpo, fecha), encoding="utf-8")
        urls.append(f"{url}precios/{archivo}.html")
    print(f"Guías de precios: {len(urls)} páginas")
    return urls


if __name__ == "__main__":
    generar()
