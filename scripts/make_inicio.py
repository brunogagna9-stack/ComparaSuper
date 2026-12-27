"""mejoras 27/12 · 10: archivo chico de portada (site/data/inicio.json), como home.json de KyraNoHard.

Antes, «Ofertas destacadas» y «Lo más buscado» de la portada mostraban tarjetas grises 4 a 8 segundos en el celular:
esperaban el catálogo (primero 2,5 s fijos y después ~420 KB de los más comparados). Ahora la portada baja este archivo
(unos pocos KB) y dibuja las dos filas enseguida; cuando llega el catálogo, se vuelven a calcular igual que siempre.

Qué guarda: los productos que pueden salir en esas dos filas, en el mismo formato que products.json (por columnas, lo
lee site/js/datos.js). La web elige entre ellos con las mismas funciones de siempre (destacadasTodas y canasta de
app.js, con tu provincia, tu ubicación y el veredicto de precio), así que no hay una segunda regla que pueda quedar
distinta: este script solo deja afuera lo que seguro no sale y guarda algunos de más por si la web descarta alguno.
  - Ofertas destacadas: productos con foto, en 2 comercios o más, con una oferta del comercio de 15 % a 70 %; los que
    están en más comercios primero (el mismo orden que la web). Se guardan N_OFERTAS.
  - Lo más buscado: para cada búsqueda de CANASTA (se lee de app.js), los N_CANASTA productos que están en más comercios.

Se corre al publicar (workflow «Publicar la web»), después de sumar los datos de cada provincia: arma un inicio.json en
site/data/ y en cada site/data/p/<provincia>/ que tenga products.json. Si falla, la web funciona igual (como antes).
Uso: python scripts/make_inicio.py [carpeta-de-datos ...]
"""
import copy
import json
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
sys.path.insert(0, str(ROOT / "scripts"))
N_OFERTAS = 24    # la web muestra 8; se guardan más porque descarta las que la ficha llamaría «normal» o «más caro»
N_CANASTA = 3     # por búsqueda: la web elige el primero que no usó otra búsqueda


def canasta_de_app():
    """Las búsquedas de «Lo más buscado», tal como están en site/js/app.js (CANASTA): una sola lista."""
    src = (SITE / "js" / "app.js").read_text(encoding="utf-8")
    m = re.search(r"\bconst CANASTA = \[(.*?)\];", src, re.S)
    return re.findall(r'"([^"]+)"', m.group(1)) if m else []


def nrm(s):
    """Como nrm() de app.js: minúsculas y sin tildes."""
    return "".join(c for c in unicodedata.normalize("NFD", (s or "").lower()) if not unicodedata.combining(c))


def elegir(prods, canasta, fuera=frozenset()):
    """Ids de los productos que pueden salir en las dos filas de la portada, sin contar las cadenas de «fuera» (como la
    web, que saca de cada producto las cadenas que no se ven en tu zona: cambia en cuántos comercios está y el orden)."""
    import regla_precio as RP
    ver = [(p, [o for o in p["offers"] if o["s"] not in fuera]) for p in prods]
    ofs = []
    for p, offs in ver:
        if not p.get("img") or len(offs) < 2 or (p.get("cat") or "").startswith("e-"):
            continue
        q = RP.preparar(copy.deepcopy(dict(p, offers=offs)))
        off = 0
        for o in q["offers"]:
            for b, pr in ((o.get("p"), o.get("promo")), (o.get("po"), o.get("promoo"))):
                if pr and b and pr.get("pu"):
                    x = 1 - pr["pu"] / b
                    if 0.15 <= x <= 0.7:
                        off = max(off, x)
        if off:
            ofs.append((-len(offs), -off, p["id"]))
    ids = [i for *_, i in sorted(ofs)[:N_OFERTAS]]
    nom = [(p, len(offs), re.sub(r"(\d),(\d)", r"\1.\2", nrm(p["name"]))) for p, offs in ver if offs]
    for q in canasta:
        ws = re.sub(r"(\d),(\d)", r"\1.\2", nrm(q)).split()
        si, no = [w for w in ws if not w.startswith("-")], [w[1:] for w in ws if w.startswith("-")]
        hits = sorted(((-k, p["id"]) for p, k, n in nom if all(w in n for w in si) and not any(w in n for w in no)), key=lambda x: x[0])
        ids += [i for _, i in hits[:N_CANASTA]]
    return ids


def armar(carpeta, canasta):
    from build_data import columnas, descolumnar
    f = Path(carpeta) / "products.json"
    if not f.exists():
        return None
    d = json.loads(f.read_text(encoding="utf-8"))
    prods = descolumnar(d)
    # dos casos: sin sacar ninguna cadena, y sin las que en CABA no se ven (lo más común en la web); se guardan los de los dos
    import regla_precio as RP
    try:
        regionales = RP.contexto_caba(d, carpeta)[2]
    except Exception:
        regionales = set(d.get("regionales") or [])
    ids = set(elegir(prods, canasta)) | set(elegir(prods, canasta, regionales))
    sel = [p for p in prods if p["id"] in ids]
    meta = {k: d[k] for k in ("imghosts", "updated") if k in d}
    out = Path(carpeta) / "inicio.json"
    out.write_text(json.dumps(columnas(meta, sel), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return out, len(sel)


def main(carpetas=None):
    canasta = canasta_de_app()
    if not carpetas:
        carpetas = [SITE / "data"] + sorted(x for x in (SITE / "data" / "p").glob("*") if x.is_dir()) if (SITE / "data" / "p").exists() else [SITE / "data"]
    for c in carpetas:
        try:
            r = armar(c, canasta)
            if r:
                print(f"Portada: {r[0]} ({r[1]} productos, {r[0].stat().st_size / 1024:.1f} KB)")
        except Exception as ex:   # nunca frena la publicación: sin el archivo, la portada espera el catálogo como antes
            print(f"AVISO: no se pudo armar el archivo de portada de {c} ({str(ex)[:160]})")


if __name__ == "__main__":
    main([Path(a) for a in sys.argv[1:]] or None)
