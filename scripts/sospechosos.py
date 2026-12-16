"""Detector de casos raros del catálogo (revisión 16/12/2026). No frena nada: cuenta y muestra ejemplos para revisar.

- posibles duplicados: misma marca y tamaño, nombre casi igual y uno sale mucho más que el otro en todos lados;
- precio raro: el comercio más barato está más de 40% por debajo del siguiente (la web lo avisa en la ficha);
- sin marca: "S/D" u otra marca vacía (la web ya no la muestra).
"""
import re
import statistics as st
import unicodedata

MARCA_NO = {"generico", "sin marca", "s/d", "sd", "varios", "otros", ""}
_SOBRA = re.compile(r"\b(x|de|del|la|el|los|las|con|en|y)\b|\b\d+([.,]\d+)?\s*(g|gr|grs|kg|ml|cc|l|lt|lts)\b")


def _n(s):
    s = unicodedata.normalize("NFD", (s or "").lower())
    return "".join(c for c in s if not unicodedata.combining(c))


def _precio(o):
    v = [o[k] for k in ("p", "po") if isinstance(o.get(k), (int, float)) and o[k] > 0]
    return min(v) if v else None


def _clave(p):
    marca = _n(p.get("brand"))
    t = _SOBRA.sub(" ", _n(p["name"]).replace(marca, " "))
    return (marca, p.get("bq"), p.get("bu"), " ".join(sorted(set(re.findall(r"[a-zñ]{2,}|\d+", t)) - {"fideos"})))


def revisar(productos, max_ej=10):
    grupos, raros, sin_marca = {}, [], []
    for p in productos:
        ps = sorted(x for x in (_precio(o) for o in p.get("offers", [])) if x)
        if not ps:
            continue
        if _n(p.get("brand")).strip() in MARCA_NO:
            sin_marca.append(p["name"])
        if len(ps) > 1 and ps[0] < ps[1] * 0.6:
            raros.append(f"{p['name']}: {ps[0]:.0f} contra {ps[1]:.0f}")
        k = _clave(p)
        if k[0] and k[3]:
            grupos.setdefault(k, []).append((st.median(ps), p["name"]))
    dup = []
    for g in grupos.values():
        if len(g) > 1:
            g.sort()
            if g[-1][0] > g[0][0] * 1.6:
                dup.append(f"{g[0][1]} ({g[0][0]:.0f}) y {g[-1][1]} ({g[-1][0]:.0f})")
    return {"duplicados": dup[:max_ej], "n_duplicados": len(dup), "raros": raros[:max_ej], "n_raros": len(raros),
            "sin_marca": sin_marca[:max_ej], "n_sin_marca": len(sin_marca)}


def resumen(r):
    lineas = [f"Para revisar: {r['n_duplicados']} posibles duplicados, {r['n_raros']} precios raros (más de 40% por debajo del siguiente), "
              f"{r['n_sin_marca']} sin marca."]
    for k, t in (("duplicados", "Duplicado"), ("raros", "Precio raro")):
        lineas += [f"  · {t}: {x}" for x in r[k][:5]]
    return "\n".join(lineas)
