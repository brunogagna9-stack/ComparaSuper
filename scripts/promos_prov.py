"""Arma site/data/p/<x>/promos.json para cada provincia (versión de prueba del mapa por provincias).

Junta tres fuentes:
  - data/promos_pago.json        promos relevadas en AMBA (la mayoría son de bancos y billeteras nacionales);
  - data/promos_regionales.json  promos del interior cargadas a mano;
  - data/promos_modo.json        promos leídas de MODO por modo_fetch.py (se actualizan solas).

Dónde vale cada promo:
  - si trae "provincias", solo ahí;
  - si no, en las provincias donde está alguna de sus cadenas (según los precios de esa provincia).
  Cuenta DNI solo en Buenos Aires y Ciudadanía Porteña solo en CABA.
Si una promo de MODO repite una cargada a mano (misma cadena, mismo día, mismo porcentaje y el mismo banco o
billetera), queda la de MODO, que es la que se actualiza sola. Si la manual vale otros días más, esos días quedan.
(Hasta el 16/12/2026 no se miraba el banco: una de Cuenta DNI en Día se perdía porque MODO tenía otra del 20% en Día.)

Uso: python scripts/promos_prov.py [carpeta_de_datos_de_la_web]   (por defecto site/data)
"""
import json, sys, datetime as dt
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from provincias import PROVS, AMBA, carpeta
from modo_fetch import REGIONALES, norm
import re
import acumulable
import exclusiones

ROOT = Path(__file__).resolve().parent.parent
DATA, SITE = ROOT / "data", ROOT / "site" / "data"
SOLO = {"cuentadni": ["AR-B"], "ciudadania": ["AR-C"]}


def load(p, default=None):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def cadenas_de(code):
    meta = load(SITE / "meta.json") if code in AMBA else load(SITE / "p" / carpeta(code) / "meta.json")
    return {s["id"] for s in (meta or {}).get("stores", [])}


def clave(pr):
    return (tuple(sorted(pr["stores"])), pr["pct"], pr.get("cuotas") or 0)


def mismo_medio(manual, modo):
    """¿La de MODO es del mismo banco o billetera que la manual? (MODO trae los bancos que participan)."""
    return manual["medio"] in ({modo["medio"], "modo"} | set(modo.get("bancos") or []))


def sacar_repetidas(manual, modo_promos):
    """Las manuales que MODO ya trae se descartan; si la manual vale más días, se queda con los que MODO no cubre.
    Solo cuenta la de MODO que sigue vigente hasta que termina la manual (si MODO la trae vencida antes, por ejemplo
    la de Jumbo cargada a mano para enero que MODO todavía trae hasta el 31/12, la manual se queda)."""
    out = []
    for pr in manual:
        cubre = set()
        for m in modo_promos:
            if clave(m) == clave(pr) and mismo_medio(pr, m) and (m.get("hasta") or "9999") >= (pr.get("hasta") or "9999"):
                cubre |= set(m["dias"])
        dias = [d for d in pr["dias"] if d not in cubre]
        if not dias:
            continue
        out.append(pr if len(dias) == len(pr["dias"]) else dict(pr, dias=dias))
    return out


def main(site=None):
    global SITE
    if site:
        SITE = Path(site)
    hoy = dt.date.today().isoformat()
    amba = load(DATA / "promos_pago.json")
    reg = load(DATA / "promos_regionales.json", {"medios": [], "comercios": {}, "promos": []})
    modo = load(DATA / "promos_modo.json", {"promos": []})
    medios = {m["id"]: m for m in amba["medios"] + reg["medios"]}
    comercios = dict(reg.get("comercios") or {})
    for pr in modo["promos"]:   # cadenas regionales: mismo id que las cargadas a mano (si no, salen repetidas)
        c = pr.get("comercio")
        if c and c["id"].startswith("m-") and not re.search(r"supermercados (de|del|adheridos|federal)\b|^supers\b", norm(c["name"])):
            rg = next(((i, nm) for i, nm, rx in REGIONALES if re.search(rx, norm(c["name"]))), None)
            if rg:
                pr["comercio"] = {"id": rg[0], "name": rg[1], **({"lista": c["lista"]} if c.get("lista") else {})}
                pr["stores"] = [rg[0] if s == c["id"] else s for s in pr["stores"]]
    for pr in modo["promos"]:
        if pr.get("comercio"):
            c = pr["comercio"]
            comercios.setdefault(c["id"], {"name": c["name"]})
            if c.get("lista"):
                comercios[c["id"]].setdefault("lista", {}).update(c["lista"])
    manual = []
    for pr in amba["promos"]:
        pr = dict(pr)
        pr.setdefault("provincias", SOLO.get(pr["medio"]))
        manual.append(pr)
    manual += reg["promos"]
    # MODO manda: se descartan las manuales que repite (misma cadena, %, cuotas, banco y día)
    todas = sacar_repetidas(manual, modo["promos"]) + modo["promos"]
    todas = [pr for pr in todas if (pr.get("hasta") or "9999") >= hoy]
    acumulable.aplicar(todas, modo["promos"])      # ¿se acumula con otras promos?
    exclusiones.aplicar(todas, modo["promos"])      # para qué productos no vale
    resumen = []
    # en CABA y GBA, las cadenas que seguimos aunque hoy no tengan precios (ej. Josimar): sus descuentos se muestran igual
    # (antes salían en /descuentos/ y no en la web al elegir CABA o Buenos Aires)
    nuestras = {st["id"]: st["name"] for st in (load(DATA / "stores.json", {}) or {}).get("stores", [])}
    for code, nombre in PROVS:
        hay = cadenas_de(code)
        sin_precios = {sid: nm for sid, nm in nuestras.items() if sid not in hay} if code in AMBA else {}
        out_p, usados_c = [], set()
        for pr in todas:
            provs = pr.get("provincias")
            if provs is not None:
                if code not in provs:
                    continue
            elif not any(s in hay or s in sin_precios for s in pr["stores"]):
                continue
            q = {k: v for k, v in pr.items() if k not in ("provincias", "comercio")}
            q["stores"] = [s for s in pr["stores"] if s in hay or s in comercios or s in sin_precios]
            if not q["stores"]:
                continue
            for s in q["stores"]:
                if s in comercios or s in sin_precios:
                    usados_c.add(s)
            out_p.append(q)
        com = {}
        for cid in usados_c:
            c = comercios.get(cid) or {"name": sin_precios[cid]}
            com[cid] = {"name": c["name"]}
            lista = (c.get("lista") or {}).get(code)
            if lista:
                com[cid]["lista"] = lista
        usados_m = {pr["medio"] for pr in out_p} | {b for pr in out_p for b in pr.get("bancos", [])} | {r for pr in out_p for r in pr.get("requiere", [])}
        doc = {"tipos": amba["tipos"], "formas_pago": amba["formas_pago"], "medios": [m for i, m in medios.items() if i in usados_m],
               "relevado": max(amba.get("relevado", ""), reg.get("relevado", "")), "modo_leido": modo.get("leido"),
               "comercios": com, "promos": out_p}
        d = SITE / "p" / carpeta(code)
        d.mkdir(parents=True, exist_ok=True)
        (d / "promos.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        resumen.append(f"{nombre}: {len(out_p)}")
    print("Promos por provincia: " + ", ".join(resumen))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)
