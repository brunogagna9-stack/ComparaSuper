"""Escenarios del monitoreo de precios (scripts/monitor.py y la consulta de scripts/sepa_fetch.py).
No manda correos: evaluar() es una función pura y la consulta se prueba contra un servidor local.
Uso: python tests/test_monitor.py   (también lo corre tests/run_tests.py)
"""
import datetime as dt
import http.server
import json
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import monitor as M  # noqa: E402
import sepa_fetch as S  # noqa: E402

UTC = dt.timezone.utc


def T(s):  # hora UTC
    return dt.datetime.fromisoformat(s).replace(tzinfo=UTC)


def sepa_ok(publicado="2026-11-22T16:18:44", fecha="2026-11-22", precios=40000):
    return {"resultado": "ok", "inicio": "2026-11-22T22:20:00+00:00", "fin": "2026-11-22T22:30:00+00:00", "etapas": {
        "consulta": {"ok": True, "archivos": 7, "publicado": publicado}, "descarga": {"ok": True},
        "procesamiento": {"ok": True, "precios": precios, "productos": 9000, "cadenas": ["coto", "dia"]},
        "importacion": {"ok": True, "fecha": fecha, "precios": precios}}}


def sepa_err(tipo="bloqueado", http=403, detalle="HTTP 403 Forbidden (firewall BunkerWeb del portal)"):
    return {"resultado": "error_consulta", "fin": "2026-11-22T22:20:35+00:00",
            "etapas": {"consulta": {"ok": False, "tipo": tipo, "http": http, "detalle": detalle, "intentos": 2}}}


def corrida(sepa, base="2026-11-22", proceso="precios", **pasos):
    return {"proceso": proceso, "sepa": sepa, "pasos": pasos or {"online": "success", "armar": "success", "guardar": "success"},
            "fecha_base": base, "enlace": "https://github.com/x/actions/runs/1"}


def asuntos(correos):
    return " | ".join(c["asunto"] for c in correos)


# 1. SEPA disponible y actualizado, todo se guarda: ningún correo (prueba principal de aceptación)
def test_1_todo_bien_sin_correo():
    est, correos, reg = M.evaluar({}, corrida(sepa_ok()), T("2026-11-22T22:31:00"))
    assert correos == [], asuntos(correos)
    for c in ("FUENTE_DISPONIBLE", "FUENTE_ACTUALIZADA", "CONSULTA_EXITOSA", "PROCESAMIENTO_EXITOSO", "IMPORTACION_EXITOSA", "BASE_ACTUALIZADA"):
        assert c in reg["estados"], (c, reg["estados"])
    assert not est["incidentes"]


# 2. SEPA disponible, pero sin registros nuevos (mismo archivo que ayer): no es una caída
def test_2_sin_datos_nuevos():
    est, _, _ = M.evaluar({}, corrida(sepa_ok()), T("2026-11-22T22:31:00"))
    est, correos, reg = M.evaluar(est, corrida(sepa_ok()), T("2026-11-23T01:00:00"))   # segunda corrida, mismo archivo
    assert "SIN_DATOS_NUEVOS" in reg["estados"] and correos == []
    # si la fuente deja de publicar varios días, se avisa como "SEPA no publicó", nunca como caída
    est, correos, _ = M.evaluar(est, corrida(sepa_ok(publicado="2026-11-18T16:00:00", fecha="2026-11-18"), base="2026-11-18"), T("2026-11-23T22:00:00"))
    est, correos, _ = M.evaluar(est, corrida(sepa_ok(publicado="2026-11-18T16:00:00", fecha="2026-11-18"), base="2026-11-18"), T("2026-11-24T22:00:00"))
    assert len(correos) == 1 and "no publicó" in correos[0]["asunto"] and "caíd" not in correos[0]["asunto"].lower(), asuntos(correos)


# 3. SEPA disponible, pero falla el procesamiento: correo inmediato que culpa al procesamiento, no a SEPA
def test_3_falla_procesamiento():
    s = sepa_ok(); s["etapas"]["procesamiento"] = {"ok": False, "detalle": "KeyError: 'precio_lista'"}; del s["etapas"]["importacion"]
    _, correos, reg = M.evaluar({}, corrida(s), T("2026-11-22T22:31:00"))
    assert len(correos) == 1 and "procesamiento" in correos[0]["asunto"] and "Crítico" in correos[0]["asunto"], asuntos(correos)
    assert "disponible y actualizada" in correos[0]["html"] and "precio_lista" in correos[0]["html"]
    assert "ERROR_DE_PROCESAMIENTO" in reg["estados"] and "FUENTE_DISPONIBLE" in reg["estados"]


# 4. SEPA devuelve un error temporal: se registra, NO se avisa; al día siguiente anda y se descarta
def test_4_error_temporal():
    est, correos, reg = M.evaluar({}, corrida(sepa_err("error_servidor", 503, "HTTP 503")), T("2026-11-22T22:31:00"))
    assert correos == [] and any("descartada" in n for n in reg["notas"])
    est, correos, reg = M.evaluar(est, corrida(sepa_ok(publicado="2026-11-23T16:00:00", fecha="2026-11-23"), base="2026-11-23"), T("2026-11-23T22:31:00"))
    assert correos == [] and not est["incidentes"] and any("se resolvió solo" in n for n in reg["notas"])


# 5. La consulta funciona, pero falla el guardado (Firebase/rama de datos/armado): culpa a SuperBarato
def test_5_falla_guardado():
    _, correos, reg = M.evaluar({}, corrida(sepa_ok(), online="success", armar="success", guardar="failure"), T("2026-11-22T22:31:00"))
    assert len(correos) == 1 and "guardar" in correos[0]["asunto"].lower() and "ERROR_DE_IMPORTACION" in reg["estados"]
    assert "SEPA" not in correos[0]["asunto"]


# 6. Fechas: datos del 22/11 leídos a las 22:30 de Argentina (= 01:30 UTC del 23/11) siguen siendo "de hoy"
def test_6_fechas_en_hora_argentina():
    _, correos, reg = M.evaluar({}, corrida(sepa_ok()), T("2026-11-23T01:30:00"))
    assert correos == [] and "BASE_ACTUALIZADA" in reg["estados"] and "FUENTE_ACTUALIZADA" in reg["estados"]
    assert M.edad_dias("2026-11-22", T("2026-11-23T01:30:00")) == 0
    assert M.edad_dias("2026-11-22", T("2026-11-23T03:30:00")) == 1   # 00:30 del 23 en Argentina


# 7. Datos al día y guardados: jamás un correo de "caída" (el caso del bug original)
def test_7_actualizado_no_informa_caida():
    est = {}
    for d in range(16, 23):
        est, correos, _ = M.evaluar(est, corrida(sepa_ok(publicado=f"2026-11-{d}T16:00:00", fecha=f"2026-11-{d}"), base=f"2026-11-{d}"),
                                    T(f"2026-11-{d}T22:00:00"))
        assert correos == [], asuntos(correos)


# 8. La fuente deja de responder de verdad: se confirma (2 corridas, ≥20 h) y avisa UNA vez, con la causa correcta
def test_8_caida_real_confirmada():
    caida = sepa_err("sin_respuesta", None, "timed out")
    est, c1, _ = M.evaluar({}, corrida(caida, base="2026-11-21"), T("2026-11-22T22:00:00"))
    est, c2, _ = M.evaluar(est, corrida(caida, base="2026-11-21"), T("2026-11-23T22:00:00"))
    est, c3, _ = M.evaluar(est, corrida(caida, base="2026-11-21"), T("2026-11-24T22:00:00"))
    assert c1 == [] and len(c2) == 1 and c3 == [], (asuntos(c1), asuntos(c2), asuntos(c3))
    assert "no responde" in c2[0]["asunto"]
    # el bloqueo por firewall NO se presenta como caída
    est, _, _ = M.evaluar({}, corrida(sepa_err(), base="2026-11-15"), T("2026-11-21T22:00:00"))
    est, cb, _ = M.evaluar(est, corrida(sepa_err(), base="2026-11-15"), T("2026-11-22T22:00:00"))
    assert len(cb) == 1 and "rechaza" in cb[0]["asunto"] and "Crítico" in cb[0]["asunto"]
    assert "en línea, pero rechaza" in cb[0]["html"] and "no responder" not in cb[0]["html"]
    # recordatorio a la semana, no todos los días
    for d in range(23, 29):
        est, cx, _ = M.evaluar(est, corrida(sepa_err(), base="2026-11-15"), T(f"2026-11-{d}T22:00:00"))
        assert cx == [], d
    est, cx, _ = M.evaluar(est, corrida(sepa_err(), base="2026-11-15"), T("2026-11-29T22:00:00"))
    assert len(cx) == 1 and "sigue" in cx[0]["asunto"]


# 9. Se recupera después de una interrupción: correo de recuperación con registros procesados
def test_9_recuperacion():
    est, _, _ = M.evaluar({}, corrida(sepa_err(), base="2026-11-15"), T("2026-11-21T22:00:00"))
    est, c, _ = M.evaluar(est, corrida(sepa_err(), base="2026-11-15"), T("2026-11-22T22:00:00"))
    assert len(c) == 1
    est, c, reg = M.evaluar(est, corrida(sepa_ok(publicado="2026-11-23T16:00:00", fecha="2026-11-23"), base="2026-11-23"), T("2026-11-23T22:00:00"))
    assert len(c) == 1 and "recuperada" in c[0]["asunto"] and "40000" in c[0]["html"] and "RECUPERADO" in reg["estados"]
    assert not est["incidentes"]
    # la corrida de provincias con el mismo bloqueo no manda otro correo (desde el 18/12 tiene su propio incidente,
    # pero se agrupa con el ya avisado: ver test_12)
    est2, _, _ = M.evaluar({}, corrida(sepa_err(), base="2026-11-15"), T("2026-11-21T22:00:00"))
    est2, c1, _ = M.evaluar(est2, corrida(sepa_err(), base="2026-11-15"), T("2026-11-22T22:00:00"))
    est2, c2, _ = M.evaluar(est2, {"proceso": "provincias", "sepa": sepa_err(), "pasos": {}}, T("2026-11-22T23:40:00"))
    assert len(c1) == 1 and c2 == []


# 10. La tarea corre dos veces el mismo día: no se duplican correos
def test_10_doble_ejecucion():
    est, _, _ = M.evaluar({}, corrida(sepa_err(), base="2026-11-15"), T("2026-11-21T22:00:00"))
    est, c1, _ = M.evaluar(est, corrida(sepa_err(), base="2026-11-15"), T("2026-11-22T22:00:00"))
    est, c2, _ = M.evaluar(est, corrida(sepa_err(), base="2026-11-15"), T("2026-11-22T22:05:00"))
    s = sepa_ok(); s["etapas"]["procesamiento"] = {"ok": False, "detalle": "x"}; del s["etapas"]["importacion"]
    est, c3, _ = M.evaluar(est, corrida(s), T("2026-11-23T10:00:00"))
    est, c4, _ = M.evaluar(est, corrida(s), T("2026-11-23T10:05:00"))
    assert len(c1) == 1 and c2 == [] and len([x for x in c3 if "procesamiento" in x["asunto"]]) == 1 and c4 == []


# 11. La tarea programada no llega a ejecutarse: la vigilancia lo detecta una vez
def test_11_tarea_no_ejecutada():
    est, _, _ = M.evaluar({}, corrida(sepa_ok()), T("2026-11-22T22:00:00"))
    _, c, nota = M.vigilar(est, T("2026-11-23T19:41:00"))
    assert c == [] and "22 h" in nota
    est2, c, _ = M.vigilar(est, T("2026-11-24T19:41:00"))
    assert len(c) == 1 and "no se ejecutó" in c[0]["asunto"]
    _, c, _ = M.vigilar(est2, T("2026-11-25T19:41:00"))
    assert c == []
    # y cuando vuelve a correr, llega la recuperación
    _, c, _ = M.evaluar(est2, corrida(sepa_ok(publicado="2026-11-25T16:00:00", fecha="2026-11-25"), base="2026-11-25"), T("2026-11-25T22:00:00"))
    assert len(c) == 1 and "recuperada" in c[0]["asunto"]


# ---------------------------------------------------------------- auditoría 18/12 · S7 (INFORME-alertas-sepa.md §6)
def blo(base="2026-11-15", proceso="precios", **pasos):
    return corrida(sepa_err(), base=base, proceso=proceso, **pasos)


def prov_ok(base="2026-11-23"):
    return {"proceso": "provincias", "sepa": sepa_ok(publicado=f"{base}T16:00:00", fecha=base),
            "pasos": {"armar_prov": "success", "guardar_prov": "success"}, "fecha_base": base}


# 12. Escenario B: un éxito de provincias NO da por recuperado el bloqueo de precios, y el incidente no vuelve a empezar
def test_12_un_incidente_por_proceso():
    est, _, _ = M.evaluar({}, blo(), T("2026-11-21T22:00:00"))
    est, c, _ = M.evaluar(est, blo(), T("2026-11-22T22:00:00"))
    assert len(c) == 1 and "rechaza" in c[0]["asunto"] and "precios" in c[0]["asunto"], asuntos(c)
    est, c, reg = M.evaluar(est, prov_ok(), T("2026-11-22T23:40:00"))
    assert c == [] and "RECUPERADO" not in reg["estados"], asuntos(c)
    assert "CONSULTA_bloqueado_waf_precios" in est["incidentes"]
    est, c, _ = M.evaluar(est, blo(), T("2026-11-23T22:00:00"))   # sigue bloqueado: ya avisado, sin correo nuevo
    assert c == [] and est["incidentes"]["CONSULTA_bloqueado_waf_precios"]["corridas"] == 3
    est, c, _ = M.evaluar(est, corrida(sepa_ok(publicado="2026-11-24T16:00:00", fecha="2026-11-24"), base="2026-11-24"), T("2026-11-24T22:00:00"))
    assert len(c) == 1 and "Actualización de precios recuperada" in c[0]["asunto"] and not est["incidentes"]
    # los dos procesos bloqueados: un solo correo que dice a qué afecta; si se recupera uno, el correo dice que el otro sigue
    est, _, _ = M.evaluar({}, blo(), T("2026-11-21T22:00:00"))
    est, _, _ = M.evaluar(est, blo(proceso="provincias"), T("2026-11-21T23:30:00"))
    est, c1, _ = M.evaluar(est, blo(), T("2026-11-22T22:00:00"))
    est, c2, _ = M.evaluar(est, blo(proceso="provincias"), T("2026-11-22T23:30:00"))
    assert len(c1) == 1 and c2 == [], (asuntos(c1), asuntos(c2))
    est, c3, _ = M.evaluar(est, corrida(sepa_ok(publicado="2026-11-23T16:00:00", fecha="2026-11-23"), base="2026-11-23"), T("2026-11-23T22:00:00"))
    assert len(c3) == 1 and "precios recuperada" in c3[0]["asunto"] and "provincias sigue con el mismo problema" in c3[0]["html"]
    est, c4, _ = M.evaluar(est, prov_ok(), T("2026-11-23T23:30:00"))
    assert len(c4) == 1 and "provincias recuperada" in c4[0]["asunto"] and not est["incidentes"], asuntos(c4)


# 13. Escenario A (30/11): con la web al día por carga manual, el recordatorio no dice "pendiente", dice la fecha de la
#     web de cada parte y la gravedad sale de esas fechas (CABA al día pero provincias con 15 días: Crítico; las dos al
#     día: Aviso); la corrida de provincias conoce la fecha de la web y no manda un correo aparte
def test_13_carga_manual_y_fecha_web():
    est, _, _ = M.evaluar({}, blo(), T("2026-11-22T00:33:00"))
    est, c, _ = M.evaluar(est, blo(), T("2026-11-23T00:33:00"))
    assert len(c) == 1 and "Crítico" in c[0]["asunto"]                          # web con datos del 15/11: 8 días
    est, c, reg = M.evaluar(est, blo(base="2026-11-29"), T("2026-11-29T21:49:00"))   # alguien cargó el archivo a mano
    assert c == [] and "CARGA_MANUAL" in reg["estados"], reg["estados"]
    p = {"proceso": "provincias", "sepa": sepa_err(), "pasos": {"armar_prov": "skipped"}, "fecha_base": "2026-11-15", "fecha_web": "2026-11-29"}
    est, c, _ = M.evaluar(est, p, T("2026-11-29T23:15:00"))
    est, c2, _ = M.evaluar(est, dict(p), T("2026-11-30T00:34:00"))
    assert c == [] and c2 == [], (asuntos(c), asuntos(c2))                      # mismo problema ya avisado: agrupado
    est_b = json.loads(json.dumps(est))
    est, c, _ = M.evaluar(est, blo(base="2026-11-29"), T("2026-11-30T05:53:00"))   # recordatorio semanal
    assert len(c) == 1 and "[Crítico] sigue" in c[0]["asunto"] and "precios y provincias" in c[0]["asunto"], asuntos(c)
    h = c[0]["html"]
    assert "pendiente" not in h and "cargados a mano" in h and "29/11/2026" in h and "Afecta a" in h, h
    assert "Las provincias muestran precios del 15/11/2026 (hace 15 días)" in h, h
    # si las provincias también estuvieran al día, el recordatorio baja a Aviso
    est_b["incidentes"]["CONSULTA_bloqueado_waf_provincias"].update(nivel_actual="advertencia", fecha_base="2026-11-29")
    _, c, _ = M.evaluar(est_b, blo(base="2026-11-29"), T("2026-11-30T05:53:00"))
    assert len(c) == 1 and "[Aviso] sigue" in c[0]["asunto"], asuntos(c)
    # el correo de provincias, cuando sale, dice de qué fecha son las provincias y CABA/GBA
    est3, _, _ = M.evaluar({}, p, T("2026-11-22T00:00:00"))
    _, c, _ = M.evaluar(est3, dict(p), T("2026-11-23T00:00:00"))
    assert len(c) == 1 and "Crítico" in c[0]["asunto"] and "Las provincias muestran precios del 15/11/2026" in c[0]["html"]
    assert "CABA y GBA muestran precios de sucursal del 29/11/2026" in c[0]["html"]


# 14. Escenario C: un 403 SIN la firma del firewall no se presenta como firewall ni como "no es una caída"
def test_14_403_sin_firma():
    sin = lambda: corrida(sepa_err("acceso_denegado", 403, "HTTP 403 Forbidden"), base="2026-11-21")
    est, _, _ = M.evaluar({}, sin(), T("2026-11-21T22:00:00"))
    _, c, _ = M.evaluar(est, sin(), T("2026-11-22T22:00:00"))
    assert len(c) == 1 and "sin confirmar" in c[0]["asunto"], asuntos(c)
    assert "No es una caída" not in c[0]["html"] and "firewall" not in c[0]["html"].lower() and "navegador" in c[0]["html"]
    # los estados viejos decían "bloqueado" para cualquier 403: sin firma en el detalle, también "sin confirmar"
    vieja = lambda: corrida(sepa_err("bloqueado", 403, "HTTP 403 Forbidden"), base="2026-11-21")
    est, _, _ = M.evaluar({}, vieja(), T("2026-11-21T22:00:00"))
    _, c, _ = M.evaluar(est, vieja(), T("2026-11-22T22:00:00"))
    assert "sin confirmar" in c[0]["asunto"]
    # con la firma, sí
    est, _, _ = M.evaluar({}, blo(base="2026-11-21"), T("2026-11-21T22:00:00"))
    _, c, _ = M.evaluar(est, blo(base="2026-11-21"), T("2026-11-22T22:00:00"))
    assert "No es una caída" in c[0]["html"] and "[Aviso]" in c[0]["asunto"]


# 15. Errores de conexión: "desde el servidor de GitHub", sin afirmar que el portal esté caído
def test_15_conexion_desde_github():
    for tipo in ("sin_respuesta", "dns", "error_servidor"):
        x = lambda: corrida(sepa_err(tipo, None, "x"), base="2026-11-21")
        est, _, _ = M.evaluar({}, x(), T("2026-11-21T22:00:00"))
        _, c, _ = M.evaluar(est, x(), T("2026-11-22T22:00:00"))
        assert len(c) == 1 and "GitHub" in c[0]["html"] and "no confirma que el portal esté caído" in c[0]["html"], tipo


# 16. Precios bajados pero no publicados (lo ve la vigilancia con el meta.json de la web publicada)
def test_16_no_publicado():
    est, _, _ = M.evaluar({}, corrida(sepa_ok(publicado="2026-12-17T16:00:00", fecha="2026-12-17"), base="2026-12-17"), T("2026-12-17T21:53:00"))
    _, c, nota = M.vigilar(est, T("2026-12-18T01:00:00"), {"updated": "2026-12-16"})   # 3 h: todavía puede estar publicando
    assert c == [] and "16/12" in nota
    est2, c, _ = M.vigilar(est, T("2026-12-18T19:41:00"), {"updated": "2026-12-16"})
    assert len(c) == 1 and "no publicados" in c[0]["asunto"] and "Crítico" in c[0]["asunto"], asuntos(c)
    assert "17/12/2026" in c[0]["html"] and "16/12/2026" in c[0]["html"] and "Run workflow" in c[0]["html"]
    est2, c, _ = M.vigilar(est2, T("2026-12-19T19:41:00"), {"updated": "2026-12-16"})
    assert not [x for x in c if "publicad" in x["asunto"]], asuntos(c)              # ya avisado (aparte, la tarea no corrió en 46 h)
    est2, c, _ = M.vigilar(est2, T("2026-12-20T19:41:00"), {"updated": "2026-12-17"})
    c = [x for x in c if "publicac" in x["asunto"].lower()]
    assert len(c) == 1 and "recuperada" in c[0]["asunto"] and "NO_PUBLICADO_precios" not in est2["incidentes"], asuntos(c)
    # si el guardado falló, ya avisó el incidente de pasos internos: no se repite como "no publicado"
    est, _, _ = M.evaluar({}, corrida(sepa_ok(publicado="2026-12-17T16:00:00", fecha="2026-12-17"), base="2026-12-17",
                                      armar="success", guardar="failure"), T("2026-12-17T21:53:00"))
    _, c, _ = M.vigilar(est, T("2026-12-18T19:41:00"), {"updated": "2026-12-16"})
    assert c == []
    # sin poder leer la web publicada: no se inventa nada
    _, c, nota = M.vigilar(est, T("2026-12-18T19:41:00"), None)
    assert c == [] and "no se comprobó" in nota


# 17. La web no avanza y no hay otra falla que lo explique: incidente propio (confirmado), no solo un código
def test_17_datos_desactualizados():
    x = lambda: corrida(sepa_ok(publicado="2026-12-17T16:00:00", fecha="2026-12-17"), base="2026-12-10")
    est, c1, _ = M.evaluar({}, x(), T("2026-12-17T22:00:00"))
    est, c2, _ = M.evaluar(est, x(), T("2026-12-18T22:00:00"))
    assert c1 == [] and len(c2) == 1 and "desactualizados" in c2[0]["asunto"] and "cartel amarillo" in c2[0]["html"], asuntos(c2)
    # con el portal bloqueado, el correo del bloqueo ya lo dice: no se abre otro incidente
    est, _, _ = M.evaluar({}, blo(base="2026-12-10"), T("2026-12-17T22:00:00"))
    est, c, _ = M.evaluar(est, blo(base="2026-12-10"), T("2026-12-18T22:00:00"))
    assert len(c) == 1 and not any(k.startswith("DATOS_DESACTUALIZADOS") for k in est["incidentes"])


# 18. Si fallan las pruebas del código, el correo lo dice así (no como falla de la fuente ni "pasos internos")
def test_18_pruebas_separadas():
    x = {"proceso": "precios", "sepa": None, "fecha_base": "2026-12-17", "pasos": {"pruebas": "failure", "armar": "skipped", "guardar": "skipped"}}
    est, c, reg = M.evaluar({}, x, T("2026-12-18T22:00:00"))
    assert len(c) == 1 and "pruebas" in c[0]["asunto"] and "SEPA" not in c[0]["asunto"] and "[Aviso]" in c[0]["asunto"], asuntos(c)
    assert "PRUEBAS_precios" in est["incidentes"] and not any(k.startswith("PASOS") for k in est["incidentes"])
    est, c, _ = M.evaluar(est, corrida(sepa_ok(publicado="2026-12-19T16:00:00", fecha="2026-12-19"), base="2026-12-19", pruebas="success",
                                       armar="success", guardar="success"), T("2026-12-19T22:00:00"))
    assert len(c) == 1 and "recuperada" in c[0]["asunto"] and not est["incidentes"]


# 19. El control antes de publicar frenó los datos: el correo dice qué vio (auditoría 18/12 · S12)
def test_19_control_freno():
    x = corrida(sepa_ok(), pruebas="success", armar="success", control="failure", guardar="skipped")
    x["control"] = {"ok": False, "errores": ["coto: pasó de 15445 a 0 ofertas (perdió más de la mitad en un día)"]}
    est, c, _ = M.evaluar({}, x, T("2026-11-22T22:31:00"))
    assert len(c) == 1 and "control de datos" in c[0]["asunto"] and "Crítico" in c[0]["asunto"], asuntos(c)
    assert "15445 a 0" in c[0]["html"] and "Aceptar un cambio grande" in c[0]["html"]


# 20. Todos los correos responden lo mismo y en el mismo orden
def test_20_correos_claros():
    est, _, _ = M.evaluar({}, blo(), T("2026-11-21T22:00:00"))
    _, c, _ = M.evaluar(est, blo(), T("2026-11-22T22:00:00"))
    s = sepa_ok(); s["etapas"]["procesamiento"] = {"ok": False, "detalle": "x"}; del s["etapas"]["importacion"]
    _, c2, _ = M.evaluar({}, corrida(s), T("2026-11-22T22:31:00"))
    for correo in c + c2:
        h = correo["html"]
        pos = [h.index(x) for x in ("Qué pasó:", "Desde cuándo:", "Qué hace la web mientras tanto:", "¿Tenés que hacer algo?", "Detalle técnico")]
        assert pos == sorted(pos), correo["asunto"]


# La consulta clasifica el error real (servidor local que imita al portal)
class _H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        n = self.server.n = getattr(self.server, "n", 0) + 1
        if self.path.startswith("/403b"):   # 403 sin la página del firewall
            self.send_response(403); self.end_headers(); self.wfile.write(b"<html>Forbidden</html>")
        elif self.path.startswith("/403"):
            self.send_response(403); self.end_headers(); self.wfile.write(b"<html>protected with BunkerWeb</html>")
        elif self.path.startswith("/503"):
            code = 503 if n < 2 else 200
            self.send_response(code); self.end_headers(); self.wfile.write(b'{"ok":1}')
        else:
            self.send_response(404); self.end_headers()

    def log_message(self, *a):
        pass


def test_consulta_clasifica_errores():
    srv = http.server.HTTPServer(("127.0.0.1", 0), _H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base, S.ESPERAS = f"http://127.0.0.1:{srv.server_port}", (0, 0)
    try:
        try:
            S.pedir(base + "/403"); assert False
        except S.ErrorConsulta as e:
            assert e.tipo == "bloqueado_waf" and e.http == 403 and "BunkerWeb" in e.detalle and e.intentos == 2
        try:   # auditoría 18/12 · S7: un 403 sin la firma del firewall ya no se llama "bloqueo de firewall"
            S.pedir(base + "/403b"); assert False
        except S.ErrorConsulta as e:
            assert e.tipo == "acceso_denegado" and e.http == 403 and "firewall" not in e.detalle
        srv.n = 0
        assert S.pedir(base + "/503") == b'{"ok":1}'   # error pasajero: el reintento lo resuelve
        try:
            S.pedir(base + "/x"); assert False
        except S.ErrorConsulta as e:
            assert e.tipo == "no_encontrado" and e.intentos == 1
        try:
            S.pedir("http://127.0.0.1:9/"); assert False
        except S.ErrorConsulta as e:
            assert e.tipo == "sin_respuesta" and e.intentos == 3
    finally:
        srv.shutdown(); S.ESPERAS = (20, 60)


# 21. 29/12/2026: el portal pasa de no responder (timed out) a rechazar con un 403. Sigue sin poder bajarse nada:
#     no puede llegar un "recuperada". Se avisa una vez que cambió el error y el incidente conserva su "desde".
def test_21_cambia_el_error_no_es_recuperado():
    caida = sepa_err("sin_respuesta", None, "timed out")
    est, _, _ = M.evaluar({}, corrida(caida, base="2026-12-23", proceso="provincias", guardar_prov="skipped"), T("2026-12-24T23:13:00"))
    est, c, _ = M.evaluar(est, corrida(caida, base="2026-12-23", proceso="provincias", guardar_prov="skipped"), T("2026-12-25T22:09:00"))
    assert len(c) == 1 and "no responde" in c[0]["asunto"], asuntos(c)
    desde = est["incidentes"]["CONSULTA_sin_respuesta_provincias"]["desde"]
    est, c, reg = M.evaluar(est, corrida(sepa_err(), base="2026-12-23", proceso="provincias", guardar_prov="skipped"), T("2026-12-29T23:50:00"))
    assert not any("recuperad" in x["asunto"] for x in c), asuntos(c)
    assert "RECUPERADO" not in reg["estados"], reg["estados"]
    assert len(c) == 1 and "cambió" in c[0]["asunto"] and "rechaza" in c[0]["asunto"], asuntos(c)
    inc = est["incidentes"]["CONSULTA_bloqueado_waf_provincias"]
    assert inc["desde"] == desde and inc["tipo_anterior"] == "sin_respuesta" and "CONSULTA_sin_respuesta_provincias" not in est["incidentes"]
    # la corrida siguiente con el mismo 403: sin "recuperada"; como los precios cumplen una semana, solo "se agravó"
    est, c, _ = M.evaluar(est, corrida(sepa_err(), base="2026-12-23", proceso="provincias", guardar_prov="skipped"), T("2026-12-30T23:50:00"))
    assert len(c) == 1 and "se agravó" in c[0]["asunto"] and "recuperad" not in c[0]["asunto"], asuntos(c)
    est, c, _ = M.evaluar(est, corrida(sepa_err(), base="2026-12-23", proceso="provincias", guardar_prov="skipped"), T("2026-12-31T00:30:00"))
    assert c == [], asuntos(c)
    est, c, _ = M.evaluar(est, corrida(sepa_ok(publicado="2026-12-31T16:00:00", fecha="2026-12-31"), base="2026-12-31", proceso="provincias",
                                       guardar_prov="success"), T("2026-12-31T23:50:00"))
    assert len(c) == 1 and "recuperada" in c[0]["asunto"] and not est["incidentes"], asuntos(c)
    # si el problema no se había avisado todavía, el cambio de error no manda correo propio (se confirma y avisa como nuevo)
    est, _, _ = M.evaluar({}, corrida(caida, base="2026-12-23", proceso="provincias", guardar_prov="skipped"), T("2026-12-24T23:13:00"))
    est, c, _ = M.evaluar(est, corrida(sepa_err(), base="2026-12-23", proceso="provincias", guardar_prov="skipped"), T("2026-12-25T23:13:00"))
    assert len(c) == 1 and "rechaza" in c[0]["asunto"] and "cambió" not in c[0]["asunto"] and "recuperad" not in asuntos(c), asuntos(c)


if __name__ == "__main__":
    fallas = 0
    for nombre, fn in list(globals().items()):
        if nombre.startswith("test_"):
            try:
                fn(); print("ok  ", nombre)
            except Exception as e:
                fallas += 1; print("FALLA", nombre, repr(e))
    sys.exit(1 if fallas else 0)
