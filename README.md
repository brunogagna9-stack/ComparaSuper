# SuperBarato (superbarato.com.ar)

Comparador gratuito de precios de supermercados de Argentina, hecho con la misma base que ComparáTech (KyraNoHard):
web estática en GitHub Pages + procesos automáticos (GitHub Actions) que actualizan los datos todos los días.

> README actualizado el 18/12/2026 (auditoría 18/12 · S12) para describir cómo funciona hoy.

## Qué hace la web

Compara los precios de sucursal de **CABA y GBA** y de **las 24 provincias** (cada persona elige su provincia al entrar).
En CABA y GBA, con los datos del 17/12/2026, hay precios de **17 cadenas**: Carrefour, Carrefour Maxi, ChangoMás, Coto,
Día, Disco, Jumbo, Makro, Vea, La Coope, La Anónima, Toledo, Unicoop y los mayoristas Diarco, Maxiconsumo, Nini y
Yaguar. `data/stores.json` declara 27 comercios: los demás (por ejemplo Josimar, Dar, Diarco Barrio, Punto Mayorista,
Vital, PedidosYa y Rappi) no tienen precios porque no informan a SEPA o porque su lectura está pendiente; la web muestra
solo los que tienen precios del día.

- **Buscador y categorías**: el mismo producto en Carrefour, Coto, Día, Jumbo, Disco, Vea y ChangoMás, con precio por kilo o litro.
- **Ofertas vigentes**: 2x1, 3x2, 2da al 70%, etc., con el precio real por unidad y un aviso si sin oferta está más barato en otro lado.
- **Precio en el local y online**: a veces la tienda web (por ejemplo Coto Digital) es más barata; se suma el costo de envío.
- **Descuentos por día**: bancos, billeteras virtuales, tarjetas y clubes, con tope, mínimo, vigencia, fuente y
  **cómo hay que pagar** para que aplique (tarjeta física, QR con MODO, QR de la billetera, celular NFC, online, dentro de la app…).
- **Mis medios de pago**: cada persona marca qué tarjetas y billeteras tiene y los precios finales se calculan solo con esos.
- **¿Dónde conviene mi compra?**: arma tu lista y te dice en qué súper, qué día y con qué medio de pago sale menos, o si conviene repartirla en dos.
- **Compartir la lista** por WhatsApp, correo, texto o enlace (quien la recibe la abre con un toque).
- **Registro para recibir novedades** por correo (ver abajo).
- **Modo claro / modo oscuro** con un botón al lado del buscador.
- **Historial de precios**, **Bajaron / Subieron de precio**, **Avisarme si baja** (🔔) y aviso de **precio inusual** (posible error de carga).

## De dónde salen los datos

- **Precios y ofertas**: base oficial **SEPA / Precios Claros** (Secretaría de Comercio). Las cadenas grandes están obligadas
  a informar cada día el precio de cada producto en cada sucursal, con su código de barras. Se descarga gratis de
  `datos.produccion.gob.ar/dataset/sepa-precios`. Por eso comparamos el **mismo** producto (mismo código de barras) y no por el nombre.
- **Descuentos bancarios**: se cargan a mano en `data/promos_pago.json` (139 al 18/12/2026, ninguno de ejemplo), cada uno
  con el enlace a la página oficial y la fecha de verificación. A eso se suman las promos de MODO (`modo_fetch.py`) y los
  descuentos regionales de cada provincia (`promos_prov.py`), que se unifican al publicar (`unificar_promos.py`).
- **Precios de las provincias**: la misma base SEPA, con las sucursales de todo el país (`sepa_fetch_prov.py`).

## Cómo se actualiza todos los días

| Hora (Argentina) | Proceso (Actions) | Qué hace | Dónde guarda |
|---|---|---|---|
| 14:00 | **Actualizar precios** (`actualizar.yml`) | pruebas → SEPA de CABA y GBA → precios online → armar datos → **control** → guardar | rama `datos` |
| 15:30 | **Precios por provincia** (`beta.yml`) | SEPA de todo el país → datos y descuentos de cada provincia | rama `beta-datos` |
| al terminar cada una | **Publicar la web** (`publicar.yml`) | junta main + `datos` + `beta-datos`, rearma descuentos, **vuelve a controlar**, achica el código, controla el peso y publica | GitHub Pages |
| 16:41 | **Vigilancia diaria** (`vigilancia.yml`) | revisa la web publicada (responde, datos al día, buscador, fotos, coherencia) y si la publicación llegó | — |

GitHub suele atrasar las tareas programadas (a veces varias horas): no es una falla.

- Las ramas `datos` y `beta-datos` se **reemplazan enteras cada día** (un solo commit), así main no crece con los datos.
- **Respaldo del día anterior** (desde el 18/12/2026): antes de reemplazarlas, se guarda la versión anterior en
  `datos-ayer` y `beta-datos-ayer`. Si los datos de hoy salieron mal: **Actions → «Volver a los datos de ayer» → Run
  workflow** (elegir `datos` o `beta-datos`). La web se vuelve a publicar sola. Los datos que se sacan quedan en
  `datos-descartado` / `beta-datos-descartado`; no se borra nada.
- **Control antes de publicar** (`scripts/check_data.py`): frena si los datos están rotos (JSON ilegible, comercios o
  medios de pago desconocidos, precios inválidos, promos sin fuente, archivos de más de 80 MB) y, comparando con ayer, si
  el catálogo cae más de 30 %, si un comercio con 200 ofertas o más pierde más de la mitad o si la fecha va para atrás.
  Si un cambio grande es a propósito (por ejemplo, una cadena dejó de informar): **Actions → «Actualizar precios» → Run
  workflow → marcar «Aceptar un cambio grande en los datos»**. Cuando el control frena, la web sigue con los datos de ayer.
- **Carga manual de SEPA**: si el portal bloquea a los servidores de GitHub (pasó del 16/11 al 01/12/2026), se puede
  bajar el archivo desde un navegador y procesarlo con `python scripts/sepa_fetch.py archivo.zip`. El monitoreo detecta
  la carga y los correos dicen que la web está al día "por carga manual".

## Avisos por correo (a contacto@superbarato.com.ar)

- **Monitoreo de la actualización** (`scripts/monitor.py`, estado en la rama `monitor`): cada correo dice **qué pasó,
  desde cuándo, qué hace la web mientras tanto y si tenés que hacer algo**. Separa la fuente (portal SEPA) de los errores
  propios (procesamiento, control, guardado, pruebas). Un problema avisa una vez, recuerda una vez por semana y avisa
  cuando se resuelve. Cada proceso (precios de CABA y GBA, provincias) tiene sus propios incidentes; si los dos tienen el
  mismo problema, llega un solo correo que dice a cuáles afecta.
  - "El portal SEPA rechaza a nuestro servidor": 403 con la página del firewall del portal; el portal funciona para el público.
  - "Acceso denegado… (causa sin confirmar)": 403 sin esa firma; conviene abrir el portal desde el navegador.
  - "No responde a nuestro servidor (GitHub)": error de conexión desde GitHub; no prueba que el portal esté caído.
  - "Precios bajados pero no publicados": la vigilancia ve que la web publicada sigue con datos anteriores.
- **Publicación de la web**: el asunto distingue "Tu cambio no pasó las pruebas" (la web sigue con la versión anterior,
  no afecta a los precios) de "Los precios nuevos no se pudieron publicar". Los reintentos no repiten el correo.
- **Vigilancia diaria**: el asunto nombra lo que falló.
- Para probar sin mandar correos: `MONITOR_SIN_CORREO=1 python tests/test_monitor.py`.

## Qué se lee automáticamente y qué falta

| Fuente | Qué trae | Estado |
|---|---|---|
| SEPA minoristas (oficial) | precio en sucursal de los supermercados | listo (`sepa_fetch.py`) |
| SEPA mayoristas (oficial) | precio en sucursal de los mayoristas | listo; formato a confirmar con el primer archivo |
| Tiendas web VTEX | precio online de Carrefour, ChangoMás (Más Online), Día, Disco, Jumbo y Vea | listo (`online_fetch.py`) |
| Coto Digital | precio online de Coto | pendiente (usa otra plataforma) |
| PedidosYa Market, Rappi Turbo | precio en la app | pendiente: el precio cambia según la dirección y sus condiciones de uso pueden prohibir la lectura automática; conviene pedirles acceso como socio/afiliado |
| Descuentos con medios de pago | bancos, billeteras, tarjetas | se cargan a mano en `data/promos_pago.json` |

El costo de envío y el mínimo para envío gratis de cada tienda online están en `data/stores.json`; cada uno dice si está
`verificado` (con la página y la fecha en que se comprobó) o `estimado` (la cadena no lo publica), y la web lo muestra.

## Formularios: novedades, sugerencias, votos y avisos de precio

**Hoy** todo va a una planilla de Google a través del Apps Script de `apps-script/Codigo.gs`, publicado como aplicación web.
Su dirección está en `site/config.json → apps_script_url`. Las instrucciones están al principio de ese archivo (pestañas
Sugerencias, Votos y Novedades; para publicar una sugerencia se tilda "Aprobada"). Las cuentas de usuario y los avisos
personales usan Firebase (`site/config.json → firebase`, reglas en `firestore.rules`).

Las dos secciones que siguen describen la forma **anterior** (Formularios de Google). La web la usa solo si
`apps_script_url` queda vacío; hoy sus claves en `site/config.json` están vacías.

### Registro de novedades (forma anterior, con Formularios de Google)

1. Crear un formulario en forms.google.com con tres preguntas: *Correo* (respuesta corta), *Temas* (casillas) y *Zona* (respuesta corta).
2. En el formulario: ⋮ → «Obtener enlace prellenado», completar cualquier cosa y copiar el enlace. Ahí aparecen los nombres `entry.123456…` de cada pregunta.
3. En `site/config.json` poner:
   - `form_action`: la dirección del formulario cambiando `/viewform` por `/formResponse`
   - `campo_email`, `campo_temas`, `campo_zona`: los `entry.…` de cada pregunta
   - `sitio_url`: la dirección pública de la web (para los enlaces de las listas compartidas)
4. Las respuestas quedan en una planilla de Google. Para mandar los correos se puede usar Gmail o un servicio gratuito de newsletters.

Mientras `form_action` esté vacío, el formulario avisa que todavía no está conectado y no guarda nada.

### Sugerencias con aprobación y votos (forma anterior, con Formularios y Planillas de Google)

Las sugerencias se guardan en una planilla tuya. Solo se ven en la web las que marcás como aprobadas.

**1. Formulario de sugerencias**
- En forms.google.com crear un formulario con dos preguntas: *Sugerencia* (párrafo) y *Nombre* (respuesta corta, no obligatoria).
- Pestaña «Respuestas» → ícono de planilla → «Crear una hoja de cálculo nueva». Se crea la pestaña `Respuestas de formulario 1` con las columnas: A marca temporal, B sugerencia, C nombre.
- En esa pestaña escribir `Aprobada` en la celda D1. Seleccionar la columna D desde la fila 2 → Insertar → Casilla de verificación.

**2. Formulario de votos**
- Crear otro formulario con dos preguntas de respuesta corta: *id* y *voto*.
- En «Respuestas» → «Vincular a Hojas» → elegir **la misma planilla**. Se crea la pestaña `Respuestas de formulario 2` (A marca temporal, B id, C voto).

**3. Pestaña pública**
- Crear una pestaña nueva llamada `Publico`. En la fila 1 escribir: `id`, `fecha`, `nombre`, `texto`, `positivos`, `negativos`.
- En la fila 2 pegar estas fórmulas (están con `;` y `VERDADERO`, como las usa una planilla en español; si tu planilla está en inglés, cambiá `;` por `,` y `VERDADERO` por `TRUE`):

| Celda | Fórmula |
|---|---|
| A2 | `=IFERROR(FILTER(ROW('Respuestas de formulario 1'!A2:A);'Respuestas de formulario 1'!D2:D=VERDADERO))` |
| B2 | `=IFERROR(ARRAYFORMULA(TEXT(FILTER('Respuestas de formulario 1'!A2:A;'Respuestas de formulario 1'!D2:D=VERDADERO);"dd/mm/yyyy")))` |
| C2 | `=IFERROR(FILTER('Respuestas de formulario 1'!C2:C;'Respuestas de formulario 1'!D2:D=VERDADERO))` |
| D2 | `=IFERROR(FILTER('Respuestas de formulario 1'!B2:B;'Respuestas de formulario 1'!D2:D=VERDADERO))` |
| E2 | `=ARRAYFORMULA(IF(A2:A="";"";COUNTIFS('Respuestas de formulario 2'!B:B;A2:A;'Respuestas de formulario 2'!C:C;"positivo")))` |
| F2 | `=ARRAYFORMULA(IF(A2:A="";"";COUNTIFS('Respuestas de formulario 2'!B:B;A2:A;'Respuestas de formulario 2'!C:C;"negativo")))` |

- Archivo → Compartir → Publicar en la web → elegir solo la pestaña `Publico` y el formato «Valores separados por comas (.csv)» → Publicar. Copiar el enlace.

**4. Conectar con la web** (`site/config.json`, bloque `sugerencias`)
- En cada formulario: ⋮ → «Obtener enlace prellenado», completar algo y copiar el enlace para ver los `entry.…` de cada pregunta.
- `form_action`: dirección del formulario de sugerencias, cambiando `/viewform` por `/formResponse`.
- `campo_texto` y `campo_nombre`: los `entry.…` de *Sugerencia* y *Nombre*.
- `votos_form_action`: lo mismo para el formulario de votos.
- `campo_voto_id` y `campo_voto`: los `entry.…` de *id* y *voto*.
- `csv_publico`: el enlace del paso 3.

**Para aprobar:** tildar la casilla en la columna D. La web se actualiza sola en unos 5 minutos, que es lo que tarda Google en refrescar el CSV publicado. Para sacar una sugerencia, destildá la casilla.

Mientras `csv_publico` esté vacío, la página muestra tres sugerencias de ejemplo y no envía nada. Cada navegador puede votar una vez por sugerencia. Es un control simple: alguien insistente podría votar más de una vez.

## Fotos, links a productos y carrito online

- **Fotos de productos:** las saca `online_fetch.py` de las tiendas online que usan la plataforma VTEX (Carrefour, ChangoMás, Día, Disco, Jumbo y Vea) y las guarda en `data/imagenes.json`. Los productos que no se venden en ninguna de esas tiendas muestran un ícono de su categoría.
- **«Ver producto ↗»:** lleva a la página exacta del producto en esas tiendas. En las demás aparece «Buscar en la tienda ↗», que abre el buscador de la tienda con el nombre del producto, o nada si la cadena no tiene tienda online.
- **«Armar el carrito en…»:** en «¿Dónde conviene mi compra?», si una tienda VTEX tiene todos los productos, el botón abre esa tienda con el carrito ya cargado. El envío o retiro y el pago se eligen en la tienda.

## Comercios cerca de mí

`sepa_fetch.py` guarda en `data/sucursales.json` la ubicación de cada sucursal de CABA y GBA, tomada de la base oficial. La página la usa cuando la persona marca su ubicación con el GPS o escribe su barrio o localidad. Con eso muestra los comercios dentro del radio que elija y filtra las promos del día y los productos. La ubicación se guarda solo en ese navegador.

## Promos de MODO y bancos adheridos

Las promos de MODO llevan la lista de bancos que participan en el campo `bancos` (`MODO_BANCOS` en `scripts/promos_noviembre_2026.py`), y las de Cuenta DNI llevan Banco Provincia. Si alguien elige solo "BBVA" en Mis medios, igual ve las promos de MODO, porque las puede usar cargando su tarjeta de BBVA en MODO.

## Medición y publicidad

**Contador de visitas (GoatCounter, gratis).** Hay que crear una cuenta en goatcounter.com y poner el código elegido en `site/config.json`, en el campo `"goatcounter"`. Desde ese momento cuenta:
- las visitas a cada sección;
- los clics hacia cada tienda: `salida-producto-<comercio>` («Ver en la tienda»), `salida-buscar-<comercio>` («Buscar en la tienda») y `salida-carrito-<comercio>` («Armar el carrito»). Es el número para mostrarle a un supermercado cuánto tráfico le mandamos;
- las veces que se vio un anuncio (`publicidad-vista-<id>`) y los clics que recibió (`publicidad-clic-<id>`).

**Espacios de publicidad.** Están en el inicio, en ofertas, en descuentos por día y en la ficha de cada producto, y solo aparecen si hay un anuncio cargado. Para cargar uno, se copia `_publicidad_ejemplo` de `site/config.json` dentro de la lista `"publicidad"` y se completa así:
- `id`: un nombre corto para el anuncio;
- `lugares`: uno o varios de `inicio`, `ofertas`, `descuentos` y `ficha`;
- `titulo` y `texto`, o `imagen` (el archivo se sube a `site/img/publicidad/`);
- `link`: la página del anunciante;
- `desde` y `hasta`: las fechas en que se muestra.

Si un lugar tiene varios anuncios, se elige uno al azar. Todos llevan la etiqueta «Publicidad», que no se puede sacar.

## Logos de comercios y bancos

Hoy hay 15 logos de comercios y 28 de bancos y billeteras cargados en `site/config.json` (archivos en `site/img/logos/`).
Para sumar uno:

1. Conseguir el archivo oficial, por ejemplo del kit de prensa de cada empresa, y verificar que se pueda usar.
2. Subirlo a `site/img/logos/`, por ejemplo `site/img/logos/coto.png`. Conviene que sea cuadrado o apaisado y con fondo transparente.
3. En `site/config.json` agregarlo así: `"logos": {"coto": "img/logos/coto.png"}`. La clave es el `id` del comercio que figura en `data/stores.json`. Para bancos y billeteras se usa `"logos_medios"`, con el `id` del medio que figura en `data/promos_pago.json`.

Mientras no haya logo, se muestra un cuadradito con las iniciales del comercio.

## Estructura

```
site/                  la web (esto es lo que publica GitHub Pages)
  index.html, css/, js/ (app.js, secciones.js, asistente.js, mapa.js…)
  config.json          Apps Script, Firebase, logos, publicidad, dirección del sitio (se edita a mano)
  data/                los datos que lee la web (en la web publicada vienen de las ramas datos y beta-datos)
scripts/
  sepa_fetch.py        descarga SEPA (minoristas y mayoristas) y lo resume por cadena y producto
  sepa_fetch_prov.py   lo mismo para todas las provincias
  online_fetch.py      suma el precio online de las tiendas web VTEX
  build_data.py        arma site/data/*.json (historial, cambios de precio, categorías)
  check_data.py        controla los datos antes de guardarlos y de publicarlos (compara con ayer)
  monitor.py           decide si avisar por correo y qué decir (monitor.sh guarda su estado en la rama monitor)
  alerta.py            manda los correos (sin BREVO_API_KEY o con MONITOR_SIN_CORREO=1 solo los muestra)
  make_demo.py         genera datos de ejemplo para probar sin conexión
data/
  stores.json          cadenas que se comparan
  promos_pago.json     descuentos por medio de pago (se editan a mano)
  raw/                 lecturas de SEPA del día (en la rama datos; ver "Datos viejos en main")
.github/workflows/     actualizar, beta (provincias), publicar, vigilancia, restaurar_datos (volver a ayer) y otros
tests/                 run_tests.py (datos y scripts), test_monitor.py (avisos), *.spec.js (web, con Playwright)
```

## Datos viejos en main

En main quedaron, de antes de que los datos pasaran a la rama `datos`: `data/raw/sepa-2026-11-09.json`,
`sepa-2026-11-10.json` y `sepa-2026-11-11.json` (138,7 MB en total), un `site/data` de noviembre y `firestore-debug.log`
(120 KB, un registro de pruebas del emulador). Hoy solo sirven de punto de partida si la rama `datos` no existiera.
Desde el 18/12/2026 `.gitignore` evita que se suban lecturas nuevas de `data/raw/` y registros `*-debug.log`, pero
**estos archivos no se borraron** (hace falta tu autorización). Borrarlos achica cada descarga del repositorio, pero no el
historial de git: siguen guardados en los commits del 08/11 al 12/11. Achicar el historial requiere reescribirlo, y eso
no se hizo.

## Subirlo a GitHub

Ver **GUIA-GITHUB.md** (paso a paso).

## Probarlo en tu computadora

```
python scripts/make_demo.py
python scripts/build_data.py
cd site && python -m http.server
```
y abrir http://localhost:8000

## Correr la actualización a mano

Desde la pestaña **Actions** de GitHub, correr **Actualizar precios** (o **Precios por provincia**). Al terminar, la web
se publica sola.
