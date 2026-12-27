"""Genera una página chiquita por producto (site/p/<código>.html) con la vista previa para WhatsApp, Facebook y Google
(título, precio, foto), más sitemap.xml y robots.txt. Cada página es una página real (no una redirección): muestra los
precios por comercio y lleva "datos estructurados" (schema.org Product + AggregateOffer) para que Google pueda mostrar
"desde $X" en los resultados. Un botón lleva a la ficha completa dentro de la web.

Se corre al publicar (workflow "Publicar la web"); los archivos no se guardan en el repositorio.

Arreglo del 12/12/2026 (avisos de Google Search Console del 19 y 26 de noviembre: «No se ha encontrado (404)» en
páginas del sitemap): antes, un producto que un día bajaba de 6 comercios perdía su página y Google, que la tenía en el
sitemap, encontraba un 404 (en un mes, unas 400 de ~8.900). Ahora:
  - p/indice.json (se publica junto a las páginas) recuerda qué páginas existían y el último día que estuvieron.
  - Una página ya publicada se sigue generando mientras el producto tenga precio, aunque esté en menos de 6 comercios.
  - Si el producto ya no tiene precio, queda 60 días una página «ya no figura en la lista» con noindex (Google la saca
    sin marcar error) y deja de estar en el sitemap; después se borra.
  - La primera vez, sin p/indice.json publicado, se toma la lista del sitemap.xml publicado.
Para probar sin internet: PREV_INDICE=<archivo.json> (o PREV_INDICE=- para empezar de cero).
"""
import html
import json
import os
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
MIN_COMERCIOS = 6   # solo los productos que están en muchos comercios (los más buscados), para que la publicación no sea pesada
OG_N = 1000         # los más comparados tienen además una imagen propia para compartir (la arma scripts/og.mjs)
DIAS_RETIRO = 60    # días que queda la página «ya no figura» (con noindex) de un producto que dejó de tener precio
ID_OK = re.compile(r"[0-9A-Za-z._-]{1,40}")


def leer_web(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "SuperBarato-publicar/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8")


def indice_anterior(url, hoy):
    """{id: [último día con página (AAAA-MM-DD), nombre]} de la publicación anterior. Nunca frena la publicación."""
    src = os.environ.get("PREV_INDICE")
    try:
        if src == "-":
            return {}
        if src:
            d = json.loads(Path(src).read_text(encoding="utf-8"))
        else:
            try:
                d = json.loads(leer_web(f"{url}p/indice.json"))
            except Exception:
                # primera vez: todavía no hay índice publicado; se toman las páginas del sitemap publicado
                ids = re.findall(r"/p/([^/<]+)\.html</loc>", leer_web(f"{url}sitemap.xml"))
                d = {"ids": {i: [hoy, ""] for i in ids}}
        out = {}
        for i, v in (d.get("ids") or {}).items():
            if ID_OK.fullmatch(i) and isinstance(v, list) and v and re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(v[0])):
                out[i] = [str(v[0]), str(v[1]) if len(v) > 1 else ""]
        return out
    except Exception as ex:
        print(f"AVISO: no se pudo leer el índice de páginas anterior ({str(ex)[:120]}); se arma desde cero")
        return {}


def pagina_retirada(url, pid, nombre):
    """Producto que tuvo página y hoy no tiene precio: respuesta normal (no 404) con noindex, para que Google la saque sin error."""
    n = html.escape(nombre or "Este producto")
    return f"""<!DOCTYPE html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{n} · SuperBarato</title><meta name="robots" content="noindex, follow"><link rel="icon" href="../img/icon-192.png">
<style>body{{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#f4f7f5;color:#14231c}}
header{{background:#0e7a55;color:#fff;padding:14px 18px}}header a{{color:#fff;text-decoration:none;font-weight:800;font-size:22px}}header span{{color:#ffc72c}}
main{{max-width:640px;margin:0 auto;padding:18px}}.card{{background:#fff;border:1px solid #dfe8e3;border-radius:14px;padding:18px}}
h1{{font-size:21px;margin:0 0 10px}}p{{font-size:17px;line-height:1.5}}
.btn{{display:block;text-align:center;background:#ffc72c;color:#14231c;font-weight:800;text-decoration:none;border-radius:999px;padding:14px;margin:16px 0 6px}}</style></head>
<body><header><a href="../">🛒 Super<span>Barato</span></a></header>
<main><div class="card"><h1>{n}</h1>
<p>Hoy ningún comercio informa precio para este producto. Puede volver a aparecer en los próximos días.</p>
<a class="btn" href="../#buscar">Buscar productos parecidos »</a></div></main></body></html>"""


def money(v):
    return "$" + f"{round(v):,}".replace(",", ".")


N_PARECIDOS = 5   # mejoras 27/12 · 8: productos parecidos (con página propia) al pie de cada página


def enlaces_entre_paginas(prods):
    """mejoras 27/12 · 8: para cada producto con página, (archivo de su guía «Precio de … hoy», cómo se dice) y hasta
    N_PARECIDOS productos parecidos que también tienen página: los de su misma guía o, si no tiene guía, los del mismo
    rubro que empiezan con la misma palabra («Leche…», «Arroz…»), los que están en más comercios primero."""
    from make_guias import GUIAS, norm
    guia_de, grupos = {}, {}
    for p in prods:
        n = norm(p["name"])
        g = next(((a, d) for a, d, si, no, cat in GUIAS
                  if re.search(si, n) and not re.search(no, n) and (not cat or p.get("cat") == cat)), None)
        if g:
            guia_de[p["id"]] = g
        pal = next((w for w in re.findall(r"[a-z]+", n) if len(w) >= 3), "")
        clave = ("g", g[0]) if g else (p.get("cat") or "", pal)
        if clave[1]:
            grupos.setdefault(clave, []).append(p)
    parecidos = {}
    for xs in grupos.values():
        xs.sort(key=lambda p: -len(p["offers"]))
        for i, p in enumerate(xs):
            # los vecinos en la lista ordenada (así cada página enlaza a otras distintas y no todas a las mismas 5)
            cerca = xs[max(0, i - N_PARECIDOS):i] + xs[i + 1:i + 1 + N_PARECIDOS]
            parecidos[p["id"]] = [{"id": x["id"], "name": x["name"]} for x in cerca[:N_PARECIDOS]]
    return guia_de, parecidos


def main():
    cfg = json.loads((SITE / "config.json").read_text(encoding="utf-8"))
    url = (cfg.get("sitio_url") or "").rstrip("/") + "/"
    d = json.loads((SITE / "data" / "products.json").read_text(encoding="utf-8"))
    stores = {s["id"]: s["name"] for s in d["stores"]}
    # auditoría 18/12 · S1: la misma regla de «el más barato» que la web en CABA (scripts/regla_precio.py): sin cadenas
    # que en CABA no se ven (antes «desde $1.585 en Unicoop»), sin precios por bulto, sin cadenas que no actualizan sus
    # precios hace más de 3 días y con la oferta del comercio y el envío online como en la ficha
    import datetime as _dt
    import regla_precio as RP
    viejas, envios, fuera = RP.contexto_caba(d)
    fecha = "/".join(reversed((d.get("updated") or "").split("-")))
    hosts = d.get("imghosts") or []
    out = SITE / "p"
    out.mkdir(exist_ok=True)
    urls = [url]
    n = 0
    from build_data import descolumnar   # products.json puede venir "por columnas" (ver build_data.py)
    hoy_iso = d.get("updated") or _dt.date.today().isoformat()
    previo = indice_anterior(url, hoy_iso)
    lista = list(descolumnar(d))
    # los productos en muchos comercios, más los que ya tenían página publicada (para que su dirección no dé 404)
    todos = [p for p in lista if len(p["offers"]) >= MIN_COMERCIOS or (p["id"] in previo and p["offers"])]
    indice = {}
    con_og = {p["id"] for p in sorted(todos, key=lambda p: -len(p["offers"]))[:OG_N]}
    og = []
    # mejoras 27/12 · 8: primero se calculan los precios de todas, así cada página puede enlazar su guía y productos
    # parecidos que también tienen página (antes las ~8.800 páginas no se enlazaban entre sí: Google llegaba solo por
    # el sitemap)
    con_precio = []
    for p in todos:
        precios = RP.por_comercio(RP.candidatos(RP.preparar(p), viejas, envios, fuera))   # [(precio, comercio)], del más barato
        if precios:
            con_precio.append((p, precios))
    guia_de, parecidos = enlaces_entre_paginas([p for p, _ in con_precio])
    for p, precios in con_precio:
        v, s = precios[0]
        img = p.get("img") or ""
        if img and not img.startswith("http") and hosts:
            h, iid, f = img.split("/", 2)
            img = f"https://{hosts[int(h)]}/arquivos/ids/{iid}-300-300/{f}"
        t = html.escape(f"{p['name']}: desde {money(v)} en {stores.get(s, s)}")
        # mejoras 27/12 · 8: la descripción para Google dice el nombre, el precio y el comercio, y cuenta lo mismo que la
        # tabla (antes «10 supermercados» con 8 filas: una contaba ofertas y la otra comercios)
        desc = html.escape(f"{p['name']}: desde {money(v)} en {stores.get(s, s)}. Compará el precio en {len(precios)} "
                           f"{'comercio' if len(precios) == 1 else 'comercios'} de CABA y GBA, con ofertas y descuentos por banco y billetera.")
        ver = RP.veredicto(p.get("hab"), v)   # mejoras 27/12 · 8: «¿está bien de precio?», como la ficha de la web
        ver_html = (lambda t_c: f'<p class="ver {t_c[1]}">{t_c[0]}.</p>')(RP.veredicto_txt(ver)) if ver else ""
        g = guia_de.get(p["id"])
        mas = "".join(f'<li><a href="{html.escape(x["id"])}.html">{html.escape(x["name"])}</a></li>' for x in parecidos.get(p["id"], []))
        enl = ((f'<p class="sub"><a href="../precios/{g[0]}.html">Precio de {html.escape(g[1])} hoy en cada comercio »</a></p>' if g else "")
               + (f'<h2>Parecidos</h2><ul class="par">{mas}</ul>' if mas else ""))
        dest = f"../#p-{p['id']}"
        if p["id"] in con_og:
            og.append({"id": p["id"], "name": p["name"], "precio": money(v), "store": stores.get(s, s), "n": len(precios), "img": img})
            img = f"{url}og/{p['id']}.jpg"
        foto = p.get("img") or ""
        if foto and not foto.startswith("http") and hosts:
            h, iid, f = foto.split("/", 2)
            foto = f"https://{hosts[int(h)]}/arquivos/ids/{iid}-300-300/{f}"
        n_name = html.escape(p["name"])
        filas = "".join(f'<tr><td>{html.escape(stores.get(st, st))}</td><td class="pr">{money(pv)}</td></tr>' for pv, st in precios)
        ld = {"@context": "https://schema.org", "@type": "Product", "name": p["name"], "url": f"{url}p/{p['id']}.html",
              "offers": {"@type": "AggregateOffer", "priceCurrency": "ARS", "lowPrice": round(min(x for x, _ in precios), 2), "highPrice": round(max(x for x, _ in precios), 2),
                         "offerCount": len(precios), "availability": "https://schema.org/InStock"}}
        if foto:
            ld["image"] = foto
        if p["id"].isdigit() and len(p["id"]) in (8, 12, 13, 14):
            ld["gtin" + str(len(p["id"]))] = p["id"]
        ldj = json.dumps(ld, ensure_ascii=False).replace("</", "<\\/")
        page = f"""<!DOCTYPE html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{t} · SuperBarato</title><meta name="description" content="{desc}">
<link rel="canonical" href="{url}p/{p['id']}.html"><link rel="icon" href="../img/icon-192.png">
<meta property="og:type" content="product"><meta property="og:site_name" content="SuperBarato"><meta property="og:title" content="{t}">
<meta property="og:description" content="{desc}"><meta property="og:url" content="{url}p/{p['id']}.html">{f'<meta property="og:image" content="{html.escape(img)}">' if img else ""}
<meta name="twitter:card" content="{'summary_large_image' if p['id'] in con_og else 'summary'}">{'<meta property="og:image:width" content="800"><meta property="og:image:height" content="420">' if p['id'] in con_og else ""}
<script type="application/ld+json">{ldj}</script>
<style>body{{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#f4f7f5;color:#14231c}}
header{{background:#0e7a55;color:#fff;padding:14px 18px}}header a{{color:#fff;text-decoration:none;font-weight:800;font-size:22px}}header span{{color:#ffc72c}}
main{{max-width:640px;margin:0 auto;padding:18px}}.card{{background:#fff;border:1px solid #dfe8e3;border-radius:14px;padding:18px}}
h1{{font-size:21px;margin:0 0 10px}}img{{display:block;width:160px;height:160px;object-fit:contain;margin:0 auto 10px}}
.desde{{font-size:15px;margin:0 0 12px}}.desde b{{font-size:24px;color:#0e7a55}}table{{width:100%;border-collapse:collapse;font-size:15px}}
td{{padding:8px 4px;border-top:1px solid #e5ece8}}td.pr{{text-align:right;font-weight:700}}
.btn{{display:block;text-align:center;background:#ffc72c;color:#14231c;font-weight:800;text-decoration:none;border-radius:999px;padding:14px;margin:16px 0 6px}}
.sub{{font-size:14px;color:#4b5a53;line-height:1.5}}.sub a,.par a{{color:#0e7a55}}h2{{font-size:17px;margin:18px 0 6px}}.par{{margin:0;padding-left:20px;line-height:1.7}}
.ver{{font-size:16px;margin:0 0 12px;padding:8px 10px;border-radius:10px;background:#eef3f0}}.ver.dn{{background:#e3f4ea}}.ver.up{{background:#fdf0e6}}</style></head>
<body><header><a href="../">🛒 Super<span>Barato</span></a></header>
<main><div class="card">{f'<img src="{html.escape(foto)}" alt="" width="160" height="160">' if foto else ""}<h1>{n_name}</h1>
<p class="desde">Desde <b>{money(v)}</b> en {html.escape(stores.get(s, s))}</p>{ver_html}
<table><tbody>{filas}</tbody></table>
<a class="btn" href="{dest}">Ver ofertas, descuentos y dónde conviene »</a>{enl}
<p class="sub"><a href="../descuentos/">Descuentos de hoy con bancos y billeteras »</a></p>
<p class="sub">Precio más bajo por comercio entre sucursales y tiendas online de CABA y GBA, sin descuentos de medios de pago. Precios de sucursales: base oficial SEPA (Precios Claros), del {html.escape(fecha)}. Pueden cambiar: confirmalos en el comercio.</p>
</div></main></body></html>"""
        (out / f"{p['id']}.html").write_text(page, encoding="utf-8")
        urls.append(f"{url}p/{p['id']}.html")
        indice[p["id"]] = [hoy_iso, p["name"]]
        n += 1
    # páginas que ya existían y hoy no tienen precio: quedan un tiempo con noindex, fuera del sitemap
    limite = (_dt.date.fromisoformat(hoy_iso) - _dt.timedelta(days=DIAS_RETIRO)).isoformat()
    retiradas = 0
    for pid, (visto, nombre) in previo.items():
        if pid in indice or visto < limite:
            continue
        (out / f"{pid}.html").write_text(pagina_retirada(url, pid, nombre), encoding="utf-8")
        indice[pid] = [visto, nombre]
        retiradas += 1
    (out / "indice.json").write_text(json.dumps({"v": 1, "updated": hoy_iso, "ids": indice}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    extra = [f"{url}privacidad.html"] if (SITE / "privacidad.html").exists() else []
    try:   # páginas de descuentos de hoy y por banco (scripts/make_descuentos.py); si fallan, el resto se publica igual
        import make_descuentos
        extra += make_descuentos.generar(url)
    except Exception as ex:
        print(f"AVISO: no se pudieron armar las páginas de descuentos ({str(ex)[:160]})")
    try:   # guías «Precio de la yerba hoy» y páginas de temporada (scripts/make_guias.py, revisión 16/12); si fallan, el resto se publica igual
        import make_guias
        extra += make_guias.generar(url)
    except Exception as ex:
        print(f"AVISO: no se pudieron armar las guías de precios ({str(ex)[:160]})")
    if (SITE / "como-calculamos.html").exists():
        extra.append(f"{url}como-calculamos.html")
    dia = f"<lastmod>{html.escape(hoy_iso)}</lastmod>" if d.get("updated") else ""
    (SITE / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                                      + "".join(f"<url><loc>{html.escape(u)}</loc>{dia}</url>\n" for u in urls + extra) + "</urlset>\n", encoding="utf-8")
    (SITE / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {url}sitemap.xml\n", encoding="utf-8")
    (SITE / "og").mkdir(exist_ok=True)
    (SITE / "og" / "lista.json").write_text(json.dumps(og, ensure_ascii=False), encoding="utf-8")
    print(f"Páginas de productos para compartir: {n} (con imagen propia: {len(og)}; ya publicadas que siguen: "
          f"{sum(1 for p in todos if p['id'] in previo and len(p['offers']) < MIN_COMERCIOS)}; sin precio hoy, con noindex: {retiradas})")


if __name__ == "__main__":
    main()
