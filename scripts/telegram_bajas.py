"""Canal de Telegram con las bajas reales del día de SuperBarato.

  python scripts/telegram_bajas.py              vista previa: muestra el mensaje y no manda nada
  python scripts/telegram_bajas.py --enviar     lo manda al canal, SOLO si están las tres cosas:
                                                secreto TELEGRAM_BOT_TOKEN, secreto TELEGRAM_CHAT_ID y variable TELEGRAM_ENVIAR=1

Qué es una «baja real» (el mismo criterio del cartel «¿Es buen momento para comprar?» de la ficha, ver buenPrecio en
site/js/app.js): se toma el precio más barato de cada día entre todos los comercios (sin los mayoristas que venden
por bulto), y se compara el de hoy con la mediana de los últimos 30 días sin contar hoy. Hacen falta 14 días con datos.
Entra al canal solo si:
  - hoy está al menos 5 % por debajo de ese precio habitual, y
  - el precio bajó en los últimos días (no es un producto que siempre estuvo barato), y
  - no es un precio marcado como inusual, ni de Electro y hogar (ahí el súper casi nunca es lo más barato).
Para no repetir: un producto que ya salió en los últimos 7 días solo vuelve si bajó otro 3 % más.
Lo que ya se mandó se guarda en el archivo que se pasa con --estado (en GitHub lo conserva la caché de Actions).
Solo usa la biblioteca estándar de Python.
"""
import argparse
import datetime as dt
import html
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    import electro   # reconoce electrodomésticos por el nombre, aunque los datos del día todavía no estén reclasificados
except ImportError:   # pragma: no cover
    electro = None

ROOT = Path(__file__).resolve().parent.parent
SITE_URL = os.environ.get("SITE_URL", "https://superbarato.com.ar/")
OFERTA_K = ["p", "po", "pon", "pmax", "bulto", "promo", "chg", "anom", "low"]   # igual que scripts/build_data.py
MAX_ITEMS = 8          # productos por mensaje
MIN_BAJO_HABITUAL = 0.05   # al menos 5 % por debajo del precio habitual
MIN_DIAS = 14          # días con datos para poder opinar (igual que la ficha)
VENTANA = 30           # días para el precio habitual (igual que la ficha)
DIAS_BAJA = 3          # la baja tiene que haber pasado en los últimos 3 días
MIN_BAJA = 0.03        # y ser de al menos 3 % respecto de antes
NO_REPETIR = 7         # días sin repetir un producto
REBAJA_EXTRA = 0.03    # salvo que haya bajado otro 3 %


def ars(n):
    return "$" + f"{round(n):,}".replace(",", ".")


def mediana(v):
    s = sorted(v)
    m = len(s) // 2
    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2


def descolumnar(d):
    """products.json viene por columnas (v 2): lo devuelve como lista de productos, igual que build_data.descolumnar."""
    if "products" in d:
        return d["products"]
    P, out = d["P"], []
    for i, pid in enumerate(P["id"]):
        offers = []
        for a in d["O"][i]:
            o = {"s": d["sids"][a[0]]}
            for k, v in zip(OFERTA_K, a[1:]):
                if v is not None:
                    o[k] = v
            offers.append(o)
        out.append({"id": pid, "name": P["name"][i], "cat": d["cats_i"][P["cat"][i]] if P["cat"][i] >= 0 else "", "offers": offers})
    return out


def leer_historial(dirdata):
    """Historial partido en site/data/hist/NN.json (o history.json entero): {dates, series{id: {comercio: [precios]}}}."""
    partes = sorted((dirdata / "hist").glob("*.json"))
    fuentes = [json.loads(p.read_text(encoding="utf-8")) for p in partes] or [json.loads((dirdata / "history.json").read_text(encoding="utf-8"))]
    dates, series, v = [], {}, 2
    for h in fuentes:
        v = h.get("v", 1)
        if len(h["dates"]) > len(dates):
            dates = h["dates"]
        series.update(h["series"])
    return dates, series, v


def expandir(pares_por_comercio, n, v=2):
    """v 2: por comercio, [día, precio, día, precio…] con los días en que cambia → lista con un precio por día."""
    if v != 2:
        return pares_por_comercio
    o = {}
    for sid, pr in pares_por_comercio.items():
        a = [None] * n
        for k in range(0, len(pr), 2):
            fin = pr[k + 2] if k + 2 < len(pr) else n
            for i in range(pr[k], min(fin, n)):
                a[i] = pr[k + 1]
        o[sid] = a
    return o


def candidatos(products, dates, series, nombres, v=2):
    n = len(dates)
    if n < MIN_DIAS + 1:
        return []
    out = []
    for p in products:
        if str(p.get("cat", "")).startswith("e-") or p["id"] not in series or (electro and electro.rubro(p["name"])):
            continue
        bulto = {o["s"] for o in p["offers"] if o.get("bulto")}
        anom = {o["s"] for o in p["offers"] if o.get("anom")}
        ser = expandir(series[p["id"]], n, v)
        validos = {s: l for s, l in ser.items() if s not in bulto and s in nombres}
        diario = []
        for i in range(n):
            vals = [l[i] for l in validos.values() if l[i]]
            diario.append(min(vals) if vals else None)
        hoy, serie = diario[-1], [v for v in diario if v]
        previos = serie[-VENTANA - 1:-1]   # igual que la ficha: los últimos 30 días con datos, sin hoy
        if not hoy or len(previos) < MIN_DIAS:
            continue
        habitual = mediana(previos)
        bajo = (hoy - habitual) / habitual
        antes = [v for v in diario[-DIAS_BAJA - 1:-1] if v]
        if bajo > -MIN_BAJO_HABITUAL or not antes or hoy > max(antes) * (1 - MIN_BAJA):
            continue
        tienda = min((s for s, l in validos.items() if l[-1] == hoy), key=lambda s: nombres[s])
        if tienda in anom:
            continue
        out.append({"id": p["id"], "name": p["name"], "precio": hoy, "antes": max(antes), "habitual": habitual,
                    "bajo": bajo, "dias": len(previos), "tienda": nombres[tienda], "tiendas": len({o["s"] for o in p["offers"]})})
    out.sort(key=lambda r: r["bajo"])
    return out


def filtrar_repetidos(rows, estado, hoy):
    enviados, out = estado.get("enviados", {}), []
    for r in rows:
        e = enviados.get(r["id"])
        if e and (dt.date.fromisoformat(hoy) - dt.date.fromisoformat(e[0])).days < NO_REPETIR and r["precio"] > e[1] * (1 - REBAJA_EXTRA):
            continue
        out.append(r)
    return out


def corto(nombre, n=80):
    nombre = " ".join(str(nombre).split())
    return nombre if len(nombre) <= n else nombre[:n - 1].rsplit(" ", 1)[0] + "…"


def link(pid, comercios=0):
    """Igual que «Compartir» en la ficha: con 6 o más comercios hay página propia con vista previa."""
    q = urllib.parse.quote(str(pid))
    return f"{SITE_URL}p/{q}.html" if comercios >= 6 else f"{SITE_URL}#p-{q}"


def mensaje(rows, hoy):
    d = dt.date.fromisoformat(hoy)
    t = [f"📉 <b>Bajas reales del súper · {d.day}/{d.month}</b>",
         "Productos que hoy están más baratos que lo que costaron el último mes.", ""]
    for k, r in enumerate(rows, 1):
        t += [f"{k}. <b>{html.escape(corto(r['name']))}</b>",
              f"{ars(r['precio'])} en {html.escape(r['tienda'])} (antes {ars(r['antes'])})",
              f"{round(-r['bajo'] * 100)}% menos que su precio habitual de {r['dias']} días · comparado en {r['tiendas']} comercios · <a href=\"{html.escape(link(r['id'], r.get('tiendas', 0)))}\">ver en SuperBarato</a>",
              ""]
    t += ["Precios de lista de cada súper, sin descuentos de banco. Pueden cambiar según la sucursal: confirmalos antes de comprar.",
          f"Todos los precios y descuentos de hoy: {SITE_URL}"]
    return "\n".join(t)


def enviar(texto, token, chat, abrir=urllib.request.urlopen):
    datos = urllib.parse.urlencode({"chat_id": chat, "text": texto, "parse_mode": "HTML", "disable_web_page_preview": "true"}).encode()
    try:
        with abrir(urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=datos), timeout=30) as r:
            res = json.loads(r.read())
    except urllib.error.HTTPError as e:   # p. ej. el bot no es administrador del canal, o el canal está mal escrito
        try:
            motivo = json.loads(e.read()).get("description")
        except Exception:
            motivo = f"error {e.code}"
        raise SystemExit(f"Telegram no aceptó el mensaje: {motivo}. Revisá que el bot sea administrador del canal y el nombre del canal.")
    if not res.get("ok"):
        raise RuntimeError("Telegram no aceptó el mensaje: " + str(res.get("description")))
    return res


def main(argv=None, env=os.environ):
    ap = argparse.ArgumentParser()
    ap.add_argument("--enviar", action="store_true")
    ap.add_argument("--datos", default=str(ROOT / "site" / "data"))
    ap.add_argument("--estado", default=str(ROOT / "telegram_estado.json"))
    a = ap.parse_args(argv)
    dirdata, pe = Path(a.datos), Path(a.estado)
    hoy = dt.datetime.now(ZoneInfo("America/Argentina/Buenos_Aires")).date().isoformat()
    estado = json.loads(pe.read_text(encoding="utf-8")) if pe.exists() else {}
    if estado.get("ultimo") == hoy and a.enviar:
        print("Hoy ya salió el mensaje del día: no se manda otro.")
        return 0
    d = json.loads((dirdata / "products.json").read_text(encoding="utf-8"))
    # auditoría 18/12 · S1: la misma regla que la web en CABA (scripts/regla_precio.py): sin cadenas que en CABA no se
    # ven ni cadenas que no actualizan sus precios hace más de 3 días (Unicoop repetía los mismos precios desde el 11/11)
    import regla_precio as RP
    viejas, _, fuera = RP.contexto_caba(d, dirdata)
    nombres = {s["id"]: s["name"] for s in d.get("stores", []) if s["id"] not in viejas | fuera}
    dates, series, v = leer_historial(dirdata)
    if not dates or (dt.date.fromisoformat(hoy) - dt.date.fromisoformat(dates[-1])).days > 1:
        print("Los precios no son de hoy ni de ayer (¿falló la actualización?): no se manda nada.")
        return 0
    rows = filtrar_repetidos(candidatos(descolumnar(d), dates, series, nombres, v), estado, hoy)[:MAX_ITEMS]
    resumen = env.get("GITHUB_STEP_SUMMARY")
    if not rows:
        print("Hoy no hay bajas reales para contar: no se manda nada.")
        if resumen:
            Path(resumen).write_text("Hoy no hay bajas reales para el canal de Telegram.\n", encoding="utf-8")
        return 0
    while len(rows) > 1 and len(mensaje(rows, dates[-1])) > 4000:   # Telegram acepta hasta 4096 caracteres
        rows = rows[:-1]
    texto = mensaje(rows, dates[-1])
    print(texto)
    if resumen:
        Path(resumen).write_text("### Mensaje del canal de Telegram\n\n```\n" + texto + "\n```\n", encoding="utf-8")
    token, chat = env.get("TELEGRAM_BOT_TOKEN"), env.get("TELEGRAM_CHAT_ID")
    if not a.enviar:
        print("\n(Vista previa: no se mandó nada.)")
        return 0
    if not (token and chat and env.get("TELEGRAM_ENVIAR") == "1"):
        print("\n(No se mandó: falta el bot, el canal o la variable TELEGRAM_ENVIAR=1.)")
        return 0
    enviar(texto, token, chat)
    env_ = estado.setdefault("enviados", {})
    for r in rows:
        env_[r["id"]] = [hoy, r["precio"]]
    limite = (dt.date.fromisoformat(hoy) - dt.timedelta(days=30)).isoformat()
    estado["enviados"] = {k: v for k, v in env_.items() if v[0] >= limite}
    estado["ultimo"] = hoy
    pe.write_text(json.dumps(estado, ensure_ascii=False), encoding="utf-8")
    print("\nMandado al canal.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
