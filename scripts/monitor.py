"""Monitoreo de la actualización de precios: decide SI hay que avisar y QUÉ decir.

Antes, cualquier error al consultar el portal oficial terminaba en un correo "SEPA lleva N días sin responder".
Pero el 16/11/2026 el portal empezó a RECHAZAR (HTTP 403, firewall) a los servidores de GitHub, mientras seguía
publicando todos los días para el público: el aviso culpaba a la fuente de algo que no era una caída.
Ahora cada etapa tiene su propio estado y el correo dice cuál falló:

  fuente/consulta  → FUENTE_DISPONIBLE, FUENTE_ACTUALIZADA, CONSULTA_EXITOSA, ERROR_DE_CONSULTA (con el tipo:
                     bloqueado, sin_respuesta, error_servidor, dns…)
  procesamiento    → PROCESAMIENTO_EXITOSO, ERROR_DE_PROCESAMIENTO
  guardado         → IMPORTACION_EXITOSA, ERROR_DE_IMPORTACION, SIN_DATOS_NUEVOS
  base publicada   → BASE_ACTUALIZADA, DATOS_DESACTUALIZADOS
  incidentes       → RECUPERADO cuando un problema avisado se resuelve

Reglas de aviso (para no mandar falsas alarmas ni repetir correos):
  - Errores internos (procesamiento, guardado): incidente crítico apenas pasan (son errores nuestros).
  - Errores de consulta: se confirman. Hace falta que fallen 2 corridas seguidas separadas por 20 h o más
    (cada consulta ya reintenta sola 3 veces). Un fallo suelto se registra como "alerta descartada".
  - Un mismo incidente avisa una sola vez y después recuerda una vez por semana; si se agrava, avisa el cambio.
  - Cuando se resuelve, llega "Actualización de … recuperada" (solo si antes se había avisado).
  - Si la actualización no corre en 30 h, la vigilancia diaria abre el incidente TAREA_NO_EJECUTADA.
  - Las fechas se cuentan en hora de Argentina (America/Argentina/Buenos_Aires).

Auditoría 18/12 · S7 (ver /alertas-sepa/INFORME-alertas-sepa.md):
  - Cada proceso (precios = CABA y GBA, provincias) tiene sus propios incidentes: un éxito de uno ya no da por
    "recuperado" lo que sigue fallando en el otro. Si los dos tienen el mismo problema, sale UN correo ("afecta a…").
  - Un 403 con la página del firewall (BunkerWeb/Cloudflare) es "bloqueado_waf"; un 403 sin esa firma es
    "acceso_denegado" y el correo no afirma que sea un firewall.
  - Los errores de conexión dicen "desde el servidor de GitHub": no confirman que el portal esté caído para el público.
  - Cada corrida conoce la fecha de los datos que muestra la web (también la de provincias) y detecta las cargas
    manuales: el correo nunca dice "pendiente" si la web ya está al día.
  - Incidentes nuevos: DATOS_DESACTUALIZADOS (la web no avanza y no hay otra falla que lo explique) y NO_PUBLICADO
    (la vigilancia ve que bajamos precios pero la web publicada sigue con los anteriores).
  - Si fallan las pruebas del código (tests/run_tests.py) el aviso lo dice así (PRUEBAS_…), no como falla de la fuente.
  - Cada correo responde: qué pasó, desde cuándo, qué hace la web mientras tanto y si hay que hacer algo.

El estado y un historial de cada corrida se guardan en la rama "monitor" (estado.json), aparte de los datos.

Uso (en los workflows):
  python3 scripts/monitor.py corrida <dir_monitor> <proceso> [--sepa estado_sepa.json] [--meta site/data/meta.json]
                                     [--meta-web meta.json de la rama datos] [--control data/estado_control.json]
                                     [--paso nombre=success|failure|skipped ...]
                                     [--enlace URL]
  python3 scripts/monitor.py vigilar <dir_monitor> [--web-meta meta.json publicado] [--enlace URL]
  (--meta: fecha de los datos de ESE proceso; --meta-web: fecha de los precios de sucursal de CABA y GBA en la web,
   para que el correo de provincias también la diga)
"""
import datetime as dt
import html as H
import json
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent))
import alerta  # noqa: E402

ART = ZoneInfo("America/Argentina/Buenos_Aires")
DIAS_VIGENTE = 2          # datos de sucursal de hasta 2 días: al día (SEPA publica cada día con el día anterior)
DIAS_DESACTUALIZADO = 3   # más de 3 días: la web ya muestra el cartel amarillo
DIAS_CRITICO = 7          # más de una semana sin precios de sucursal nuevos: crítico
CONFIRMAR_CORRIDAS, CONFIRMAR_HORAS = 2, 20
RECORDAR_DIAS = 7
HORAS_SIN_CORRER = 30
HISTORIAL_MAX = 150
HORAS_PUBLICAR = 6        # si a las 6 h de bajar precios la web publicada sigue con los anteriores: falló la publicación
# "pruebas" va aparte (PRUEBAS_…): auditoría 18/12 · S7, separar las fallas de las pruebas de las fallas reales
# "control" también va aparte (CONTROL_…): el correo dice qué frenó scripts/check_data.py (auditoría 18/12 · S12)
INTERNOS = {"actualizar", "armar", "guardar", "armar_prov", "guardar_prov"}
PROCESOS = ("precios", "provincias")
NOMBRE = {"precios": "la actualización de precios (CABA y GBA)", "provincias": "la actualización de las provincias"}
CORTO = {"precios": "precios", "provincias": "provincias"}

# (título, qué pasó, ¿hay que hacer algo?). Auditoría 18/12 · S7: no afirmar lo que no se comprobó y decir siempre
# "desde el servidor de GitHub" (que el servidor no llegue no prueba que el portal esté caído para el público).
TIPOS_CONSULTA = {
    "bloqueado_waf": ("El portal SEPA rechaza a nuestro servidor (el portal está en línea)",
                      "El portal respondió \"acceso denegado\" (HTTP 403) con la página de su firewall: funciona para el "
                      "público, pero rechaza los pedidos que vienen de los servidores de GitHub. No es una caída de la "
                      "fuente ni un error de SuperBarato.",
                      "No es urgente. Si querés los precios de sucursal al día mientras dure, se puede hacer la carga manual "
                      "(bajás el archivo desde tu navegador; ver docs/auditoria/2026-11-22/PENDIENTES.md). Para resolverlo "
                      "de fondo, pedir al portal que habilite el acceso de SuperBarato."),
    "acceso_denegado": ("Acceso denegado al portal SEPA (causa sin confirmar)",
                        "El portal respondió \"acceso denegado\" (HTTP 403) a nuestro servidor de GitHub. No pudimos "
                        "confirmar si es un bloqueo o un cambio del portal.",
                        "Sí, una comprobación: abrí https://datos.produccion.gob.ar/dataset/sepa-precios desde tu "
                        "navegador. Si abre, es un bloqueo a nuestro servidor; si no abre, es un cambio o un corte del portal."),
    "sin_respuesta": ("El portal SEPA no responde a nuestro servidor (GitHub)",
                      "No pudimos conectarnos al portal desde el servidor de GitHub: los pedidos se quedaron sin respuesta "
                      "(tiempo agotado o conexión cortada), aun con reintentos. Esto no confirma que el portal esté caído "
                      "para el público.",
                      "Por ahora no. Si sigue varios días, fijate si el portal abre desde tu navegador."),
    "dns": ("No encontramos la dirección del portal SEPA desde GitHub",
            "La dirección datos.produccion.gob.ar no se pudo resolver (DNS) desde el servidor de GitHub. Esto no "
            "confirma que el portal esté caído para el público.",
            "Sí, una comprobación: fijate si el portal abre desde tu navegador; si no abre, puede haber cambiado de dirección."),
    "error_servidor": ("El portal SEPA devuelve errores a nuestro servidor",
                       "El portal respondió con un error del servidor (5xx) a los pedidos desde GitHub, aun con "
                       "reintentos. Esto no confirma que el portal esté caído para el público.",
                       "Por ahora no: suele ser pasajero. Si sigue varios días, fijate si el portal abre desde tu navegador."),
    "error_http": ("El portal SEPA respondió con un error inesperado",
                   "El portal respondió a nuestro servidor de GitHub con un código HTTP inesperado.",
                   "Si se repite, pedile a Claude que mire el detalle de la corrida."),
    "no_encontrado": ("El portal SEPA cambió la dirección de los datos",
                      "La lista de archivos de SEPA ya no está en la dirección que usa SuperBarato (HTTP 404).",
                      "Sí: hay que revisar el identificador del conjunto de datos en scripts/sepa_fetch.py (pedíselo a Claude)."),
    "respuesta_invalida": ("El portal SEPA respondió en otro formato",
                           "La respuesta del portal no tiene la forma esperada (lista de archivos).",
                           "Sí: hay que revisar si el portal cambió su forma de consulta (pedíselo a Claude)."),
    "sin_archivos": ("El portal SEPA no lista archivos de precios",
                     "La consulta funcionó, pero el portal no devolvió archivos .zip de SEPA.",
                     "Sí, una comprobación: fijate en el portal si el conjunto de datos sigue teniendo archivos."),
}


def hoy(ahora):
    return ahora.astimezone(ART).date()


def edad_dias(fecha, ahora):
    """Días desde una fecha AAAA-MM-DD (o fecha y hora) hasta hoy, contados en hora de Argentina."""
    if not fecha:
        return None
    try:
        d = dt.date.fromisoformat(str(fecha)[:10])
    except ValueError:
        return None
    return (hoy(ahora) - d).days


def fmt(ts):
    if not ts:
        return "—"
    t = dt.datetime.fromisoformat(ts) if isinstance(ts, str) else ts
    if t.tzinfo is None:
        t = t.replace(tzinfo=dt.timezone.utc)
    return t.astimezone(ART).strftime("%d/%m/%Y %H:%M")


def hace(e):
    return "de hoy" if not e else "hace 1 día" if e == 1 else f"hace {e} días"


def fecha_ar(f):
    return "-".join(reversed(str(f)[:10].split("-"))).replace("-", "/") if f else "—"


# ------------------------------------------------------------------ evaluación de una corrida
def partir(causa):
    """'CONSULTA_bloqueado_waf_precios' -> ('CONSULTA_bloqueado_waf', 'precios'). Las claves viejas (de antes del
    18/12, sin proceso) devuelven proceso None. Auditoría 18/12 · S7: un incidente por proceso."""
    for p in PROCESOS:
        if causa.endswith("_" + p):
            return causa[: -len(p) - 1], p
    return causa, None


def tipo_consulta(f):
    """Tipo de error de consulta. Los estados viejos decían "bloqueado" para cualquier 401/403: se separa según si el
    detalle nombra un firewall (auditoría 18/12 · S7, no afirmar un firewall que no se detectó)."""
    t = f.get("tipo", "desconocido")
    if t == "bloqueado":
        t = "bloqueado_waf" if "firewall" in str(f.get("detalle", "")).lower() else "acceso_denegado"
    return t


def estados_de(corrida, prev, ahora):
    """Lista de estados (códigos) y problemas detectados en esta corrida. No decide avisos."""
    codigos, problemas = [], []
    sepa = corrida.get("sepa") or {}
    et = sepa.get("etapas", {})
    pasos = corrida.get("pasos", {})
    proc = corrida["proceso"]
    cons = et.get("consulta")
    if cons and cons.get("ok"):
        codigos += ["FUENTE_DISPONIBLE", "CONSULTA_EXITOSA"]
        e = edad_dias(cons.get("publicado"), ahora)
        if e is not None and e <= DIAS_VIGENTE:
            codigos.append("FUENTE_ACTUALIZADA")
        elif e is not None:
            problemas.append({"causa": f"FUENTE_SIN_PUBLICAR_{proc}", "grave": e >= DIAS_CRITICO, "confirmar": True,
                              "detalle": f"El portal responde, pero su último archivo es del {fecha_ar(cons.get('publicado'))} (hace {e} días)."})
    desc = et.get("descarga")
    fallo_consulta = cons if cons and not cons.get("ok") else desc if desc and not desc.get("ok") else None
    if fallo_consulta:
        codigos.append("ERROR_DE_CONSULTA")
        problemas.append({"causa": f"CONSULTA_{tipo_consulta(fallo_consulta)}_{proc}", "confirmar": True,
                          "detalle": f"Respuesta del portal: {fallo_consulta.get('detalle')} (tras {fallo_consulta.get('intentos', 1)} intento(s); etapa: "
                                     f"{'lista de archivos' if fallo_consulta is cons else 'descarga del archivo'})."})
    pr = et.get("procesamiento")
    if pr:
        if pr.get("ok"):
            codigos.append("PROCESAMIENTO_EXITOSO")
        else:
            codigos.append("ERROR_DE_PROCESAMIENTO")
            problemas.append({"causa": f"PROCESAMIENTO_{proc}", "grave": True,
                              "detalle": f"Los datos de SEPA se descargaron, pero no se pudieron interpretar: {pr.get('detalle')}"})
    im = et.get("importacion")
    if im and not im.get("ok"):
        codigos.append("ERROR_DE_IMPORTACION")
        problemas.append({"causa": f"IMPORTACION_{proc}", "grave": True, "detalle": f"No se pudieron guardar los precios de SEPA: {im.get('detalle')}"})
    elif im:
        codigos.append("IMPORTACION_EXITOSA")
        if im.get("fecha") and im.get("fecha") == (prev.get("ultima_importacion") or {}).get(proc, {}).get("fecha"):
            codigos.append("SIN_DATOS_NUEVOS")
    # pruebas del código: si fallan, la actualización no corre. Es un error nuestro, no de la fuente (auditoría 18/12 · S7)
    if pasos.get("pruebas") == "failure":
        codigos.append("ERROR_DE_PRUEBAS")
        problemas.append({"causa": f"PRUEBAS_{proc}", "detalle": "Fallaron las pruebas automáticas del código (tests/run_tests.py), "
                                                                 "así que en esta corrida no se bajaron precios nuevos."})
    # el control antes de publicar (scripts/check_data.py) frenó los datos: la web sigue con los de ayer
    if pasos.get("control") == "failure":
        errs = (corrida.get("control") or {}).get("errores") or []
        codigos.append("CONTROL_FRENO")
        problemas.append({"causa": f"CONTROL_{proc}", "grave": True,
                          "detalle": "El control antes de publicar frenó los datos nuevos" + (": " + "; ".join(errs[:5]) + "." if errs else
                                                                                               " (el detalle está en el enlace de la corrida).")})
    # pasos internos (armar, guardar): error nuestro, crítico. Complementarios (precios online, fotos,
    # promos): cada uno ya tolera tiendas caídas; si el paso entero falla 2 días seguidos, advertencia.
    internos = [k for k, v in pasos.items() if v == "failure" and k in INTERNOS]
    extra = [k for k, v in pasos.items() if v == "failure" and k not in INTERNOS and k not in ("pruebas", "control")]
    if internos:
        codigos.append("ERROR_DE_IMPORTACION")
        problemas.append({"causa": f"PASOS_{proc}", "grave": True,
                          "detalle": "Fallaron pasos internos de SuperBarato: " + ", ".join(internos) + "."})
    for k in extra:
        problemas.append({"causa": f"COMPLEMENTO_{k}_{proc}", "confirmar": True, "detalle": f"Falló el paso \"{k}\" (complementario)."})
    base = corrida.get("fecha_base")
    if base:
        e = edad_dias(base, ahora)
        # carga manual: la web avanzó sin que esta corrida importara nada (alguien procesó un archivo a mano)
        conocida = max(str((prev.get("fecha_base") or {}).get(proc) or ""),
                       str(((prev.get("ultima_importacion") or {}).get(proc) or {}).get("fecha") or ""))
        if conocida and str(base)[:10] > conocida[:10] and not (im and im.get("ok")):
            codigos.append("CARGA_MANUAL")
        if e is not None and e <= DIAS_VIGENTE:
            codigos.append("BASE_ACTUALIZADA")
        elif e is not None and e > DIAS_DESACTUALIZADO:
            codigos.append("DATOS_DESACTUALIZADOS")
            # auditoría 18/12 · S7: antes era solo un código. Abre un incidente (confirmado) si ninguna otra falla de
            # esta corrida lo explica (si el portal está bloqueado, ese correo ya dice de qué fecha son los datos)
            if not any(partir(p["causa"])[0].startswith(("CONSULTA_", "FUENTE_SIN_PUBLICAR", "PRUEBAS", "PASOS", "PROCESAMIENTO",
                                                          "IMPORTACION", "CONTROL")) for p in problemas):
                problemas.append({"causa": f"DATOS_DESACTUALIZADOS_{proc}", "confirmar": True, "grave": e >= DIAS_CRITICO,
                                  "detalle": f"Los precios de sucursal de la web son del {fecha_ar(base)} (hace {e} días) y "
                                             "esta corrida no encontró una falla que lo explique."})
    return codigos, problemas


def titulo_y_textos(causa):
    """(título, qué pasó, ¿hay que hacer algo?). La acción empieza diciendo si hace falta hacer algo."""
    causa, _ = partir(causa)
    if causa.startswith("CONSULTA_"):
        t = causa[9:]
        if t == "bloqueado":   # incidentes guardados antes del 18/12
            t = "bloqueado_waf"
        return TIPOS_CONSULTA.get(t, ("Error al consultar el portal SEPA", "La consulta al portal desde GitHub falló.",
                                      "Si se repite, pedile a Claude que mire el detalle de la corrida."))
    if causa.startswith("PROCESAMIENTO"):
        return ("Error en el procesamiento de precios", "SEPA entregó los datos, pero SuperBarato no los pudo interpretar "
                "(posible cambio de formato del archivo o error en el código).",
                "Sí: hay que revisar scripts/sepa_fetch.py con el detalle de la corrida (pedíselo a Claude).")
    if causa.startswith("IMPORTACION") or causa.startswith("PASOS"):
        return ("Error al guardar o publicar los precios", "Los datos se obtuvieron, pero falló un paso interno de SuperBarato.",
                "Sí: hay que revisar el paso que falló en el enlace de la corrida (pedíselo a Claude).")
    if causa.startswith("PRUEBAS"):
        return ("Las pruebas del código fallaron y frenaron la actualización",
                "No es un problema de la fuente ni de los datos: es un cambio de código que no pasó sus pruebas.",
                "Sí: hay que arreglar el código o la prueba (pedíselo a Claude con el enlace de la corrida). "
                "Hasta que se arregle, los precios no se actualizan.")
    if causa.startswith("CONTROL"):
        return ("El control de datos frenó la actualización",
                "Los datos nuevos se ven rotos o muy distintos de los de ayer, así que no se guardaron ni se publicaron.",
                "Sí: pedile a Claude que revise el detalle. Si el cambio es a propósito (por ejemplo, una cadena dejó de "
                "informar), en GitHub > Actions > \"Actualizar precios\" > \"Run workflow\" marcá \"Aceptar un cambio grande\".")
    if causa.startswith("COMPLEMENTO_"):
        return ("Falló un paso complementario de la actualización", "Los precios de sucursal no se ven afectados.",
                "No es urgente: la web sigue publicándose. Si se repite, pedile a Claude que mire el paso en el enlace de la corrida.")
    if causa == "FUENTE_SIN_PUBLICAR":
        return ("SEPA todavía no publicó archivos nuevos", "No es una falla de SuperBarato.",
                "No: la web avisa de qué fecha son los precios de sucursal.")
    if causa == "DATOS_DESACTUALIZADOS":
        return ("Los precios de sucursal de la web están desactualizados", "La web no recibe precios de sucursal nuevos.",
                "Sí: pedile a Claude que revise el enlace de la corrida.")
    if causa == "NO_PUBLICADO":
        return ("Precios bajados pero no publicados", "Falló la publicación de la web (GitHub Pages), no la descarga.",
                "Sí: en GitHub, pestaña Actions, abrí \"Publicar la web\" y tocá \"Run workflow\". Si vuelve a fallar, "
                "pedile a Claude que lo revise.")
    if causa == "TAREA_NO_EJECUTADA":
        return ("La actualización de precios no se ejecutó", "GitHub no corrió la tarea programada en el tiempo esperado.",
                "Si GitHub solo se atrasó, corre sola más tarde. Si no, en la pestaña Actions se puede correr a mano con \"Run workflow\".")
    return (causa, "", "")


def afectados(est, causa):
    """Procesos con el mismo problema abierto (para agrupar en un solo correo)."""
    base = partir(causa)[0]
    return [p for p in PROCESOS if f"{base}_{p}" in est["incidentes"]]


def comprobable(c, corrida):
    """¿Esta corrida pudo comprobar si el problema c sigue? Si no llegó a esa etapa, no se da por resuelto
    (auditoría 18/12 · S7: el falso "recuperado")."""
    base, proc = partir(c)
    sepa = corrida.get("sepa") or {}
    et, pasos = sepa.get("etapas", {}), corrida.get("pasos", {})
    if proc is None:   # incidentes guardados antes del 18/12 (compartidos entre procesos): regla vieja
        return (base.startswith(("CONSULTA_", "FUENTE_SIN_PUBLICAR")) and bool(sepa)) or \
               (base == "TAREA_NO_EJECUTADA" and corrida["proceso"] == "precios")
    if proc != corrida["proceso"]:
        return False
    if base.startswith(("CONSULTA_", "FUENTE_SIN_PUBLICAR")):
        return bool(et.get("consulta"))
    if base == "PROCESAMIENTO":
        return bool(et.get("procesamiento"))
    if base == "IMPORTACION":
        return bool(et.get("importacion"))
    if base == "PRUEBAS":
        return pasos.get("pruebas") == "success"
    if base == "CONTROL":
        return pasos.get("control") == "success"
    if base == "PASOS":
        return pasos.get("guardar") == "success" or pasos.get("guardar_prov") == "success"
    if base.startswith("COMPLEMENTO_"):
        return pasos.get(base[len("COMPLEMENTO_"):]) == "success"
    if base == "DATOS_DESACTUALIZADOS":
        return bool(corrida.get("fecha_base"))
    return False   # NO_PUBLICADO lo resuelve la vigilancia


def evaluar(prev, corrida, ahora):
    """Devuelve (estado_nuevo, correos, registro). No manda nada: es una función pura para poder probarla."""
    est = json.loads(json.dumps(prev or {}))
    est.setdefault("incidentes", {})
    est.setdefault("historial", [])
    est.setdefault("ultima_corrida", {})
    est.setdefault("ultima_importacion", {})
    est.setdefault("fecha_base", {})
    est.setdefault("carga_manual", {})
    proc = corrida["proceso"]
    codigos, problemas = estados_de(corrida, est, ahora)
    iso = ahora.astimezone(dt.timezone.utc).isoformat(timespec="seconds")
    if "CARGA_MANUAL" in codigos:
        est["carga_manual"][proc] = {"fecha": corrida["fecha_base"], "visto": iso}
    correos, notas = [], []
    edad_base = edad_dias(corrida.get("fecha_base"), ahora)
    activos = set()
    for p in problemas:
        activos.add(p["causa"])
    # 29/12/2026: el portal pasó de no responder (timed out) a rechazar con un 403. Era el mismo problema (no se pueden
    # bajar precios), pero el incidente viejo "se resolvió" porque ya no aparecía y salió un falso "recuperada".
    # Ahora, si la consulta sigue fallando con otro tipo de error, el incidente sigue abierto con el tipo nuevo
    # (mismo "desde", mismas corridas, mismo aviso): ni falso "recuperado" ni volver a confirmar desde cero.
    for p in problemas:
        c = p["causa"]
        base_c, proc_c = partir(c)
        if not base_c.startswith("CONSULTA_") or c in est["incidentes"]:
            continue
        viejo = next((k for k in est["incidentes"] if k not in activos and partir(k)[0].startswith("CONSULTA_")
                      and partir(k)[1] == proc_c), None)
        if viejo:
            inc = est["incidentes"].pop(viejo)
            inc["tipo_anterior"] = partir(viejo)[0][len("CONSULTA_"):]
            inc["cambio_pendiente"] = bool(inc.get("avisado"))   # se avisa una vez que cambió el tipo de error
            est["incidentes"][c] = inc
            for x in est["incidentes"].values():   # los agrupados con el viejo pasan al nuevo
                if x.get("agrupado_con") == viejo:
                    x["agrupado_con"] = c
            notas.append(f"sigue el mismo problema con otro error: {viejo} pasa a {c} (no se da por recuperado)")
    for p in problemas:
        c = p["causa"]
        inc = est["incidentes"].get(c)
        if not inc:
            inc = est["incidentes"][c] = {"id": f"{c}-{hoy(ahora).isoformat()}", "desde": iso, "corridas": 0, "avisado": None,
                                          "nivel": None}
        inc["corridas"] += 1
        inc["ultima"] = iso
        inc["detalle"] = p["detalle"]
        inc["proceso"] = proc
        inc["fecha_base"] = corrida.get("fecha_base")
        horas = (ahora - dt.datetime.fromisoformat(inc["desde"])).total_seconds() / 3600
        confirmado = not p.get("confirmar") or (inc["corridas"] >= CONFIRMAR_CORRIDAS and horas >= CONFIRMAR_HORAS)
        grave = p.get("grave") or (edad_base is not None and edad_base >= DIAS_CRITICO)
        nivel = inc["nivel_actual"] = "crítico" if grave else "advertencia"
        if not confirmado:
            notas.append(f"alerta descartada: {c} sin confirmar ({inc['corridas']} corrida(s), {horas:.0f} h)")
            continue
        motivo = None
        cambio = inc.pop("cambio_pendiente", False)
        if not inc["avisado"]:
            motivo = "nuevo"
        elif nivel == "crítico" and inc["nivel"] != "crítico":
            motivo = "agravado"
        elif cambio:
            motivo = "cambio"
        elif (ahora - dt.datetime.fromisoformat(inc["avisado"])).days >= RECORDAR_DIAS:
            motivo = "recordatorio"
        # el mismo problema en el otro proceso ya se avisó: no se manda otro correo (salvo que este se agrave)
        principal = inc.get("agrupado_con") if inc.get("agrupado_con") in est["incidentes"] else None
        if motivo == "nuevo" and not principal:
            base_c = partir(c)[0]
            principal = next((k for k, x in est["incidentes"].items() if k != c and partir(k)[0] == base_c
                              and x.get("avisado") and not x.get("agrupado_con")), None)
        if principal and motivo in ("nuevo", "recordatorio"):
            if motivo == "nuevo":
                inc["avisado"], inc["nivel"], inc["agrupado_con"] = iso, nivel, principal
            notas.append(f"sin correo: {c} es el mismo problema que {principal}, ya avisado (el correo dice a qué afecta)")
            continue
        if not principal:
            inc.pop("agrupado_con", None)
        if motivo:
            # el correo lleva la gravedad del peor proceso afectado (p. ej. CABA al día por carga manual, provincias viejas)
            peor = "crítico" if nivel == "crítico" or any(est["incidentes"].get(f"{partir(c)[0]}_{x}", {}).get("nivel_actual") == "crítico"
                                                           for x in afectados(est, c)) else "advertencia"
            correos.append(correo_incidente(c, inc, peor, motivo, corrida, codigos, ahora, est))
            inc["avisado"], inc["nivel"] = iso, peor
        else:
            notas.append(f"sin correo: {c} ya avisado el {fmt(inc['avisado'])}")
    # incidentes que ya no aparecen: se resuelven (solo los que esta corrida pudo comprobar)
    for c in list(est["incidentes"]):
        inc = est["incidentes"][c]
        if c in activos or not comprobable(c, corrida):
            continue
        del est["incidentes"][c]
        siguen = [k for k in est["incidentes"] if partir(k)[0] == partir(c)[0]]
        if inc.get("avisado") and inc.get("agrupado_con") in est["incidentes"]:
            notas.append(f"sin correo: {c} se resolvió; el problema sigue en {inc['agrupado_con']} (ya avisado)")
        elif inc.get("avisado"):
            correos.append(correo_recuperado(c, inc, corrida, codigos, ahora, est, siguen))
            codigos.append("RECUPERADO")
            for k in siguen:   # los que estaban agrupados con este pasan a avisar por su cuenta
                if est["incidentes"][k].get("agrupado_con") == c:
                    est["incidentes"][k].pop("agrupado_con")
        else:
            notas.append(f"alerta descartada: {c} se resolvió solo antes de confirmarse")
    sepa = corrida.get("sepa") or {}
    im = sepa.get("etapas", {}).get("importacion")
    if im and im.get("ok"):
        guardo = corrida.get("pasos", {}).get("guardar" if proc == "precios" else "guardar_prov")
        est["ultima_importacion"][proc] = {"fecha": im.get("fecha"), "cuando": iso, "precios": im.get("precios"),
                                           "guardado": guardo in (None, "success")}
    if corrida.get("fecha_base"):
        est["fecha_base"][proc] = corrida["fecha_base"]
    est["ultima_corrida"][proc] = iso
    registro = {"cuando": iso, "proceso": proc, "estados": codigos, "resultado": sepa.get("resultado"),
                "consulta": (sepa.get("etapas", {}).get("consulta") or {}).get("detalle") or (sepa.get("etapas", {}).get("consulta") or {}).get("publicado"),
                "precios": (sepa.get("etapas", {}).get("procesamiento") or {}).get("precios"), "fecha_base": corrida.get("fecha_base"),
                "fecha_web": corrida.get("fecha_web"), "pasos": corrida.get("pasos", {}), "correos": [c["asunto"] for c in correos],
                "notas": notas}
    est["historial"] = (est["historial"] + [registro])[-HISTORIAL_MAX:]
    return est, correos, registro


def vigilar(prev, ahora, web_meta=None):
    """Para la vigilancia diaria: ¿la actualización dejó de correr? (tarea programada que no se ejecutó) y, si se le
    pasa el meta.json de la web publicada, ¿bajamos precios que la web no muestra? (auditoría 18/12 · S7)."""
    est = json.loads(json.dumps(prev or {}))
    est.setdefault("incidentes", {})
    ult = (est.get("ultima_corrida") or {}).get("precios")
    correos, notas = [], []
    if not ult:
        return est, correos, "sin historial todavía"
    horas = (ahora - dt.datetime.fromisoformat(ult)).total_seconds() / 3600
    if horas <= HORAS_SIN_CORRER:
        notas.append(f"última actualización hace {horas:.0f} h")
    else:
        c = "TAREA_NO_EJECUTADA"
        inc = est["incidentes"].setdefault(c, {"id": f"{c}-{hoy(ahora).isoformat()}", "desde": ahora.isoformat(timespec="seconds"),
                                               "corridas": 0, "avisado": None, "nivel": None, "proceso": "precios"})
        inc["corridas"] += 1
        inc["detalle"] = f"La última actualización corrió el {fmt(ult)} (hace {horas:.0f} h; se espera una por día)."
        if not inc["avisado"] or (ahora - dt.datetime.fromisoformat(inc["avisado"])).days >= RECORDAR_DIAS:
            t, causa, accion = titulo_y_textos(c)
            web = texto_web({"proceso": "precios", "fecha_base": (est.get("fecha_base") or {}).get("precios")}, ahora, est)
            correos.append({"asunto": f"SuperBarato — [Crítico] {t}", "html": html_base(
                t, inc["detalle"] + " " + causa, desde_txt(inc), web, accion,
                [("Última actualización", fmt(ult)), ("Horas sin correr", f"{horas:.0f} h (límite {HORAS_SIN_CORRER} h)")], inc, None)})
            inc["avisado"], inc["nivel"] = ahora.isoformat(timespec="seconds"), "crítico"
        notas.append(inc["detalle"])
    # precios bajados (y guardados) que la web publicada no muestra después de HORAS_PUBLICAR horas
    ui = (est.get("ultima_importacion") or {}).get("precios") or {}
    c = "NO_PUBLICADO_precios"
    if web_meta is None:
        notas.append("no se pudo leer el meta.json de la web publicada: no se comprobó la publicación")
    elif ui.get("fecha") and ui.get("guardado", True):
        pub = str(web_meta.get("updated") or "")
        h = (ahora - dt.datetime.fromisoformat(ui["cuando"])).total_seconds() / 3600
        if pub[:10] < str(ui["fecha"])[:10] and h >= HORAS_PUBLICAR:
            inc = est["incidentes"].setdefault(c, {"id": f"{c}-{hoy(ahora).isoformat()}", "desde": ahora.isoformat(timespec="seconds"),
                                                   "corridas": 0, "avisado": None, "nivel": None, "proceso": "precios"})
            inc["corridas"] += 1
            inc["detalle"] = (f"Bajamos los precios del {fecha_ar(ui['fecha'])} ({fmt(ui['cuando'])}), pero la web publicada sigue "
                              f"mostrando los del {fecha_ar(pub)}.")
            notas.append(inc["detalle"])
            if not inc["avisado"] or (ahora - dt.datetime.fromisoformat(inc["avisado"])).days >= RECORDAR_DIAS:
                t, causa, accion = titulo_y_textos(c)
                e = edad_dias(pub, ahora)
                web = (f"La web sigue mostrando los precios de sucursal del {fecha_ar(pub)}"
                       + (f" ({hace(e)})" if e is not None else "") + ". Los precios nuevos están guardados y se ven apenas se publique.")
                correos.append({"asunto": f"SuperBarato — [Crítico] {t}", "html": html_base(
                    t, inc["detalle"] + " " + causa, desde_txt(inc), web, accion,
                    [("Precios bajados", f"del {fecha_ar(ui['fecha'])}"), ("Web publicada", f"del {fecha_ar(pub)}")], inc, None)})
                inc["avisado"], inc["nivel"] = ahora.isoformat(timespec="seconds"), "crítico"
        elif pub[:10] >= str(ui["fecha"])[:10] and c in est["incidentes"]:
            inc = est["incidentes"].pop(c)
            if inc.get("avisado"):
                t, _, _ = titulo_y_textos(c)
                correos.append({"asunto": f"SuperBarato — Publicación de la web recuperada ({t.lower()})", "html": html_base(
                    "Publicación de la web recuperada", f"La web publicada ya muestra los precios del {fecha_ar(pub)}.",
                    desde_txt(inc), f"Muestra los precios de sucursal del {fecha_ar(pub)}.", "No hace falta hacer nada.",
                    [("Recuperado", fmt(ahora.isoformat()))], inc, None)})
            notas.append(f"la web publicada ya muestra los precios del {fecha_ar(pub)}")
        else:
            notas.append(f"web publicada con precios del {fecha_ar(pub)}")
    return est, correos, " · ".join(notas)


# ------------------------------------------------------------------ correos
def texto_web(corrida, ahora, est=None, causa=None):
    """Qué muestra la web mientras tanto (auditoría 18/12 · S7: el correo de provincias no sabía la fecha de la web)."""
    proc = corrida.get("proceso")
    manual = ((est or {}).get("carga_manual") or {}).get(proc, {}).get("fecha")
    partes = []
    base = corrida.get("fecha_base")
    if base:
        e = edad_dias(base, ahora)
        cuando = f"del {fecha_ar(base)} ({hace(e)})"
        a_mano = " cargados a mano" if manual and str(manual)[:10] == str(base)[:10] else ""
        if proc == "provincias":
            partes.append(f"Las provincias muestran precios{a_mano} {cuando}.")
        elif e is not None and e > DIAS_DESACTUALIZADO:
            partes.append(f"La web muestra los precios de sucursal{a_mano} {cuando} y avisa con un cartel amarillo que no son de hoy.")
        else:
            partes.append(f"La web está al día: muestra precios de sucursal{a_mano} {cuando}.")
    else:
        partes.append("En esta corrida no pudimos leer de qué fecha son los precios que muestra la web.")
    if proc == "provincias" and corrida.get("fecha_web"):
        e = edad_dias(corrida["fecha_web"], ahora)
        partes.append(f"CABA y GBA muestran precios de sucursal del {fecha_ar(corrida['fecha_web'])} ({hace(e)}).")
    if proc == "precios" and est is not None and causa:   # correo agrupado: también cómo están las provincias
        fp = est["incidentes"].get(f"{partir(causa)[0]}_provincias", {}).get("fecha_base")
        if fp:
            partes.append(f"Las provincias muestran precios del {fecha_ar(fp)} ({hace(edad_dias(fp, ahora))}).")
    if (corrida.get("pasos") or {}).get("online") == "success":
        partes.append("Los precios online de las tiendas web se actualizaron en esta corrida.")
    return " ".join(partes)


def desde_txt(inc, est=None, causa=None):
    t = f"{fmt(inc['desde'])} ({inc.get('corridas', 1)} corrida(s) con el problema)"
    if est is not None and causa:
        af = afectados(est, causa)
        if af:
            t += ". Afecta a: " + " y ".join(NOMBRE[p] for p in af)
    return t + "."


def filas_estado(corrida, codigos, ahora, est=None):
    sepa = corrida.get("sepa") or {}
    et = sepa.get("etapas", {})
    cons, desc, pr, im = (et.get(k) for k in ("consulta", "descarga", "procesamiento", "importacion"))
    tipo = tipo_consulta(cons) if cons and not cons.get("ok") else None
    if cons and cons.get("ok"):
        fuente = "disponible" + (" y actualizada" if "FUENTE_ACTUALIZADA" in codigos else "")
    elif tipo == "bloqueado_waf":
        fuente = "en línea, pero rechaza la conexión de nuestro servidor (HTTP 403, firewall detectado)"
    elif tipo == "acceso_denegado":
        fuente = "respondió \"acceso denegado\" (HTTP 403) a nuestro servidor; causa sin confirmar"
    elif cons:
        fuente = f"no se pudo comprobar desde el servidor de GitHub ({tipo})"
    else:
        fuente = "no consultada en esta corrida"
    def etq(x, ok="correcto"):
        return "no se llegó a esta etapa" if x is None else ok if x.get("ok") else "ERROR"
    proc = corrida.get("proceso")
    base = corrida.get("fecha_base")
    if im:
        act = etq(im, "correcta") + (f" (datos del {fecha_ar(im.get('fecha'))})" if im.get("ok") else "")
    elif base:
        manual = ((est or {}).get("carga_manual") or {}).get(proc, {}).get("fecha")
        act = (f"sin datos nuevos en esta corrida; la web sigue con los del {fecha_ar(base)}"
               + (" (cargados a mano)" if manual and str(manual)[:10] == str(base)[:10] else ""))
    else:
        act = "sin datos nuevos en esta corrida"
    filas = [("Fuente SEPA", fuente),
             ("Última consulta", fmt(sepa.get("fin") or sepa.get("inicio"))),
             ("Últimos datos publicados por SEPA", fecha_ar(cons.get("publicado")) if cons and cons.get("ok") else "no visible desde el servidor"),
             ("Recuperación de la información", "exitosa" if cons and cons.get("ok") and (not desc or desc.get("ok")) else etq(desc or cons, "exitosa")),
             ("Procesamiento", etq(pr) + (f" ({pr.get('precios')} precios)" if pr and pr.get("ok") else "")),
             ("Actualización de la base", act)]
    if base:
        e = edad_dias(base, ahora)
        filas.append(("Precios de las provincias en la web" if proc == "provincias" else "Precios de sucursal en la web",
                      f"del {fecha_ar(base)} ({hace(e)})"))
    if proc == "provincias" and corrida.get("fecha_web"):
        filas.append(("Precios de sucursal de CABA y GBA en la web", f"del {fecha_ar(corrida['fecha_web'])} "
                      f"({hace(edad_dias(corrida['fecha_web'], ahora))})"))
    if corrida.get("pasos"):
        filas.append(("Otros pasos", ", ".join(f"{k}: {'bien' if v == 'success' else 'falló' if v == 'failure' else 'no corrió'}"
                                               for k, v in corrida["pasos"].items())))
    return filas


def html_base(titulo, que_paso, desde, web, accion, filas, inc, enlace):
    """Correo en el mismo orden siempre: qué pasó, desde cuándo, qué hace la web, si hay que hacer algo y el detalle."""
    tabla = "".join(f"<tr><td style='padding:4px 12px 4px 0;color:#4b5a53'>{H.escape(a)}</td><td style='padding:4px 0'><b>{H.escape(str(b))}</b></td></tr>"
                    for a, b in filas)
    return (f"<p>Hola Bruno:</p><h3 style='margin:8px 0'>{H.escape(titulo)}</h3>"
            f"<p><b>Qué pasó:</b> {H.escape(que_paso)}</p>"
            f"<p><b>Desde cuándo:</b> {H.escape(desde)}</p>"
            f"<p><b>Qué hace la web mientras tanto:</b> {H.escape(web)}</p>"
            f"<p><b>¿Tenés que hacer algo?</b> {H.escape(accion)}</p>"
            f"<p style='margin-bottom:4px'><b>Detalle técnico</b></p><table style='font-size:14px;border-collapse:collapse'>{tabla}</table>"
            f"<p style='color:#4b5a53;font-size:12px'>Incidente {H.escape(inc['id'])} · desde {fmt(inc['desde'])}"
            + (f" · <a href='{enlace}'>detalle de la corrida</a>" if enlace else "") + "<br>Aviso automático de SuperBarato. "
            "Un mismo problema avisa una vez y recuerda una vez por semana; cuando se resuelva vas a recibir otro correo.</p>")


def correo_incidente(c, inc, nivel, motivo, corrida, codigos, ahora, est=None):
    t, causa, accion = titulo_y_textos(c)
    pref = {"nuevo": "", "agravado": "se agravó: ", "recordatorio": "sigue: ", "cambio": "cambió: "}[motivo]
    af = afectados(est, c) if est is not None else []
    etq = f" · {' y '.join(CORTO[p] for p in af)}" if af else ""
    asunto = f"SuperBarato — [{'Crítico' if nivel == 'crítico' else 'Aviso'}] {pref}{t}{etq}"
    return {"asunto": asunto, "html": html_base(t, f"{inc['detalle']} {causa}".strip(), desde_txt(inc, est, c),
                                               texto_web(corrida, ahora, est, c), accion, filas_estado(corrida, codigos, ahora, est),
                                               inc, corrida.get("enlace"))}


def correo_recuperado(c, inc, corrida, codigos, ahora, est=None, siguen=()):
    t, _, _ = titulo_y_textos(c)
    proc = partir(c)[1] or corrida["proceso"]
    sepa = corrida.get("sepa") or {}
    et = sepa.get("etapas", {})
    filas = [("Recuperado", fmt(ahora.isoformat())), ("Problema", t), ("Duró desde", fmt(inc["desde"]))] + filas_estado(corrida, codigos, ahora, est)
    pr, im = et.get("procesamiento") or {}, et.get("importacion") or {}
    if pr.get("precios"):
        filas.append(("Registros procesados", pr["precios"]))
    if im.get("precios"):
        filas.append(("Registros actualizados", im["precios"]))
    otros = [partir(k)[1] for k in siguen if partir(k)[1] and partir(k)[1] != proc]
    que = f"El problema ya no aparece en {NOMBRE[proc]}."
    accion = "No hace falta hacer nada."
    if otros:
        que += " " + " y ".join(NOMBRE[p] for p in otros).capitalize() + " sigue con el mismo problema (se avisa aparte cuando cambie)."
        accion = "Por esta parte, no hace falta hacer nada."
    nombre = "Actualización de precios" if proc == "precios" else "Actualización de las provincias"
    corto = t.split(" (")[0]
    return {"asunto": f"SuperBarato — {nombre} recuperada · era: {corto[0].lower() + corto[1:]}",
            "html": html_base(f"{nombre} recuperada", que, f"El problema empezó el {fmt(inc['desde'])} y se resolvió el {fmt(ahora.isoformat())}.",
                              texto_web(corrida, ahora, est), accion, filas, inc, corrida.get("enlace"))}


# ------------------------------------------------------------------ línea de comandos
def leer(ruta):
    try:
        return json.loads(Path(ruta).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def main(argv):
    modo, carpeta = argv[0], Path(argv[1])
    carpeta.mkdir(parents=True, exist_ok=True)
    ruta = carpeta / "estado.json"
    prev = leer(ruta) or {}
    opts, pasos, i = {}, {}, 2
    proceso = None
    while i < len(argv):
        a = argv[i]
        if a == "--paso":
            k, v = argv[i + 1].split("=", 1); pasos[k] = v; i += 2
        elif a.startswith("--"):
            opts[a[2:]] = argv[i + 1]; i += 2
        else:
            proceso = a; i += 1
    ahora = dt.datetime.now(dt.timezone.utc)
    if modo == "vigilar":
        est, correos, nota = vigilar(prev, ahora, leer(opts["web-meta"]) if opts.get("web-meta") else None)
        print("Vigilancia de tareas programadas:", nota)
    else:
        meta = leer(opts["meta"]) if opts.get("meta") else None
        meta_web = leer(opts["meta-web"]) if opts.get("meta-web") else None
        corrida = {"proceso": proceso, "sepa": leer(opts["sepa"]) if opts.get("sepa") else None, "pasos": pasos,
                   "fecha_base": (meta or {}).get("updated"), "fecha_web": (meta_web or meta or {}).get("updated"),
                   "control": leer(opts["control"]) if opts.get("control") else None, "enlace": opts.get("enlace")}
        est, correos, reg = evaluar(prev, corrida, ahora)
        print("Estados:", ", ".join(reg["estados"]) or "—")
        for n in reg["notas"]:
            print(" ·", n)
    enviados = []
    for c in correos:
        ok = alerta.enviar(c["asunto"], c["html"], "monitor")
        enviados.append({"cuando": ahora.isoformat(timespec="seconds"), "asunto": c["asunto"], "enviado": ok})
    est["correos"] = (est.get("correos", []) + enviados)[-100:]
    ruta.write_text(json.dumps(est, ensure_ascii=False, indent=1), encoding="utf-8")
    if not correos:
        print("Sin correos: nada nuevo que avisar.")


if __name__ == "__main__":
    main(sys.argv[1:])
