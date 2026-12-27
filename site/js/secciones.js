/* SuperBarato · secciones y herramientas que se usan poco: mapa de sucursales, Conocenos, Cómo funciona, sugerencias,
   Mi cuenta, baja de correos, escáner de códigos de barras, bienvenida y guía rápida, modo «En el súper», agendar un
   descuento, comparar productos e instalar como app. Se bajan juntas la primera vez que se abre alguna (js/app.js las
   llama con «sec»), así la carga de la web es más liviana. El código es el mismo que antes estaba en js/app.js. */
"use strict";
(() => {
/* ---------- MAPA DE SUCURSALES (Leaflet + OpenStreetMap, gratis y sin clave) ---------- */
let LF_P = null;
function cargarLeaflet() {
  if (!LF_P) LF_P = new Promise((ok, ko) => {
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "js/vendor/leaflet/leaflet.css"; document.head.appendChild(l);
    const js = src => new Promise((a, b) => { const sc = document.createElement("script"); sc.src = src; sc.onload = a; sc.onerror = b; document.head.appendChild(sc); });
    for (const css of ["js/vendor/leaflet/markercluster.css", "js/vendor/leaflet/locate.css", "js/vendor/leaflet/gesture.css"]) { const k = document.createElement("link"); k.rel = "stylesheet"; k.href = css; document.head.appendChild(k); }
    // Leaflet + agrupar puntos (Leaflet.markercluster, MIT) + "seguir mi ubicación" (Leaflet.Locate, MIT)
    js("js/vendor/leaflet/leaflet.js").then(() => Promise.all([js("js/vendor/leaflet/markercluster.js"), js("js/vendor/leaflet/locate.js"), js("js/vendor/leaflet/gesture.js").catch(() => {})])).then(() => ok(window.L), () => { LF_P = null; ko(); });
  });
  return LF_P;
}
/* fondo del mapa: OpenFreeMap (gratis, sin límites, código abierto) con MapLibre: calles en tonos suaves para que
   resalten los pines, y versión oscura en el modo oscuro. Si el celular no puede dibujarlo (sin WebGL), el de OpenStreetMap. */
let ML_P = null;
const OSM_ATR = '© <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
function webgl() { try { const c = document.createElement("canvas"); return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"))); } catch { return false; } }
async function fondoMapa(L, m) {
  const raster = () => L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
  if (!webgl()) return raster();
  try {
    // MapLibre 6 viene como módulo: se importa y se deja a mano para el puente con Leaflet
    if (!ML_P) ML_P = (async () => {
      const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "js/vendor/leaflet/maplibre-gl.css"; document.head.appendChild(css);
      const mod = await import(new URL("js/vendor/leaflet/maplibre-gl.mjs", location.href).href);
      window.maplibregl = mod.default && mod.default.Map ? mod.default : mod;
      return lib("js/vendor/leaflet/leaflet-maplibre-gl.js", null, () => L.maplibreGL);
    })().catch(e => { ML_P = null; throw e; });
    const mk = await ML_P;
    if (!mk) return raster();
    const oscuro = document.documentElement.dataset.theme === "dark";
    const capa = mk({ style: `https://tiles.openfreemap.org/styles/${oscuro ? "dark" : "positron"}`, attribution: OSM_ATR, interactive: false });
    let ok = false; capa.addTo(m);
    const gl = capa.getMaplibreMap && capa.getMaplibreMap();
    if (gl) { gl.on("load", () => { ok = true; }); gl.on("error", e => { if (!ok && e && e.error && /style|Failed to fetch/i.test(String(e.error.message || e.error))) { m.removeLayer(capa); raster(); ok = true; } }); }
    setTimeout(() => { if (!ok && m._container && m._container.isConnected) { m.removeLayer(capa); raster(); } }, 9000);   // si no cargó en 9 s
  } catch { raster(); }
}
/* pin de una sucursal: gota con la sigla de la cadena (en vez de un puntito de color) */
const pinHtml = (st, grande) => `<span class="pin${grande ? " g" : ""}" style="--c:${st.color || "#0e7a55"}"><b>${esc(st.sigla || st.name.slice(0, 2))}</b></span>`;
async function vMapa() {
  setTab("mapa");
  const marcar = MAPA.marcar; MAPA.marcar = false;
  $("#view").innerHTML = `<div class="wrap"><section class="blk first"><div class="blk-h"><h1>${ic("map")} Locales cerca</h1>
      <button class="btn sec sm" data-ubic>${ic("map-pin")} ${UBIC ? "Cambiar ubicación" : "Elegir ubicación"}</button></div>
    <p class="sub" id="mintro" style="margin:-4px 0 10px"></p>
    <div class="chips mchips" id="mchips"></div>
    <div class="mapw"><div id="mapa" class="mapa" role="region" aria-label="Mapa de locales"><div class="loading" style="padding:40px">Cargando el mapa…</div></div>
      <button type="button" class="btn sm mzona" id="mzona" hidden>${ic("search")} Buscar en esta zona</button></div>
    <div id="mlista" class="mlista" aria-live="polite"></div>
    <p class="sub" style="margin-top:8px">Mapa: <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · © colaboradores de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>. Ubicaciones de la base oficial de precios; algunas son aproximadas.</p>
  </section></div>`;
  let L;
  // el catálogo completo solo hace falta para saber cuánto sale tu carrito en cada sucursal: si no hay carrito, el mapa no lo espera
  try { [L] = await Promise.all([cargarLeaflet(), loadSuc(), Object.keys(LISTA).length ? loadProducts() : null]); } catch { $("#mapa").innerHTML = '<div class="empty">No se pudo cargar el mapa. Revisá tu conexión.</div>'; return; }
  if (!$("#mapa")) return;   // te fuiste mientras cargaba
  // cuánto sale el carrito en cada cadena (en el local, hoy)
  const items = itemsOf(LISTA), tot = {};
  if (items.length) for (const b of rankAll(items, HOY)) if (b.c === "tienda" && !b.miss.length && !(b.sid in tot)) tot[b.sid] = b.total;
  const cadenas = D.stores.filter(st => (SUC[st.id] || []).some(sucValida));
  const intro = () => { $("#mintro").innerHTML = (UBIC ? `Tu ubicación: <b>${esc(UBIC.label)}</b> (tocá el mapa o arrastrá el punto negro para cambiarla). ` : "<b>Tocá el mapa donde estás</b> para marcar tu ubicación, o usá el botón ➤. ")
    + "Tocá un local para ver la dirección" + (items.length ? " y cuánto te sale tu carrito ahí." : "."); };
  intro();
  // en CABA, sin ubicación: el centro de la ciudad (el promedio de las sucursales caía en La Matanza)
  const centro = UBIC ? [UBIC.lat, UBIC.lon] : PROV === "AR-C" ? OBELISCO : (() => { const all = cadenas.flatMap(st => SUC[st.id].filter(sucValida)); if (!all.length) return OBELISCO; return [all.reduce((a, b) => a + b[0], 0) / all.length, all.reduce((a, b) => a + b[1], 0) / all.length]; })();
  $("#mapa").innerHTML = "";
  // Con mouse (PC) la rueda acerca y aleja directo; en pantallas táctiles sigue pidiendo dos dedos para mover el mapa
  const conMouse = matchMedia("(hover: hover) and (pointer: fine)").matches;
  if (vMapa.m) { try { vMapa.m.remove(); } catch {} }   // el mapa anterior se borra (antes quedaba en memoria cada vez que se abría)
  const m = vMapa.m = L.map("mapa", { zoomControl: true, tap: true, maxZoom: 19, minZoom: 4, gestureHandling: !!window.leafletGestureHandling && !conMouse, scrollWheelZoom: true,
    gestureHandlingOptions: { duration: 1400, text: { touch: "Usá dos dedos para mover el mapa", scroll: "Usá Ctrl + rueda del mouse para acercar o alejar", scrollMac: "Usá ⌘ + rueda del mouse para acercar o alejar" } } }).setView(centro, UBIC ? 15 : PROV === "AR-C" ? 12 : 9);
  fondoMapa(L, m);

  // ---- tu ubicación: punto azul que se puede arrastrar ----
  let yo = null;
  const ponerYo = () => {
    if (yo) { m.removeLayer(yo); yo = null; }
    if (!UBIC) return;
    yo = L.marker([UBIC.lat, UBIC.lon], { draggable: true, zIndexOffset: 1000, title: "Tu ubicación (arrastrala para moverla)", keyboard: false,
      icon: L.divIcon({ className: "yo", html: "<span></span>", iconSize: [26, 26] }) }).addTo(m)
      .bindTooltip("Vos estás acá · arrastrá para mover", { direction: "top", offset: [0, -14] });
    yo.on("dragend", e => { const { lat, lng } = e.target.getLatLng(); fijarUbic(lat, lng, "punto del mapa"); });
  };
  const fijarUbic = (lat, lon, label, gps) => {
    UBIC = { lat: +lat.toFixed(5), lon: +lon.toFixed(5), label, km: (UBIC && UBIC.km) || 3, ...(gps ? { gps: true } : { mapa: true }) };
    LS.set(PK("cs_ubic"), UBIC); calcCerca(); updUbic(); ponerYo(); intro(); m.closePopup(); buscarZona(); ubicCambio();
    toast("Ubicación guardada: «Cómo llegar» sale desde acá");
  };
  ponerYo();
  // tocar el mapa: marcar mi ubicación en ese punto
  m.on("click", e => {
    // el botón se arma como elemento y se conecta directo: si tocás el mapa varias veces, cada cartel tiene el suyo
    const box = L.DomUtil.create("div", "mmb"), bt = L.DomUtil.create("button", "btn sm", box);
    bt.type = "button"; bt.innerHTML = `${ic("map-pin")} Marcar mi ubicación acá`;
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.on(bt, "click", ev => { L.DomEvent.stop(ev); m.closePopup(); fijarUbic(e.latlng.lat, e.latlng.lng, "punto del mapa"); });
    L.popup({ closeButton: true, className: "mmarca", autoPan: false }).setLatLng(e.latlng).setContent(box).openOn(m);
  });
  // botón ➤: usar la ubicación del dispositivo (y seguirla mientras caminás)
  if (L.control.locate) {
    const lc = L.control.locate({ position: "topleft", setView: "untilPanOrZoom", flyTo: true, showPopup: false, keepCurrentZoomLevel: false, initialZoomLevel: 16, drawCircle: true, drawMarker: false,
      strings: { title: "Usar mi ubicación actual" }, locateOptions: { enableHighAccuracy: true, maxZoom: 16, timeout: 20000 } }).addTo(m);
    let primera = true;
    m.on("locationfound", e => { if (primera) { primera = false; fijarUbic(e.latlng.lat, e.latlng.lng, "tu ubicación actual", true); } });
    m.on("locationerror", e => { primera = true; lc.stop(); toast(geoError(e.code), 7000); });
  }

  // ---- sucursales, agrupadas cuando están muy juntas ----
  const grupo = L.markerClusterGroup ? L.markerClusterGroup({ chunkedLoading: true, maxClusterRadius: 44, disableClusteringAtZoom: 15, showCoverageOnHover: false, spiderfyOnMaxZoom: true,
    iconCreateFunction: c => { const n = c.getChildCount(); return L.divIcon({ className: "mcl", html: `<span>${n}</span>`, iconSize: n < 10 ? [34, 34] : n < 100 ? [40, 40] : [46, 46] }); } }) : L.layerGroup();
  grupo.addTo(m);
  const capas = {}, todas = [];
  const popup = (st, b) => {
    const d = UBIC ? dist(UBIC.lat, UBIC.lon, b[0], b[1]) : null;
    return `<div class="mpop"><div class="mph">${pinHtml(st)}<b>${esc(st.name)}</b></div>${esc(b[2] || "")}${b[3] ? `, ${esc(b[3])}` : ""}${d != null ? `<br><span class="sub">a ${kmTxt(d)} de tu ubicación</span>` : ""}
      ${st.id in tot ? `<div class="mtot">Tu carrito acá: <b>${money(tot[st.id])}</b></div>` : ""}
      <a class="btn sm" target="_blank" rel="noopener" data-mapa-ir href="https://www.google.com/maps/dir/?api=1${UBIC ? `&origin=${UBIC.lat},${UBIC.lon}` : ""}&destination=${b[0]},${b[1]}">${ic("navigation")} Cómo llegar${UBIC ? "" : " (desde donde estés)"}</a></div>`;
  };
  for (const st of cadenas) {
    const g = [];
    for (const b of SUC[st.id]) {
      if (!sucValida(b)) continue;
      const mk = L.marker([b[0], b[1]], { title: `${st.name} · ${b[2] || ""}`, riseOnHover: true, icon: L.divIcon({ className: "mpin", html: pinHtml(st), iconSize: [30, 38], iconAnchor: [15, 37], popupAnchor: [0, -34] }) })
        .bindPopup(() => popup(st, b), { maxWidth: 260 });   // se arma al abrir: así usa tu ubicación actual
      mk._suc = { st, b }; g.push(mk); todas.push(mk);
    }
    capas[st.id] = g; if (!MAPA.off.has(st.id)) grupo.addLayers(g);
  }
  const chips = () => { $("#mchips").innerHTML = cadenas.map(st => `<button type="button" class="chip${MAPA.off.has(st.id) ? "" : " on"}" data-mcad="${st.id}" aria-pressed="${!MAPA.off.has(st.id)}">${pinHtml(st)}${esc(st.name)}${st.id in tot ? ` · ${money(tot[st.id])}` : ""}</button>`).join(""); };
  chips();
  $("#mchips").onclick = e => { const c = e.target.closest("[data-mcad]"); if (!c) return; const id = c.dataset.mcad; if (MAPA.off.has(id)) { MAPA.off.delete(id); grupo.addLayers ? grupo.addLayers(capas[id]) : capas[id].forEach(x => x.addTo(grupo)); } else { MAPA.off.add(id); grupo.removeLayers ? grupo.removeLayers(capas[id]) : capas[id].forEach(x => grupo.removeLayer(x)); } chips(); buscarZona(); };

  // ---- "Buscar en esta zona": la sucursal más cercana de cada cadena en lo que se ve del mapa ----
  const buscarZona = () => {
    const mz = $("#mzona"); if (!mz) return;   // ya te fuiste del mapa
    mz.hidden = true;
    const bz = m.getBounds(), c = m.getCenter(), ref = UBIC && bz.contains([UBIC.lat, UBIC.lon]) ? [UBIC.lat, UBIC.lon] : [c.lat, c.lng];
    const porCad = {};
    for (const mk of todas) {
      const { st, b } = mk._suc; if (MAPA.off.has(st.id) || !bz.contains(mk.getLatLng())) continue;
      const d = dist(ref[0], ref[1], b[0], b[1]), x = porCad[st.id] || (porCad[st.id] = { st, n: 0, best: null });
      x.n++; if (!x.best || d < x.best.d) x.best = { d, b, mk };
    }
    const filas = Object.values(porCad).sort((a, b2) => items.length && (a.st.id in tot) !== (b2.st.id in tot) ? ((b2.st.id in tot) - (a.st.id in tot)) : items.length && a.st.id in tot ? tot[a.st.id] - tot[b2.st.id] : a.best.d - b2.best.d);
    const n = filas.reduce((a, f) => a + f.n, 0);
    $("#mlista").innerHTML = !filas.length ? `<div class="empty" style="padding:18px">No hay locales en esta parte del mapa. Alejá el mapa o movelo.</div>`
      : `<h3 class="mlh">${n} ${n === 1 ? "local" : "locales"} en esta zona${items.length ? " · ordenadas por lo que te sale tu carrito" : ""}</h3>` + filas.map((f, i) => `<div class="mfila">
        ${pinHtml(f.st)}<div class="mfi"><b>${esc(f.st.name)}</b>${f.n > 1 ? ` <span class="sub">· ${f.n} en la zona</span>` : ""}<br><span class="sub">La más cercana: ${esc(f.best.b[2] || "")}${f.best.b[3] ? `, ${esc(f.best.b[3])}` : ""} · a ${kmTxt(f.best.d)}${UBIC && ref[0] === UBIC.lat ? "" : " del centro del mapa"}</span></div>
        ${f.st.id in tot ? `<div class="mft"><b>${money(tot[f.st.id])}</b><span class="sub">tu carrito</span></div>` : ""}
        <div class="mfb"><button type="button" class="btn sec sm" data-mver="${i}">Ver</button><a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1${UBIC ? `&origin=${UBIC.lat},${UBIC.lon}` : ""}&destination=${f.best.b[0]},${f.best.b[1]}">${ic("navigation")} Cómo llegar</a></div></div>`).join("");
    $$("[data-mver]").forEach(bt => bt.onclick = () => { const mk = filas[+bt.dataset.mver].best.mk; $("#mapa").scrollIntoView({ behavior: "smooth", block: "center" }); grupo.zoomToShowLayer ? grupo.zoomToShowLayer(mk, () => mk.openPopup()) : (m.setView(mk.getLatLng(), 16), mk.openPopup()); });
  };
  let auto = true;
  m.on("movestart", () => { const mz = $("#mzona"); if (!auto && mz) mz.hidden = false; });
  $("#mzona").onclick = buscarZona;
  setTimeout(() => { m.invalidateSize(); buscarZona(); auto = false; }, 150);
  if (marcar) toast("Tocá el mapa en el lugar donde estás y elegí «Marcar mi ubicación acá»", 6000);
}

/* ---------- CONOCENOS / ACERCA DE ---------- */
function vNosotros() {
  setTab("nosotros");
  const zona = enAMBA() ? "CABA y provincia de Buenos Aires" : provNombre(PROV);   // auditoría 18/12 · S11: la provincia elegida (mismo texto que la región de los datos)
  const faq = [
    ["¿Es gratis?", "Sí. No cobramos nada, no hace falta crear una cuenta y no vendemos productos: te mostramos dónde conviene y el botón «Ver» te lleva a la tienda de cada comercio." + (aporteUrl() ? " Se sostiene con aportes voluntarios de quienes la usan." : "")],
    ["¿Por qué el precio de mi local es distinto?", "Mostramos el precio más común entre los locales de cada cadena en tu provincia. Algunos locales tienen precios propios, así que puede variar un poco."],
    ["¿Los descuentos se suman entre sí?", "En general no: cada banco o billetera tiene su tope y sus condiciones. En cada descuento te decimos el tope, los días y cómo hay que pagar para que se aplique."],
    ["¿Cada cuánto se actualizan los precios?", "Todos los días. Los precios de los locales salen de la base oficial que las cadenas informan a diario."],
    ["¿Por qué en mi provincia hay pocas cadenas?", "Solo podemos mostrar las cadenas que informan sus precios a la base oficial. Los descuentos con bancos y billeteras sí están completos, aunque la cadena no informe precios."],
    ["¿Cómo cambio de provincia?", "Con el botón del mapa que está arriba, al lado de «Elegí tu ubicación». Tu carrito se guarda aparte para cada provincia."],
    ["¿Qué hacen con mis datos?", "Tu carrito, tus medios de pago y tu ubicación quedan solo en tu navegador. Más detalles en la Política de privacidad."],
  ];
  $("#view").innerHTML = `<div class="wrap legal nosotros"><section class="blk first">
    <h1>${ic("hand")} Conocenos</h1>
    <p>SuperBarato nació con una idea simple: que hacer las compras del súper cueste menos. Juntamos en un solo lugar los precios de los supermercados y mayoristas, sus ofertas y los descuentos de bancos, billeteras y tarjetas de cada día, para que sepas <b>dónde, qué día y cómo pagar</b> para gastar menos.</p>
    <p>Es un <b>proyecto independiente</b>: ${hayAfil() || Object.keys(CFG.referidos || {}).length ? "algunos enlaces a tiendas online o a billeteras son de afiliado o de invitación: si comprás o te registrás, SuperBarato puede recibir una comisión. A vos no te cuesta más, y nunca cambia los precios, el orden ni cuál es el más barato." : "no tiene relación comercial con los comercios, las apps ni los bancos que aparecen, y ningún comercio paga para salir primero."}${hayAfil() || Object.keys(CFG.referidos || {}).length ? " Ningún comercio paga para salir primero." : ""}</p>
    ${aporteUrl() ? `<div class="aporte-n"><p><b>${ic("coffee")} Apoyá el proyecto.</b> SuperBarato es gratis, sin publicidad que estorbe y sin que ningún comercio pague para salir primero. Se sostiene con aportes voluntarios: si te ayudó a ahorrar, podés invitarnos un café.</p>${aporteBtn(ic("coffee") + " Invitanos un café", "btn aporte")}</div>` : ""}
    <h2 id="s-acerca">Acerca de</h2>
    <ul>
      <li><b>Qué comparamos:</b> el mismo producto (por código de barras) en cada cadena de la provincia que elegiste (ahora: ${esc(zona)}), en el local y online.</li>
      <li><b>Dónde:</b> en las 24 provincias. Elegís la tuya al entrar y ves solo sus comercios, precios y descuentos.</li>
      <li><b>Cuánto cuesta:</b> nada. Si en algún momento hay publicidad, siempre va a estar marcada como tal y nunca cambia los precios ni el orden.</li>
    </ul>
    <h2 id="s-datos">De dónde salen los precios</h2>
    <ul>
      <li><b>Precios de los locales:</b> base oficial <b>SEPA / Precios Claros</b>, que las cadenas grandes informan al Estado nacional todos los días, local por local. Es un conjunto de datos abiertos publicado como <a href="https://datos.gob.ar/dataset/produccion-precios-claros---base-sepa" target="_blank" rel="noopener">Precios Claros – Base SEPA</a> con licencia <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener">CC BY 4.0</a>.</li>
      <li><b>Precios online:</b> los de la tienda web o app de cada comercio, sin el costo de envío.</li>
      <li><b>Descuentos con medios de pago:</b> los leemos de las páginas oficiales de cada banco, billetera o tarjeta (y de MODO, que se actualiza solo). Cada descuento dice su fuente y la fecha en que se verificó.</li>
    </ul>
    <h2 id="s-aviso">Aviso sobre precios</h2>
    <p>Mostramos el precio <b>más común</b> entre los locales de cada cadena; en tu local puede variar. Los descuentos bancarios tienen topes, días y condiciones, y no suelen sumarse entre sí: <b>verificá siempre el precio y el descuento antes de pagar</b>.</p>
    <h2 id="s-preguntas">Preguntas frecuentes</h2>
    <div class="faq">${faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div>
    <h2>Contacto</h2>
    <p>¿Encontraste un error, falta un comercio o tenés una idea? Escribinos desde <a href="#sugerencias">Contacto y sugerencias</a>.</p>
    <p class="sub">También podés leer los <a href="#legal">Términos de uso</a> y la <a href="#legal-privacidad">Política de privacidad</a>.</p>
  </section></div>`;
}

/* ---------- CÓMO FUNCIONA ---------- */
function vComo() {
  setTab("como");
  setTimeout(() => { const w = $("#cwiz"); if (w) w.onclick = () => wizard(1); });
  $("#view").innerHTML = `<div class="wrap"><section class="blk first"><div class="blk-h"><h1>ℹ️ Cómo funciona</h1></div>
      <div class="how4">
        <div class="box"><div class="n">1</div><h3>Mismo producto, de verdad</h3><p>Comparamos por código de barras, no por el nombre: la leche de 1 litro de un súper es exactamente la misma que la del otro.</p></div>
        <div class="box"><div class="n">2</div><h3>Local, online o app</h3><p>Mostramos el precio en el local y en la tienda web o app. Al armar tu compra sumamos el costo de envío. A veces online sale menos.</p></div>
        <div class="box"><div class="n">3</div><h3>Tu forma de pago cuenta</h3><p>Elegí tus bancos, billeteras y tarjetas. Te decimos el precio final y <b>cómo pagar</b> para que el descuento aplique (QR, tarjeta física, NFC…).</p></div>
        <div class="box"><div class="n">4</div><h3>Tu compra entera</h3><p>Armá tu compra y te decimos dónde, qué día y con qué medio sale menos, incluso mezclando dos comercios. Tu carrito lo mandás por WhatsApp o correo.</p></div>
      </div>
      <div class="cbtns"><button class="btn" data-tour>${ic("compass")} Ver la guía rápida</button><button class="btn sec" id="cwiz">${ic("settings")} Configurar mis preferencias</button><button class="btn sec" data-instalar>${ic("download")} Instalar como app</button></div>
      <div class="box" style="margin-top:16px"><h3>${ic("book-open")} Palabras que vas a ver</h3><dl class="glos">${Object.values(GLOS).map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join("")}</dl></div>
      <div class="box" style="margin-top:16px"><h3>¿De dónde salen los datos?</h3>
        <p class="sub">Los precios de los locales vienen de la base oficial de precios (SEPA) que las cadenas informan cada día. Los precios online, de las tiendas web de cada cadena. Los descuentos con bancos y billeteras los relevamos de las páginas oficiales y de notas periodísticas, y cada uno dice su fuente. Actualizamos todos los días: confirmá siempre antes de pagar.</p></div>
    </section></div>`;
}

/* ---------- DEJANOS TU SUGERENCIA ---------- */
/* Las sugerencias llegan a un formulario de Google; las aprobadas se publican en una hoja de cálculo pública
   que la web lee. Los votos llegan a otro formulario. Ver README → "Sugerencias". */
let VOTOS = LS.get("cs_votos", {});
const SUG_EJEMPLO = [
  { id: "e1", fecha: "2026-11-05", nombre: "Marta", texto: "Que se pueda filtrar por sucursal cercana a mi casa.", pos: 12, neg: 1 },
  { id: "e2", fecha: "2026-11-06", nombre: "", texto: "Agregar precios de verdulerías y carnicerías del barrio.", pos: 7, neg: 3 },
  { id: "e3", fecha: "2026-11-07", nombre: "Juan", texto: "Avisos por WhatsApp cuando baja un producto de mi carrito.", pos: 9, neg: 0 },
];
function parseCSV(t) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
/* backend gratis: una planilla de Google con un Apps Script publicado (ver apps-script/Codigo.gs) */
async function loadSug() {
  const cfg = CFG.sugerencias || {};
  if (API()) {
    try { const r = await fetch(API() + "?accion=sugerencias", { cache: "no-store" }).then(r => r.json()); return { demo: false, list: (r.sugerencias || []).map(x => ({ id: String(x.id), fecha: x.fecha || "", nombre: x.nombre || "", texto: x.texto || "", pos: +x.positivos || 0, neg: +x.negativos || 0 })) }; }
    catch { return { demo: false, error: true, list: [] }; }
  }
  if (!cfg.csv_publico) return { demo: true, list: SUG_EJEMPLO.map(s => ({ ...s })) };
  try {
    const rows = parseCSV(await fetch(cfg.csv_publico, { cache: "no-store" }).then(r => r.text()));
    const h = rows.shift().map(x => nrm(x.trim()));
    const col = n => h.indexOf(n);
    return { demo: false, list: rows.filter(r => r[col("id")]).map(r => ({ id: r[col("id")], fecha: r[col("fecha")] || "", nombre: r[col("nombre")] || "", texto: r[col("texto")] || "", pos: +r[col("positivos")] || 0, neg: +r[col("negativos")] || 0 })) };
  } catch { return { demo: false, error: true, list: [] }; }
}
async function vSugerencias() {
  setTab("sugerencias");
  const cfg = CFG.sugerencias || {};
  $("#view").innerHTML = `<div class="wrap"><section class="blk">
    <div class="toolbar"><div><h1>${ic("message-circle")} Dejanos tu sugerencia</h1><span class="sub">¿Qué le falta a la página? Las sugerencias se publican después de revisarlas, y todos pueden votarlas.${(CFG.responsable || {}).email ? ` ¿Preferís escribirnos en privado? <a href="mailto:${esc(CFG.responsable.email)}">${esc(CFG.responsable.email)}</a>` : ""}</span></div></div>
    <div class="sggrid">
      <form class="box nform" id="sform" novalidate><h3>Nueva sugerencia</h3>
        <label class="fl">Tu idea<textarea id="stxt" maxlength="500" rows="5" placeholder="Por ejemplo: que se pueda ordenar por precio por kilo en el carrito"></textarea></label>
        <label class="fl">Tu nombre (opcional, se publica)<input type="text" id="snom" maxlength="40" autocomplete="given-name"></label>
        <div class="sub">Antes de publicarla la revisamos. No publiques datos personales.</div>
        <div class="ferr" id="serr" role="alert"></div>
        <button class="btn" type="submit">Enviar sugerencia</button></form>
      <div><div class="blk-h"><h3 style="margin:0">Sugerencias publicadas</h3><select class="sel" id="ssort" aria-label="Ordenar"><option value="votos">Más votadas</option><option value="nuevas">Más nuevas</option></select></div>
        <div id="slist"><div class="sub">Cargando…</div></div></div>
    </div></section></div>`;
  const data = await loadSug();
  if (!$("#ssort")) return;   // te fuiste de la página mientras cargaba
  const draw = () => {
    const list = [...data.list].sort($("#ssort").value === "nuevas" ? (a, b) => b.fecha.localeCompare(a.fecha) : (a, b) => (b.pos - b.neg) - (a.pos - a.neg));
    $("#slist").innerHTML = (data.demo ? `<div class="note" style="margin-bottom:10px">Ejemplos de cómo se van a ver. Las sugerencias reales aparecen cuando conectes la planilla (ver README).</div>` : "")
      + (data.error ? `<div class="warn">No se pudieron cargar las sugerencias. Probá más tarde.</div>` : "")
      + (list.map(s => `<div class="sug"><p>${esc(s.texto)}</p><div class="sub">${s.nombre ? esc(s.nombre) + " · " : ""}${esc(s.fecha.split("-").reverse().join("/"))}</div>
          <div class="votes"><button class="vote${VOTOS[s.id] === 1 ? " on" : ""}" data-vote="${esc(s.id)}|1" aria-label="Apoyar">${ic("thumbs-up")} <b>${s.pos + (VOTOS[s.id] === 1 ? 1 : 0)}</b></button>
          <button class="vote neg${VOTOS[s.id] === -1 ? " on" : ""}" data-vote="${esc(s.id)}|-1" aria-label="No hace falta">${ic("thumbs-down")} <b>${s.neg + (VOTOS[s.id] === -1 ? 1 : 0)}</b></button></div></div>`).join("") || (data.error ? "" : `<div class="empty">Todavía no hay sugerencias publicadas. ¡Dejá la primera!</div>`));
    $$("[data-vote]").forEach(b => b.onclick = async () => {
      const [id, v] = b.dataset.vote.split("|");
      if (VOTOS[id]) { toast("Ya votaste esta sugerencia"); return; }
      VOTOS[id] = +v; LS.set("cs_votos", VOTOS); draw();
      if (API() && !data.demo) {
        let r = false;   // auditoría 18/12 · S9: si no se guardó, el voto se saca para poder volver a votar
        try { r = await apiPost({ tipo: "voto", id, voto: v === "1" ? "positivo" : "negativo" }); toast(envioMsg(r, "¡Gracias por votar!"), r ? 2500 : 6000); } catch (e) { toast(e.aviso || "No se pudo registrar el voto"); }
        if (r === false) { delete VOTOS[id]; LS.set("cs_votos", VOTOS); draw(); }
      } else if (cfg.votos_form_action && !data.demo) {
        const fd = new FormData(); fd.append(cfg.campo_voto_id, id); fd.append(cfg.campo_voto, v === "1" ? "positivo" : "negativo");
        try { await fetch(cfg.votos_form_action, { method: "POST", mode: "no-cors", body: fd }); toast(envioMsg(null)); } catch { toast("No se pudo registrar el voto"); }   // S9: un formulario de Google no deja confirmar
      } else toast(data.demo ? "Voto de prueba (no se guarda)" : "¡Gracias por votar!");
    });
  };
  $("#ssort").onchange = draw; draw();
  $("#sform").onsubmit = async e => {
    e.preventDefault();
    const txt = $("#stxt").value.trim(), err = $("#serr");
    if (txt.length < 10) { err.textContent = "Contanos un poco más (al menos 10 letras)."; return; }
    if (API()) {
      const bt = $("#sform [type=submit]"); if (bt) bt.disabled = true;   // auditoría 18/12 · S9: un solo envío a la vez y la respuesta real
      try { const r = await apiPost({ tipo: "sugerencia", texto: txt.slice(0, 1000), nombre: $("#snom").value.trim().slice(0, 60) });
        if (r === false) err.textContent = envioMsg(r); else $("#sform").innerHTML = r ? `<h3>${ic("circle-check")} ¡Gracias!</h3><p>Recibimos tu sugerencia. Cuando la revisemos va a aparecer en la lista para que otros la voten.</p>` : `<h3>${ic("send")} Enviada</h3><p>${envioMsg(r)}</p>`; }
      catch (e) { err.textContent = e.aviso || "No se pudo enviar. Revisá tu conexión y probá de nuevo."; }
      if (bt && bt.isConnected) bt.disabled = false;
      return;
    }
    if (!cfg.form_action) { err.innerHTML = ic("settings") + " El envío de sugerencias todavía no está conectado (prototipo): falta configurar el formulario en <code>config.json</code>. Tu sugerencia <b>no</b> se envió."; return; }
    const fd = new FormData(); fd.append(cfg.campo_texto, txt); if (cfg.campo_nombre) fd.append(cfg.campo_nombre, $("#snom").value.trim());
    try { await fetch(cfg.form_action, { method: "POST", mode: "no-cors", body: fd }); $("#sform").innerHTML = `<h3>${ic("send")} Enviada</h3><p>${envioMsg(null)}</p>`; }   // S9: un formulario de Google no deja confirmar
    catch { err.textContent = "No se pudo enviar. Revisá tu conexión y probá de nuevo."; }
  };
}

/* ---------- Mi cuenta: qué correos recibir, productos marcados, cerrar sesión y borrar la cuenta ---------- */
function vCuenta() {
  setTab("cuenta");
  const u = Cuenta.user, d = Cuenta.doc || {};
  if (!Cuenta.activa()) { $("#view").innerHTML = `<div class="wrap"><section class="blk first"><h1>Mi cuenta</h1><p>Muy pronto vas a poder crear tu cuenta.</p></section></div>`; return; }
  if (!u) {
    $("#view").innerHTML = `<div class="wrap"><section class="blk first cuenta"><h1>${ic("user")} Mi cuenta</h1>
      <p>Con una cuenta gratis podés:</p><ul class="ok-list"><li>${ic("bell")} Marcar productos y enterarte cuando bajan de precio.</li><li>${ic("mail")} Recibir por correo las ofertas de la semana, si querés.</li><li>${ic("smartphone")} Ver tus productos marcados desde el celular o la computadora.</li></ul>
      <p>Vos elegís qué correos recibir, y lo podés cambiar cuando quieras.</p>
      <div class="sbtns"><button class="btn" id="cu-crear">Crear cuenta</button><button class="btn sec" id="cu-ing">Ingresar</button></div></section></div>`;
    $("#cu-crear").onclick = () => Cuenta.abrir({ modo: "crear" });
    $("#cu-ing").onclick = () => Cuenta.abrir({ modo: "ingresar" });
    if (LS.get("cs_sesion", false) && !vCuenta.esperando) { vCuenta.esperando = true; Cuenta.cargar().then(() => { vCuenta.esperando = false; if (location.hash === "#cuenta") vCuenta(); }).catch(() => {}); }
    return;
  }
  const google = u.providerData.some(x => x.providerId === "google.com");
  const ids = Object.keys(AVISOS), { bajaron } = refreshAvisos();
  $("#view").innerHTML = `<div class="wrap"><section class="blk first cuenta"><h1>${ic("user")} Mi cuenta</h1>
    <p>Ingresaste como <b>${esc(u.email)}</b>${google ? " (con Google)" : ""}.</p>
    ${u.emailVerified ? "" : `<div class="note">${ic("mail")} <b>Confirmá tu correo</b> para que te podamos escribir: te mandamos un enlace a ${esc(u.email)}. Revisá también Spam o Promociones.
      <div class="sbtns" style="margin-top:8px"><button class="btn sm sec" id="cu-reenv">Mandar el correo de nuevo</button><button class="btn sm sec" id="cu-ya">Ya lo confirmé</button></div></div>`}
    <h2>${ic("mail")} Qué querés recibir por correo</h2>
    <label class="sw"><input type="checkbox" id="cu-sem" ${d.semanal ? "checked" : ""}><span><b>Ofertas de la semana</b><br><span class="sub">Los lunes: lo que bajó, las mejores promos y qué banco o billetera conviene cada día.</span></span></label>
    <label class="sw"><input type="checkbox" id="cu-baj" ${d.bajas ? "checked" : ""}><span><b>Avisos de baja de precio</b><br><span class="sub">Un correo cuando baja un producto que marcaste con la campanita (como máximo uno por día).</span></span></label>
    <label class="sw"><input type="checkbox" id="cu-pro" ${d.promos ? "checked" : ""}><span><b>Promociones bancarias del día</b><br><span class="sub">Cada mañana: los descuentos de hoy ${FAV.size ? `en <b>tus ${FAV.size} comercios</b>` : "en los súper de tu zona"}, ${MEDIOS ? `con <b>tus ${MEDIOS.length} medios de pago</b>` : "de todos los bancos y billeteras"}. <a href="#" data-medios>${MEDIOS ? "Cambiar mis medios" : "Elegir mis medios"}</a></span></span></label>
    <p class="sub" id="cu-est" role="status"></p>
    <h2>${ic("bell")} Productos que seguís${enAMBA() ? "" : ` en ${esc(provNombre(PROV))}`}</h2>
    ${ids.length ? `<p>${ids.length} producto${ids.length > 1 ? "s" : ""}${bajaron.length ? ` · <b class="okc">${bajaron.length} bajaron</b>` : ""}. <button class="linkbtn" id="cu-av">Ver la lista</button></p>`
      : `<p class="sub">Todavía no marcaste ninguno. Abrí un producto y tocá «Avisarme si baja».</p>`}
    <h2>Tu cuenta</h2>
    <div class="sbtns"><button class="btn sec" id="cu-salir">Cerrar sesión</button><button class="btn sec peligro" id="cu-borrar">Borrar mi cuenta</button></div>
    <p class="sub">Si borrás la cuenta, eliminamos tu correo, tus preferencias y tus productos marcados. Más detalles en la <a href="#legal-privacidad">política de privacidad</a>.</p>
  </section></div>`;
  const est = $("#cu-est");
  const pref = async () => { est.textContent = "Guardando…"; try { await Cuenta.guardar({ semanal: $("#cu-sem").checked, bajas: $("#cu-baj").checked, promos: $("#cu-pro").checked, medios: MEDIOS || [], zona: Cuenta.zona() }); est.textContent = ""; toast("Guardado"); } catch { est.textContent = "No se pudo guardar. Revisá tu conexión y probá de nuevo."; } };
  $("#cu-sem").onchange = pref; $("#cu-baj").onchange = pref; $("#cu-pro").onchange = pref;
  if ($("#cu-av")) $("#cu-av").onclick = modalAvisos;
  if ($("#cu-reenv")) $("#cu-reenv").onclick = () => Cuenta.reenviar().catch(() => toast("Esperá un momento antes de pedirlo de nuevo"));
  if ($("#cu-ya")) $("#cu-ya").onclick = async () => { await Cuenta.recargar().catch(() => {}); if (!Cuenta.user.emailVerified) toast("Todavía no figura confirmado. Abrí el enlace del correo y probá de nuevo.", 4000); };
  $("#cu-salir").onclick = () => Cuenta.salir();
  $("#cu-borrar").onclick = () => {
    openModal(`<h2>¿Borrar tu cuenta?</h2><p>Vamos a eliminar tu correo, tus preferencias y los productos que seguís. No se puede deshacer.</p>
    <div class="mfoot"><button class="btn sec sm" data-close>Cancelar</button><button class="btn peligro" id="cu-sib">Sí, borrar mi cuenta</button></div>`);
    $("#cu-sib").onclick = async () => { try { if (await Cuenta.borrar()) { closeModal(); location.hash = "#inicio"; } } catch { toast("No se pudo borrar. Probá de nuevo en un momento."); } };
  };
}

/* baja con un clic desde un correo (#baja?u=<cuenta>&t=<clave>&q=semanal|bajas|promos|todo): no hace falta iniciar sesión */
async function vBaja(qs) {
  setTab("cuenta");
  const q = new URLSearchParams(qs), uid = q.get("u") || "", tok = q.get("t") || "", que = q.get("q") || "todo";
  const nombre = { semanal: "las ofertas de la semana", bajas: "los avisos de baja de precio", promos: "las promociones bancarias del día", todo: "ningún correo" }[que] || "estos correos";
  const pinta = (h) => { $("#view").innerHTML = `<div class="wrap"><section class="blk first cuenta"><h1>${ic("mail")} Dejar de recibir correos</h1>${h}</section></div>`; };
  const fb = (CFG && CFG.firebase) || (await fetch("config.json").then(r => r.json()).catch(() => ({}))).firebase;
  if (vBaja.hecho === qs) return; vBaja.hecho = qs;
  if (!/^[\w-]{10,64}$/.test(uid) || !/^[\w-]{16,64}$/.test(tok) || !fb) { pinta(`<p>El enlace está incompleto. Podés cambiar qué correos recibís desde <a href="#cuenta">Mi cuenta</a>.</p>`); return; }
  pinta(`<p>Procesando…</p>`);
  const campos = { bajaUsado: { stringValue: tok } };
  if (que === "semanal" || que === "todo") campos.semanal = { booleanValue: false };
  if (que === "bajas" || que === "todo") campos.bajas = { booleanValue: false };
  if (que === "promos" || que === "todo") campos.promos = { booleanValue: false };
  const url = `https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/(default)/documents/usuarios/${uid}?` + Object.keys(campos).map(k => "updateMask.fieldPaths=" + k).join("&") + "&currentDocument.exists=true";
  try {
    if (!CFG.firebase) CFG = { ...CFG, firebase: fb };
    const ac = await Cuenta.tokenAC().catch(() => null);
    const r = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json", ...(ac ? { "X-Firebase-AppCheck": ac } : {}) }, body: JSON.stringify({ fields: campos }) });
    if (!r.ok) throw new Error(r.status);
    pinta(`<p>${ic("circle-check")} Listo: ya no vas a recibir ${que === "todo" ? "ningún correo de SuperBarato" : esc(nombre)}.</p>
      <p class="sub">Si fue un error, o querés elegir otros correos, entrá a <a href="#cuenta">Mi cuenta</a>.</p>`);
  } catch { pinta(`<p>No pudimos procesar la baja con este enlace (puede haber vencido). Entrá a <a href="#cuenta">Mi cuenta</a> para elegir qué correos recibir, o escribinos a <a href="mailto:contacto@superbarato.com.ar">contacto@superbarato.com.ar</a> y lo hacemos nosotros.</p>`); }
}

/* ---------- ESCANEAR CÓDIGO DE BARRAS (cámara o foto) ---------- */
const SCAN = { stream: null, timer: null, reader: null, ses: 0, parado: 0, leido: false, vigia: null };
function findEan(code) {
  const c = String(code || "").replace(/\D/g, ""); if (!c) return null;
  const k = c.replace(/^0+/, "");
  return BY[c] || BY[c.padStart(13, "0")] || BY[c.padStart(14, "0")] || D.products.find(p => p.id.replace(/^0+/, "") === k) || null;
}
let ZX_P = null;
const loadZX = () => ZX_P || (ZX_P = new Promise((ok, ko) => { const s = document.createElement("script"); s.src = "js/vendor/zxing.min.js"; s.onload = () => ok(window.ZXing); s.onerror = ko; document.head.appendChild(s); }));
/* lector de códigos de barras rápido para los navegadores que no traen uno (iPhone, Firefox):
   zxing-wasm (licencia MIT), en js/vendor/zxing-wasm/. Se baja solo la primera vez que escaneás. */
let ZW_P = null;
const loadZW = () => ZW_P || (ZW_P = new Promise((ok, ko) => {
  const s = document.createElement("script"); s.src = "js/vendor/zxing-wasm/zxing-reader.js";
  s.onload = async () => {
    try {
      await window.ZXingWASM.prepareZXingModule({ overrides: { locateFile: (path, pre) => (path.endsWith(".wasm") ? new URL("js/vendor/zxing-wasm/" + path, location.href).href : pre + path) }, fireImmediately: true });
      ok(window.ZXingWASM);
    } catch (e) { ZW_P = null; ko(e); }
  };
  s.onerror = () => { ZW_P = null; ko(); }; document.head.appendChild(s);
}));
const ZW_OPC = { formats: ["EAN13", "EAN8", "UPCA", "UPCE"], tryHarder: true, maxNumberOfSymbols: 1 };
async function leerZW(img) { const ZW = await loadZW(); const r = await ZW.readBarcodes(img, ZW_OPC); return r && r[0] && r[0].isValid !== false ? r[0].text : null; }
async function nativeDetector() {
  if (!("BarcodeDetector" in window)) return null;
  try { const f = await BarcodeDetector.getSupportedFormats(); const want = ["ean_13", "ean_8", "upc_a", "upc_e"].filter(x => f.includes(x)); return want.length ? new BarcodeDetector({ formats: want }) : null; } catch { return null; }
}
function scanStop() {
  SCAN.ses++;   // cualquier pedido de cámara que todavía esté en camino queda anulado
  clearInterval(SCAN.timer); SCAN.timer = null; clearTimeout(SCAN.vigia);
  if (SCAN.reader) { try { SCAN.reader.reset(); } catch {} SCAN.reader = null; }
  if (SCAN.stream) { SCAN.stream.getTracks().forEach(t => t.stop()); SCAN.stream = null; SCAN.parado = Date.now(); }
  const v = $("#scanv"); if (v) { try { v.pause(); } catch {} v.srcObject = null; }
}
async function scanFound(code) {
  if (SCAN.leido) return; SCAN.leido = true;   // el mismo código puede leerse dos veces seguidas: se usa una sola
  scanStop(); await loadProducts();
  const p = findEan(code);
  if (p) { closeModal(); openProduct(p.id); toast(`Código ${code}`); return; }
  SCAN.leido = false;
  const m = $("#scanmsg"); if (m) m.innerHTML = `No encontramos el código <b>${esc(code)}</b> entre los productos comparados. Probá <a href="#buscar" data-close>buscarlo por nombre</a>.`;
}
async function modalScan() {
  openModal(`<h2>${ic("camera")} Escanear código de barras</h2>
    <p class="sub">Apuntá la cámara al código de barras del producto (las rayitas con números) y te mostramos dónde está más barato.</p>
    <div class="scanbox"><video id="scanv" playsinline muted></video><div class="scanframe"></div></div>
    <p class="sub" id="scanmsg" role="status" style="min-height:22px;margin:8px 0">Pidiendo permiso para usar la cámara…</p>
    <div class="scanalt">
      <label class="btn sec sm" for="scanfile">${ic("image")} Usar una foto del código</label>
      <input id="scanfile" type="file" accept="image/*" capture="environment" hidden>
      <form id="scanman" class="scanman"><input class="inp" id="scancode" inputmode="numeric" pattern="[0-9]*" placeholder="o escribí los números" aria-label="Número del código de barras"><button class="btn sm">Buscar</button></form>
    </div>
    <p class="sub" style="margin:12px 0 0">${ic("receipt")} ¿Tenés el ticket de tu última compra? <a href="#" data-ticket>Calculá cuánto te hubieras ahorrado</a></p>`);
  const v = $("#scanv"), msg = $("#scanmsg");
  $("#scanman").onsubmit = e => { e.preventDefault(); const c = $("#scancode").value.replace(/\D/g, ""); if (c.length >= 8) scanFound(c); else msg.textContent = "El código tiene que tener al menos 8 números."; };
  $("#scanfile").onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    scanStop(); msg.textContent = "Buscando el código en la foto…";
    try {
      const det = await nativeDetector();
      if (det) { const r = await det.detect(await createImageBitmap(f)); if (r[0]) return scanFound(r[0].rawValue); }
      let t = null;
      try { t = await leerZW(f); } catch {}
      if (t) return scanFound(t);
      const ZX = await loadZX(), url = URL.createObjectURL(f);   // respaldo: el lector anterior
      try { const r = await new ZX.BrowserMultiFormatReader().decodeFromImageUrl(url); return scanFound(r.getText()); } finally { URL.revokeObjectURL(url); }
    } catch { msg.textContent = "No encontramos un código de barras en la foto. Sacala de cerca, derecha y con buena luz, que se vean las rayitas y los números."; }
  };
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg.textContent = "Tu navegador no deja usar la cámara acá. Usá una foto del código o escribí los números."; return; }
  SCAN.leido = false;
  camara(v, msg);
}
/* abre la cámara para esta ventana del escáner. Cada apertura tiene su número (SCAN.ses): si mientras tanto
   se cerró o se abrió otra, la cámara que llega tarde se apaga enseguida y no queda tomada. */
async function camara(v, msg, intento = 0) {
  scanStop(); const ses = SCAN.ses;
  const vivo = () => ses === SCAN.ses && !$("#modal").hidden && $("#scanv") === v;
  // el celular tarda un momento en soltar la cámara anterior: si se cerró hace muy poco, se espera
  const espera = 450 - (Date.now() - SCAN.parado); if (espera > 0) await new Promise(r => setTimeout(r, espera));
  if (!vivo()) return;
  let st;
  try {
    st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
  } catch (err) {
    if (!vivo()) return;
    if (err && (err.name === "NotReadableError" || err.name === "AbortError" || err.name === "TrackStartError") && intento < 2) { msg.textContent = "Abriendo la cámara…"; SCAN.parado = Date.now(); return camara(v, msg, intento + 1); }
    msg.textContent = err && err.name === "NotAllowedError" ? "No diste permiso para usar la cámara. Podés usar una foto del código o escribir los números." : "No pudimos abrir la cámara. Usá una foto del código o escribí los números.";
    return;
  }
  if (!vivo()) { st.getTracks().forEach(t => t.stop()); SCAN.parado = Date.now(); return; }
  SCAN.stream = st;
  try { v.srcObject = st; await v.play(); } catch {}
  if (!vivo()) return;
  msg.textContent = "Buscando un código…";
  // vigía: si en 2,5 segundos la imagen sigue negra (sin cuadros), se reabre la cámara sola (hasta 2 veces)
  const t0 = v.currentTime;
  SCAN.vigia = setTimeout(() => { if (vivo() && (!v.videoWidth || v.readyState < 2 || v.currentTime === t0) && intento < 2) { msg.textContent = "Reiniciando la cámara…"; camara(v, msg, intento + 1); } }, 2500);
  st.getVideoTracks().forEach(t => t.addEventListener("ended", () => { if (vivo() && intento < 2) camara(v, msg, intento + 1); }));
  try {
    const det = await nativeDetector();
    if (!vivo()) return;
    if (det) {
      SCAN.timer = setInterval(async () => { if (!vivo()) return; try { const r = await det.detect(v); if (r[0] && vivo()) scanFound(r[0].rawValue); } catch {} }, 250);
    } else if (await loadZW().then(() => true, () => false)) {
      if (!vivo()) return;
      // cuadro por cuadro de la cámara, ~6 veces por segundo, recortando el centro (donde está el recuadro)
      const cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
      let ocupado = false;
      SCAN.timer = setInterval(async () => {
        if (!vivo() || ocupado || !v.videoWidth) return; ocupado = true;
        try {
          const w = v.videoWidth, h = v.videoHeight, cw = Math.round(w * 0.8), ch = Math.round(h * 0.5);
          cv.width = cw; cv.height = ch; cx.drawImage(v, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, cw, ch);
          const t = await leerZW(cx.getImageData(0, 0, cw, ch));
          if (t && vivo()) scanFound(t);
        } catch {} finally { ocupado = false; }
      }, 160);
    } else {
      const ZX = await loadZX(); if (!vivo()) return;
      const hints = new Map(); hints.set(ZX.DecodeHintType.POSSIBLE_FORMATS, [ZX.BarcodeFormat.EAN_13, ZX.BarcodeFormat.EAN_8, ZX.BarcodeFormat.UPC_A, ZX.BarcodeFormat.UPC_E]);
      SCAN.reader = new ZX.BrowserMultiFormatReader(hints);
      SCAN.reader.decodeFromStream(st, v, r => { if (r && vivo()) scanFound(r.getText()); });
    }
  } catch { if (vivo()) msg.textContent = "No pudimos usar el lector. Usá una foto del código o escribí los números."; }
}
/* si salís de la página (otra app usó la cámara) y volvés con el escáner abierto, se reabre la cámara */
document.addEventListener("visibilitychange", () => {
  const v = $("#scanv"), msg = $("#scanmsg");
  if (document.visibilityState === "visible" && v && msg && !$("#modal").hidden && (!SCAN.stream || SCAN.stream.getVideoTracks().every(t => t.readyState === "ended"))) camara(v, msg);
});

/* ---------- bienvenida y configuración en 3 preguntas ---------- */
function modalBienvenida() {
  LS.set("cs_bienvenida", 1);
  openModal(`<div class="wel"><div class="wic">${ic("hand")}</div><h2>¡Bienvenido a SuperBarato!</h2>
    <p>Compará el mismo producto en ${D.stores.length} supermercados y mayoristas, con sus ofertas y los descuentos de tu banco o billetera según el día.</p>
    <p class="sub">Si contestás 3 preguntas (menos de un minuto), te mostramos los precios y descuentos que te sirven a vos.</p>
    <div class="wbtns"><button class="btn" id="wconf">${ic("settings")} Configurar en 3 preguntas</button><button class="btn sec" id="wtour">${ic("compass")} Ver la guía rápida</button><button class="btn sec" type="button" data-letra>${ic("search")} Agrandar la letra</button><button class="linkbtn" data-close>Ahora no</button></div></div>`);
  $("#wconf").onclick = () => wizard(1);
  $("#wtour").onclick = () => { closeModal(); startTour(); };
}
async function wizard(paso) {
  const head = n => `<div class="wsteps">${[1, 2, 3].map(i => `<span class="${i === n ? "on" : i < n ? "ok" : ""}">${i < n ? "✓" : i}</span>`).join("")}</div>`;
  if (paso === 1) {
    const sel = new Set(MEDIOS || []);
    const grupos = Object.entries(P.tipos).filter(([k]) => k !== "general").map(([k, v]) => [v, P.medios.filter(m => m.tipo === k && !deOtraProv(m, sel)).sort((a, b) => a.name.localeCompare(b.name, "es"))]).filter(g => g[1].length);
    const otras = P.medios.filter(m => deOtraProv(m, sel)).sort((a, b) => a.name.localeCompare(b.name, "es"));
    const fila = ms => `<div class="wchips">${ms.map(m => `<label class="wchip"><input type="checkbox" value="${m.id}" ${sel.has(m.id) ? "checked" : ""}>${medioBadge(m)}<span>${esc(m.name)}</span></label>`).join("")}</div>`;
    openModal(`${head(1)}<h2>1. ¿Con qué pagás?</h2><p class="sub">Marcá tus bancos, billeteras, tarjetas y clubes. Te mostramos los precios con <b>tus</b> descuentos. Si no sabés, seguí sin marcar nada.</p>
      ${grupos.map(([t, ms]) => `<h4 class="mg">${esc(t)}</h4>${fila(ms)}`).join("")}${otrasProv(otras, fila)}
      <div class="mfoot"><button class="btn sec sm" data-close>Salir</button><button class="btn" id="wnext">Siguiente →</button></div>`);
    $("#wnext").onclick = () => { const v = $$("#modal input:checked").map(i => i.value); MEDIOS = v.length ? v : null; LS.set("cs_medios", MEDIOS); medioCuenta(); $("#mdot").hidden = !MEDIOS; wizard(2); };
  } else if (paso === 2) {
    const Z = await zonasProv(), { nombres } = Z;
    openModal(`${head(2)}<h2>2. ¿Por dónde comprás?</h2><p class="sub">Así te mostramos primero los comercios que tenés cerca. Queda guardado solo en este navegador.</p>
      <button class="btn" id="wgps" style="width:100%;justify-content:center;margin:6px 0 12px">${ic("locate-fixed")} Usar mi ubicación actual</button>
      <label class="flbl" for="wzona">O elegí tu barrio o localidad${PROV ? ` de ${esc(provNombre(PROV))}` : ""}</label>
      <div class="zwrap"><input class="inp" id="wzona" placeholder="Ej.: ${esc(Z.ej)}…" autocomplete="off" value="${UBIC && !UBIC.gps && !UBIC.mapa ? esc(UBIC.label) : ""}"></div>
      <p class="sub" id="wmsg" style="min-height:20px;margin:8px 0 0">${UBIC ? `Ya tenés marcada: <b>${esc(UBIC.gps ? "tu ubicación actual" : UBIC.label)}</b>.` : ""}</p>
      <div class="mfoot"><button class="btn sec sm" id="wback">← Atrás</button><button class="btn" id="wnext">Siguiente →</button></div>`);
    zonaPicker($("#wzona"), nombres);
    const fijar = u => { UBIC = u; LS.set(PK("cs_ubic"), UBIC); loadSuc().then(() => { calcCerca(); updUbic(); ubicCambio(false); }); };
    $("#wback").onclick = () => wizard(1);
    $("#wgps").onclick = () => {
      $("#wmsg").textContent = "Buscando tu ubicación… (puede tardar unos segundos)";
      pedirUbicacion(pos => { if (!Z.enProv(pos.coords.latitude, pos.coords.longitude)) { $("#wmsg").innerHTML = `Tu ubicación actual está fuera de <b>${esc(provNombre(PROV))}</b>. Elegí una localidad de la lista (o cambiá de provincia con el botón del mapa, arriba).`; return; } fijar({ lat: pos.coords.latitude, lon: pos.coords.longitude, label: "tu ubicación actual", km: 3, gps: true }); $("#wmsg").innerHTML = `✓ Listo: ${Object.keys(CERCA || {}).length} comercios a menos de 3 km.`; },
        code => { $("#wmsg").textContent = geoError(code) + " También podés escribir tu barrio o localidad."; });
    };
    $("#wnext").onclick = () => {
      const v = $("#wzona").value.trim();
      if (v) {
        const k = Z.buscar(v);
        if (!k) { $("#wmsg").textContent = `«${v}» no es una localidad de ${provNombre(PROV) || "tu provincia"} con comercios cargados. Elegila de la lista o dejalo vacío.`; return; }
        fijar({ ...Z.centro(k), label: k, km: 3 });
      }
      wizard(3);
    };
  } else {
    const cerca = CERCA ? Object.keys(CERCA) : [];
    const lista = [...D.stores].sort((a, b) => (cerca.includes(b.id) - cerca.includes(a.id)) || a.name.localeCompare(b.name, "es"));
    openModal(`${head(3)}<h2>3. ¿En qué comercios comprás?</h2><p class="sub">Las búsquedas, ofertas, descuentos y «Mi compra» van a mostrar solo esos (con un toque ves todos). Si no elegís ninguno, comparamos todos.</p>
      <div class="wchips st">${lista.map(st => `<label class="wchip"><input type="checkbox" value="${st.id}" ${FAV.has(st.id) ? "checked" : ""}>${badge("s", st.id, st.name, st.color, st.sigla)}<span>${esc(st.name)}${CERCA && CERCA[st.id] ? `<small>${kmTxt(CERCA[st.id].d)}</small>` : ""}</span></label>`).join("")}</div>
      <div class="mfoot"><button class="btn sec sm" id="wback">← Atrás</button><button class="btn" id="wfin">Terminar ✓</button></div>`);
    $("#wback").onclick = () => wizard(2);
    $("#wfin").onclick = () => {
      FAV = new Set($$("#modal input:checked").map(i => i.value)); saveFav(); SOLOMIOS = true; LS.set("cs_solomios", true); comerciosCuenta();
      openModal(`<div class="wel"><div class="wic">${ic("party-popper")}</div><h2>¡Listo!</h2><p>La página ya muestra ${MEDIOS ? "tus descuentos" : "todos los descuentos"}${UBIC ? ", los comercios cerca tuyo" : ""}${FAV.size ? ` y solo tus ${FAV.size} comercios` : ""}. Lo podés cambiar cuando quieras desde «Mis medios», «Mis comercios» y «Ubicación» (en el menú).</p>
        <div class="wbtns"><button class="btn" id="wtour">${ic("compass")} Ver la guía rápida</button><button class="btn sec" data-close>Empezar a comparar</button></div></div>`);
      $("#wtour").onclick = () => { closeModal(); startTour(); };
      route();
    };
  }
}

/* ---------- guía rápida (globitos que señalan cada parte) ---------- */
const TOUR = [
  ["#q", ic("search") + " Buscá cualquier producto", "Escribí lo que necesitás (leche, yerba, aceite…). Aunque te equivoques al escribir, lo encontramos."],
  ["#hform .qscan", ic("scan-barcode") + " Escaneá el código de barras", "¿Estás en el súper? Apuntá la cámara al código del producto y te decimos dónde está más barato.", "desk"],
  [".bnav .bscan", ic("scan-barcode") + " Escaneá el código de barras", "¿Estás en el súper? Apuntá la cámara al código del producto y te decimos dónde está más barato.", "mob"],
  ["#mbtn", ic("credit-card") + " Mis medios de pago", "Marcá tus bancos y billeteras: te mostramos el precio final con tus descuentos y cómo pagar."],
  ["#pbtn", ic("map") + " Tu provincia", "Ves los precios y descuentos de esta provincia. Tocá acá para cambiarla."],
  ["#uloc", ic("map-pin") + " Tu ubicación", "Te mostramos los comercios que tenés cerca y sus promos."],
  [".hbtn.cart", ic("shopping-cart") + " Mi carrito", "Sumá productos con el +. Después lo mandás por WhatsApp o lo usás en el súper para ir tachando."],
  [".tabs a[data-v=conviene]", ic("chart-column") + " Mi compra: dónde conviene", "Te dice en qué súper, qué día y con qué medio de pago sale menos toda tu compra.", "desk"],
  ["#bmore", "☰ Más opciones", "Acá están Descuentos por día, Mi compra, tu carrito, la guía, el asistente, el modo oscuro, el tamaño de letra y más.", "mob"],
  ["#hsize", "Aa Tamaño de letra", "Si te cuesta leer, agrandá la letra de toda la página."],
  ["#fmas", ic("circle-help") + " Ayuda", "Tocá acá para ver esta guía otra vez, dejarnos una sugerencia o hablar con el asistente.", "desk"],
  [".fab.guia", ic("circle-help") + " Guía rápida", "Si te perdés, tocá este botón y te volvemos a mostrar esta guía."],
  ["#botbtn", ic("bot") + " Asistente", "¿Dudas? Preguntale al asistente: precios, descuentos del día o cómo usar la página."],
];
let TOURI = 0;
/* guía rápida con Driver.js (licencia MIT); si no carga, la guía de siempre */
let TOURD = null;
async function startTour() {
  closeModal(); if (!$("#drawer").hidden) closeDrawer();
  let mk = null;
  try { mk = await lib("js/vendor/driver/driver.js", "js/vendor/driver/driver.css", () => window.driver && window.driver.js && window.driver.js.driver); } catch {}
  if (!mk) return tourViejo();
  if (TOURD) TOURD.destroy();
  const steps = tourSteps();
  TOURD = mk({
    showProgress: true, progressText: "{{current}} de {{total}}", nextBtnText: "Siguiente →", prevBtnText: "← Atrás", doneBtnText: "¡Listo!",
    allowClose: true, overlayOpacity: 0.55, stagePadding: 6, stageRadius: 12, popoverClass: "cs-tour", smoothScroll: true,
    steps: steps.map(([el, title, description]) => ({ element: el, popover: { title, description } })),
    onDestroyed: () => { TOURD = null; ovDone("tour"); LS.set("cs_tour", 1); toast(innerWidth <= 640 ? "¡Listo! La guía la podés volver a ver desde el menú «Más»" : "¡Listo! La guía la podés volver a ver con el botón de ayuda, abajo a la derecha"); },
  });
  ovOpen("tour", () => TOURD && TOURD.destroy());
  TOURD.drive();
}
function tourViejo() { closeModal(); closeDrawer && !$("#drawer").hidden && closeDrawer(); TOURI = 0; if (!$("#tour")) document.body.insertAdjacentHTML("beforeend", `<div id="tour" class="tour" role="dialog" aria-live="polite"><div class="tspot"></div><div class="tbub"></div></div>`); ovOpen("tour", () => tourGo(1e3)); tourGo(0); }
function tourSteps() { const mob = innerWidth <= 640; return TOUR.filter(s => !s[3] || (s[3] === "mob") === mob).filter(s => { const el = $(s[0]); return el && el.getBoundingClientRect().width > 0; }); }
function tourGo(i) {
  const steps = tourSteps(); if (i < 0) i = 0;
  if (i >= steps.length) { if (!$("#tour")) return; $("#tour").remove(); ovDone("tour"); LS.set("cs_tour", 1); toast(innerWidth <= 640 ? "¡Listo! La guía la podés volver a ver desde el menú «Más»" : "¡Listo! La guía la podés volver a ver con el botón de ayuda, abajo a la derecha"); return; }
  TOURI = i;
  const [sel, t, d] = steps[i], el = $(sel);
  el.scrollIntoView({ block: "nearest" });
  const r = el.getBoundingClientRect(), sp = $("#tour .tspot"), bub = $("#tour .tbub"), pad = 6;
  Object.assign(sp.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
  bub.innerHTML = `<b>${t}</b><p>${d}</p><div class="tnav"><span class="sub">${i + 1} de ${steps.length}</span><button class="linkbtn" id="tskip">Saltar</button>${i ? '<button class="btn sec sm" id="tprev">←</button>' : ""}<button class="btn sm" id="tnext">${i === steps.length - 1 ? "Terminar" : "Siguiente →"}</button></div>`;
  const bw = Math.min(320, innerWidth - 24); bub.style.width = bw + "px";
  bub.style.left = Math.max(12, Math.min(innerWidth - bw - 12, r.left + r.width / 2 - bw / 2)) + "px";
  const below = r.bottom + 14 + bub.offsetHeight < innerHeight;
  bub.style.top = (below ? r.bottom + 14 : Math.max(12, r.top - bub.offsetHeight - 14)) + "px";
  $("#tnext").onclick = () => tourGo(i + 1); $("#tskip").onclick = () => tourGo(1e3); const pv = $("#tprev"); if (pv) pv.onclick = () => tourGo(i - 1);
  $("#tnext").focus();
}
addEventListener("resize", () => { if ($("#tour")) tourGo(TOURI); });
document.addEventListener("keydown", e => { if ($("#tour") && e.key === "Escape") tourGo(1e3); });

/* ---------- MODO EN EL SÚPER: lista para ir tachando ---------- */
let TACH = LS.get("cs_tach", {}), WAKE = null;
async function despierto(on) {
  try { if (on && "wakeLock" in navigator && !WAKE) { WAKE = await navigator.wakeLock.request("screen"); WAKE.addEventListener("release", () => (WAKE = null)); } if (!on && WAKE) { await WAKE.release(); WAKE = null; } } catch {}
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && location.hash === "#super") despierto(true); });
function vSuper() {
  setTab("carrito");
  const items = listItems();
  if (!items.length) { location.hash = "carrito"; return; }
  const g = {};
  for (const { p, qty } of items) {
    const o = PREF[p.id] && offerAt(p, PREF[p.id]), b = best(p), sid = o ? o.s : b.o.s, oo = o || b.o;
    const v = Math.min(...allChans(oo).map(c => lineCost(oo, c, qty).total));
    (g[sid] = g[sid] || []).push({ p, qty, v });
  }
  const tot = items.length, hechos = items.filter(i => TACH[i.p.id]).length;
  const falta = Object.values(g).flat().filter(x => !TACH[x.p.id]).reduce((a, x) => a + x.v, 0), llevo = Object.values(g).flat().filter(x => TACH[x.p.id]).reduce((a, x) => a + x.v, 0);
  $("#view").innerHTML = `<div class="wrap super"><div class="shead"><div><h1>${ic("shopping-bag")} En el súper</h1><div class="sbar" role="progressbar" aria-valuemin="0" aria-valuemax="${tot}" aria-valuenow="${hechos}" aria-label="Productos en el chango"><span style="transform:scaleX(${(hechos / tot).toFixed(3)})"></span></div>
      <p class="sub" aria-live="polite"><b>${hechos} de ${tot}</b> en el chango${hechos ? ` (aprox. <b>${money(llevo)}</b>)` : ""}${hechos < tot ? ` · falta aprox. <b>${money(falta)}</b>` : " · ¡ya tenés todo!"}</p></div>
      <div class="sbtns"><button class="btn sec sm" id="sreset">Destachar todo</button><a class="btn sm" href="#carrito">Salir</a></div></div>
    ${Object.entries(g).map(([sid, xs]) => `<section class="sgrp"><h2>${storeChip(sid)}</h2>${xs.sort((a, b) => (TACH[a.p.id] ? 1 : 0) - (TACH[b.p.id] ? 1 : 0)).map(({ p, qty, v }) => `
      <label class="sitem${TACH[p.id] ? " done" : ""}" style="view-transition-name:t${p.id}"><input type="checkbox" data-tach="${p.id}" ${TACH[p.id] ? "checked" : ""}>${prodImg(p, "si")}
        <span class="sn"><b>${qty} × ${esc(p.name)}</b><span class="sub">${money(v)}${qtyHint(p, qty, sid) ? " · " + ic("tag") + " " + esc(qtyHint(p, qty, sid)) : ""}</span></span></label>`).join("")}</section>`).join("")}
    <p class="sub" style="text-align:center;margin:18px 0">La pantalla queda prendida mientras estás en esta lista. Los precios son de referencia: confirmalos en la góndola.</p></div>`;
  $$("[data-tach]").forEach(c => c.onchange = () => { if (c.checked) TACH[c.dataset.tach] = 1; else delete TACH[c.dataset.tach]; LS.set("cs_tach", TACH); if (navigator.vibrate) navigator.vibrate(15); suave(vSuper); });
  $("#sreset").onclick = () => { TACH = {}; LS.set("cs_tach", TACH); vSuper(); };
  despierto(true);
}
addEventListener("hashchange", () => { if (location.hash !== "#super") despierto(false); });

/* ---------- recordatorio en el calendario ---------- */
const ICSD = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
function proxDia(dias) { const t = new Date(Date.now() - 3 * 3600e3); for (let k = 0; k < 8; k++) { const d = new Date(t.getTime() + k * 864e5); if (dias.includes(d.getUTCDay())) return d; } return t; }
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, "");
function modalAgendar(id) {
  const pr = P.promos.find(x => x.id === id); if (!pr) return;
  const d0 = proxDia(pr.dias), d1 = new Date(d0.getTime() + 864e5), hasta = pr.hasta.replace(/-/g, "");
  const tit = `${pr.pct ? pr.pct + "% " : ""}${medioName(pr)} en ${pr.stores.map(s => ST[s] ? ST[s].name : s).join(", ")}`;
  const desc = `${pr.pct ? pr.pct + "% de descuento" : pr.cuotas + " cuotas"} · ${topeTxt(pr)}. Cómo pagar: ${pagoTxt(pr)}. Vigente hasta el ${pr.hasta.split("-").reverse().join("/")}. Más info: ${(CFG.sitio_url || location.href.split("#")[0])}#pagos`;
  const rrule = `RRULE:FREQ=WEEKLY;BYDAY=${pr.dias.map(i => ICSD[i]).join(",")};UNTIL=${hasta}`;
  const gurl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent("🛒 " + tit)}&dates=${ymd(d0)}/${ymd(d1)}&details=${encodeURIComponent(desc)}&recur=${encodeURIComponent(rrule)}`;
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SuperBarato//ES", "BEGIN:VEVENT", `UID:${pr.id}-${Date.now()}@superbarato.com.ar`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${ymd(d0)}`, `DTEND;VALUE=DATE:${ymd(d1)}`, rrule, `SUMMARY:🛒 ${tit.replace(/[,;]/g, " ")}`, `DESCRIPTION:${desc.replace(/[,;]/g, " ").replace(/\n/g, "\\n")}`,
    "BEGIN:VALARM", "TRIGGER:-PT15H", "ACTION:DISPLAY", "DESCRIPTION:Hoy hay descuento en el súper", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  openModal(`<h2>${ic("calendar")} Agendar este descuento</h2><p><b>${esc(tit)}</b><br><span class="sub">Todos los ${pr.dias.length === 7 ? "días" : pr.dias.map(d => DIAS[d].toLowerCase()).join(", ")} hasta el ${pr.hasta.split("-").reverse().join("/")}, con un aviso la noche anterior.</span></p>
    <div class="sharebtns"><a class="btn" href="${gurl}" target="_blank" rel="noopener">Google Calendar</a><a class="btn sec" href="${url}" download="descuento-${pr.id}.ics">Calendario del celular (iPhone u otros)</a></div>
    <p class="sub" style="margin-top:10px">En el celular, abrí el archivo que se descarga y tocá «Agregar».</p>`);
}

function vComparar() {
  setTab("comparar");
  const ps = CMP.map(id => BY[id]).filter(Boolean);
  if (!ps.length) { $("#view").innerHTML = `<div class="wrap"><section class="blk first"><h1>${ic("scale")} Comparar productos</h1><div class="cv"><div class="empty" style="padding:40px">Abrí un producto y tocá <b>«Comparar»</b> (en «⋯ Más opciones») para sumarlo acá (hasta 4).<br><br><a class="btn" href="#buscar">Buscar productos</a></div>${ayudaVacia("cmp")}</div></section></div>`; cmpBar(); return; }
  const rows = ps.map(p => { const b = best(p); let bp = null; for (const o of p.offers) for (const c of chans(o)) { const pay = payDiscount(o.s, HOY, c, price1(o, c), true, base(o, c), [{ p, qty: 1, o, lc: { total: price1(o, c) } }]); const v = price1(o, c) - pay.disc; if (pay.promo && (!bp || v < bp.v)) bp = { o, c, v, pay }; } return { p, b, bp, u: perUnit(p, b.v), of: p.offers.find(o => o.promo || o.promoo) }; });
  // por kilo/litro/unidad: solo entre los que se miden igual; el más barato de cada medida es la referencia
  const minV = Math.min(...rows.map(r => r.b.v)), minU = {}, ref = {};
  for (const r of rows) if (r.u && (minU[r.p.bu] === undefined || r.u < minU[r.p.bu])) { minU[r.p.bu] = r.u; ref[r.p.bu] = r; }
  const medidas = Object.keys(minU), deMedida = u => rows.filter(r => r.u && r.p.bu === u).length;
  const tipos = new Set(ps.map(p => tipoDe(p)[0]));
  const avisos = [medidas.length > 1 ? `Se miden distinto (${medidas.map(u => UNIT[u] === "unidad" ? "por unidad" : "por " + UNIT[u]).join(", ")}): el precio por kilo, litro o unidad se compara solo entre los que se miden igual.` : "",
    rows.some(r => !r.u) ? "De algún producto no sabemos el tamaño exacto, así que no calculamos su precio por kilo o litro." : "",
    tipos.size > 1 ? "Ojo: no son el mismo tipo de producto. El precio por kilo o litro sirve de referencia, pero no reemplaza comparar calidad, marca o uso." : ""].filter(Boolean);
  const unidad = r => { if (!r.u) return "—"; const u = r.p.bu, m = minU[u], n = deMedida(u), dif = (r.u / m - 1) * 100;
    if (n < 2) return `<b>${unitTxt(r.p, r.b.v)}</b>`;
    if (r === ref[u]) return `<b class="okc">${unitTxt(r.p, r.b.v)}</b> <span class="tag g sm">menor precio por ${UNIT[u]}</span>`;
    const igual = m * r.p.bq, ah = r.b.v - igual;
    return `<b>${unitTxt(r.p, r.b.v)}</b><br><span class="sub">${dif >= 0.5 ? `${Math.round(dif)}% más por ${UNIT[u]} que ${esc(ref[u].p.name.replace(/\.+$/, ""))}.` : "Casi igual por " + UNIT[u] + "."}${ah >= 1 ? ` La misma cantidad (${esc(tamTxt({ q: r.p.bq, u }))}) en la otra presentación sale ${money(igual)}: ${money(ah)} menos.` : ""}</span>`; };
  $("#view").innerHTML = `<div class="wrap"><section class="blk first"><div class="blk-h"><h1>${ic("scale")} Comparar productos</h1><button class="btn sec sm" id="cmpclr">Vaciar</button></div>
    ${avisos.length ? `<div class="note" style="margin-bottom:12px">${avisos.map(esc).join("<br>")}</div>` : ""}
    <div class="cmpgrid" style="--n:${rows.length}">${rows.map(r => { const { p, b, bp, u, of } = r; return `<article class="cmpc${u && r === ref[p.bu] && deMedida(p.bu) > 1 ? " gana" : ""}">
      <button class="rm" data-cmpq="${p.id}" aria-label="Sacar de la comparación">✕</button>
      <div data-open="${p.id}" role="button" tabindex="0">${prodImg(p, "ph")}<h3>${esc(p.name)}</h3></div>
      <dl><dt>Presentación</dt><dd>${tamOK(p) ? esc(tamTxt({ q: p.bq, u: p.bu })) : "—"}</dd>
      <dt>Más barato ${tip("sindto")}</dt><dd><b class="${b.v === minV ? "okc" : ""}">${money(b.v)}</b><br>${where(b)}</dd>
      <dt>Por kilo, litro o unidad ${tip("kg")}</dt><dd>${unidad(r)}</dd>
      <dt>Pagando hoy ${tip("condto")}</dt><dd>${bp && bp.v < b.v ? `${money(bp.v)}<br><span class="sub">en ${esc(ST[bp.o.s].name)} con ${esc(medioName(bp.pay.promo))}</span>` : "—"}</dd>
      <dt>Oferta ${tip("oferta")}</dt><dd>${of ? esc((of.promo || of.promoo).txt) + ` <span class="sub">(${esc(ST[of.s].name)})</span>` : "—"}</dd>
      <dt>Comercios</dt><dd>${p.offers.length}</dd></dl>
      <div class="cmpa">${addCtl(p.id)}</div></article>`; }).join("")}</div>
    ${rows.length < 4 ? `<p class="sub" style="margin-top:14px">Podés sumar ${4 - rows.length} más desde la ficha de cualquier producto.</p>` : ""}</section></div>`;
  $("#cmpclr").onclick = () => { CMP = []; LS.set(PK("cs_cmp"), CMP); vComparar(); };
  $$("[data-cmpq]").forEach(b => b.onclick = () => { CMP = CMP.filter(x => x !== b.dataset.cmpq); LS.set(PK("cs_cmp"), CMP); vComparar(); });
  cmpBar();
}

async function instalar() {
  if (INSTALL) { INSTALL.prompt(); await INSTALL.userChoice; INSTALL = null; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  openModal(`<h2>${ic("download")} Instalar SuperBarato</h2><p>Queda un ícono en la pantalla de tu celular, abre más rápido y podés ver tu carrito aunque no tengas señal en el súper.</p>
    ${ios ? `<ol class="steps"><li>Abrí esta página en <b>Safari</b>.</li><li>Tocá el botón <b>Compartir</b> (el cuadrado con la flecha hacia arriba).</li><li>Elegí <b>«Agregar a inicio»</b> y tocá <b>Agregar</b>.</li></ol>`
      : `<ol class="steps"><li>Abrí el menú del navegador (los tres puntitos <b>⋮</b>).</li><li>Tocá <b>«Instalar app»</b> o <b>«Agregar a la pantalla principal»</b>.</li><li>Confirmá con <b>Instalar</b>.</li></ol>`}
    <div class="mfoot"><span></span><button class="btn" data-close>Entendido</button></div>`);
}

Object.assign(SEC, { vMapa, vNosotros, vComo, vSugerencias, vCuenta, vBaja, modalScan, scanStop, modalBienvenida, startTour, vSuper, modalAgendar, vComparar, instalar });
})();
