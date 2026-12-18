"""Manda un correo a contacto@superbarato.com.ar cuando falla un proceso automático (precios, publicación, correos…).
Lo usan los workflows de GitHub (solo si algo falló) y scripts/monitor.py. Usa la clave de Brevo (secreto BREVO_API_KEY).
Uso: python3 scripts/alerta.py "<nombre del proceso>" "<enlace a la ejecución>" [archivo con el detalle]
       [--asunto "asunto claro"] [--texto "qué pasó / qué hace la web / si hay que hacer algo"]
Sin BREVO_API_KEY (pruebas) o con MONITOR_SIN_CORREO=1 no manda nada: muestra el correo en pantalla.
Auditoría 18/12 · S7: el asunto genérico "Falló: …" se confundía con las alertas de la fuente; los workflows ahora
pasan --asunto y --texto con lo que pasó de verdad (p. ej. "Tu cambio no pasó las pruebas").
"""
import html as H
import json
import os
import sys
import urllib.request

DESTINO = "contacto@superbarato.com.ar"


def enviar(asunto, html, etiqueta="alerta"):
    """Devuelve True si Brevo aceptó el correo."""
    clave = os.environ.get("BREVO_API_KEY")
    if not clave or os.environ.get("MONITOR_SIN_CORREO"):
        print(f"[correo NO enviado: modo prueba o sin BREVO_API_KEY]\nAsunto: {asunto}\n{html}")
        return False
    cuerpo = {"sender": {"name": "SuperBarato (avisos)", "email": "novedades@superbarato.com.ar"},
              "to": [{"email": DESTINO}], "subject": asunto, "htmlContent": html, "tags": [etiqueta]}
    req = urllib.request.Request("https://api.brevo.com/v3/smtp/email", data=json.dumps(cuerpo).encode(), method="POST",
                                 headers={"api-key": clave, "Content-Type": "application/json", "Accept": "application/json"})
    try:
        urllib.request.urlopen(req, timeout=30).read()
        print(f"Aviso enviado a {DESTINO}: {asunto}")
        return True
    except Exception as e:
        print("No se pudo mandar el aviso:", e)
        return False


def armar(argv):
    """(asunto, html) del aviso genérico. Separado de enviar() para poder probarlo sin mandar nada."""
    opts, pos, i = {}, [], 0
    while i < len(argv):
        if argv[i] in ("--asunto", "--texto") and i + 1 < len(argv):
            opts[argv[i][2:]] = argv[i + 1]; i += 2
        else:
            pos.append(argv[i]); i += 1
    proceso = pos[0] if pos else "un proceso"
    enlace = pos[1] if len(pos) > 1 and pos[1] else "https://github.com/brunogagna9-stack/ComparaSuper/actions"
    detalle = ""
    if len(pos) > 2 and os.path.exists(pos[2]):
        detalle = "<pre style='white-space:pre-wrap;font-size:13px'>" + H.escape(open(pos[2], encoding="utf-8").read()[:6000]) + "</pre>"
    texto = ("".join(f"<p>{H.escape(x)}</p>" for x in opts["texto"].split("\n") if x.strip()) if opts.get("texto")
             else f"<p>Falló <b>{H.escape(proceso)}</b> en SuperBarato.</p>")
    asunto = opts.get("asunto") or f"⚠️ Falló: {proceso}"
    return asunto, f"""<p>Hola Bruno:</p>{texto}{detalle}
<p>Mirá el detalle acá: <a href="{enlace}">{enlace}</a></p>
<p style="color:#4b5a53;font-size:12px">Aviso automático de SuperBarato.</p>"""


if __name__ == "__main__":
    enviar(*armar(sys.argv[1:]))
