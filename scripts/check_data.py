"""Control antes de publicar: si algo está mal, el proceso se corta y la web sigue con los datos anteriores.

Uso: python scripts/check_data.py [--anterior CARPETA]
  --anterior: carpeta con los datos de ayer (la rama "datos": site/data/products.json y site/data/meta.json).
  Auditoría 18/12 · S12: antes solo frenaba con menos de 20 productos; una caída de 29.810 a 3.000 se publicaba.
  Ahora, comparando con ayer, frena si:
    - el total de productos baja más de 30 %;
    - un comercio con 200 ofertas o más pierde más de la mitad (los que se sacaron de data/stores.json no cuentan);
    - la fecha de los precios de sucursal va para atrás.
  Medido con los datos reales (data/history.json de la rama datos, del 03/12 al 17/12): la mayor caída del total de un
  día a otro fue 5,5 % (13/12) y la mayor de un comercio, 24 % (Jumbo, 04/12). Makro no informa los fines de semana,
  pero sepa_fetch.py lo completa con el archivo anterior (con su fecha), así que no baja en products.json. Y la
  actualización real del 16/12 al 17/12 pasa este control (29.816 → 29.810 productos).
  Si el cambio es a propósito, correr "Actualizar precios" a mano marcando "aceptar un cambio grande"
  (variable CONTROL_ACEPTAR_CAMBIO=1): la comparación queda como aviso.
Deja el resultado en data/estado_control.json (lo lee scripts/monitor.py para que el correo diga qué se frenó).
"""
import json, os, sys, datetime as dt
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CAIDA_TOTAL, CAIDA_COMERCIO, MIN_OFERTAS_COMERCIO = 0.30, 0.50, 200
errors, avisos = [], []
try:
    d = json.loads((ROOT / "site/data/products.json").read_text(encoding="utf-8"))
except Exception as e:
    sys.exit(f"products.json no se puede leer: {e}")
ids = {s["id"] for s in d["stores"]}
all_ids = {s["id"] for s in json.loads((ROOT / "data/stores.json").read_text(encoding="utf-8"))["stores"]}
sys.path.insert(0, str(ROOT / "scripts"))
from build_data import descolumnar   # products.json puede venir "por columnas"
d["products"] = descolumnar(d)
if len(d["products"]) < 20:
    errors.append(f"muy pocos productos ({len(d['products'])})")
for p in d["products"]:
    for o in p["offers"]:
        if o["s"] not in ids:
            errors.append(f"{p['name']}: tienda desconocida {o['s']}")
        if not any(isinstance(o.get(k), (int, float)) and o[k] > 0 for k in ("p", "po")):
            errors.append(f"{p['name']}: sin precio válido en {o['s']}")
        if o.get("promo") and o.get("p") and o["promo"]["pu"] >= o["p"]:
            errors.append(f"{p['name']} ({o['s']}): la promo no es más barata que el precio")
promos = json.loads((ROOT / "data/promos_pago.json").read_text(encoding="utf-8"))
medios = {m["id"] for m in promos["medios"]}
for pr in promos["promos"]:
    if pr["medio"] not in medios: errors.append(f"promo {pr['id']}: medio desconocido")
    if not set(pr["stores"]) <= all_ids: errors.append(f"promo {pr['id']}: tienda desconocida")
    if not (0 <= pr["pct"] <= 100): errors.append(f"promo {pr['id']}: porcentaje inválido")
    if not pr.get("ejemplo") and not (pr.get("fuente") and pr.get("verificado")):
        errors.append(f"promo {pr['id']}: falta la fuente oficial o la fecha de verificación")
    if not all(0 <= x <= 6 for x in pr["dias"]): errors.append(f"promo {pr['id']}: día inválido")
    if not pr.get("pago") or not set(pr["pago"]) <= set(promos["formas_pago"]):
        errors.append(f"promo {pr['id']}: falta aclarar cómo se paga (o la forma de pago no existe)")
    if not set(pr.get("bancos") or []) <= medios: errors.append(f"promo {pr['id']}: 'bancos' con un medio desconocido")
    if not set(pr.get("requiere") or []) <= medios: errors.append(f"promo {pr['id']}: 'requiere' con un medio desconocido")
    if not pr.get("ejemplo") and pr.get("fuente_tipo") not in ("oficial", "relevamiento", "prensa"):
        errors.append(f"promo {pr['id']}: fuente_tipo debe ser oficial, relevamiento o prensa")
    if pr["canal"] not in ("tienda", "online", "ambos"): errors.append(f"promo {pr['id']}: canal inválido")
_ap = ROOT / "data/promos_acumulable.json"          # a cuáles descuentos se les aclaró si se acumulan
if _ap.exists():
    _ids = {p["id"] for p in promos["promos"]}
    _rp = ROOT / "data/promos_regionales.json"
    if _rp.exists():
        _ids |= {p["id"] for p in json.loads(_rp.read_text(encoding="utf-8")).get("promos", [])}
    for _i, _x in json.loads(_ap.read_text(encoding="utf-8")).get("promos", {}).items():
        _a = _x.get("acumulable")
        if _i not in _ids: errors.append(f"acumulable: el descuento {_i} no existe")
        if not (isinstance(_a, bool) or _a == "banco" or (isinstance(_a, dict) and all(isinstance(v, bool) for v in _a.values()))):
            errors.append(f"acumulable {_i}: valor inválido")
        if not (_x.get("texto") and str(_x.get("fuente", "")).startswith("http")): errors.append(f"acumulable {_i}: falta la frase de las bases o su dirección")
# GitHub rechaza archivos de más de 100 MB: si alguno se acerca, se frena acá y la web sigue con los datos de ayer
for _f in list((ROOT / "site" / "data").rglob("*.json")) + list((ROOT / "data").glob("*.json")):
    if _f.stat().st_size > 80 * 1024 * 1024:
        errors.append(f"{_f.relative_to(ROOT)} pesa {_f.stat().st_size / 1048576:.0f} MB (el límite de GitHub es 100 MB)")
# cadenas que sepa_fetch.py sacó porque sus últimos precios tienen más de 10 días (dejaron de informar a SEPA)
# (solo si ese estado es de la lectura que se está publicando: un estado viejo no disculpa nada)
try:
    _es = json.loads((ROOT / "data/estado_sepa.json").read_text(encoding="utf-8"))
    _f_es = str(((_es.get("etapas") or {}).get("importacion") or {}).get("fecha") or "")
    SIN_INFORMAR = (_es.get("sin_informar") or {}) if _f_es and _f_es == str(d.get("updated") or "") else {}
except (OSError, ValueError, AttributeError):
    SIN_INFORMAR = {}
# comparación con los datos de ayer (auditoría 18/12 · S12)
def _comparar(ant_dir):
    try:
        ad = json.loads((ant_dir / "site/data/products.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        print(f"(sin datos de ayer en {ant_dir} para comparar)"); return []
    am = ad if "updated" in ad else {}
    try:
        am = json.loads((ant_dir / "site/data/meta.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    a_prods = descolumnar(ad)
    probs = []
    n_hoy, n_ayer = len(d["products"]), len(a_prods)
    if n_ayer and n_hoy < n_ayer * (1 - CAIDA_TOTAL):
        probs.append(f"el catálogo bajó de {n_ayer} a {n_hoy} productos (más de {CAIDA_TOTAL:.0%} en un día)")
    from collections import Counter
    hoy = Counter(o["s"] for p in d["products"] for o in p["offers"])
    ayer = Counter(o["s"] for p in a_prods for o in p["offers"])
    for st, n in sorted(ayer.items()):
        if st in all_ids and n >= MIN_OFERTAS_COMERCIO and hoy.get(st, 0) < n * (1 - CAIDA_COMERCIO):
            if st in SIN_INFORMAR:   # dejó de informar a SEPA hace más de 10 días: sale a propósito (scripts/sepa_fetch.py)
                avisos.append(f"{st}: pasó de {n} a {hoy.get(st, 0)} ofertas porque no informa a SEPA desde el "
                              f"{SIN_INFORMAR[st]} (más de 10 días); vuelve sola cuando SEPA la traiga")
                continue
            probs.append(f"{st}: pasó de {n} a {hoy.get(st, 0)} ofertas (perdió más de la mitad en un día)")
    f_hoy, f_ayer = str(d.get("updated") or ""), str(am.get("updated") or "")
    if f_hoy and f_ayer and f_hoy < f_ayer:
        probs.append(f"la fecha de los precios de sucursal va para atrás: ayer {f_ayer}, hoy {f_hoy}")
    print(f"Comparación con ayer ({f_ayer or '?'}): {n_ayer} → {n_hoy} productos; "
          + ", ".join(f"{k} {ayer[k]}→{hoy.get(k, 0)}" for k in sorted(ayer)))
    return probs


if "--anterior" in sys.argv:
    _p = _comparar(Path(sys.argv[sys.argv.index("--anterior") + 1]))
    if _p and os.environ.get("CONTROL_ACEPTAR_CAMBIO") == "1":
        avisos += [x + " (aceptado a mano)" for x in _p]
    else:
        errors += _p
_h = ROOT / "site" / "data" / "history.json"
if _h.exists() and json.loads(_h.read_text(encoding="utf-8")).get("v") != 2:
    errors.append("site/data/history.json no está en el formato compacto (v: 2)")
try:   # casos raros del catálogo: no frenan la publicación, se cuentan para revisarlos (revisión 16/12/2026)
    from sospechosos import revisar, resumen
    print(resumen(revisar(d["products"])))
except Exception as _e:
    print(f"(no se pudo revisar el catálogo: {_e})")
for _a in avisos:
    print("AVISO:", _a)
try:   # para el correo del monitoreo (scripts/monitor.py): qué frenó el control
    (ROOT / "data" / "estado_control.json").write_text(json.dumps(
        {"ok": not errors, "errores": errors[:20], "avisos": avisos[:20], "productos": len(d["products"]), "fecha": d.get("updated")},
        ensure_ascii=False, indent=1), encoding="utf-8")
except OSError:
    pass
if errors:
    print("ERRORES:\n- " + "\n- ".join(errors[:50])); sys.exit(1)
ej = sum(1 for p in promos["promos"] if p.get("ejemplo"))
print(f"OK: {len(d['products'])} productos; {len(promos['promos'])} promos de pago" + (f" ({ej} de EJEMPLO)" if ej else ""))
