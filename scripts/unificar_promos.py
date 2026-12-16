"""Un solo juego de descuentos para la web y las páginas /descuentos/ (revisión del 16/12/2026).

Antes había dos listas distintas para CABA y GBA:
  - site/data/promos.json (la arma build_data.py, solo con las promos cargadas a mano), que usaban las páginas
    /descuentos/ y la web cuando la persona no había elegido provincia;
  - site/data/p/c/promos.json y p/b/promos.json (las arma promos_prov.py, con las de MODO que se actualizan solas),
    que usaba la web al elegir CABA o Buenos Aires.
Por eso el mismo miércoles la portada decía 15, «Descuentos por día» 19 y /descuentos/ 12, y Banco Comafi aparecía
en un lado y faltaba en el otro.

Este paso, que corre al publicar después de sumar los datos de cada provincia:
  1. Une los descuentos repetidos de cada archivo (el mismo descuento cargado desde dos fuentes, o por MODO y por el
     banco), con la misma regla que las páginas /descuentos/ (make_descuentos.juntar_repetidos).
  2. Rearma site/data/promos.json como la suma de CABA y Buenos Aires. Las que valen en una sola de las dos llevan
     "provincias" (["AR-C"] o ["AR-B"]) para que la página lo diga.
Si no están los datos de las provincias, solo une los repetidos de site/data/promos.json.

Uso: python scripts/unificar_promos.py [carpeta_de_datos]   (por defecto site/data)
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_descuentos import juntar_repetidos  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


def leer(p):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def escribir(p, doc):
    p.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def sin_repetidos(doc):
    """Une los repetidos sin perder los que no tienen porcentaje ni cuotas (juntar_repetidos los deja igual)."""
    antes = len(doc.get("promos") or [])
    doc["promos"] = juntar_repetidos(list(doc.get("promos") or []))
    return antes - len(doc["promos"])


def sumar_amba(c, b):
    """CABA + Buenos Aires en una sola lista. Una promo que está en las dos se suma con las cadenas de ambas."""
    por_id, orden = {}, []
    for code, doc in (("AR-C", c), ("AR-B", b)):
        for pr in doc.get("promos") or []:
            if pr["id"] not in por_id:
                q = dict(pr)
                q["_en"] = [code]
                por_id[pr["id"]] = q
                orden.append(pr["id"])
            else:
                q = por_id[pr["id"]]
                q["_en"].append(code)
                q["stores"] = q["stores"] + [s for s in pr.get("stores") or [] if s not in q["stores"]]
    promos = []
    for i in orden:
        q = por_id.pop(i)
        en = q.pop("_en")
        if len(en) == 1:
            q["provincias"] = en
        promos.append(q)
    medios = {m["id"]: m for m in (c.get("medios") or []) + (b.get("medios") or [])}
    comercios = dict(c.get("comercios") or {})
    for k, v in (b.get("comercios") or {}).items():
        comercios.setdefault(k, v)
    doc = {"tipos": b.get("tipos") or c.get("tipos"), "formas_pago": b.get("formas_pago") or c.get("formas_pago"),
           "medios": list(medios.values()), "relevado": max(c.get("relevado") or "", b.get("relevado") or ""),
           "promos": promos}
    if b.get("modo_leido") or c.get("modo_leido"):
        doc["modo_leido"] = b.get("modo_leido") or c.get("modo_leido")
    if comercios:
        doc["comercios"] = comercios
    return doc


def main(data=None):
    data = Path(data) if data else ROOT / "site" / "data"
    resumen = []
    pdir = data / "p"
    if pdir.is_dir():
        for f in sorted(pdir.glob("*/promos.json")):
            doc = leer(f)
            n = sin_repetidos(doc)
            escribir(f, doc)
            if n:
                resumen.append(f"{f.parent.name}: {n} repetidas")
    c, b = leer(pdir / "c" / "promos.json"), leer(pdir / "b" / "promos.json")
    if c and b:
        amba = sumar_amba(c, b)
        sin_repetidos(amba)
        escribir(data / "promos.json", amba)
        resumen.append(f"CABA y GBA: {len(amba['promos'])} descuentos (los mismos que usa la web al elegir provincia)")
    elif (data / "promos.json").exists():
        doc = leer(data / "promos.json")
        n = sin_repetidos(doc)
        escribir(data / "promos.json", doc)
        resumen.append(f"Sin datos de provincias: se usa site/data/promos.json ({n} repetidas unidas)")
    print("Descuentos unificados. " + "; ".join(resumen))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)
