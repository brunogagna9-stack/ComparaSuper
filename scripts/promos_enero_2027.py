"""Carga en data/promos_pago.json los descuentos REALES de enero 2027 (CABA y GBA).

Relevados el 30/12/2026. A esa fecha casi ningún banco ni súper había publicado su grilla de enero:
solo se cargaron las promos cuya fuente oficial dice expresamente que siguen en enero de 2027.
Las de MODO que trae el proceso automático (data/promos_modo.json) se suman solas al armar la web.
Para completar el mes: agregar acá las que se publiquen y volver a correrlo.

Uso: python scripts/promos_enero_2027.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

F = {  # fuentes: (url, tipo, fecha en que se verificó)
    "modo_coto": ("https://www.modo.com.ar/promos/coto-noviembre26", "oficial", "2026-12-30"),
    "modo_jumbo": ("https://modo.com.ar/promos/jumbo-noviembre26", "oficial", "2026-12-30"),
    "supervielle": ("https://www.supervielle.com.ar/personas/beneficios", "oficial", "2026-12-30"),
    "columbia_dia": ("https://secure.bancocolumbia.com.ar/web/Dia-Dia-Online-App-Dia--10391.note.aspx", "oficial", "2026-12-30"),
}

# Bancos que participan de las promos de MODO en supermercados (Los Andes, 09/11/2026, lista de la promo de Coto; Makro publica una lista igual).
# Pagando con la tarjeta de cualquiera de estos bancos cargada en MODO (o en la app del banco con MODO) aplica el descuento.
MODO_BANCOS = ["bna", "santander", "bbva", "galicia", "credicoop", "supervielle", "comafi", "icbc", "macro", "ciudad", "hipotecario", "columbia"]

MEDIOS = [
    ("bna", "Banco Nación", "banco"), ("ciudad", "Banco Ciudad", "banco"), ("columbia", "Banco Columbia", "banco"),
    ("comafi", "Banco Comafi", "banco"), ("credicoop", "Credicoop", "banco"), ("hipotecario", "Banco Hipotecario", "banco"),
    ("icbc", "ICBC", "banco"), ("patagonia", "Banco Patagonia", "banco"), ("supervielle", "Supervielle", "banco"),
    ("galicia", "Galicia", "banco"), ("bbva", "BBVA", "banco"), ("santander", "Santander", "banco"),
    ("provincia", "Banco Provincia", "banco"), ("macro", "Banco Macro", "banco"),
    ("cencopay", "CencoPay", "billetera"), ("cuentacarrefour", "Carrefour Banco (cuenta digital)", "billetera"),
    ("cuentadni", "Cuenta DNI", "billetera"), ("mp", "Mercado Pago", "billetera"), ("modo", "MODO", "billetera"),
    ("naranjax", "Naranja X", "billetera"), ("personalpay", "Personal Pay", "billetera"),
    ("naranja", "Tarjeta Naranja (Plan Z)", "tarjeta"), ("tcarrefour", "Tarjeta Carrefour (crédito)", "tarjeta"),
    ("tci", "Tarjeta Coto TCI", "tarjeta"), ("credito", "Cualquier tarjeta de crédito", "tarjeta"),
    ("ciudadania", "Ciudadanía Porteña", "programa"), ("clublanacion", "Club La Nación", "programa"),
    ("comunidadcoto", "Comunidad Coto", "programa"), ("jubilados", "Jubilados y pensionados (ANSES)", "programa"),
    ("masclub", "MasClub (ChangoMás)", "programa"), ("micarrefour", "Mi Carrefour", "programa"),
    ("todos", "Cualquier medio de pago", "general"),
]

PAGO = {
    "credito_fisica": {"t": "Tarjeta de crédito física", "d": "Pasando el plástico por el posnet de la caja. Si pagás con QR o con el celular, NO aplica.", "i": "💳"},
    "debito_fisica": {"t": "Tarjeta de débito física", "d": "Pasando la tarjeta de débito por el posnet. Con crédito o con QR no aplica.", "i": "💳"},
    "qr_modo": {"t": "QR con MODO", "d": "Con la tarjeta del banco cargada en MODO (o en la app del banco con MODO), escaneando el QR de la caja. Con el plástico NO aplica.", "i": "📱"},
    "qr_billetera": {"t": "QR de la billetera, con dinero en cuenta", "d": "Abrís la app de la billetera, escaneás el QR de la caja y pagás con la plata que tenés en la cuenta.", "i": "📱"},
    "qr_billetera_tarjeta": {"t": "QR de la billetera, con tarjeta", "d": "Escaneando el QR con la app de la billetera, pero eligiendo pagar con una tarjeta cargada en ella.", "i": "📱"},
    "nfc": {"t": "Celular contactless (NFC)", "d": "Acercando el celular al posnet, sin escanear nada. Necesitás la tarjeta cargada en la app y el NFC activado (en general, solo Android).", "i": "📶"},
    "cuenta_digital": {"t": "Con la cuenta digital del banco", "d": "Pagando con el saldo o la tarjeta de la cuenta digital del banco de la cadena.", "i": "🏦"},
    "online_tarjeta": {"t": "Compra online con tarjeta", "d": "Comprando en la página o app del súper y pagando ahí con la tarjeta.", "i": "🛒"},
    "online_billetera": {"t": "Compra online con la billetera", "d": "Comprando en la página o app del súper y eligiendo la billetera como medio de pago.", "i": "🛒"},
    "presentar": {"t": "Identificándote como socio o beneficiario", "d": "Mostrás la tarjeta, la app o el DNI en la caja (u online, el cupón del club) y pagás con cualquier medio.", "i": "🪪"},
    "ver_condiciones": {"t": "Medio de pago a confirmar", "d": "La fuente no aclara si es con tarjeta física, QR o celular: revisá las condiciones antes de pagar.", "i": "❔"},
}
TIPOS = {"banco": "Bancos", "billetera": "Billeteras virtuales", "tarjeta": "Tarjetas", "programa": "Clubes y beneficios", "general": "Para todos"}

CR, DB, MO, QR, QRT, NFC, CD, OT, OB, PR, VC = ("credito_fisica", "debito_fisica", "qr_modo", "qr_billetera", "qr_billetera_tarjeta",
                                               "nfc", "cuenta_digital", "online_tarjeta", "online_billetera", "presentar", "ver_condiciones")
LUN, MAR, MIE, JUE, VIE, SAB, DOM = 1, 2, 3, 4, 5, 6, 0
TODOS = [0, 1, 2, 3, 4, 5, 6]
P = []


def add(medio, stores, dias, pct, fuente, *, tope=None, per=None, minimo=0, canal="tienda", pago=(VC,), reintegro=None,
        nota=None, cuotas=None, requiere=(), desde="2027-01-01", hasta="2027-01-31", bancos=None):
    url, tipo, fecha = F[fuente]
    if bancos is None:   # promos de MODO: valen con las tarjetas de los bancos adheridos; Cuenta DNI es la billetera de Banco Provincia
        bancos = MODO_BANCOS if medio == "modo" else ["provincia"] if medio == "cuentadni" else []
    P.append({"id": f"e{len(P) + 1:03d}", "medio": medio, "stores": list(stores), "dias": list(dias), "pct": pct, "tope": tope,
              "periodo_tope": per, "minimo": minimo, "canal": canal, "pago": list(pago), "reintegro": reintegro, "nota": nota,
              "cuotas": cuotas, "requiere": list(requiere), "desde": desde, "hasta": hasta,
              "fuente": url, "fuente_tipo": tipo, "verificado": fecha, "ejemplo": False, "bancos": list(bancos)})


# Solo promos cuya fuente dice expresamente que valen en enero 2027.

# ---------- Coto ----------
add("modo", ["coto"], [MAR], 25, "modo_coto", pago=(MO,), reintegro="reintegro",
    nota="Sin tope, solo en sucursales pagando con el QR de MODO o de la app del banco (no NFC, no online, no American Express). Excluye productos con otras promociones, carnes, pollo y otros productos. Vigente hasta el 28/02/2027.")

# ---------- Jumbo, Disco, ChangoMás y Vea ----------
add("modo", ["jumbo"], [MAR, JUE], 20, "modo_jumbo", tope=25000, per="mes", minimo=100000, canal="ambos", pago=(MO,), reintegro="reintegro",
    nota="El tope es por banco. Con el QR de MODO o de la app del banco. Supervielle también la publica hasta el 31/01/2027.")
add("supervielle", ["disco"], [MAR], 20, "supervielle", tope=25000, per="compra", pago=(DB,), reintegro="reintegro", requiere=("jubilados",),
    nota="Exclusivo para jubilados clientes de Supervielle, con tarjeta de débito.")
add("supervielle", ["changomas", "disco", "jumbo", "vea"], TODOS, 0, "supervielle", pago=(CR,), cuotas=3,
    nota="3 cuotas sin interés con tarjeta de crédito Supervielle.")

# ---------- Día ----------
add("columbia", ["dia"], [LUN, VIE], 20, "columbia_dia", tope=10000, per="compra", canal="ambos", pago=(CR, OT), reintegro="reintegro",
    nota="Con tarjeta de crédito Visa o Mastercard de Banco Columbia, en 1 pago. No se acumula con otros descuentos. Online: el pago tiene que ser lunes o viernes. Vigente hasta el 31/03/2027.")


HOY = "2026-12-30"


def main():
    p = ROOT / "data" / "promos_pago.json"
    old = json.loads(p.read_text(encoding="utf-8"))
    acum = json.loads((ROOT / "data" / "promos_acumulable.json").read_text(encoding="utf-8"))
    refs = set(acum.get("promos", {}))
    # Se conservan las de diciembre tal como estaban (vencen solas el 31/12; la de jubilados del Nación dice hasta el 31/01/2027)
    # y las viejas que referencia data/promos_acumulable.json. Se vuelve a correr sin duplicar las de enero.
    P[:0] = [pr for pr in old["promos"] if not pr["id"].startswith("e") and (pr["hasta"] >= HOY or pr["id"] in refs)]
    used = {pr["medio"] for pr in P} | {r for pr in P for r in pr["requiere"]} | {b for pr in P for b in pr["bancos"]}
    out = {"_comentario": old["_comentario"], "relevado": HOY, "tipos": TIPOS, "formas_pago": PAGO,
           "medios": [{"id": i, "name": n, "tipo": t} for i, n, t in MEDIOS if i in used], "promos": P}
    p.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"OK: {len(P)} promos ({sum(pr['id'].startswith('e') for pr in P)} de enero), {len(out['medios'])} medios de pago")


if __name__ == "__main__":
    main()
