/* SuperBarato — la web. Lee site/data/*.json (los arma scripts/build_data.py) y site/config.json. Las secciones que se usan poco
   (mapa, Conocenos, sugerencias, Mi cuenta, escáner, guía, modo En el súper, comparar) están en js/secciones.js y se bajan al abrirlas. */
"use strict";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = n => "$ " + Math.round(n).toLocaleString("es-AR");
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const DCORTO = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const HOY = new Date(Date.now() - 3 * 3600e3).getUTCDay();   // día de Argentina (como hoyIso y /descuentos/), aunque el aparato tenga otra hora
const UNIT = { kg: "kg", l: "litro", un: "unidad" };
const CANAL = { tienda: "En el local", online: "Online", ambos: "En el local y online" };
const GRUPOS = [["super", "Comercios"], ["mayorista", "Mayoristas"], ["app", "Apps de delivery"]];   // dentro de cada grupo, orden alfabético
const grupos = () => GRUPOS.map(([t, n]) => [n, D.stores.filter(s => s.tipo === t)]).filter(g => g[1].length);

const S = { canal: "ambos", q: "", cat: "", stores: new Set(), onlyPromo: false, sort: "relev", lday: HOY, pday: HOY, pstore: "", pmine: false, ptipo: "", otipo: "", ostore: "" };

/* ---------- guardado local (lista, medios, avisos, tema) ---------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento: queda en memoria */ } },
};
/* ---------- provincia elegida (mapa de entrada) ---------- */
let PROV = LS.get("cs_prov", null);
if (PROV !== null && !(typeof PROV === "string" && /^AR-[A-Z]$/.test(PROV))) { PROV = null; LS.set("cs_prov", null); }   // valor roto: se vuelve a elegir
const AMBA_P = new Set(["AR-C", "AR-B"]);
const enAMBA = () => !PROV || AMBA_P.has(PROV);
const PCARP = () => (PROV || "AR-C").split("-")[1].toLowerCase();
const DIR = () => (enAMBA() ? "data/" : `data/p/${PCARP()}/`);          // precios: AMBA usa los datos de siempre
const PK = k => (enAMBA() ? k : `${k}_${PROV}`);                        // carrito y avisos: uno por provincia
let LISTA = LS.get(PK("cs_lista"), {}); if (!LISTA || typeof LISTA !== "object" || Array.isArray(LISTA)) LISTA = {};          // {idProducto: cantidad}
let MEDIOS = LS.get("cs_medios", null);      // null = no configurado (se muestran todos)
let AVISOS = {};        // {idProducto: precio cuando se pidió el aviso} — se guardan en la cuenta (js/cuenta.js)

/* ---------- tema claro / oscuro ---------- */
/* librerías que se bajan solo cuando hacen falta */
const LIBS = {};
/* la pantalla para elegir provincia (mapa.js) se baja recién cuando hace falta */
const elegirProv = o => lib("js/mapa.js").then(() => window.abrirMapa(o), () => { toast("No se pudo abrir el mapa. Revisá tu conexión."); return null; });
function lib(js, css, glob) {
  if (!LIBS[js]) LIBS[js] = new Promise((ok, ko) => {
    if (css) for (const c of [].concat(css)) { const k = document.createElement("link"); k.rel = "stylesheet"; k.href = c; document.head.appendChild(k); }
    const s = document.createElement("script"); s.src = js; s.onload = () => ok(glob ? glob() : true); s.onerror = () => { delete LIBS[js]; ko(); }; document.head.appendChild(s);
  });
  return LIBS[js];
}
/* secciones que se usan poco (mapa, Conocenos, Cómo funciona, sugerencias, Mi cuenta, escáner, bienvenida y guía,
   modo «En el súper», agendar, comparar, instalar): su código está en js/secciones.js y se baja la primera vez que se
   abre alguna. «vista» = ocupa la pantalla: mientras se baja se ve «Cargando…», y si cambiaste de sección, no se dibuja. */
const SEC = {};
function sec(n, vista) {
  return (...a) => {
    if (SEC[n]) return SEC[n](...a);
    const h = location.hash;
    if (vista) $("#view").innerHTML = `<div class="wrap loading"><div class="sk sk-h"></div><span class="sr">Cargando…</span></div>`;
    return lib("js/secciones.js").then(() => { if (!vista || location.hash === h) return SEC[n](...a); }, () => {
      if (vista && location.hash === h) $("#view").innerHTML = `<div class="wrap"><div class="empty">No se pudo cargar. Revisá tu conexión y probá de nuevo.</div></div>`;
      else toast("No se pudo cargar. Revisá tu conexión y probá de nuevo.");
    });
  };
}
const vMapa = sec("vMapa", 1), vNosotros = sec("vNosotros", 1), vComo = sec("vComo", 1), vSugerencias = sec("vSugerencias", 1), vCuenta = sec("vCuenta", 1),
  vBaja = sec("vBaja", 1), vSuper = sec("vSuper", 1), vComparar = sec("vComparar", 1), modalScan = sec("modalScan"), modalBienvenida = sec("modalBienvenida"),
  startTour = sec("startTour"), modalAgendar = sec("modalAgendar"), instalar = sec("instalar");
const scanStop = () => SEC.scanStop && SEC.scanStop();   // apagar la cámara: si el escáner nunca se abrió, no hay nada que apagar
/* listas que aparecen suave al filtrar o al escribir: un fundido corto hecho con CSS (clase "entra").
   Reemplaza a auto-animate, que dejaba un temporizador por cada tarjeta midiendo la pantalla cada 2 segundos. */
function animar(el) {
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  el.classList.add("entra");   // lo que se inserte adentro aparece con el fundido (sin forzar mediciones)
}
/* pantallas que se vuelven a dibujar enteras (carrito, en el súper): cada producto se desliza a su nuevo lugar */
function suave(fn) {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return fn();
  document.documentElement.classList.add("vt-items");
  const t = document.startViewTransition(fn); sinAviso(t); t.finished.finally(() => document.documentElement.classList.remove("vt-items")).catch(() => {});
}
/* carteles y menús que nunca se salen de la pantalla: debajo del botón (o arriba si no entra), sin pasarse de los
   bordes, y lo siguen si la página se mueve. Hecho a mano: reemplaza a una librería de 8 KB que hacía lo mismo. */
function flotar(ref, el, placement = "bottom") {
  if (!ref || !el) return () => {};
  Object.assign(el.style, { position: "fixed", left: "0px", top: "0px", right: "auto" });
  let rf = 0;
  const upd = () => { rf = 0; if (!ref.isConnected || !el.isConnected) return;
    const r = ref.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, vw = innerWidth, vh = innerHeight, M = 8;
    let x = placement.endsWith("end") ? r.right - w : r.left + r.width / 2 - w / 2, y = r.bottom + M;
    if (y + h > vh - M && r.top - M - h >= M) y = r.top - M - h;   // no entra abajo: arriba
    x = Math.max(M, Math.min(x, vw - w - M));
    el.style.left = Math.round(x) + "px"; el.style.top = Math.round(y) + "px"; };
  const pedir = () => { if (!rf) rf = requestAnimationFrame(upd); };
  upd(); addEventListener("scroll", pedir, { passive: true, capture: true }); addEventListener("resize", pedir);
  const ro = window.ResizeObserver ? new ResizeObserver(pedir) : null; if (ro) ro.observe(el);
  return () => { removeEventListener("scroll", pedir, { capture: true }); removeEventListener("resize", pedir); if (ro) ro.disconnect(); if (rf) cancelAnimationFrame(rf); };
}
/* íconos Lucide (sprite dentro de index.html): iguales en todos los celulares, a diferencia de los emojis */
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
/* mejoras 27/12 · 13: las categorías con ícono de línea (las de electro desde el 27/12, cambio de emojis que pidió Bruno) */
const CIC = { bebes_mascotas: "paw-print", limpieza: "spray-can", perfumeria: "droplet", bebidas: "cup-soda", lacteos: "milk", almacen: "shopping-bag", otros: "house", electro: "tv", "e-tv": "tv", "e-heladeras": "refrigerator", "e-lavado": "washing-machine", "e-aires": "snowflake", "e-cocina": "microwave", "e-clima": "fan", "e-pequenos": "plug", "e-cuidado": "scissors", "e-tecno": "smartphone" };
const catIc = c => (CIC[c.id] ? ic(CIC[c.id]) : c.emoji);
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  const b = $("#themebtn");
  if (b) { b.innerHTML = t === "dark" ? ic("sun") + '<span class="hl">Modo claro</span>' : ic("moon") + '<span class="hl">Modo oscuro</span>'; b.title = t === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"; }
  const bt = $("[data-tema]"); if (bt) bt.innerHTML = t === "dark" ? ic("sun") + " Modo claro" : ic("moon") + " Modo oscuro";
  const m = $('meta[name="theme-color"]'); if (m) m.content = t === "dark" ? "#0b3d2c" : "#0e7a55";
}
// si la persona nunca eligió, se usa el tema del teléfono o la compu (y se sigue si lo cambia)
const temaSis = matchMedia("(prefers-color-scheme: dark)");
applyTheme(LS.get("cs_tema") || (temaSis.matches ? "dark" : "light"));
temaSis.addEventListener?.("change", e => { if (!LS.get("cs_tema")) applyTheme(e.matches ? "dark" : "light"); });

/* ---------- datos ---------- */
let D, P, BY = {}, ST = {}, HIST, CFG = {};
const DIAS_VIEJO = 3;
const viejo = (o, c) => c === "tienda" && ST[o.s] && ST[o.s].viejo;   // precio de sucursal de una cadena que dejó de informar
const fechaDM = iso => iso.split("-").reverse().slice(0, 2).join("/");
const hoyAR = () => new Date(Date.now() - 108e5).toISOString().slice(0, 10);   // la fecha de hoy en Argentina (UTC−3)
const hace = f => (f ? Math.round((new Date(hoyAR()) - new Date(f)) / 864e5) : 0);   // mejoras 27/12 · 7: días desde la fecha f
const alDia = f => (hace(f) >= 2 ? `· precios del ${fechaDM(f)}` : "");   // «hoy» solo si los precios son de hoy o de ayer
/* Carga en dos pasos para que la página aparezca enseguida:
   1) meta.json + descuentos (pocos KB) → se muestra el inicio;
   2) products.json (los ~25.000 productos) en segundo plano; links.json (enlaces a las tiendas) cuando hace falta. */
let READY = false, PROD_P = null, LINKS_P = null, LINKS_DONE = false;
/* Cadenas que no tienen sucursales cerca: no se muestran (ni sus precios ni sus descuentos).
   - Si cargaste tu ubicación: las que no tienen ninguna sucursal a menos de 50 km de ahí.
   - En CABA sin ubicación: las que no tienen sucursal en CABA o el conurbano (por ejemplo Toledo, de Mar del Plata).
   No cuentan las "sucursales" que son depósitos o tiendas online (la base oficial las informa con dirección)
   ni las que dicen ser de la provincia pero están en la Ciudad (por ejemplo Supercoop, que informa con La Coope). */
let FUERA = new Set(), META_STORES = [], FUERA_PEND = false;
const OBELISCO = [-34.6037, -58.3816], RADIO_CABA = 45, RADIO_UBIC = 50;
const LEJOS_SIN_DATOS = new Set(["toledo", "unicoop", "comodin", "california", "marianomax"]);   // sin ubicación cargada: se sabe que no están en CABA
const VIRTUAL = /online|e-?commerce|virtual|dep[oó]sito|centro de dist|oficina|administraci/i;
const CABA_POLY = [[-58.531, -34.615], [-58.529, -34.651], [-58.461, -34.705], [-58.42, -34.668], [-58.392, -34.66], [-58.359, -34.647], [-58.335, -34.628], [-58.35, -34.58], [-58.368, -34.567], [-58.406, -34.548], [-58.462, -34.527], [-58.505, -34.546], [-58.531, -34.57]];
function enCABA(lat, lon) { let ins = false; for (let i = 0, j = CABA_POLY.length - 1; i < CABA_POLY.length; j = i++) { const [xi, yi] = CABA_POLY[i], [xj, yj] = CABA_POLY[j]; if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) ins = !ins; } return ins; }
const sucValida = b => !VIRTUAL.test(`${b[2] || ""} ${b[3] || ""}`) && !(b[4] === "AR-B" && enCABA(b[0], b[1]));
function fueraDe(stores, ubic) {
  const out = new Set();
  if (!SUC) return out;
  const c = ubic ? [ubic.lat, ubic.lon, RADIO_UBIC] : PROV === "AR-C" ? [...OBELISCO, RADIO_CABA] : null;
  if (!c) return out;
  for (const st of stores) {
    const l = SUC[st.id] || [];
    if (!l.length) { if (PROV === "AR-C" && LEJOS_SIN_DATOS.has(st.id)) out.add(st.id); continue; }   // sin datos de ubicación: se deja
    if (!l.some(b => sucValida(b) && dist(c[0], c[1], b[0], b[1]) <= c[2])) out.add(st.id);
  }
  return out;
}
function calcFuera(stores) { META_STORES = stores.slice(); FUERA = fueraDe(stores, UBIC); }
/* al cambiar la ubicación: si cambian las cadenas que corresponden, se recarga para rearmar precios y descuentos */
function ubicCambio(ahora = true) {
  const n = fueraDe(META_STORES, UBIC);
  if (n.size === FUERA.size && [...n].every(x => FUERA.has(x))) return;
  if (ahora) setTimeout(() => location.reload(), 900); else FUERA_PEND = true;
}
/* esqueleto de carga: tarjetas grises con la forma del contenido, en vez de una rueda girando */
const esqueleto = (n = 8) => `<div class="grid v-g esq" aria-busy="true" aria-label="Cargando">${Array.from({ length: n }, () => `<div class="sk-card"><div class="sk sk-img"></div><div class="sk sk-l"></div><div class="sk sk-l c"></div><div class="sk sk-p"></div></div>`).join("")}</div>`;
function prepList(d) { if (!d.listo) { d.products = decodificar(d, [...FUERA]); d.listo = true; } }   // ver js/datos.js
function prepProducts(d) {
  prepList(d);
  D.products = d.products;
  BY = Object.fromEntries(d.products.map(x => [x.id, x]));
  for (const id of Object.keys(LISTA)) if (!BY[id]) delete LISTA[id];
  /* regla «nunca 0» (revisión 16/12/2026): un rubro sin productos no se ofrece; si electro queda vacío, se saca su botón */
  const usa = new Set(d.products.map(p => p.cat)); D.cats = D.cats.filter(c => usa.has(c.id));
  if (!catsE().length) $("#eband")?.remove();
    READY = true;
  setTimeout(trasCatalogo, 0);
  inicioFilas();
  if (location.hash === "#electro") vElectro();
  if (TOPR && /^#(buscar|c-)/.test(location.hash) && $("#drawer").hidden && !S.fopen) { const y = scrollY; vBuscar(); scrollTo(0, y); }   // ya están todos: se vuelve a dibujar
  /* auditoría 18/12 · S6: la ficha y ¿Dónde conviene? se pudieron mostrar con los más comparados; ahora se completan
     (enlaces a las tiendas ya bajados, parecidos más baratos) sin mover la pantalla */
  for (const pr of Object.values(LKP)) if (pr.L) aplicarLinks(pr.L);
  if (TOPR && location.hash === "#conviene" && document.activeElement !== $("#pq")) { const y = scrollY; vConviene(); scrollTo(0, y); }
  const dr = $("#drawer"); if (TOPR && !dr.hidden && BY[openProduct.id]) { const st = dr.scrollTop; openProduct(openProduct.id); dr.scrollTop = st; }
}
/* Para que el buscador ande enseguida (sobre todo con datos móviles), primero se bajan los ~5.000 productos
   más comparados (archivo chico) y después el resto. Mientras tanto, Productos y las sugerencias usan esos. */
let TOPR = false;
function usarTop(d) {
  if (!d || READY) return;
  prepList(d); D.products = d.products; BY = Object.fromEntries(d.products.map(x => [x.id, x])); TOPR = true;
  if (/^#(buscar|c-|p-|conviene)/.test(location.hash) && $("#view .loading")) route();   // S6: la ficha y ¿Dónde conviene? también
  if (document.activeElement === $("#q")) qsugDraw();
  inicioFilas();
}
function loadTop() {
  if (BUSC.w) return Promise.resolve();   // lo baja el proceso de fondo
  return fetch(DIR() + "products-top.json").then(r => (r.ok ? r.json() : null)).then(usarTop).catch(() => {});
}
/* ---------- PROCESO DE FONDO: baja los productos y busca sin trabar la pantalla (js/buscador.js) ---------- */
const BUSC = { w: null, ok: false, cache: new Map(), esp: new Map(), n: 0 };
function iniciarFondo() {
  if (BUSC.w !== null || !window.Worker) return false;
  try { BUSC.w = new Worker("js/buscador.js"); } catch { BUSC.w = false; return false; }
  const abs = f => new URL(DIR() + f, location.href).href;
  PROD_P = new Promise((ok, mal) => {
    BUSC.w.onmessage = e => {
      const m = e.data;
      if (m.t === "top") usarTop({ products: m.products, listo: true });
      else if (m.t === "origen") BUSC.cache_ = m.cache;
      else if (m.t === "parte") (BUSC.partes = BUSC.partes || []).push(m.products);
      else if (m.t === "full") { const L = [].concat(...BUSC.partes); BUSC.partes = null; prepProducts({ products: L, listo: true }); ok(); }
      else if (m.t === "indice") { BUSC.ok = true; BUSC.cache.clear(); trasIndice(); if (document.activeElement === $("#q")) qsugDraw(); }
      else if (m.t === "ticket") { const f = BUSC.tk && BUSC.tk[m.id]; if (f) { delete BUSC.tk[m.id]; f(m.res); } }
      else if (m.t === "res") { const k = (m.esc ? "~" : "") + m.q; BUSC.cache.set(k, m); const f = BUSC.esp.get(k); if (f) { BUSC.esp.delete(k); f(m); } }
      else if (m.t === "error") { BUSC.w.terminate(); BUSC.w = false; PROD_P = null; trasIndice(); loadProducts().then(ok, mal); }   // si falla, como siempre
    };
    BUSC.w.onerror = () => { if (READY) return; BUSC.w = false; PROD_P = null; loadProducts().then(ok, mal); };
  });
  BUSC.w.postMessage({ t: "cargar", full: abs("products.json"), top: abs("products-top.json"), fuera: [...FUERA], clave: D && D.updated ? `${D.updated}|${PROV || ""}|${(D.cats || []).length}` : "" });
  return true;
}
/* auditoría 18/12 · S6: llegó el índice completo (o falló el proceso de fondo): responde a las búsquedas que esperaban y
   vuelve a dibujar la que está a la vista, que hasta ahora usaba solo los más comparados */
function trasIndice() {
  const fs = BUSC.tras || []; BUSC.tras = null; fs.forEach(f => f && f());
  const k = S.q, ve = () => READY && BUSC.ok && k && S.q === k && /^#buscar/.test(location.hash) && $("#res") && vBuscar.draw;
  if (ve()) buscarFondo(k, false, () => { if (ve()) { const y = scrollY; vBuscar.draw(); scrollTo(0, y); } });   // se cambia cuando llega la respuesta, sin esqueleto en el medio
}
/* pregunta al proceso de fondo qué productos coinciden; devuelve lo guardado si ya se preguntó */
function buscarFondo(q, esc, cb) {
  const qq = nrm(q).trim(), k = (esc ? "~" : "") + qq; if (BUSC.cache.has(k)) return BUSC.cache.get(k);
  if (!BUSC.esp.has(k)) { BUSC.esp.set(k, cb); BUSC.w.postMessage({ t: "buscar", id: ++BUSC.n, q: qq, esc: !!esc }); } else BUSC.esp.set(k, cb);
  if (BUSC.cache.size > 60) BUSC.cache.delete(BUSC.cache.keys().next().value);
  return null;
}
function loadProducts() {
  cargarCatalogo.hecho = true;
  if (!PROD_P && BUSC.w === null) iniciarFondo();
  if (!PROD_P) PROD_P = fetch(DIR() + "products.json").then(r => { if (!r.ok) throw new Error("products " + r.status); return r.json(); }).then(prepProducts)
    .catch(e => { PROD_P = null; fallaCarga(); throw e; });
  return PROD_P;
}
/* si no se pudieron bajar los productos (sin señal, corte): aviso con botón para reintentar, en vez de quedar cargando */
function fallaCarga() {
  const v = $("#view");
  if (v && v.querySelector(".loading")) {
    v.innerHTML = `<div class="wrap"><section class="box empty" role="alert"><h1>No pudimos cargar los productos</h1>
      <p>Puede ser la conexión. Revisá que tengas internet y probá de nuevo.</p><button class="btn" id="reint">Reintentar</button></section></div>`;
    $("#reint").onclick = () => route();
  } else toast("No pudimos cargar los productos. Revisá tu conexión.");
}
/* enlaces a las tiendas y códigos de carrito: partidos en 100 archivos (data/lk/NN.json, igual que el historial), así
   la ficha o ¿Dónde conviene? bajan solo los de sus productos (~10 KB) y no links.json entero (~1 MB). Si no están
   (provincias o datos viejos), se usa links.json completo. */
const LKP = {};
function aplicarLinks(L) { for (const [id, m] of Object.entries(L)) { const p = BY[id]; if (!p) continue; for (const o of p.offers) if (m[o.s]) Object.assign(o, m[o.s]); } }
function todosLinks() {
  if (!LINKS_P) LINKS_P = loadProducts().then(() => fetch(DIR() + "links.json")).then(r => (r.ok ? r.json() : {})).catch(() => ({})).then(L => { aplicarLinks(L); LINKS_DONE = true; });
  return LINKS_P;
}
const linksListos = ids => LINKS_DONE || ids.every(id => (LKP[nnDe(id)] || {}).listo);
function ensureLinks(ids) {
  if (LINKS_DONE || !ids) return todosLinks();
  return (READY || TOPR ? Promise.resolve() : loadProducts()).then(() => Promise.all([...new Set(ids.map(nnDe))].map(nn => {   // S6: con los más comparados alcanza; al llegar el resto se vuelven a aplicar (prepProducts)
    if (!LKP[nn]) { const pr = fetch(`${DIR()}lk/${nn}.json`).then(r => (r.ok ? r.json() : Promise.reject(new Error("sin lk")))).then(L => { aplicarLinks(L); pr.L = L; pr.listo = true; }); LKP[nn] = pr; }
    return LKP[nn];
  }))).catch(() => todosLinks());
}
/* aviso de datos atrasados: una sola línea (con "Ver más") y se puede cerrar hasta que cambie la fecha de los precios
   o pase un día más sin precios nuevos (mejoras 27/12 · 7: antes, cerrado con 2 días de atraso, no volvía con 5).
   Va adentro de la vista (#view) y se agrega en el mismo momento en que se dibuja cada pantalla, así no empuja la
   página hacia abajo cuando aparece (antes daba un "salto" muy grande al cargar). */
let AVISO = "";
function avisoArmar(av, partes, corto) {
  const clave = `${D.updated}|${hace(D.updated)}|${D.stores.filter(st => st.viejo).map(st => st.id).join(",")}`;
  av.remove();
  if (LS.get("cs_aviso_cerrado") === clave) return;
  AVISO = `<div class="avisodatos" role="status" data-clave="${esc(clave)}"><details><summary><span>${corto}</span><span class="avmas">Ver más</span></summary><div class="avtxt">${partes.join("<br>")}</div></details><button type="button" class="avx" data-avx aria-label="Cerrar aviso" title="Cerrar aviso">×</button></div>`;
  avisoPoner();
  new MutationObserver(avisoPoner).observe($("#view"), { childList: true });
}
/* en el celular los días van en una fila que se desliza: se muestra el elegido (hoy).
   Auditoría 18/12 · S6: la fila llega siempre con la vista entera (#view.innerHTML), así que basta mirar los hijos directos
   de #view (antes miraba todo el subárbol y medía en cada cambio, lo que trababa la página al llegar el catálogo) */
new MutationObserver(() => { for (const w of $$("#view .week")) { if (w.__c) continue; w.__c = 1; const on = w.querySelector(".on"); if (on && w.scrollWidth > w.clientWidth) w.scrollLeft = on.offsetLeft - w.offsetLeft - 8; } }).observe(document.getElementById("view"), { childList: true });
function avisoPoner() { const v = $("#view"); if (AVISO && v && !v.querySelector(":scope > .avisodatos")) v.insertAdjacentHTML("afterbegin", AVISO); }
document.addEventListener("click", e => { const x = e.target.closest("[data-avx]"); if (!x) return; const a = x.closest(".avisodatos"); LS.set("cs_aviso_cerrado", a.dataset.clave); AVISO = ""; a.remove(); });
/* El catálogo completo pesa ~2 MB comprimido. Antes se bajaba apenas entrabas, aunque estuvieras en Inicio o en
   Descuentos (que no lo usan). Ahora: si la pantalla lo necesita o tenés algo en el carrito, se baja ya; si no, cuando
   tocás el buscador, cuando vas a una sección que lo usa (route) o, con buena conexión, unos segundos después de que
   la página terminó de dibujarse. Con "Ahorro de datos" o conexión lenta, solo cuando hace falta. */
function cargarCatalogo(ya) {
  if (cargarCatalogo.hecho) return;
  const dale = () => { if (cargarCatalogo.hecho) return; cargarCatalogo.hecho = true; loadProducts().catch(() => {}); loadTop(); };
  const h = location.hash.slice(1), cn = navigator.connection || {};
  if (ya || !/^(inicio|pagos|como|legal|sugerencias|cuenta|nosotros.*|legal.*)?$/.test(h) || Object.keys(LISTA).length) return dale();
  for (const ev of ["focus", "pointerdown", "keydown"]) $("#q").addEventListener(ev, dale, { once: true });
  if (cn.saveData || /2g|3g/.test(cn.effectiveType || "")) return;
  setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(dale, { timeout: 3000 }) : dale()), 2500);
}
/* lo que necesita los productos y antes corría al terminar la carga inicial */
function trasCatalogo() { if (trasCatalogo.hecho) return; trasCatalogo.hecho = true; saveLista(); refreshAvisos(); setTimeout(avisoBajas, 1500); }
/* mejoras 27/12 · 10: la portada ya no espera el catálogo. Baja un archivo chico (data/inicio.json, unos 7 KB; lo arma
   scripts/make_inicio.py al publicar) con los productos que pueden salir en «Ofertas destacadas» y «Lo más buscado», y
   las dibuja enseguida con las mismas funciones de siempre (destacadasTodas y canasta). Cuando llega el catálogo, se
   vuelven a calcular. Si el archivo no está (provincias o datos viejos), se espera el catálogo como antes. */
let INI = null;
function usarInicio(d) {
  if (!d || (D.products && D.products.length)) return;
  try { INI = decodificar(d, [...FUERA]); } catch { return; }
  for (const p of INI) if (!BY[p.id]) BY[p.id] = p;   // para abrir la ficha o sumar al carrito antes de que llegue el resto
  inicioFilas();
}
async function load() {
  const iniP = /^#?(inicio)?$/.test(location.hash) ? fetch(DIR() + "inicio.json").then(r => (r.ok ? r.json() : null)).catch(() => null) : null;   // mejoras 27/12 · 10
  const metaP = PROV === "AR-C" || UBIC ? Promise.all([loadSuc(), fetch(DIR() + "meta.json").then(r => (r.ok ? r.json() : null)).catch(() => null)]).then(([, m]) => m) :   // a la vez, no uno detrás del otro
    fetch(DIR() + "meta.json").then(r => (r.ok ? r.json() : null)).catch(() => null);
  const [m, p, c] = await Promise.all([
    metaP, fetch(PROV ? `data/p/${PCARP()}/promos.json` : "data/promos.json").then(r => (r.ok ? r.json() : Promise.reject())).catch(() => fetch("data/promos.json").then(r => r.json())).catch(() => null),   // sin descuentos se sigue igual
    fetch("config.json").then(r => r.json()).catch(() => ({}))]);
  P = p && Array.isArray(p.promos) ? p : { promos: [], medios: [], formas_pago: {}, sinDatos: true }; CFG = c || {};
  aporteListo();
  if (m) { calcFuera(m.stores); m.stores = m.stores.filter(s => !FUERA.has(s.id)); D = { ...m, products: [] }; cargarCatalogo(); }
  else { const full = await fetch(DIR() + "products.json").then(r => r.json()); D = { ...full, products: [] }; PROD_P = Promise.resolve(prepProducts(full)); }
  D.stores.sort((a, b) => a.name.localeCompare(b.name, "es", { sensitivity: "base" }));   // siempre en orden alfabético
  ST = Object.fromEntries(D.stores.map(s => [s.id, s]));
  /* cada cadena informa sus precios por su cuenta: si una no los actualiza hace más de DIAS_VIEJO días, sus precios de sucursal
     se siguen mostrando con el aviso "desactualizado", pero no cuentan para "el más barato" ni para las cuentas.
     Auditoría 18/12 · S1: st.fecha ya viene con el último cambio real de precios (una cadena "congelada" que repite los
     mismos precios cada día, como Unicoop desde el 11/11, queda vieja; scripts/regla_precio.py) y los días se cuentan
     hasta la lectura más nueva (la online, si es más nueva que la base): si toda la base se atrasa, tampoco es "hoy". */
  const refD = [D.updated, D.online_updated].filter(Boolean).sort().pop();
  for (const st of D.stores) { st.dias = st.fecha ? Math.round((new Date(refD) - new Date(st.fecha)) / 864e5) : 0; st.viejo = st.dias > DIAS_VIEJO; }
  for (const [id, c] of Object.entries(P.comercios || {})) if (!ST[id] && !FUERA.has(id)) ST[id] = { id, name: c.name, tipo: "super", color: "#64748b", comercio: true, lista: c.lista || null };
  P.medioBy = Object.fromEntries(P.medios.map(m => [m.id, m]));
  const hoyIso = hoyAR();
  P.vencidas = P.promos.filter(pr => pr.hasta && pr.hasta < hoyIso).length;
  P.promos = P.promos.filter(pr => !pr.hasta || (pr.desde || "") <= hoyIso && hoyIso <= pr.hasta);
  if (FUERA.size) P.promos = P.promos.filter(pr => (pr.stores = pr.stores.filter(x => !FUERA.has(x))).length);
  if (MEDIOS) MEDIOS = MEDIOS.filter(id => P.medioBy[id]);
  if (UBIC) { await loadSuc(); calcCerca(); }
  if (iniP) iniP.then(usarInicio);
}
/* el historial viene compacto (v: 2): por comercio, [día, precio, día, precio…] con los días en que cambia el precio.
   Se expande solo el producto que se mira, para no ocupar memoria con los 29.000 productos. */
function histSer(h, id) {
  const s = h.series[id]; if (!s || h.v !== 2) return s;
  h._x ||= {}; if (h._x[id]) return h._x[id];
  const n = h.dates.length, o = {};
  for (const [sid, pr] of Object.entries(s)) {
    const a = new Array(n).fill(null);
    for (let k = 0; k < pr.length; k += 2) { const fin = k + 2 < pr.length ? pr[k + 2] : n; for (let i = pr[k]; i < fin; i++) a[i] = pr[k + 1]; }
    o[sid] = a;
  }
  return (h._x[id] = o);
}
/* el historial está partido en 100 archivos (data/hist/NN.json, por los dos últimos dígitos del código): para una
   ficha se baja ~20 KB en vez de los 12 MB enteros. Si no están (datos viejos), se usa history.json completo. */
const HSH = {};
const nnDe = id => String(id).replace(/^0+/, "").slice(-2).padStart(2, "0");
async function hist(ids) {
  if (HIST) return HIST;
  if (ids && ids.length) {
    const partes = await Promise.all([...new Set(ids.map(nnDe))].map(nn => (HSH[nn] ||= fetch(`${DIR()}hist/${nn}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null))));
    if (partes.every(Boolean)) { const h = { v: 2, dates: [], series: {} }; for (const x of partes) { if (x.dates.length > h.dates.length) h.dates = x.dates; Object.assign(h.series, x.series); } return h; }
  }
  HIST = await fetch(DIR() + "history.json").then(r => r.json()).catch(() => ({ dates: [], series: {} }));
  return HIST;
}

/* ---------- precios ---------- */
const EMO = [["leche", "🥛"], ["yogur", "🥛"], ["queso", "🧀"], ["manteca", "🧈"], ["dulce de leche", "🍯"], ["huevo", "🥚"], ["yerba", "🧉"], ["café", "☕"], ["azúcar", "🍬"], ["harina", "🌾"], ["aceite", "🫒"], ["arroz", "🍚"], ["fideo", "🍝"], ["puré", "🍅"], ["atún", "🐟"], ["galletita", "🍪"], ["mayonesa", "🥚"], ["sal ", "🧂"], ["pan ", "🍞"], ["gaseosa", "🥤"], ["agua", "💧"], ["jugo", "🧃"], ["cerveza", "🍺"], ["vino", "🍷"], ["detergente", "🧽"], ["lavandina", "🧴"], ["jabón líquido", "🧺"], ["jabón en polvo", "🧺"], ["suavizante", "🧺"], ["papel", "🧻"], ["rollo", "🧻"], ["shampoo", "🧴"], ["pasta dental", "🪥"], ["jabón de tocador", "🧼"], ["desodorante", "🧴"], ["pañal", "👶"], ["perro", "🐶"], ["gato", "🐱"]];
const emoji = p => { const n = p.name.toLowerCase() + " "; const f = EMO.find(([k]) => n.includes(k)); return f ? f[1] : (D.cats.find(c => c.id === p.cat) || {}).emoji || "🛒"; };
/* foto del producto (de la tienda online); si no hay o no carga, un dibujito según el tipo */
/* fotos más livianas: wsrv.nl (código abierto, gratis) las entrega en WebP al tamaño justo (unos 60% menos de datos).
   Si ese servicio falla, se usa la foto original de la tienda; y si tampoco carga, el emoji del producto. */
const fotoChica = (src, w = 200) => `https://wsrv.nl/?url=${encodeURIComponent(src)}&w=${w}&h=${w}&fit=contain&cbg=white&output=webp&q=78&we`;
function fotoFalla(img, e) {
  if (img.dataset.orig && img.src !== img.dataset.orig) { img.src = img.dataset.orig; img.removeAttribute("data-orig"); return; }
  img.parentNode.classList.remove("hasimg"); img.replaceWith(document.createTextNode(e));
}
window.fotoFalla = fotoFalla;   // la usa el onerror de cada foto (no se renombra al achicar el código)
/* mejoras 27/12 · 6: si la foto llega casi vacía (menos de 40 px, como los «sin imagen» de 1 px) cuenta como que falló.
   Mientras carga se ve el dibujito detrás (app.css, .hasimg::before), no un cuadro en blanco. */
window.fotoOk = img => { if (img.naturalWidth < 40 || img.naturalHeight < 40) fotoFalla(img, img.parentNode.dataset.e); else img.parentNode.classList.add("ok"); };
function prodImg(p, cls) {
  const e = emoji(p);
  return p.img ? `<div class="${cls} hasimg" data-e="${e}"><img src="${esc(fotoChica(p.img))}" data-orig="${esc(p.img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onload="fotoOk(this)" onerror="fotoFalla(this,'${e}')"></div>`
    : `<div class="${cls}" aria-hidden="true">${e}</div>`;
}
/* precio por kilo, litro o unidad; null si el tamaño no está o es dudoso (p. ej. "4 l" leído como 200 l) */
// (en electrodomésticos, ropa o tecnología, los litros o kilos son capacidad: no hay "precio por litro" de un microondas)
const tamOK = p => p.bq > 0 && (p.bu === "un" ? p.bq <= 1000 : p.bq <= 50 && !(p._noalim ??= ["Electrodomésticos", "Celulares y tecnología", "Textil"].some(k => RUBRO_RX[k].test(nrm(p.name)))));
const perUnit = (p, price) => (tamOK(p) ? price / p.bq : null);
const unitTxt = (p, price) => { const u = perUnit(p, price); return u ? `${money(u)} por ${UNIT[p.bu] || p.bu}` : ""; };
/* cada oferta puede tener precio en el local (p) y/o online (po); c = "tienda" | "online" */
const base = (o, c) => (c === "online" ? o.po : o.p);
const promoOf = (o, c) => (c === "online" ? o.promoo : o.promo);
const chans = o => ["tienda", "online"].filter(c => base(o, c) && (S.canal === "ambos" || S.canal === c));
const allChans = o => ["tienda", "online"].filter(c => base(o, c));
/* mayoristas: la base oficial da el precio por unidad llevando el bulto cerrado (o.bulto unidades), no el de una suelta.
   Ese precio solo entra en las cuentas si llevás al menos un bulto, y no cuenta como "el más barato" de una unidad. */
const bultoDe = (o, c) => (c === "tienda" && o.bulto > 1 ? o.bulto : 0);
const usable = (o, c, qty = 1) => base(o, c) && !(bultoDe(o, c) > qty);
/* precio llevando 1 unidad (la promo solo cuenta si no exige llevar más de 1) */
function price1(o, c) { const pr = promoOf(o, c); return pr && pr.n <= 1 ? pr.pu : base(o, c); }
/* auditoría 18/12 · S1: UNA SOLA REGLA de "el más barato". La usan la lista, la ficha y el asistente (js/asistente.js);
   las páginas /p/ y /precios/ usan la misma en Python (scripts/regla_precio.py) y tests/regla compara las dos.
   Candidatos de un producto, del más barato al más caro {o, c, v, e}: sin precios mal cargados (si hay otros), sin
   precios por bulto, sin cadenas con datos de más de 3 días (si hay precios al día); lo online compite sumando el envío
   (una yerba online a $3.967 + $3.999 de envío no es "la más barata"). Las cadenas lejanas ya vienen sacadas (FUERA). */
function candidatos(p, filter = null, todos = true) {   // todos = false: solo el primero (más rápido, para best)
  const l = [], ok = o => !filter || filter.has(o.s);
  const sanos = p.offers.some(o => !o.anom && ok(o));   // un precio mal cargado no cuenta como "el más barato"
  const frescos = p.offers.some(o => ok(o) && chans(o).some(c => !viejo(o, c)));
  for (const o of p.offers) {
    if (!ok(o) || (o.anom && sanos)) continue;
    for (const c of chans(o)) { if (bultoDe(o, c) || (frescos && viejo(o, c))) continue; const v = price1(o, c), x = { o, c, v, e: v + (c === "online" ? ((ST[o.s] || {}).online || {}).envio || 0 : 0) }; if (todos) l.push(x); else if (!l[0] || x.e < l[0].e) l[0] = x; }
  }
  return todos ? l.sort((a, b) => a.e - b.e) : l;
}
/* la opción más barata de un producto: {o, c, v} */
function best(p, filter = null) {
  let b = candidatos(p, filter, false)[0] || null;
  if (!b) for (const o of p.offers) for (const c of chans(o)) { if (filter && !filter.has(o.s)) continue; const v = price1(o, c); if (!b || v < b.v) b = { o, c, v }; }   // solo hay precios por bulto
  return b || { o: p.offers[0], c: allChans(p.offers[0])[0], v: price1(p.offers[0], allChans(p.offers[0])[0]) };
}
/* ¿el precio de hoy es bueno? Una sola regla para la lista y la ficha, así nunca se contradicen.
   p.hab = [precio habitual, días, subió hace poco y volvió] (scripts/build_data.py, habitual):
   ±5% del habitual es "normal"; más abajo, "Buen precio"; más arriba, "Más caro que lo normal".
   Auditoría 18/12 · S1: el habitual se calcula sin las cadenas regionales (las que en CABA no se ven); si con ellas da
   otro valor, viene como 4.º dato y se usa solo cuando alguna regional se ve en tu zona (D.regionales). */
function veredicto(p, ahora) {
  if (!p.hab || !(ahora > 0)) return null;
  const [m0, dias, sube, mr] = p.hab, med = mr && (D.regionales || []).some(id => ST[id]) ? mr : m0;
  if (!med) return null;
  const d = (ahora - med) / med;
  return { med, dias, sube: !!sube, q: Math.round(Math.abs(d) * 100), k: d <= -0.05 ? "dn" : d >= 0.05 ? "up" : "" };
}
/* mejoras 27/12 · 11: la frase del veredicto, corta y sin repetir «habitual». Es la misma que ven las páginas /p/ y
   /precios/ (scripts/regla_precio.py, veredicto_txt; tests/regla/veredicto.mjs comprueba que digan lo mismo) */
function verTxt(v, oferta) {
  const per = v.dias >= 28 ? "el último mes" : `los últimos ${v.dias} días`, m = money(v.med);
  return v.k === "dn" ? [`<b>Buen precio:</b> ${v.q}% menos que lo normal en ${per} (${m})`, "dn"]
    : v.k === "up" ? [`<b>Más caro que lo normal:</b> ${v.q}% más que lo normal en ${per} (${m})`, "up"]
    : [`<b>Precio normal:</b> en ${per} costó parecido (${m})${oferta ? ". Lo anuncian como oferta, pero es lo que suele costar" : v.sube ? ". Si lo ves anunciado como oferta, no es una rebaja real" : ""}`, ""];
}
const hasPromo = p => p.offers.some(o => o.promo || o.promoo);
function lineCost(o, c, qty) {
  const b = base(o, c), pr = promoOf(o, c);
  if (pr && qty >= pr.n) {
    const inPromo = Math.floor(qty / pr.n) * pr.n, total = inPromo * pr.pu + (qty - inPromo) * b;
    return { total, save: qty * b - total, promo: pr };
  }
  return { total: qty * b, save: 0, promo: null };
}
const offerAt = (p, sid) => p.offers.find(o => o.s === sid && !o.anom);   // los precios mal cargados no entran en las cuentas

/* ---------- descuentos por medio de pago ---------- */
/* una promo cuenta para los cálculos si la persona tiene el medio (y lo que la promo además requiera, p. ej. ser jubilado).
   Auditoría 18/12 · S2 (regla del dueño): sin "Mis medios" elegidos NO se aplica ningún descuento de banco o billetera
   (antes se usaban todos los que no piden una condición especial). Solo "¿Dónde conviene?" calcula aparte cuánto
   podrías ahorrar ("posible"), sin restarlo del total. */
const needs = pr => (pr.requiere || []);
/* UN SOLO CONTADOR de descuentos (revisión 16/12/2026): la portada, «Descuentos por día» y las páginas /descuentos/
   cuentan lo mismo: los vigentes del día con % o cuotas. «Sin requisitos» = con % y sin pedir nada más (jubilados,
   un plan del banco). Las páginas /descuentos/ usan la misma regla (scripts/make_descuentos.py, del_dia). */
const promosDia = (d, ok = () => true) => P.promos.filter(pr => pr.dias.includes(d) && (pr.pct > 0 || pr.cuotas > 0) && ok(pr));
const sinReq = pr => pr.pct > 0 && !needs(pr).length;
const zonaPromos = () => (!PROV ? "CABA y GBA" : PROV === "AR-B" ? "provincia de Buenos Aires" : provNombre(PROV) || "tu provincia");
const cuentaTxt = (l, cerca, mios) => { const a = l.filter(sinReq).length, b = l.length - a; return `<b>${l.length} ${l.length === 1 ? "descuento" : "descuentos"}</b> en ${mios ? "tus comercios de " : ""}${esc(zonaPromos())}${cerca ? " cerca tuyo" : ""}${l.length ? ` (${a} sin requisitos${b ? ` y ${b} con requisitos o en cuotas` : ""})` : ""}`; };
const mineOk = (pr, posible) => {
  if (pr.medio === "todos") return !MEDIOS || needs(pr).every(r => MEDIOS.includes(r));   // vale con cualquier medio de pago
  return MEDIOS ? (MEDIOS.includes(pr.medio) || (pr.bancos || []).some(b => MEDIOS.includes(b))) && needs(pr).every(r => MEDIOS.includes(r)) : !!posible && !needs(pr).length;
};
/* cuántos beneficios tiene un medio: los propios y, para los bancos, los de MODO / Cuenta DNI en los que participa */
const promosDe = id => P.promos.filter(pr => pr.medio === id || (pr.bancos || []).includes(id));
const canalOk = (pr, c) => pr.canal === "ambos" || pr.canal === c;
function promosFor(sid, day, c, { mine = true, withCuotas = false } = {}) {
  return P.promos.filter(pr => pr.stores.includes(sid) && pr.dias.includes(day) && (withCuotas || pr.pct > 0) && (!mine || mineOk(pr, mine === "posible")) && canalOk(pr, c));
}
/* ¿El descuento se suma a las ofertas del súper? Usa el campo "acumulable" si la promo lo trae (true/false)
   y si no, lo deduce de la nota. Devuelve "si", "no", "parcial" (depende del comercio) o "?" (no lo informa). */
const sinTilde = t => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function acumDe(pr, sid) {
  const a = pr.acumulable;
  if (a === true) return "si";
  if (a === false) return "no";
  if (a === "banco") return "banco";
  if (a && typeof a === "object") {
    const v = sid ? [a[sid]] : Object.values(a);
    if (v.every(x => x === true)) return "si";
    if (v.every(x => x === false)) return "no";
    return v.some(x => typeof x === "boolean") ? (sid ? "?" : "parcial") : "?";
  }
  const t = sinTilde(pr.nota);
  if (/no (es |son )?acumulable|no se (acumula|combina|suma)|no acumula/.test(t)) {
    const m = t.match(/en ([a-z0-9 ]+?) no se (acumula|combina|suma)/);
    const s = m && pr.stores.length > 1 && pr.stores.find(x => ST[x] && sinTilde(ST[x].name) === m[1].trim());
    if (s) return sid ? (sid === s ? "no" : "?") : "parcial";
    return "no";
  }
  if (/acumulable|se acumula|se suma a (las|otras)/.test(t)) return "si";
  return "?";
}
const acumPorComercio = pr => {
  const a = pr.acumulable;
  if (a && typeof a === "object") return Object.entries(a).filter(([k]) => ST[k]).map(([k, v]) => `${ST[k].name}: ${v ? "sí" : "no"}`).join(" · ");
  const m = sinTilde(pr.nota).match(/en ([a-z0-9 ]+?) no se (acumula|combina|suma)/), s = m && pr.stores.find(x => ST[x] && sinTilde(ST[x].name) === m[1].trim());
  return s ? `${ST[s].name}: no · los demás: no informado` : "";
};
/* mejoras 27/12 · 11: sin la jerga de folleto bancario («Se acumula», «Acumulación no informada») */
const ACUM = {
  si: ["si", "check", "Se suma a las ofertas del súper:", "con un 2x1, una 2.ª unidad o un precio rebajado, el descuento se aplica sobre el precio ya rebajado."],
  no: ["no", "x", "No se suma a las ofertas:", "si el producto ya tiene una oferta del súper, el descuento del banco o billetera no se agrega."],
  banco: ["ban", "info", "Se suma a otros descuentos bancarios", "pero no aclara si también se suma a las ofertas del propio súper."],
  "?": ["nd", "circle-help", "No sabemos si se suma a las ofertas:", "la fuente no lo dice. Revisá las bases antes de pagar."],
};
const ACUM_CORTO = { si: "Se suma a las ofertas del súper", no: "No se suma a las ofertas", banco: "Se suma a otros descuentos de bancos", "?": "No sabemos si se suma a las ofertas", parcial: "Se suma a las ofertas según el comercio" };
function acumBadge(pr, corto) {
  const k = acumDe(pr);
  if (corto) { const c = { si: "si", no: "no", banco: "ban", "?": "nd", parcial: "parcial" }[k]; return `<span class="acum sm ${c}" title="${esc(acumPorComercio(pr))}">${ACUM_CORTO[k]}</span>`; }
  const ev = pr.acum_texto ? `<div class="acx">«${esc(pr.acum_texto.length > 200 ? pr.acum_texto.slice(0, 197) + "…" : pr.acum_texto)}»${pr.acum_fuente ? ` <a href="${esc(pr.acum_fuente)}" target="_blank" rel="noopener">ver bases ↗</a>` : ""}</div>` : "";
  if (k === "parcial") return `<div class="acum parcial"><svg class="ic" aria-hidden="true"><use href="#i-info"/></svg><div><b>Se suma a las ofertas según el comercio:</b> ${esc(acumPorComercio(pr))}.${ev}</div></div>`;
  const [c, i, t, d] = ACUM[k];
  return `<div class="acum ${c}"><svg class="ic" aria-hidden="true"><use href="#i-${i}"/></svg><div><b>${t}</b> ${esc(d)}${ev}</div></div>`;
}
/* ¿un producto queda afuera de un descuento? Según los rubros, productos puntuales y marcas que nombran sus bases
   (scripts/exclusiones.py). Si las bases no dicen nada, se asume que vale (y la promo avisa que hay que mirarlas). */
const RUBRO_RX = {
  "Carnes": /\b(carne|carnes|asado|nalga|vacio|bife|bifes|milanesa|milanesas|pollo|suprema|pata muslo|cerdo|bondiola|pechito|matambre|peceto|cuadril|lomo|hamburguesa|hamburguesas|achura|chorizo|morcilla|cordero|picada|osobuco|falda|roast beef|tapa de asado)\b/,
  "Embutidos": /\b(chorizo|chorizos|salame|salamin|morcilla|salchicha|salchichas|longaniza|mortadela|leberwurst)\b/,
  "Fiambrería": /\b(jamon|fiambre|mortadela|salame|salamin|paleta cocida|queso de maquina|bondiola)\b/,
  "Pescados": /\b(pescado|merluza|salmon|filet de merluza|abadejo|langostino)\b/,
  "Vinos y bebidas con alcohol": /\b(vino|vinos|champagne|champana|espumante|sidra|cerveza|cervezas|fernet|whisky|vodka|gin|ron|aperitivo|licor|vermouth|malbec|cabernet|tinto|blanco dulce|syrah|chardonnay|torrontes|campari|gancia)\b/,
  "Leches infantiles": /\b(nutrilon|nutribaby|sancor bebe|enfamil|similac|nidina|leche infantil|formula infantil)\b/,
  "Electrodomésticos": /\b(microondas|licuadora|batidora|heladera|lavarropas|televisor|smart tv|plancha|aspiradora|ventilador|cafetera|tostadora|pava electrica|freidora|horno electrico|secador|anafe|estufa|caloventor|procesadora|minipimer)\b/,
  "Celulares y tecnología": /\b(celular|smartphone|notebook|tablet|auricular|auriculares|parlante|smartwatch)\b/,
  "Textil": /\b(acolchado|sabana|sabanas|toallon|remera|bermuda|pantalon|ropa interior|frazada)\b/,
};
const PUNT_RX = w => new RegExp(w.split(" ").filter(x => x.length > 2).map(x => `(?=.*\\b${x.replace(/(es|s)$/, "")})`).join(""));
function exclRx(pr) {
  const x = pr.excluye; if (!x) return null;
  if (!x._rx) x._rx = [...(x.no || []).map(n => RUBRO_RX[n]).filter(Boolean), ...(x.palabras || []).map(PUNT_RX),
    ...(x.marcas || []).map(m => new RegExp(`\\b${nrm(m).replace(/[^a-z0-9ñ ]/g, "").trim().replace(/\s+/g, "\\s*")}\\b`))];
  return x._rx;
}
const excluido = (p, pr) => { const rx = exclRx(pr); if (!rx || !rx.length) return false; const t = nrm(`${p.name} ${p.brand || ""}`).replace(/[-_.'´]/g, " "); return rx.some(r => r.test(t)); };

/* reg = lo que costaría sin las ofertas del súper. Si la promo no se acumula, o usás la oferta del súper o el
   descuento sobre el precio de lista: se cuenta solo lo que el descuento ahorra por encima de las ofertas. */
function payDiscount(sid, day, c, subtotal0, mine = true, reg0 = subtotal0, lines = null) {
  let r = { disc: 0, promo: null };
  for (const pr of promosFor(sid, day, c, { mine })) {
    let d, subtotal = subtotal0, reg = reg0;
    if (lines && pr.excluye) for (const l of lines) if (excluido(l.p, pr)) { subtotal -= l.lc.total; reg -= l.qty * base(l.o, c); }   // lo excluido no suma para el descuento
    if (subtotal <= 0) continue;
    if (acumDe(pr, sid) === "no" && reg > subtotal + 0.5) {
      if (reg < (pr.minimo || 0)) continue;
      d = Math.max(0, subtotal - (reg - Math.min(reg * pr.pct / 100, pr.tope ?? Infinity)));
    } else {
      if (subtotal < (pr.minimo || 0)) continue;
      d = Math.min(subtotal * pr.pct / 100, pr.tope ?? Infinity);
    }
    if (d > r.disc) r = { disc: d, promo: pr };
  }
  return r;
}
const medio = pr => P.medioBy[pr.medio] || { name: pr.medio, tipo: "" };
const medioName = pr => medio(pr).name;
/* bases y condiciones oficiales: la página de descuentos del comercio (cada promo tiene su "ver legal") y la del banco o billetera */
function bases(pr) {
  const out = [], vistos = new Set(), add = (url, nombre) => { if (url && !vistos.has(url)) { vistos.add(url); out.push({ url, nombre }); } };
  for (const s of pr.stores) if (ST[s] && ST[s].promos_url) add(ST[s].promos_url, ST[s].name);
  const m = medio(pr); add(m.promos_url, m.name);
  if (!out.length && pr.fuente && pr.fuente_tipo === "oficial") add(pr.fuente, "la fuente oficial");
  return out;
}
const basesBtns = (pr, uno) => { const b = bases(pr); if (!b.length) return ""; const xs = uno ? b.slice(0, 1) : b;
  const a = x => `href="${esc(x.url)}" target="_blank" rel="noopener" data-salida="bases|${esc(pr.id)}" title="Bases y condiciones oficiales en ${esc(x.nombre)}"`;
  if (uno || xs.length === 1) return `<a class="go sec${uno ? " sm" : ""}" ${a(xs[0])}>${ic("file-text")} Bases y condiciones ↗</a>`;
  return `<span class="bk-l">${ic("file-text")} Bases y condiciones:</span> ${xs.map(x => `<a class="go sec sm" ${a(x)}>${esc(x.nombre)} ↗</a>`).join(" ")}`; };
const topeTxt = pr => pr.tope ? `tope ${money(pr.tope)}${pr.periodo_tope ? " por " + pr.periodo_tope : ""}` : "sin tope";
const pagoTxt = pr => (pr.pago || []).map(k => (P.formas_pago[k] || { t: k }).t).join(" o ");
const FUENTE = { oficial: "página oficial", relevamiento: "relevamiento de sitios oficiales", prensa: "nota periodística" };
/* cómo pagar: ícono de línea por forma de pago (antes, el emoji de promos.json) */
const FPI = { qr_modo: "qr-code", qr_billetera: "qr-code", qr_billetera_tarjeta: "qr-code", nfc: "nfc", cuenta_digital: "landmark", online_tarjeta: "shopping-cart", online_billetera: "shopping-cart", presentar: "id-card", ver_condiciones: "circle-help" };
const fpIc = k => ic(FPI[k] || "credit-card");
const pagoIcon = pr => fpIc((pr.pago || [])[0]);

/* ---------- insignias y logos ---------- */
function badge(kind, id, name, color, sigla) {
  const src = ((CFG[kind === "s" ? "logos" : "logos_medios"]) || {})[id];
  if (src) return `<img class="logo-img${kind === "m" ? " m" : ""}" src="${esc(src)}" alt="" loading="lazy" onload="if(this.naturalWidth>3.5*this.naturalHeight)this.classList.add('wide')">`;
  /* iniciales cuando no hay logo: sin "de/del/la" ni lo que va entre paréntesis, así "Banco de Corrientes" (Co) y
     "Banco del Chubut" (Ch) no salen las dos "DC"; con una sola palabra, sus dos primeras letras */
  const pal = name.replace(/\(.*?\)/g, " ").replace(/^(Banco|Tarjeta)\s+/i, "").split(/\s+/).filter(w => /^[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(w) && !/^(de|del|la|las|los|el|y)$/i.test(w));
  const una = pal.length === 1 ? pal[0] : "";
  const sg = sigla || (una && una === una.toUpperCase() && una.length <= 3 ? una : una.length > 2 ? una[0].toUpperCase() + una[1].toLowerCase() : pal.slice(0, 2).map(w => w[0]).join("").toUpperCase());
  return `<span class="bdg${kind === "m" ? " m" : ""}" style="--c:${color || "var(--ink2)"}" aria-hidden="true">${esc(sg)}</span>`;
}
const TIPO_COLOR = { banco: "#1d4ed8", billetera: "#0f766e", tarjeta: "#7c3aed", programa: "#b45309", general: "#475569" };
const medioBadge = m => badge("m", m.id, m.name, TIPO_COLOR[m.tipo]);

/* ---------- tiendas ---------- */
const isApp = sid => ST[sid].tipo === "app";
const chanName = (sid, c) => (c === "online" ? (ST[sid].online && ST[sid].online.nombre) || ST[sid].name + " online" : ST[sid].name);
function storeChip(sid, c = null) {
  const s = ST[sid];
  const extra = c === "online" && !isApp(sid) ? ' <span class="tag b sm">online</span>' : "";
  return `<span class="store">${badge("s", sid, s.name, s.color, s.sigla)}<span class="snm">${esc(s.name)}</span>${extra}</span>`;
}
/* búsqueda en la tienda: cada cadena carga el producto con otro nombre ("Deo REXONA v8 250ml" en una es
   "Antitranspirante masculino Rexona V8 250 ml" en otra), así que se busca por marca + 1 o 2 palabras clave */
const PAL_GEN = new Set("de del la las el los con sin para y en x por deo desod ant antitransp alim bot bli fl cep dent shamp acond pack un uni ud unid unidades u ml cc gr grs g kg l lt lts cm mm cm3 c".split(" "));
/* Electro y hogar: apartado aparte del súper (rubros «e-…»). Pedido de 14/12/2026: que no le quite lugar a lo del súper. */
const esE = p => (p.cat || "").startsWith("e-"), catsE = () => D.cats.filter(c => c.id.startsWith("e-")), catsS = () => D.cats.filter(c => !c.id.startsWith("e-"));
const ENOTA = "Por ahora comparamos los precios de los supermercados. En casas de electrodomésticos puede haber mejores precios, y muchos descuentos bancarios del súper no valen para electro: revisá las condiciones.";
const MARCA_NO = new Set(["generico", "sin marca", "s/d", "sd", "varios", "otros", ""]);
function claveBusqueda(p) {
  const n = t => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const marca = MARCA_NO.has(n(p.brand).trim()) ? "" : n(p.brand).trim();
  const mt = new Set(marca.split(/\s+/));
  const pal = n(p.name).replace(/[,()]/g, " ").split(/\s+/).filter(w => w.length >= 2 && !w.includes(".") && !w.includes("/") && !PAL_GEN.has(w) && !mt.has(w)
    && !/^x?\d+([.,]\d+)?(x\d+)?(ml|cc|cm3|l|lt|lts|g|gr|grs|kg|kgs|cm|mm|m|un|uni|unid|u|ud|uds|mts)?$/.test(w));
  return [marca, ...pal.slice(0, marca ? 2 : 3)].filter(Boolean).join(" ") || p.name.replace(/\s\d.*$/, "");
}
const goUrl = (sid, p) => { const u = ST[sid].buscar; return u ? u.replaceAll("{q}", encodeURIComponent(claveBusqueda(p))) : null; };
/* comercios sin tienda online con productos: en vez de un enlace que no sirve, llevamos a sus sucursales en el mapa */
const sinTienda = (sid, sm) => (ST[sid].online && ST[sid].online.solo_app)
  ? `<span class="go sec nolink${sm ? " sm" : ""}" title="Se compra desde la app de ${esc(ST[sid].name)}">${ic("smartphone")} Solo desde la app</span>`
  : `<a class="go sec${sm ? " sm" : ""}" href="#mapa" data-close title="${esc(ST[sid].name)} no vende online: mirá sus locales cercanos">${ic("store")} No vende online · Ver locales</a>`;   // mejoras 27/12 · 11: «local», no «sucursal»
/* Google Maps: la sucursal más cercana a tu ubicación (o las cercanas a donde estés, si no cargaste ubicación) */
function mapaUrl(sid) {
  const s = ST[sid], l = SUC && SUC[sid];
  if (UBIC && l && l.length) {
    let m = null; for (const b of l) { const d = dist(UBIC.lat, UBIC.lon, b[0], b[1]); if (!m || d < m.d) m = { d, b }; }
    return `https://www.google.com/maps/dir/?api=1&origin=${UBIC.lat},${UBIC.lon}&destination=${m.b[0]},${m.b[1]}`;
  }
  const zona = UBIC && UBIC.label && !UBIC.gps && !UBIC.mapa ? " " + UBIC.label : PROV ? " " + provNombre(PROV) : "";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((s ? s.name : sid) + " supermercado" + zona)}`;
}
function shipping(sid, c, sub) {
  if (c !== "online") return 0;
  const on = ST[sid].online || {};
  if (on.gratis_desde && sub >= on.gratis_desde) return 0;
  return on.envio || 0;
}
// De dónde sale el costo de envío de una tienda online: se muestra debajo de cada costo.
function envFuente(sid, corto) {
  const on = (ST[sid] || {}).online || {};
  if (!on.envio && !on.envio_estado) return "";
  const f = on.envio_visto ? on.envio_visto.split("-").reverse().slice(0, 2).join("/") : "";
  if (on.envio_estado !== "verificado") return corto ? "estimado" : `Envío estimado: ${esc(on.envio_fuente || "la tienda no lo publica")}${on.envio_nota ? ` · ${esc(on.envio_nota)}` : ""}`;
  if (corto) return `verificado ${f}`;
  const src = on.envio_url ? `<a href="${esc(on.envio_url)}" target="_blank" rel="noopener">${esc(on.envio_fuente)}</a>` : esc(on.envio_fuente);
  return `Según ${src}, verificado el ${f}${on.envio_nota ? ` · ${esc(on.envio_nota)}` : ""}${on.gratis_desde ? ` · gratis desde ${money(on.gratis_desde)}` : ""}`;
}
const minNota = b => b.bajoMin ? `<div class="sub minn">${ic("triangle-alert")} Compra mínima online ${money(b.bajoMin)}: te faltan ${money(b.bajoMin - b.sub)}</div>` : "";
function envLinea(sid) { const t = envFuente(sid); return t ? `<div class="sub envf">${t}</div>` : ""; }

/* ---------- compra completa ---------- */
function options() {   // cada súper en cada canal (local / online) según el filtro elegido
  const out = [];
  for (const s of D.stores) {
    if (!mio(s.id)) continue;   // «Solo mis comercios»
    if (!isApp(s.id) && (S.canal !== "online") && !s.viejo) out.push({ sid: s.id, c: "tienda" });   // con precios viejos no entra en las cuentas
    if (s.online && S.canal !== "tienda") out.push({ sid: s.id, c: "online" });
  }
  return out;
}
function basketAt(sid, c, items, day) {
  let reg = 0, sub = 0; const miss = [], lines = [];
  for (const { p, qty } of items) {
    const o = offerAt(p, sid);
    if (!o || !usable(o, c, qty)) { miss.push(p); continue; }
    const lc = lineCost(o, c, qty); reg += qty * base(o, c); sub += lc.total; lines.push({ p, qty, o, lc });
  }
  /* si la persona no eligió sus medios de pago, el total NO resta descuentos de pago (puede no tener esa tarjeta):
     el mejor descuento posible se muestra aparte, como "si pagás con…" */
  const posible = payDiscount(sid, day, c, sub, "posible", reg, lines), pay = MEDIOS ? posible : { disc: 0, promo: null }, env = lines.length ? shipping(sid, c, sub) : 0,
    min = c === "online" && (ST[sid].online || {}).minimo || 0;   // compra mínima de la tienda online (Coto, Día): por debajo no te la venden
  return { sid, c, reg, sub, promoSave: reg - sub, pay, posible: MEDIOS ? null : posible, env, total: sub - pay.disc + env, miss, lines, bajoMin: sub < min ? min : 0 };
}
const rankAll = (items, day) => options().map(x => basketAt(x.sid, x.c, items, day)).filter(b => b.lines.length)
  .sort((a, b) => (a.miss.length - b.miss.length) || (!!a.bajoMin - !!b.bajoMin) || (a.total - b.total));
/* mejoras 27/12 · 1: el reparto entre comercios se arma mirando el TOTAL de verdad (descuento del medio de pago con su
   compra mínima y su tope, envío y mínimo de la tienda online). Antes cada producto iba donde estaba más barato SIN el
   descuento y recién después se aplicaba: si el descuento pedía un mínimo, el reparto podía quedarse corto y perderlo
   (con MODO en Día, mínimo $35.000, recomendaba Día + Disco $37.546 cuando Día + Carrefour Maxi salía $36.698).
   C[i][k] = lo que sale el producto k en la opción i, sin descuentos de pago (Infinity si no lo tiene).
   asig[k] = índice (en options()) del comercio donde va el producto k. */
const costos = (items, opts) => opts.map(x => items.map(({ p, qty }) => { const o = offerAt(p, x.sid); return o && usable(o, x.c, qty) ? lineCost(o, x.c, qty).total : Infinity; }));
function reparto(items, asig, opts, day, M = new Map()) {   // M: lo ya calculado de cada comercio con cada grupo de productos
  const g = new Map(); asig.forEach((i, k) => g.set(i, [...(g.get(i) || []), k]));
  const parts = [...g].map(([i, ks]) => { const c = i + ":" + ks; if (!M.has(c)) M.set(c, basketAt(opts[i].sid, opts[i].c, ks.map(k => items[k]), day)); return M.get(c); });
  if (parts.some(b => b.bajoMin || b.miss.length)) return null;
  let total = parts.reduce((a, b) => a + b.total, 0);
  const porPromo = {};   // un mismo tope por persona aunque se use en varios comercios
  for (const b of parts) if (b.pay.promo && b.pay.promo.tope) (porPromo[b.pay.promo.id] ||= { d: 0, t: b.pay.promo.tope }).d += b.pay.disc;
  for (const x of Object.values(porPromo)) total += Math.max(0, x.d - x.t);
  return { total, parts, asig };
}
/* Mejora un reparto entre los comercios «cual»: 1) le pasa productos a cada comercio, empezando por los que menos
   encarecen, por si así llega a la compra mínima de su descuento (o al envío gratis); 2) mueve productos de a uno, o
   cambia dos de lugar, mientras el total baje. dos = tiene que usar dos comercios (opción ②); con hasta 9 productos
   se prueban todas las formas de repartirlos entre los dos. */
function mejorar(items, asig, opts, day, C, cual, dos) {
  let m = null; const M = new Map();
  const prueba = a => { const r = reparto(items, a, opts, day, M); if (r && (!dos || r.parts.length > 1) && (!m || r.total < m.total - 0.5)) return m = r; };
  prueba(asig);
  if (dos && items.length < 10) { for (let b = 1; b < (1 << items.length) - 1; b++) prueba(items.map((_, k) => cual[b >> k & 1])); return m; }   // pocos productos: se prueban todas las formas
  for (const i of cual) {
    const a = [...asig];
    items.map((_, k) => k).filter(k => a[k] !== i && C[i][k] < Infinity).sort((x, y) => C[i][x] - C[a[x]][x] - C[i][y] + C[a[y]][y])
      .forEach(k => { a[k] = i; prueba([...a]); });
  }
  for (let v = 0, ok = 1; ok && m && v < 4; v++) {
    ok = 0;
    for (let k = 0; k < items.length; k++) {
      for (const i of cual) if (i !== m.asig[k] && C[i][k] < Infinity) { const a = [...m.asig]; a[k] = i; if (prueba(a)) ok = 1; }
      if (items.length < 16) for (let l = k + 1; l < items.length; l++) { const a = [...m.asig]; [a[k], a[l]] = [a[l], a[k]]; if (a[k] !== a[l] && C[a[k]][k] < Infinity && C[a[l]][l] < Infinity && prueba(a)) ok = 1; }   // o cambiar dos de lugar
    }
  }
  return m;
}
function bestSplit(items, day) {
  /* lo menos que podría salir cada par, con el descuento más grande del día en todo (t) y sin pasar su tope (d):
     se prueban del más prometedor al menos, y se corta cuando ninguno puede ganarle al mejor encontrado */
  const opts = options(), C = costos(items, opts), pares = [], pr = opts.map(x => (MEDIOS ? promosFor(x.sid, day, x.c, { mine: "posible" }) : [])),
    t = pr.map(l => Math.max(0, 1 - Math.max(0, ...l.map(x => x.pct)) / 100)), d = pr.map(l => Math.max(0, ...l.map(x => x.tope ?? Infinity)));
  for (let i = 0; i < opts.length; i++) for (let j = i + 1; j < opts.length; j++)
    if (opts[i].sid !== opts[j].sid) pares.push({ i, j, cota: Math.max(items.reduce((a, _, k) => a + Math.min(C[i][k] * t[i], C[j][k] * t[j]), 0), items.reduce((a, _, k) => a + Math.min(C[i][k], C[j][k]), 0) - d[i] - d[j]) });
  let bestR = null;
  for (const { i, j, cota } of pares.filter(x => x.cota < Infinity).sort((a, b) => a.cota - b.cota)) {
    if (bestR && cota >= bestR.total - 0.5) break;   // ni con el descuento más grande en los dos podría salir menos
    const r = mejorar(items, C[i].map((c, k) => (c <= C[j][k] ? i : j)), opts, day, C, [i, j], true);
    if (r && (!bestR || r.total < bestR.total)) bestR = r;
  }
  return bestR;
}

/* Cada producto donde sale menos, yendo a todos los comercios que haga falta. Se calcula igual que las otras
   opciones (con el descuento de medio de pago del día, sus topes y el envío si es online), así se pueden comparar.
   Como ir a muchos lugares incluye la posibilidad de ir a uno o a dos, nunca puede dar más caro que esas opciones. */
function bestMulti(items, day, bst, split) {
  const opts = options(), C = costos(items, opts), todos = opts.map((_, i) => i);
  const bruto = items.reduce((a, _, k) => a + Math.min(...C.map(f => f[k])), 0);
  if (!isFinite(bruto) || !bruto) return null;
  const armar = tasa => { const ta = opts.map(tasa); return items.map((_, k) => todos.reduce((m, i) => (C[i][k] * (1 - ta[i]) < C[m][k] * (1 - ta[m]) ? i : m), 0)); };
  const ini = [armar(() => 0), armar(x => payDiscount(x.sid, day, x.c, bruto).disc / bruto), split && split.asig].filter(Boolean), usados = [...new Set(ini.flat())];   // se mejora entre los comercios que ya aparecen
  const cands = ini.map(a => mejorar(items, a, opts, day, C, usados)).filter(Boolean);
  if (split) cands.push(split);
  if (bst && !bst.bajoMin) cands.push({ total: bst.total, parts: [bst] });
  return cands.sort((a, b) => a.total - b.total || a.parts.length - b.parts.length)[0] || null;
}

/* ---------- interfaz general ---------- */
function toast(t, ms = 4000) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), ms); }
function saveLista() {
  LS.set(PK("cs_lista"), LISTA); const n = Object.values(LISTA).reduce((a, b) => a + b, 0), el = $("#lcount");
  if (+el.dataset.n < n) { el.classList.remove("late"); requestAnimationFrame(() => el.classList.add("late")); }   // sumaste algo: el número late una vez
  el.textContent = n; el.dataset.n = n;
}
let PREF = LS.get(PK("cs_pref"), {});   // comercio elegido para cada producto del carrito {id: comercio}
const savePref = () => LS.set(PK("cs_pref"), PREF);
/* control del carrito en cada producto: "+" si no está; "− cantidad +" si ya está */
function addCtl(id) {
  const q = LISTA[id] || 0;
  const nom = BY[id] ? BY[id].name : "este producto";
  if (!q) return `<button class="add" data-inc="${id}" aria-label="Agregar ${esc(nom)} al carrito">+<span class="addt" aria-hidden="true">Agregar</span></button>`;
  return `<span class="qmini" data-qc="${id}"><button data-dec="${id}" aria-label="Uno menos de ${esc(nom)}">−</button><b aria-live="polite" aria-label="${q} en el carrito">${q}</b><button data-inc="${id}" aria-label="Uno más de ${esc(nom)}">+</button></span>`;
}
/* ofertas que dependen de la cantidad (2x1, 2da al 70%, llevando 3…) */
const promoQty = p => p.offers.flatMap(o => [["tienda", o.promo], ["online", o.promoo]].filter(([, pr]) => pr && pr.n > 1).map(([c, pr]) => ({ o, c, pr })));
function qtyHint(p, q, sid) {
  let ps = promoQty(p); if (sid) ps = ps.filter(x => x.o.s === sid);
  if (!ps.length || !q) return "";
  const x = ps.sort((a, b) => a.pr.pu / base(a.o, a.c) - b.pr.pu / base(b.o, b.c))[0], n = x.pr.n, w = chanName(x.o.s, x.c), r = q % n;
  if (q < n) return `Llevando ${n} se aplica «${x.pr.txt}» en ${w}: ${n - q === 1 ? "te falta 1 unidad" : `te faltan ${n - q} unidades`}.`;
  if (r) return `«${x.pr.txt}» en ${w} va de a ${n}: con ${q}, ${r === 1 ? "1 queda" : r + " quedan"} sin promo. Sumá ${n - r} o sacá ${r}.`;
  return `✓ Con ${q} unidades aplica «${x.pr.txt}» en ${w}: ${money(x.pr.pu)} c/u.`;
}
function setQty(id, q, sid) {
  q = Math.max(0, Math.min(999, q));
  if (!q) { delete LISTA[id]; delete PREF[id]; } else LISTA[id] = q;
  if (sid) PREF[id] = sid;
  saveLista(); savePref();
  $$(`[data-qc="${id}"], .add[data-inc="${id}"]`).forEach(el => (el.outerHTML = addCtl(id)));
  const h = q ? qtyHint(BY[id], q, PREF[id]) : "";
  toast(!q ? "Sacado de tu carrito" : h ? h : sid ? `✓ En tu carrito: ${q} · comprando en ${ST[sid].name}` : `✓ En tu carrito: ${q}`, h ? 5500 : 4500);
  if (location.hash === "#carrito") route();
  if (!$("#drawer").hidden && location.hash === "#p-" + id) openProduct(id);
}
const addToList = id => setQty(id, (LISTA[id] || 0) + 1);
function refreshAvisos() {
  if (!D) return { ids: [], bajaron: [] };
  const ids = Object.keys(AVISOS).filter(id => BY[id]);
  const bajaron = ids.filter(id => best(BY[id]).v < AVISOS[id]);
  $("#abtn").hidden = !ids.length;
  const c = $("#acount"); c.textContent = bajaron.length; c.dataset.n = bajaron.length;
  return { ids, bajaron };
}
const where = b => `${storeChip(b.o.s, b.c)}`;
/* el nombre con su presentación cuando el nombre no la dice ("Aceite Natura de girasol" · 1,5 l): hay productos
   con el mismo nombre en varios tamaños */
const conTam = p => esc(p.name) + (!/\d/.test(p.name) && tamOK(p) ? ` <span class="ptam">· ${esc(tamTxt({ q: p.bq, u: p.bu }))}</span>` : "");
/* mejoras 27/12 · 8: el nombre de la tarjeta lleva un enlace real a la página fija del producto (p/<código>.html), que
   scripts/make_pages.py arma para los productos en PAG_MIN comercios o más (MIN_COMERCIOS), así Google puede seguirlo.
   Al tocarlo se abre la ficha como siempre (ver el clic en [data-open]). Fuera del AMBA los precios son otros: sin enlace. */
const PAG_MIN = 6, nomA = (p, h) => (enAMBA() && p.offers.length >= PAG_MIN ? `<a class="plink" href="p/${encodeURIComponent(p.id)}.html" tabindex="-1">${h}</a>` : h);
function card(p) {
  const b = best(p, stFilter()), n = p.offers.length;
  /* la insignia de oferta es la del comercio cuyo precio se muestra; si la oferta es de otro, se dice de cuál
     (antes "20% de descuento" aparecía sobre "Más barato en Carrefour Maxi" cuando el 20% era de Día) */
  const ptb = promoOf(b.o, b.c), v = veredicto(p, b.v);
  /* mejoras 27/12 · 11: con un solo comercio la tarjeta dice «Solo en …» (antes «Más barato en …»).
     Una sola insignia (no tapan la foto). "Buen precio" sale de la misma regla que la ficha (veredicto). Ya no se
     muestra "Oferta en otro comercio" (el precio de la tarjeta era de otro) ni "Precio más bajo en 60 días", que a
     veces aparecía cuando la ficha decía "Precio normal" */
  const tags = [];
  if (v && v.k === "dn") tags.push(`<span class="tag g">Buen precio</span>`);
  else if (ptb) tags.push(`<span class="tag">${ic("tag")} ${esc(ptb.txt)}</span>`);
  else if (b.c === "online" && b.o.p && b.v < b.o.p) tags.push(`<span class="tag b">Más barato online</span>`);
  /* la flecha verde de "bajó" solo si la ficha no dice que está normal o caro */
  const dn = (!v || v.k === "dn") && p.offers.find(x => x.chg && x.chg.pct < 0 && !x.anom);
  return `<article class="prod" data-open="${p.id}" tabindex="0" aria-label="${esc(p.name)}: desde ${money(b.v)} en ${esc(chanName(b.o.s, b.c))}">
    ${prodImg(p, "ph")}
    <div class="tags">${tags.join("")}</div>
    <h3>${nomA(p, conTam(p))}</h3>
    <div><div class="from">${n === 1 ? "Solo en" : "Más barato en"} ${where(b)}</div>
      <div class="price">${money(b.v)}${b.c === "online" ? '<span class="sub env"> + envío</span>' : ""}</div>
      <div class="unit">${unitTxt(p, b.v)}${dn ? ` · <span class="chg dn">▼ ${String(Math.abs(dn.chg.pct)).replace(".", ",")} % en ${esc(ST[dn.s].name)}</span>` : ""}</div></div>
    <div class="meta"><span class="sub">en ${n} ${n === 1 ? "comercio" : "comercios"}</span>
      ${addCtl(p.id)}</div>
  </article>`;
}
function setTab(v) { $$(".tabs a, .bnav a").forEach(a => a.classList.toggle("on", a.dataset.v === v)); const tm = $("#tmenu"); if (tm) tm.classList.toggle("on", ["comparar", "mapa", "super", "sugerencias", "como", "electro"].includes(v)); const bm = $("#bmore"); if (bm) bm.classList.toggle("on", ["electro", "pagos", "buscar", "carrito", "como", "sugerencias", "legal", "nosotros"].includes(v)); }
const storeSelect = (id, val, label = "Todos los comercios") => `<select class="sel" id="${id}" aria-label="Comercio"><option value="">${label}</option>${grupos().map(([n, ss]) => `<optgroup label="${n}">${ss.map(s => `<option value="${s.id}" ${val === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</optgroup>`).join("")}</select>`;
const canalChips = () => `<div class="chips" role="group" aria-label="Dónde comprar">${[["ambos", "Local y online", "store"], ["tienda", "Solo en el local", "store"], ["online", "Solo online / apps", "shopping-cart"]].map(([v, t, i]) => `<button class="chip${S.canal === v ? " on" : ""}" data-canal="${v}">${ic(i)} ${t}</button>`).join("")}</div>`;

/* ---------- UBICACIÓN: comercios cerca ---------- */
let UBIC = LS.get(PK("cs_ubic"), null); if (UBIC && !(isFinite(UBIC.lat) && isFinite(UBIC.lon))) UBIC = null;   // ubicación mal guardada: se ignora   // { lat, lon, label, km }
let SUC = null;                        // sucursales con ubicación { comercio: [[lat, lon, dirección, barrio], …] }
async function loadSuc() {
  if (!SUC) {
    const [a, x] = await Promise.all([fetch(DIR() + "sucursales.json").then(r => (r.ok ? r.json() : {})).catch(() => ({})),
      fetch("data/sucursales_extra.json").then(r => (r.ok ? r.json() : {})).catch(() => ({}))]);   // las que la base informa sin longitud (Makro)
    const provs = enAMBA() ? ["AR-C", "AR-B"] : [PROV];
    for (const [sid, l] of Object.entries(x)) if (Array.isArray(l) && !(a[sid] || []).length) { const m = l.filter(b => provs.includes(b[4])); if (m.length) a[sid] = m; }
    SUC = a;
  }
  return SUC;
}
function dist(a, b, c, d) { const R = 6371, r = x => x * Math.PI / 180, dl = r(c - a), dn = r(d - b); const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
let CERCA = null;   // { comercio: { d, dir, zona } } con la sucursal más cercana dentro del radio
function calcCerca() {
  if (!UBIC || !SUC) { CERCA = null; return; }
  CERCA = {};
  for (const [sid, list] of Object.entries(SUC)) {
    if (!ST[sid]) continue;
    let m = null;
    for (const b of list) { const d = dist(UBIC.lat, UBIC.lon, b[0], b[1]); if (!m || d < m.d) m = { d, dir: b[2], zona: b[3] }; }
    if (m && m.d <= UBIC.km) CERCA[sid] = m;
  }
}
const kmTxt = d => d < 1 ? `${Math.round(d * 10) * 100} m` : `${d.toFixed(1).replace(".", ",")} km`;
/* filtro de comercios de Productos: los elegidos y, si está activado, solo los cercanos */
function stFilter() {
  let near = S.cerca && CERCA ? new Set(Object.keys(CERCA)) : null;
  if (misOn()) near = near ? new Set([...near].filter(x => FAV.has(x))) : new Set(FAV);
  if (S.stores.size && near) return new Set([...S.stores].filter(x => near.has(x)));
  return S.stores.size ? S.stores : near;
}
/* promos que valen en algún comercio cercano (o comprando online) */
const promoCerca = pr => !CERCA || pr.canal === "online" || pr.stores.some(s => CERCA[s]);
/* barrios y localidades de la provincia elegida (en AMBA, cada sucursal dice si es de CABA o de Buenos Aires) */
async function zonasProv() {
  await loadSuc();
  const zonas = {}, cuenta = {}, grupos = {};
  for (const list of Object.values(SUC)) for (const b of list) {
    const [la, lo, , z, pv] = b;
    if (!z || !/[a-záéíóúñ]{2}/i.test(z) || (PROV && pv && pv !== PROV)) continue;
    const k = nrm(z).replace(/[^a-z0-9]+/g, " ").trim();          // «Agronomia» y «Agronomía» son la misma
    const g = grupos[k] = grupos[k] || { pts: [], nom: {} };
    g.pts.push([la, lo]); g.nom[z] = (g.nom[z] || 0) + 1;
  }
  for (const g of Object.values(grupos)) {   // nombre: el más usado, y si empatan el que tiene tildes
    const z = Object.keys(g.nom).sort((a, b) => (g.nom[b] - g.nom[a]) || (/[áéíóúñ]/i.test(b) - /[áéíóúñ]/i.test(a)))[0];
    zonas[z] = g.pts; cuenta[z] = g.pts.length;
  }
  const nombres = Object.keys(zonas).sort((a, b) => a.localeCompare(b, "es"));
  const ej = PROV === "AR-C" ? "Palermo, Caballito, Belgrano" : PROV === "AR-B" || !PROV ? "Lanús, Quilmes, La Plata"
    : Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a]).slice(0, 3).join(", ");
  const centro = k => { const pts = zonas[k]; return { lat: pts.reduce((a, p) => a + p[0], 0) / pts.length, lon: pts.reduce((a, p) => a + p[1], 0) / pts.length }; };
  const buscar = v => nombres.find(n => nrm(n) === nrm(v)) || (v ? nombres.find(n => nrm(n).startsWith(nrm(v))) : null);
  /* ¿el punto (GPS) está en la provincia elegida? = hay alguna localidad de la provincia a menos de 40 km */
  const enProv = (lat, lon) => !nombres.length || nombres.some(k => zonas[k].some(p => dist(lat, lon, p[0], p[1]) < 40));
  return { zonas, nombres, ej, centro, buscar, enProv };
}
/* lista desplegable propia: se abre al tocar el campo y se filtra mientras escribís */
function zonaPicker(inp, nombres) {
  const box = document.createElement("div"); box.className = "zlist"; box.hidden = true; box.setAttribute("role", "listbox");
  inp.setAttribute("role", "combobox"); inp.setAttribute("aria-autocomplete", "list"); inp.setAttribute("aria-expanded", "false");
  inp.insertAdjacentElement("afterend", box);
  let act = -1;
  const draw = () => {
    const q = nrm(inp.value.trim());
    const ini = nombres.filter(n => !q || nrm(n).startsWith(q)), med = q ? nombres.filter(n => !nrm(n).startsWith(q) && nrm(n).includes(q)) : [];
    const l = ini.concat(med).slice(0, 400);
    act = -1;
    box.innerHTML = l.length ? l.map(n => `<button type="button" class="zop" role="option" data-z="${esc(n)}">${esc(n)}</button>`).join("")
      : `<div class="zno">No hay comercios cargados en esa localidad de ${esc(provNombre(PROV) || "tu provincia")}.</div>`;
    box.hidden = false; inp.setAttribute("aria-expanded", "true");
  };
  const cerrar = () => { box.hidden = true; inp.setAttribute("aria-expanded", "false"); };
  inp.addEventListener("focus", draw); inp.addEventListener("click", draw); inp.addEventListener("input", draw);
  inp.addEventListener("blur", () => setTimeout(cerrar, 180));
  inp.addEventListener("keydown", e => {
    const ops = [...box.querySelectorAll(".zop")]; if (box.hidden || !ops.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); act = (act + (e.key === "ArrowDown" ? 1 : -1) + ops.length) % ops.length; ops.forEach((o, i) => o.classList.toggle("on", i === act)); ops[act].scrollIntoView({ block: "nearest" }); }
    else if (e.key === "Enter" && act >= 0) { e.preventDefault(); inp.value = ops[act].dataset.z; cerrar(); }
    else if (e.key === "Escape") { e.stopPropagation(); cerrar(); }
  });
  box.addEventListener("mousedown", e => e.preventDefault());
  box.addEventListener("click", e => { const o = e.target.closest(".zop"); if (o) { inp.value = o.dataset.z; cerrar(); inp.dispatchEvent(new Event("change")); } });
}
async function modalUbic() {
  const Z = await zonasProv(), { zonas, nombres } = Z;
  openModal(`<h2>${ic("map-pin")} Mi ubicación</h2><p class="sub">La usamos solo en este navegador para mostrarte los comercios cercanos y sus promos. No se manda a ningún lado.</p>
    <div class="ugrid"><button class="btn" id="ugps">${ic("locate-fixed")} Usar mi ubicación actual</button><button class="btn sec" type="button" data-marcarmapa>${ic("map")} Marcarla en el mapa</button></div>
    <label class="flbl" for="uzona">O elegí tu barrio o localidad${PROV ? ` de ${esc(provNombre(PROV))}` : ""}</label>
    <div class="zwrap"><input class="inp" id="uzona" placeholder="Ej.: ${esc(Z.ej)}…" autocomplete="off" value="${UBIC && !UBIC.gps && !UBIC.mapa ? esc(UBIC.label) : ""}"></div>
    <label class="flbl" for="ukm">Hasta qué distancia</label>
    <select class="sel" id="ukm">${[1, 2, 3, 5, 10, 20].map(k => `<option value="${k}" ${(UBIC ? UBIC.km : 3) === k ? "selected" : ""}>${k} km</option>`).join("")}</select>
    <p class="sub" id="umsg" style="min-height:20px;margin:8px 0 0"></p>
    ${UBIC && CERCA ? `<div class="unear" style="margin-top:12px">${Object.keys(CERCA).sort((a, b) => CERCA[a].d - CERCA[b].d).slice(0, 12).map(id => `<span class="uchip" title="${esc(CERCA[id].dir)}">${badge("s", id, ST[id].name, ST[id].color, ST[id].sigla)} ${esc(ST[id].name)} <small>${kmTxt(CERCA[id].d)}</small></span>`).join("") || '<span class="sub">No hay locales en ese radio.</span>'}</div>` : ""}
    <div class="mfoot">${UBIC ? '<button class="btn sec sm" data-noubic>Quitar mi ubicación</button>' : '<button class="btn sec sm" data-close>Cancelar</button>'}<button class="btn sm" id="usave">Guardar</button></div>`);
  zonaPicker($("#uzona"), nombres);
  const save = async u => { UBIC = u; LS.set(PK("cs_ubic"), UBIC); await loadSuc(); calcCerca(); updUbic(); closeModal(); route(); toast(`${Object.keys(CERCA || {}).length} comercios cerca de ${u.label}`); ubicCambio(); };
  $("#ugps").onclick = () => {
    $("#umsg").textContent = "Buscando tu ubicación… (puede tardar unos segundos)";
    pedirUbicacion(pos => {
      const { latitude: lat, longitude: lon } = pos.coords;
      if (!Z.enProv(lat, lon)) { $("#umsg").innerHTML = `Tu ubicación actual está fuera de <b>${esc(provNombre(PROV))}</b>. Elegí una localidad de la lista o <button class="linkbtn" type="button" data-pcambiar2>cambiá de provincia</button>.`; $("[data-pcambiar2]").onclick = () => { closeModal(); $("#pbtn").click(); }; return; }
      save({ lat, lon, label: "tu ubicación actual", km: +$("#ukm").value, gps: true });
    },
      code => { $("#umsg").innerHTML = `${esc(geoError(code))} <button type="button" class="linkbtn" data-marcarmapa>Marcarla en el mapa</button>`; });
  };
  $("#usave").onclick = () => {
    const v = $("#uzona").value.trim(), k = Z.buscar(v);
    if (!k) { if (UBIC && !v) { UBIC.km = +$("#ukm").value; save(UBIC); return; } $("#umsg").textContent = v ? `«${v}» no es una localidad de ${provNombre(PROV) || "tu provincia"} con comercios cargados. Elegila de la lista.` : "Elegí tu barrio o usá tu ubicación actual."; return; }
    save({ ...Z.centro(k), label: k, km: +$("#ukm").value });
  };
}

/* ---------- INICIO ---------- */
/* canasta: para cada búsqueda, el producto que esté en más comercios (con datos reales cambia solo) */
const CANASTA = ["leche entera 1 l", "yerba mate 1 kg", "azucar 1 kg", "harina 0000 1 kg", "aceite girasol 1,5 l", "arroz largo fino 1 kg",
  "fideos spaghetti 500", "pure tomate", "huevos -kinder -choc -sorpresa -pascua", "pan lactal", "papel higienico", "detergente 500"];
let CAN = null, CAN_DE = null;
function canasta(L = D.products) {   // mejoras 27/12 · 10: L = el archivo de portada mientras no llega el catálogo
  if (!CAN || CAN_DE !== L) {
    CAN_DE = L;
    const used = new Set(), nom = L.map(p => nrm(p.name).replace(/(\d),(\d)/g, "$1.$2"));   // 19/12: los nombres se preparan una sola vez (antes, una vez por cada producto de la canasta)
    CAN = CANASTA.map(q => {
      const all = nrm(q).replace(/(\d),(\d)/g, "$1.$2").split(/\s+/).filter(Boolean);
      const ws = all.filter(w => w[0] !== "-"), no = all.filter(w => w[0] === "-").map(w => w.slice(1));
      const hits = L.filter((p, i) => { if (used.has(p.id)) return false; const n = nom[i];
        return ws.every(w => n.includes(w)) && !no.some(w => n.includes(w)); });
      const p = hits.sort((a, b) => b.offers.length - a.offers.length)[0];
      if (p) used.add(p.id);
      return p;
    }).filter(Boolean);
  }
  return CAN.map(p => ({ p, qty: 1 }));
}

function vInicio() {
  setTab("inicio");
  const day = S.iday ?? HOY;
  const delDia = d => promosDia(d, pr => pr.pct > 0 && (!needs(pr).length || mineOk(pr)) && promoCerca(pr) && pr.stores.some(mio));
  const cuenta = d => promosDia(d, pr => promoCerca(pr) && pr.stores.some(mio));
  const fv = pr => pr.stores.some(x => FAV.has(x)) ? 1 : 0;
  const promos = delDia(day).sort((a, b) => (mineOk(b, 1) - mineOk(a, 1)) || (fv(b) - fv(a)) || b.pct - a.pct);
  const pcard = pr => `<div class="pcard${MEDIOS && mineOk(pr) ? " mine" : ""}"><div class="ptop"><div class="pct">${pr.pct}%<small>${topeTxt(pr)}${pr.tope ? " " + tip("tope") : ""}</small></div>
        <div class="pmed">${medioBadge(medio(pr))}<div><b>${esc(medioName(pr))}</b><span class="tag gr sm">${esc(P.tipos[medio(pr).tipo] || "")}</span></div></div></div>
        <div class="pd">En ${pr.stores.map(s => (FAV.has(s) ? ic("star") + " " : "") + esc(ST[s] ? ST[s].name : s)).join(", ")}
        <div class="how">${pagoIcon(pr)} ${esc(pagoTxt(pr))}</div>
        ${pr.tope ? `<div class="tline">Ahorrás el máximo si comprás hasta <b>${money(pr.tope / pr.pct * 100)}</b></div>` : ""}</div>
        <div class="pbtns"><button class="linkbtn agl" data-agendar="${pr.id}">${ic("calendar")} Agendar</button> ${basesBtns(pr, true)}</div></div>`;
  const tile = st => { const src = (CFG.logos || {})[st.id]; return `<a class="stile" href="#buscar" data-tienda="${st.id}" title="Ver productos de ${esc(st.name)}">${src ? `<img src="${esc(src)}" alt="${esc(st.name)}" loading="lazy">` : `<span class="stn" style="color:${esc(st.color || "var(--ink)")}">${esc(st.name)}</span>`}</a>`; };
  const todosDia = cuenta(day), diaTxt = day === HOY ? "hoy" : `el ${DIAS[day].toLowerCase()}`;
  const cats = catsS().filter(c => c.id !== "otros"), ecats = catsE();
  $("#view").innerHTML = `
  <section class="hero2"><div class="wrap">
    <h1>Mirá en qué súper te sale más barato <span class="l2">antes de salir</span></h1>
    <p>El mismo producto en cada comercio, en el local y online</p>
    <ul class="hpills" aria-label="Por qué usar SuperBarato">
      <li>${ic("store")} ${D.stores.length} comercios comparados</li>
      <li>${ic("check")} Precios que los comercios informan al Estado, del ${fechaDM(D.updated)}</li>
      <li>${ic("check")} Gratis y sin registrarte</li>
    </ul>
  </div></section>
  <div class="wrap">
    <div class="hmov"><p>Compará el súper antes de salir · ${D.stores.length} comercios · Gratis</p><a class="btn hmov-b" href="#pagos" data-semana>${ic("credit-card")} Descuentos con tu banco, día por día</a></div>
    <nav class="atajos" aria-label="Accesos rápidos">
      <a href="#conviene">${ic("chart-column")}<span><b>Mi compra</b><small>Dónde sale más barata toda tu compra</small></span></a>
      <a href="#" data-scan>${ic("scan-barcode")}<span><b>Escanear</b><small>El código de barras, en el súper</small></span></a>
      <a href="#pagos">${ic("credit-card")}<span><b>Descuentos</b><small>Bancos y billeteras de cada día</small></span></a>
      <a href="#comparar">${ic("scale")}<span><b>Comparar</b><small>Productos lado a lado</small></span></a>
    </nav>
    <section class="blk"><div class="blk-h"><h2>Buscá por categoría</h2></div>
      <nav class="icats" aria-label="Categorías">${cats.map(c => `<a class="icat" href="#c-${c.id}"><span class="e" aria-hidden="true">${catIc(c)}</span><span>${esc(c.name)}</span></a>`).join("")}</nav></section>
    <section class="blk" id="ifil-ofertas"><div class="blk-h"><h2>Ofertas destacadas ${alDia(D.updated) || "de hoy"}</h2><a href="#ofertas">Ver todas las ofertas →</a></div><div class="ifila"></div></section>
    <section class="blk"><div class="blk-h"><h2>${ic("credit-card")} Descuentos con tu banco o billetera · ${day === HOY ? `hoy ${DIAS[day].toLowerCase()}` : DIAS[day].toLowerCase()}</h2><a href="#pagos" data-semana>Ver todos los beneficios →</a></div>
      <div class="week">${DIAS.map((d, i) => `<button class="day${i === day ? " on" : ""}" data-iday="${i}" aria-pressed="${i === day}">${DCORTO[i]}${i === HOY ? '<span class="hoy">HOY</span>' : ""}<small>${cuenta(i).length} desc.</small></button>`).join("")}</div>
      <p class="sub isub" id="icuenta">${diaTxt === "hoy" ? "Hoy hay" : `El ${DIAS[day].toLowerCase()} hay`} ${cuentaTxt(todosDia, CERCA, misOn())}. Abajo están los que se usan sin trámites extra${todosDia.length > promos.length ? `; los demás, en <a href="#pagos" data-semana>Descuentos por día</a>` : ""}.</p>
      ${P.promos.length < 10 ? `<div class="note warn">${ic("refresh-cw")} Estamos actualizando los descuentos de este mes. En los próximos días vas a ver todos los nuevos.</div>` : ""}
      ${MEDIOS ? "" : `<p class="sub isub">¿Querés ver solo los de tus tarjetas? <a href="#" data-medios>Elegí tus medios de pago</a>.</p>`}
      <div class="chips" style="margin:0 0 10px">${misChip()}</div>
      <div class="today">${promos.map(pcard).join("") || `<div class="empty">No hay descuentos cargados para el ${DIAS[day].toLowerCase()}.</div>`}</div>
    </section>
    <section class="blk" id="ifil-canasta"><div class="blk-h"><h2>Lo más buscado</h2><a href="#conviene">Comparar mi compra →</a></div><div class="ifila"></div></section>
    ${ecats.length ? `<a class="eband" id="eband" href="#electro"><span class="ee" aria-hidden="true">${ecats.slice(0, 3).map(catIc).join("")}</span><span class="et"><b>Electro y hogar</b><small>Teles, heladeras, lavarropas, aires y pequeños electro de los súper que comparamos</small></span><span class="btn sm">Ver electro y hogar →</span></a>` : ""}

    ${anuncio("inicio")}
    <section class="blk"><div class="blk-h"><h2>Los comercios que comparamos</h2></div>
      <div class="stiles">${D.stores.map(tile).join("")}</div></section>

    <section class="blk news" id="novedades-blk"><div><h2>${ic("mail")} Recibí las mejores ofertas de la semana</h2>
      <p>Creá tu cuenta gratis y elegí qué recibir: las ofertas y descuentos bancarios de cada semana, y un aviso cuando baja un producto que marcaste. Sin spam: te das de baja cuando quieras.</p></div>
      <button class="btn" data-news>Crear mi cuenta</button></section>
  </div>`;
  inicioFilas();
  $$("[data-iday]").forEach(b => b.onclick = () => { S.iday = +b.dataset.iday; vInicio(); });
  $$("[data-semana]").forEach(a => a.onclick = () => { S.pday = day; });
  $$("[data-tienda]").forEach(a => a.onclick = () => { S.stores = new Set([a.dataset.tienda]); S.cat = ""; S.q = ""; $("#q").value = ""; S.bpage = 1; });
}
/* filas de productos del inicio: se llenan cuando llegan los productos (primero los más comparados);
   mientras tanto, tarjetas grises. Con ahorro de datos no se bajan solos: un botón los trae. */
function inicioFilas() {
  const fo = $("#ifil-ofertas .ifila"), fc = $("#ifil-canasta .ifila"); if (!fo || !fc) return;
  const L = D.products && D.products.length ? D.products : INI;   // mejoras 27/12 · 10: mientras tanto, el archivo de portada
  if (!L) {
    const cn = navigator.connection || {}, lento = cn.saveData || /2g|3g/.test(cn.effectiveType || "");
    if (lento && !cargarCatalogo.hecho) {
      const b = `<div class="empty ifempty"><p>Para cuidar tus datos, los productos se cargan cuando los pedís.</p><button class="btn" type="button" data-ifcargar>Ver productos y ofertas</button></div>`;
      fo.innerHTML = b; fc.innerHTML = "";
      $$("[data-ifcargar]").forEach(x => x.onclick = () => { fo.innerHTML = esqueleto(4); cargarCatalogo(true); });
    } else if (!fo.firstElementChild) { fo.innerHTML = esqueleto(4); fc.innerHTML = esqueleto(4); }
    return;
  }
  const ofs = destacadasTodas(L).slice(0, 8).map(x => x.p), can = canasta(L).slice(0, 8).map(x => x.p);
  fo.innerHTML = ofs.length ? `<div class="grid ifgrid">${ofs.map(card).join("")}</div>` : `<p class="sub">Hoy no encontramos ofertas destacadas. <a href="#ofertas">Ver todas las ofertas</a></p>`;
  fc.innerHTML = can.length ? `<div class="grid ifgrid">${can.map(card).join("")}</div>` : "";
  $("#ifil-canasta").hidden = !can.length;
}
/* marcador de ubicación del encabezado */
function updUbic() { const l = $("#ulab"); if (l) l.textContent = UBIC ? (UBIC.gps ? `Tu ubicación · ${UBIC.km} km` : UBIC.mapa ? `Punto del mapa · ${UBIC.km} km` : `${UBIC.label} · ${UBIC.km} km`) : "Elegí tu ubicación"; $("#uloc").classList.toggle("on", !!UBIC); }

/* ---------- CONTADOR DE VISITAS (GoatCounter: gratis, anónimo, sin cookies; se activa poniendo el código en config.json) ---------- */
let GC_P = null;
function gc() {
  const code = (CFG.goatcounter || "").trim(); if (!code) return null;
  if (!GC_P) GC_P = new Promise(ok => { const sc = document.createElement("script"); sc.async = true; sc.src = "https://gc.zgo.at/count.js"; sc.dataset.goatcounter = `https://${code}.goatcounter.com/count`; sc.dataset.goatcounterSettings = '{"no_onload": true}'; sc.onload = ok; document.head.appendChild(sc); });
  return GC_P;
}
/* errores que le aparecen a la gente en su celular: se cuentan de forma anónima en el contador de visitas
   (solo el mensaje y dónde pasó, nada personal; como mucho 3 por visita) */
let ERRS = 0;
function reportarError(msg, src) {
  if (ERRS >= 3 || !(CFG && CFG.goatcounter)) return; ERRS++;
  const t = String(msg || "error").replace(/https?:\/\/\S+/g, "").slice(0, 90), donde = (String(src || "").split("/").pop() || "").slice(0, 40);
  evento(`error/${(location.hash.split("-")[0] || "#inicio").slice(1)}/${t.replace(/[^\w áéíóúñ.:]/gi, "").replace(/\s+/g, "-")}`, `Error: ${t} (${donde})`);
}
addEventListener("error", e => { if (e.message) reportarError(e.message, `${e.filename}:${e.lineno}`); });
addEventListener("unhandledrejection", e => reportarError(e.reason && (e.reason.message || e.reason), "promesa"));
/* ---------- aporte voluntario ("Invitanos un café"): siempre a la vista, pero sin tapar nada ni interrumpir ----------
   Pie de página, Conocenos y una línea al final de «¿Dónde conviene?». Nada de ventanas emergentes. El link se carga
   en site/config.json ("aporte"); mientras esté vacío no hay a dónde mandar el aporte y no se muestra. */
/* dentro de la app de Google Play (TWA) no se muestra: las tiendas no permiten pedir aportes con links de pago externos */
const enAppTienda = (() => { try { if (document.referrer.startsWith("android-app://")) sessionStorage.setItem("cs_twa", "1"); return sessionStorage.getItem("cs_twa") === "1"; } catch { return false; } })();
const aporteUrl = () => { const u = (CFG.aporte || "").trim(); return !enAppTienda && /^https:\/\//.test(u) ? u : ""; };
const aporteBtn = (txt = ic("coffee") + " Invitanos un café", cls = "btn sm aporte") => aporteUrl() ? `<a class="${cls}" data-aporte href="${esc(aporteUrl())}" target="_blank" rel="noopener">${txt}</a>` : "";
function aporteListo() {
  const u = aporteUrl();
  for (const f of [$("#faporte"), $("#baporte")]) if (f) f.hidden = !u;
  if (u) $$("[data-aporte]").forEach(a => { a.href = u; });
}
document.addEventListener("click", e => { if (e.target.closest("[data-aporte]")) contar("aporte-click"); });
const aporteLinea = ahorro => aporteUrl() ? `<p class="aporte-l"><span>${ic("heart")} ${ahorro >= 1000 ? `Eligiendo bien, en esta compra te ahorrás hasta <b>${money(ahorro)}</b>. ` : ""}SuperBarato es gratis y se sostiene con aportes voluntarios.</span> ${aporteBtn()}</p>` : "";

function contar(v) { const p = gc(); if (p) p.then(() => { try { window.goatcounter.count({ path: "/" + v, title: document.title }); } catch {} }); }
/* eventos: clics hacia las tiendas (prueba del tráfico que mandamos a cada súper) y a la publicidad */
function evento(path, title) { const p = gc(); if (p) p.then(() => { try { window.goatcounter.count({ path, title, event: true }); } catch {} }); }
/* ---------- ENLACES DE AFILIADO Y REFERIDOS (config.json → "afiliados" y "referidos") ----------
   afiliados: {idComercio: "https://red-de-afiliados/...{url}..."}. Al tocar "Ver en la tienda", "Buscar en la tienda" o
   "Armar el carrito", el enlace pasa por la red de afiliados; si la persona compra, el comercio paga una comisión.
   Al usuario no le cambia el precio, y nunca cambia el orden de precios ni cuál es el más barato (se aplica recién al tocar). */
const afil = sid => { const t = (CFG.afiliados || {})[sid]; return typeof t === "string" && t.includes("{url}") ? t : ""; };
const hayAfil = () => Object.keys(CFG.afiliados || {}).some(afil);
function afilLink(e) {
  const a = e.target.closest && e.target.closest("a[data-salida]"); if (!a) return;
  const [tipo, sid] = a.dataset.salida.split("|"), t = tipo !== "bases" && afil(sid);
  if (!t || a.dataset.afil) return;
  a.dataset.afil = 1; a.href = t.replace("{url}", encodeURIComponent(a.href)); a.rel = "sponsored noopener";
}
document.addEventListener("click", afilLink, true);
document.addEventListener("auxclick", afilLink, true);   // clic con la rueda (abrir en otra pestaña)
/* referidos: {idMedio: {url, texto}}. Se ofrece solo a quien NO marcó ese medio como suyo, al lado de sus descuentos. */
const referido = id => { const r = (CFG.referidos || {})[id]; return r && r.url && !(MEDIOS || []).includes(id) ? r : null; };
const referidoLink = pr => { const id = P.medioBy[pr.medio] ? pr.medio : null, r = id && referido(id); if (!r) return "";
  return `<a class="linkbtn refl" data-ref="${esc(id)}" href="${esc(r.url)}" target="_blank" rel="sponsored noopener" title="Enlace de invitación: si te registrás, SuperBarato puede recibir un premio. A vos no te cuesta nada.">${esc(r.texto || `¿No tenés ${medioName(pr)}? Registrate gratis`)} ↗</a>`; };
document.addEventListener("click", e => { const r = e.target.closest("a[data-ref]"); if (r) evento(`referido-clic-${r.dataset.ref}`, `Clic en referido ${r.dataset.ref}`); }, true);
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-salida]");
  if (a) { const [tipo, sid] = a.dataset.salida.split("|"); evento(`salida-${tipo}-${sid || "tienda"}`, `Clic a ${ST[sid] ? ST[sid].name : sid} (${tipo === "carrito" ? "armar carrito" : tipo === "producto" ? "ver producto" : "buscar en tienda"})`); }
  const ad = e.target.closest("a[data-ad]"); if (ad) evento(`publicidad-clic-${ad.dataset.ad}`, `Clic en publicidad ${ad.dataset.ad}`);
}, true);

/* ---------- PUBLICIDAD ----------
   Espacios que solo aparecen si hay un anuncio cargado en config.json → "publicidad". Siempre van marcados como
   "Publicidad" y nunca cambian el orden de precios ni qué comercio es el más barato. */
const AD_VISTO = new Set();
function anuncio(lugar) {
  const hoy = hoyAR();
  const ads = (CFG.publicidad || []).filter(a => a && a.activo !== false && (a.lugares || []).includes(lugar) && a.link && (a.imagen || a.titulo)
    && (!a.desde || a.desde <= hoy) && (!a.hasta || hoy <= a.hasta));
  if (!ads.length) return "";
  const a = ads[Math.floor(Math.random() * ads.length)];
  if (!AD_VISTO.has(a.id + lugar)) { AD_VISTO.add(a.id + lugar); evento(`publicidad-vista-${a.id}`, `Se vio la publicidad ${a.id} (${lugar})`); }
  return `<aside class="ad ad-${lugar}" aria-label="Publicidad"><span class="adlbl">Publicidad${a.anunciante ? " · " + esc(a.anunciante) : ""}</span>
    <a href="${esc(a.link)}" target="_blank" rel="sponsored noopener" data-ad="${esc(a.id)}">
      ${a.imagen ? `<img src="${esc(a.imagen)}" alt="${esc(a.titulo || a.anunciante || "Publicidad")}" loading="lazy">` : ""}
      ${a.titulo ? `<span class="adt"><b>${esc(a.titulo)}</b>${a.texto ? `<span>${esc(a.texto)}</span>` : ""}</span>` : ""}</a></aside>`;
}
/* ---------- ESCANEAR EL TICKET DEL SÚPER (Tesseract.js, lector de texto en fotos, licencia Apache 2.0) ----------
   Se baja solo cuando lo usás (unos 4 MB la primera vez). Lee el ticket en tu celular: la foto no se manda a ningún lado. */
let TS_P = null;
const loadTS = () => TS_P || (TS_P = new Promise((ok, ko) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js"; s.onload = () => ok(window.Tesseract); s.onerror = () => { TS_P = null; ko(); }; document.head.appendChild(s); }));
/* el lector de tickets y la lista pegada están en js/ticket.js: se bajan solo cuando alguien los usa */
const conTicket = f => lib("js/ticket.js").then(f, () => toast("No se pudo cargar. Revisá tu conexión y probá de nuevo."));
/* abierta desde "Compartir" de otra app: la dirección trae ?texto=… */
function listaCompartida() {
  const q = new URLSearchParams(location.search), t = [q.get("titulo"), q.get("texto"), q.get("enlace")].filter(Boolean).join("\n").trim();
  if (!t) return;
  history.replaceState(null, "", location.pathname + (location.hash || "#conviene"));
  setTimeout(() => conTicket(() => window.modalLista(t, true)), 300);
}

/* ---------- FOTO AMPLIADA (PhotoSwipe, licencia MIT): se puede pellizcar para acercar ---------- */
async function zoomFoto(p) {
  const PS = await lib("js/vendor/photoswipe/photoswipe.js", "js/vendor/photoswipe/photoswipe.css", () => window.PhotoSwipe).catch(() => null);
  const src = /\/arquivos\/ids\/\d+-300-300\//.test(p.img) ? p.img.replace(/-300-300\//, "-1000-1000/") : p.img;
  const im = new Image(); im.referrerPolicy = "no-referrer"; im.src = src;
  await new Promise(ok => { im.onload = im.onerror = ok; });
  const w = im.naturalWidth || 800, h = im.naturalHeight || 800, ok = im.naturalWidth > 0;
  if (!PS) { window.open(ok ? src : p.img, "_blank", "noopener"); return; }
  const ps = new PS({ dataSource: [{ src: ok ? src : p.img, width: w, height: h, alt: p.name }], bgOpacity: 0.92, showHideAnimationType: "fade", closeTitle: "Cerrar", zoomTitle: "Acercar", arrowPrevTitle: "Anterior", arrowNextTitle: "Siguiente", errorMsg: "No se pudo cargar la foto" });
  ps.on("destroy", () => ovDone("zoom"));
  ovOpen("zoom", () => ps.close());
  ps.init();
}

const MAPA = { off: new Set() };
/* por qué no se pudo obtener la ubicación, en criollo */
function geoError(code) {
  if (code === 1) return "El navegador no deja usar tu ubicación. Activá el permiso del sitio (el candado al lado de la dirección) o marcala tocando el mapa.";
  if (code === 3) return "Tardó demasiado en encontrar tu ubicación. Probá de nuevo al aire libre o marcala tocando el mapa.";
  return "Tu dispositivo no pudo saber dónde estás. En la compu, revisá que la ubicación de Windows o Mac esté activada; si no, marcala tocando el mapa.";
}
/* pide la ubicación: primero rápida (Wi-Fi), y si falla, con GPS y más tiempo */
function pedirUbicacion(ok, mal) {
  if (!navigator.geolocation) return mal(2);
  navigator.geolocation.getCurrentPosition(ok, e1 => {
    if (e1.code === 1) return mal(1);
    navigator.geolocation.getCurrentPosition(ok, e2 => mal(e2.code), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 });
}

/* ---------- TÉRMINOS Y PRIVACIDAD ---------- */
function vLegal() {   // el texto está en js/legal.js: se baja solo cuando alguien lo abre
  setTab("legal");
  if (typeof vLegalPagina === "function") { vLegalPagina(); return; }
  $("#view").innerHTML = `<div class="wrap legal"><section class="blk first"><h1>${ic("file-text")} Términos de uso y privacidad</h1><p>Cargando…</p></section></div>`;
  const s = document.createElement("script"); s.src = "js/legal.js";
  s.onload = () => { if (!/^#legal/.test(location.hash)) return; vLegalPagina(); const el = document.getElementById("s-" + location.hash.split("-")[1]); if (el) el.scrollIntoView({ block: "start" }); };
  s.onerror = () => { $("#view").innerHTML = `<div class="wrap"><div class="empty">No se pudo cargar. Revisá tu conexión y probá de nuevo.</div></div>`; };
  document.head.appendChild(s);
}
/* ---------- BUSCAR / CATEGORÍAS ---------- */
const nrm = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
/* el buscador: las reglas de relevancia están en js/motor.js. Normalmente responde el proceso de fondo; si todavía
   no está listo (o el navegador no lo permite) se usa el mismo motor acá, sobre los productos ya cargados. */
let MOTOR_N = 0, MOTOR_P = null;
function motorLocal() {
  if (!MOTOR_P) MOTOR_P = new Promise((ok, mal) => { if (window.Motor) { ok(); return; } const sc = document.createElement("script"); sc.src = "js/motor.js"; sc.onload = ok; sc.onerror = () => { MOTOR_P = null; mal(); }; document.head.append(sc); });
  return MOTOR_P;
}
/* busca q → {ids (ya ordenados por relevancia), fix, comp, aprox, tam}; null si la respuesta está en camino (llama a cb al llegar).
   esc: la persona todavía está escribiendo (se completa la última palabra) */
const buscarProm = (q, esc) => new Promise(ok => { const f = () => { const r = buscarYa(q, esc, f); if (r) ok(r); }; f(); });   // S6: vuelve a preguntar hasta que haya respuesta
function buscarYa(q, esc, cb) {
  if (BUSC.ok && READY) return buscarFondo(q, esc, cb);
  if (!D.products) return null;
  /* auditoría 18/12 · S6: con el proceso de fondo armando su índice, el catálogo completo NO se indexa acá (trababa la
     pantalla varios segundos al entrar por un enlace a una búsqueda): se sigue con el índice de los más comparados, si
     ya está, o se espera el aviso «indice». Indexar acá queda solo para navegadores sin proceso de fondo. */
  const fondo = READY && BUSC.w;
  if (fondo && !MOTOR_N) { (BUSC.tras = BUSC.tras || []).push(cb); return null; }
  if (!window.Motor) { motorLocal().then(cb, () => {}); return null; }
  if (!fondo && MOTOR_N !== D.products.length) { Motor.indexar(D.products); MOTOR_N = D.products.length; }
  const ws = Motor.partir(q), r = Motor.buscar(ws, esc), last = ws[ws.length - 1] || "";
  return { ...r, comp: last ? Motor.completar(last, ws.slice(0, -1)).map(w => [...ws.slice(0, -1), w].join(" ")) : [], aprox: [], tam: null };
}
const MARCA_PROPIA = /^(carrefour|cuisine ?& ?co|dia\b|great value|coto\b|check\b|best choice|jumbo\b|vea\b|disco\b)/;
function results() {
  let ids = null, orden = null;
  S.qfix = ""; S.qaprox = []; S.qtam = null;
  if (nrm(S.q).trim()) {
    const k = nrm(S.q).trim(), res = buscarYa(S.q, false, () => { if (nrm(S.q).trim() === k && vBuscar.draw && $("#res")) vBuscar.draw(); });
    if (!res) return null;   // en camino: se dibuja al llegar
    ids = new Set(res.ids); orden = new Map(res.ids.map((id, i) => [id, i])); S.qfix = res.fix || "";
    S.qaprox = res.aprox || []; S.qtam = res.tam || null;
  }
  const list = D.products.filter(p => {
    if (S.cat === "electro" ? !esE(p) : S.cat ? p.cat !== S.cat : !ids && esE(p)) return false;   // sin buscar nada, «Todos» es solo súper
    if (ids && !ids.has(p.id)) return false;
    const sf = stFilter(); if (sf && !p.offers.some(o => sf.has(o.s))) return false;
    if (S.onlyPromo && !hasPromo(p)) return false;
    if (S.sintacc && !/tacc|sin gluten|libre de gluten/.test(nrm(p.name))) return false;
    if (S.propia && !MARCA_PROPIA.test(nrm(p.brand))) return false;
    return true;
  });
  const flt = stFilter();
  // las claves de orden se calculan una vez por producto (antes se recalculaban en cada comparación: miles de veces)
  const memo = f => { const m = new Map(); return p => { let v = m.get(p); if (v === undefined) { v = f(p); m.set(p, v); } return v; }; };
  const pr = memo(p => best(p, flt).v);
  const spread = p => { const vs = p.offers.flatMap(o => allChans(o).map(c => price1(o, c))); return vs.length < 2 ? 0 : (Math.max(...vs) - Math.min(...vs)) / Math.max(...vs); };
  const drop = p => ((v => v && v.k !== "dn")(veredicto(p, pr(p))) ? 0 : Math.min(0, ...p.offers.map(o => (o.chg && !o.anom ? o.chg.pct : 0))));   // "Más bajaron": no si la ficha dice normal o más caro
  const un = memo(p => perUnit(p, pr(p)) ?? 1e12), sp = memo(spread), dr = memo(drop);
  const sorters = { relev: (a, b) => (orden ? orden.get(a.id) - orden.get(b.id) : 0) || (b.offers.length - a.offers.length) || ((b.img ? 1 : 0) - (a.img ? 1 : 0)) || (pr(a) - pr(b)), precio: (a, b) => pr(a) - pr(b), unidad: (a, b) => un(a) - un(b),
    ahorro: (a, b) => sp(b) - sp(a), baja: (a, b) => dr(a) - dr(b), nombre: (a, b) => a.name.localeCompare(b.name, "es") };
  return list.sort(sorters[S.sort] || sorters.relev);
}
const PAGE = 48;
const filtrosActivos = () => !!(S.cat || S.stores.size || S.onlyPromo || S.sintacc || S.propia || S.cerca);
/* sin resultados con varias palabras: ofrecer buscar cada una por separado ("aceite de maní" → «aceite», «maní») */
const porPalabra = () => { const ws = nrm(S.q).split(/[^a-z0-9ñ]+/).filter(w => w.length > 2 && !/^(con|sin|del|los|las|para)$/.test(w)); return ws.length > 1 ? `<div class="cbtns" style="justify-content:center;margin-top:12px">${ws.map(w => `<button type="button" class="btn sec sm" data-solo="${esc(w)}">Buscar solo «${esc(w)}»</button>`).join("")}</div>` : ""; };
const tamTxt = t => t.u === "kg" ? (t.q < 1 ? `${Math.round(t.q * 1000)} g` : `${String(t.q).replace(".", ",")} kg`) : t.u === "l" ? (t.q < 1 ? `${Math.round(t.q * 1000)} ml` : `${String(t.q).replace(".", ",")} l`) : `${t.q} ${t.q === 1 ? "unidad" : "unidades"}`;
/* paginado con números: 1 2 3 … 10 */
function pager(total, page, id, per = PAGE) {
  const pages = Math.ceil(total / per); if (pages <= 1) return "";
  const nums = [...new Set([1, 2, page - 1, page, page + 1, pages - 1, pages].filter(n => n >= 1 && n <= pages))].sort((a, b) => a - b);
  let out = [], prev = 0;
  for (const n of nums) { if (n - prev > 1) out.push('<span class="gap">…</span>'); out.push(`<button class="pg${n === page ? " on" : ""}" data-pg="${id}|${n}" ${n === page ? 'aria-current="page"' : ""}>${n}</button>`); prev = n; }
  return `<nav class="pager" aria-label="Páginas"><button class="pg nav" data-pg="${id}|${page - 1}" ${page <= 1 ? "disabled" : ""}>‹ Anterior</button>${out.join("")}<button class="pg nav" data-pg="${id}|${page + 1}" ${page >= pages ? "disabled" : ""}>Siguiente ›</button></nav>`;
}   // productos por tanda, para que la página no se ponga lenta con miles de resultados
/* formas de ver los productos (como "Ver" del explorador de Windows) */
const VISTAS = { m: { t: "Íconos grandes", d: "3 columnas", i: "▦", per: 15 }, s: { t: "Íconos chicos", d: "5 columnas", i: "▪", per: 35 }, l: { t: "Lista", d: "50 por página", i: "☰", per: 50 } };
S.vista = VISTAS[LS.get("cs_vista", "m")] ? LS.get("cs_vista", "m") : "m";
function lrow(p) {
  const b = best(p, stFilter()), pt = promoOf(b.o, b.c);   // la oferta del comercio del precio que se muestra, como en la tarjeta
  return `<div class="lrow" data-open="${p.id}" tabindex="0" role="button" aria-label="${esc(p.name)}">${prodImg(p, "li")}
    <div class="ln"><b>${conTam(p)}</b>${pt ? ` <span class="tag sm">${ic("tag")} ${esc(pt.txt)}</span>` : ""}</div>
    <div class="lw">${where(b)}</div>
    <div class="lp"><b>${money(b.v)}</b><span class="sub">${unitTxt(p, b.v)}</span></div>
    <div class="lc sub">${p.offers.length} com.</div>
    <div class="la">${addCtl(p.id)}</div></div>`;
}
function vBuscar() {
  setTab("buscar");
  const enE = S.cat === "electro" || S.cat.startsWith("e-"), cat = enE && !S.cat.startsWith("e-") ? { id: "electro", name: "Electro y hogar" } : D.cats.find(c => c.id === S.cat);
  const title = S.q ? `Resultados para «${esc(S.q)}»` : cat ? `${catIc(cat)} ${esc(cat.name)}` : "Todos los productos";
  $("#view").innerHTML = `<div class="wrap layout">
    <div class="fback${S.fopen ? " open" : ""}" id="fback"></div>
    <aside class="filters${S.fopen ? " open" : ""}" id="filters" aria-label="Filtros">
      <div class="fhead"><b>Filtros</b><button class="fx" id="fx" type="button" aria-label="Cerrar filtros">✕</button></div>
      <label class="fpromo"><input type="checkbox" id="fpromo" ${S.onlyPromo ? "checked" : ""}> ${ic("tag")} Solo con oferta</label>
      ${UBIC ? `<label class="fcerca"><input type="checkbox" id="fcerca" ${S.cerca ? "checked" : ""}> ${ic("map-pin")} Solo comercios cerca de ${esc(UBIC.label)} (${Object.keys(CERCA || {}).length})</label>` : `<button class="linkbtn fcerca0" type="button" data-ubic>${ic("map-pin")} Marcar mi ubicación para ver comercios cercanos</button>`}
      <h4>Categoría</h4>
      <label><input type="radio" name="cat" value="${enE ? "electro" : ""}" ${S.cat && S.cat !== "electro" ? "" : "checked"}> ${enE ? "Todo electro y hogar" : "Todas"}</label>
      ${(enE ? catsE() : catsS()).filter(c => D.products.some(p => p.cat === c.id)).map(c => `<label><input type="radio" name="cat" value="${c.id}" ${S.cat === c.id ? "checked" : ""}> ${catIc(c)} ${esc(c.name)}</label>`).join("")}
      ${enE ? `<a class="fel" href="#c-">← Volver a los productos del súper</a>` : catsE().length ? `<a class="fel" href="#electro">${ic("tv")} Electro y hogar →</a>` : ""}
      <h4>Dónde comprar</h4>
      ${[["ambos", "Local y online"], ["tienda", "Solo en el local"], ["online", "Solo online / apps"]].map(([v, t]) => `<label><input type="radio" name="can" value="${v}" ${S.canal === v ? "checked" : ""}> ${t}</label>`).join("")}
      ${grupos().map(([n, ss], i) => `<h4>${n}${i === 0 ? ' <button class="linkbtn" id="stall" hidden>ver todos</button>' : ""}</h4>
      <div class="stlist">${ss.map(s => `<label><input type="checkbox" name="st" value="${s.id}" ${S.stores.has(s.id) ? "checked" : ""}> ${storeChip(s.id)}</label>`).join("")}</div>`).join("")}
      <div class="ffoot"><button class="btn sec sm" id="freset" type="button">Limpiar</button><button class="btn sm" id="fclose" type="button">Ver resultados</button></div>
    </aside>
    <div>
      <div class="toolbar"><div><h1>${title}</h1><span class="sub" id="rcount" role="status" aria-live="polite"></span></div>
        <div class="tbtns"><button class="btn sec sm fbtn" id="fopen">Filtros</button>
        <details class="vmenu" id="vmenu"><summary class="btn sec sm" aria-label="Ver: cambiar la vista">${VISTAS[S.vista].i} Ver ▾</summary>
          <div class="vopts">${Object.entries(VISTAS).map(([k, v]) => `<button type="button" data-vista="${k}" class="${S.vista === k ? "on" : ""}"><span class="vi">${v.i}</span><span>${v.t}<small>${v.d}</small></span>${S.vista === k ? "<b>•</b>" : ""}</button>`).join("")}</div></details>
        <select class="sel" id="sort" aria-label="Ordenar">
          ${[["relev", "Más populares"], ["precio", "Menor precio"], ["unidad", "Menor precio por kg / litro"], ["ahorro", "Mayor diferencia entre comercios"], ["baja", "Más bajaron"], ["nombre", "Nombre (A-Z)"]].map(([v, t]) => `<option value="${v}" ${S.sort === v ? "selected" : ""}>${t}</option>`).join("")}
        </select></div></div>
      <div class="qchips" role="group" aria-label="Filtros rápidos">${[
        ["promo", ic("tag") + " Con oferta", S.onlyPromo], UBIC ? ["cerca", ic("map-pin") + " Cerca mío", S.cerca] : null,
        ["tacc", ic("wheat-off") + " Sin TACC", S.sintacc], ["propia", ic("store") + " Marca propia del súper", S.propia], ["kilo", ic("scale") + " Más barato por kilo", S.sort === "unidad"]]
        .filter(Boolean).map(([k, t, on]) => `<button type="button" class="qchip${on ? " on" : ""}" data-qchip="${k}" aria-pressed="${!!on}">${t}</button>`).join("")}${misChip(" enq")}</div>
      <div id="res"></div>
    </div></div>`;
  const draw = vBuscar.draw = () => {
    const r = results();
    if (!r) { $("#res").innerHTML = esqueleto(8); return; }
    animar($("#res"));
    $("#rcount").innerHTML = `${r.length.toLocaleString("es-AR")} ${r.length === 1 ? "producto" : "productos"}${S.stores.size ? " · precios de los comercios elegidos" : misOn() ? ` · precios de <a href="#" data-miscom>tus ${FAV.size} comercios</a>` : ""}${S.qfix ? `<div class="note qfix" style="margin-top:8px"><b>Quizás quisiste decir «${esc(S.qfix)}».</b> No encontramos «${esc(S.q)}» escrito así; estos son los resultados de «${esc(S.qfix)}».</div>` : ""}`
      + (S.qtam ? (S.qtam.sin ? ` · <span class="qfix">No hay productos de <b>${esc(tamTxt(S.qtam))}</b>: te mostramos todos los tamaños</span>` : ` · de ${esc(tamTxt(S.qtam))}`) : "")
      + (r.length && S.qaprox && S.qaprox.length ? `<div class="note" style="margin-top:8px">No encontramos <b>«${esc(S.qaprox.join(" "))}»</b>${S.qaprox.length === 1 ? "" : " juntos"}: estos productos son solo <b>parecidos</b>. Puede que esa marca o producto no esté en los comercios que comparamos.</div>` : "");
    const per = VISTAS[S.vista].per, pages = Math.max(1, Math.ceil(r.length / per)); if (S.bpage > pages) S.bpage = 1;
    const pg = S.bpage || 1, slice = r.slice((pg - 1) * per, pg * per);
    $("#res").innerHTML = (slice.length ? (S.vista === "l" ? `<div class="lst">${slice.map(lrow).join("")}</div>` : `<div class="grid v-${S.vista}">${slice.map(card).join("")}</div>`)
      : (filtrosActivos() ? `<div class="empty">No encontramos productos con esos filtros.<br><br><button class="btn sec sm" id="clr">Limpiar filtros</button></div>`
        : `<div class="empty">No encontramos <b>«${esc(S.q)}»</b> en los comercios que comparamos.<br><span class="sub">Puede que no lo vendan, o que esté escrito de otra forma. Probá con menos palabras o sin la marca.</span>${porPalabra()}<br><br><a class="btn sec sm" href="#buscar" id="vertodo">Ver todos los productos</a></div>`))
      + `<div class="more">${pager(r.length, pg, "b", per)}</div>`;
    $$("[data-pg]", $("#res")).forEach(b => b.onclick = () => { S.bpage = +b.dataset.pg.split("|")[1]; draw(); $("#view").scrollIntoView({ behavior: "smooth" }); });
    const c = $("#clr"); if (c) c.onclick = () => { S.q = ""; $("#q").value = ""; S.cat = ""; S.stores.clear(); S.onlyPromo = false; S.canal = "ambos"; vBuscar(); };
    $$("[data-solo]", $("#res")).forEach(b => b.onclick = () => { S.q = b.dataset.solo; $("#q").value = S.q; S.bpage = 1; guardarBusq(S.q); draw(); });
    const vt = $("#vertodo"); if (vt) vt.onclick = e => { e.preventDefault(); S.q = ""; $("#q").value = ""; setHash("#buscar"); vBuscar(); };
    $("#stall").textContent = S.stores.size ? "ver todos" : ""; $("#stall").hidden = !S.stores.size;
    const nf = (S.cat ? 1 : 0) + S.stores.size + (S.onlyPromo ? 1 : 0) + (S.cerca ? 1 : 0) + (S.sintacc ? 1 : 0) + (S.propia ? 1 : 0) + (S.canal !== "ambos" ? 1 : 0);
    $("#fopen").textContent = nf ? `Filtros (${nf})` : "Filtros";
    $("#fclose").textContent = r.length ? `Ver ${r.length.toLocaleString("es-AR")} ${r.length === 1 ? "producto" : "productos"}` : "Sin resultados";
  };
  $$("input[name=cat]").forEach(i => i.onchange = () => { S.bpage = 1; S.cat = i.value; setHash(S.cat ? "#c-" + S.cat : qHash()); const st = $("#filters").scrollTop; vBuscar(); $("#filters").scrollTop = st; });
  $$("input[name=can]").forEach(i => i.onchange = () => { S.bpage = 1; S.canal = i.value; draw(); });
  $$("input[name=st]").forEach(i => i.onchange = () => { S.bpage = 1; i.checked ? S.stores.add(i.value) : S.stores.delete(i.value); draw(); });
  $("#stall").onclick = () => { S.stores.clear(); $$("input[name=st]").forEach(i => (i.checked = false)); draw(); };
  $("#fpromo").onchange = e => { S.bpage = 1; S.onlyPromo = e.target.checked; draw(); };
  const fc = $("#fcerca"); if (fc) fc.onchange = e => { S.bpage = 1; S.cerca = e.target.checked; draw(); };
  $$("[data-qchip]").forEach(b => b.onclick = () => {
    const k = b.dataset.qchip; S.bpage = 1;
    if (k === "promo") S.onlyPromo = !S.onlyPromo; if (k === "cerca") S.cerca = !S.cerca;
    if (k === "tacc") S.sintacc = !S.sintacc; if (k === "propia") S.propia = !S.propia; if (k === "kilo") S.sort = S.sort === "unidad" ? "relev" : "unidad";
    vBuscar();
  });
  $("#sort").onchange = e => { S.bpage = 1; S.sort = e.target.value; draw(); };
  $$("[data-vista]").forEach(b => b.onclick = () => { const first = ((S.bpage || 1) - 1) * VISTAS[S.vista].per; S.vista = b.dataset.vista; LS.set("cs_vista", S.vista); S.bpage = Math.floor(first / VISTAS[S.vista].per) + 1; vBuscar(); });
  const setF = open => { if (open) ovOpen("filtros", () => setF(false)); else ovDone("filtros"); S.fopen = open; $("#filters").classList.toggle("open", open); $("#fback").classList.toggle("open", open); document.body.classList.toggle("noscroll", open); };
  $("#fopen").onclick = () => setF(true);
  $("#fclose").onclick = () => { setF(false); $("#view").scrollIntoView(); };
  $("#fx").onclick = () => setF(false);
  $("#fback").onclick = () => setF(false);
  $("#freset").onclick = () => { S.cat = ""; S.stores.clear(); S.onlyPromo = false; S.sintacc = S.propia = S.cerca = false; S.canal = "ambos"; S.bpage = 1; setHash(qHash()); vBuscar(); };
  document.body.classList.toggle("noscroll", !!S.fopen);
  draw();
}

/* ---------- OFERTAS ---------- */
function tipo(t) {
  const n = nrm(t);
  if (/\d\s*x\s*\d/.test(n)) return n.match(/\d\s*x\s*\d/)[0].replace(/\s/g, "");
  if (/2(da|do)/.test(n)) return "2da unidad";
  if (/%/.test(n)) return "% de descuento";
  return "Otras";
}
/* banner de ofertas destacadas: pasa solo cada 5 segundos, con puntitos para elegir y botón de pausa */
let BAN = { t: null, i: 0, pausa: false };
function destacadas() {   // las 8 primeras, de «mis comercios» si están activos
  const xs = destacadasTodas(), mias = misOn() ? xs.filter(x => mio(x.o.s)) : xs;
  return (mias.length >= 3 ? mias : xs).slice(0, 8);
}
function destacadasTodas(L = D.products) {   // mejoras 27/12 · 10: L = el archivo de portada mientras no llega el catálogo
  if (destacadasTodas.de === L) return destacadasTodas.xs;   // mismos datos: mismo resultado
  /* una oferta del comercio cuyo precio la ficha llamaría "normal" o "más caro" (veredicto) no se destaca */
  const vistos = new Set();   // un producto una sola vez (antes se buscaba repetido en toda la lista: muy lento)
  destacadasTodas.xs = L.filter(p => p.img && p.offers.length >= 2 && !esE(p)).flatMap(p => p.offers.flatMap(o => [["tienda", o.promo], ["online", o.promoo]]
    .filter(([c, pr]) => pr && base(o, c)).map(([c, pr]) => ({ p, o, c, pr, off: 1 - pr.pu / base(o, c) }))))
    .filter(x => x.off >= 0.15 && x.off <= 0.7 && (v => !v || v.k === "dn")(veredicto(x.p, x.pr.pu))).sort((a, b) => b.p.offers.length - a.p.offers.length || b.off - a.off)
    .filter(x => !vistos.has(x.p.id) && vistos.add(x.p.id));
  destacadasTodas.de = L;
  return destacadasTodas.xs;
}
function banner() {
  const xs = destacadas(); if (!xs.length) return "";
  return `<section class="banner" aria-roledescription="carrusel" aria-label="Ofertas destacadas">
    <div class="btrack">${xs.map(({ p, o, c, pr, off }, i) => `<article class="bslide${i === BAN.i % xs.length ? " on" : ""}"${i === BAN.i % xs.length ? "" : " inert"} aria-roledescription="diapositiva" aria-label="${i + 1} de ${xs.length}">
      <div class="bimg">${prodImg(p, "bi")}</div>
      <div class="btxt"><span class="bk">Oferta destacada</span><span class="tag">${ic("tag")} ${esc(pr.txt)}</span>
        <h3>${esc(p.name)}</h3>
        <div class="bst">${storeChip(o.s, c)}</div>
        <div class="bpr"><b>${money(pr.pu)}</b> <span class="sub">c/u${pr.n > 1 ? ` llevando ${pr.n}` : ""}</span> <s>${money(base(o, c))}</s> <span class="boff">−${Math.round(off * 100)}%</span></div>
        <div class="bbt"><button class="btn light" data-open="${p.id}">Ver producto</button>${addCtl(p.id)}</div></div></article>`).join("")}</div>
    <button class="bpause" id="bpause" aria-label="${BAN.pausa ? "Seguir pasando las ofertas" : "Pausar las ofertas"}">${BAN.pausa ? ic("play") + " Seguir" : ic("pause") + " Pausar"}</button>
    <div class="bdots" role="group" aria-label="Elegir oferta">${xs.map((_, i) => `<button class="${i === BAN.i % xs.length ? "on" : ""}" data-bdot="${i}" aria-label="Oferta ${i + 1}"></button>`).join("")}</div></section>`;
}
function bannerGo(i) {
  const sl = $$(".bslide"), dots = $$("[data-bdot]"); if (!sl.length) return;
  BAN.i = (i + sl.length) % sl.length;
  sl.forEach((x, k) => { x.classList.toggle("on", k === BAN.i); x.inert = k !== BAN.i; }); dots.forEach((x, k) => x.classList.toggle("on", k === BAN.i));
}
function bannerStart() {
  clearInterval(BAN.t);
  if (BAN.emb) { try { BAN.emb.destroy(); } catch {} BAN.emb = null; }
  if ($(".banner")) lib("js/vendor/embla.js", null, () => window.EmblaCarousel).then(emblaBanner).catch(() => {});
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!BAN.pausa && !reduce) BAN.t = setInterval(() => { if (!$(".banner")) { clearInterval(BAN.t); return; } bannerGo(BAN.i + 1); }, 8000);
  $$("[data-bdot]").forEach(b => b.onclick = () => { bannerGo(+b.dataset.bdot); bannerStart(); });
  const pz = $("#bpause"); if (pz) pz.onclick = () => { BAN.pausa = !BAN.pausa; pz.innerHTML = BAN.pausa ? ic("play") + " Seguir" : ic("pause") + " Pausar"; pz.setAttribute("aria-label", BAN.pausa ? "Seguir pasando las ofertas" : "Pausar las ofertas"); bannerStart(); };
  const bn = $(".banner"); if (bn) { let x0 = null; bn.ontouchstart = e => (x0 = e.touches[0].clientX); bn.ontouchend = e => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) { bannerGo(BAN.i + (dx < 0 ? 1 : -1)); bannerStart(); } x0 = null; }; }
}
/* carrusel que se desliza con el dedo, con inercia (Embla Carousel + Autoplay, licencia MIT) */
function emblaBanner(E) {
  const bn = $(".banner"); if (!E || !bn || BAN.emb) return;
  clearInterval(BAN.t); bn.ontouchstart = bn.ontouchend = null; bn.classList.add("embla");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches, A = window.EmblaCarouselAutoplay;
  const auto = A && !reduce ? A({ delay: 8000, stopOnInteraction: true, stopOnMouseEnter: true, playOnInit: !BAN.pausa }) : null;
  const emb = BAN.emb = E(bn, { loop: true, container: ".btrack", startIndex: BAN.i % $$(".bslide").length }, auto ? [auto] : []);
  const dots = $$("[data-bdot]"), sel = () => { BAN.i = emb.selectedScrollSnap(); dots.forEach((x, k) => x.classList.toggle("on", k === BAN.i)); $$(".bslide").forEach((x, k) => { x.setAttribute("aria-hidden", k !== BAN.i); x.inert = k !== BAN.i; }); };   // auditoría 18/12 · S13: inert, así Tab no entra en ofertas que no se ven
  emb.on("select", sel); sel();
  dots.forEach(b => b.onclick = () => emb.scrollTo(+b.dataset.bdot));
  const pz = $("#bpause");
  if (pz) { if (!auto) pz.hidden = true; pz.onclick = () => { BAN.pausa = !BAN.pausa; pz.innerHTML = BAN.pausa ? ic("play") + " Seguir" : ic("pause") + " Pausar"; pz.setAttribute("aria-label", BAN.pausa ? "Seguir pasando las ofertas" : "Pausar las ofertas"); if (auto) BAN.pausa ? auto.stop() : auto.play(); }; }
}
/* ---------- ELECTRO Y HOGAR: apartado propio, separado del súper ---------- */
function vElectro() {
  setTab("electro");
  if (!READY) { $("#view").innerHTML = `<div class="wrap">${esqueleto()}</div>`; return; }   // se vuelve a dibujar al terminar de cargar
  const es = D.products.filter(esE), rub = catsE().map(c => [c, es.filter(p => p.cat === c.id).length]).filter(x => x[1]);
  const gap = p => { const vs = p.offers.filter(o => !o.anom).flatMap(o => allChans(o).filter(c => !bultoDe(o, c)).map(c => price1(o, c))).filter(v => v > 0); return vs.length < 2 ? 0 : Math.max(...vs) - Math.min(...vs); };
  const top = es.filter(p => p.img && p.offers.length >= 2).map(p => [p, gap(p)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]);
  $("#view").innerHTML = `<section class="ehero"><div class="wrap"><a href="#inicio">← Volver al súper</a><h1>${ic("tv")} Electro y hogar</h1>
    <p>Teles, heladeras, lavarropas, aires y pequeños electro, en los súper que comparamos.</p></div></section>
  <div class="wrap">
    <div class="note">ℹ️ ${ENOTA}</div>
    ${es.length ? "" : `<div class="empty">Ahora no tenemos productos de electro y hogar en tu zona. <a href="#buscar">Buscá lo que necesitás</a> o <a href="#inicio">volvé al súper</a>.</div>`}
    <section class="blk"${es.length ? "" : " hidden"}><div class="blk-h"><h2>Elegí un rubro</h2><a href="#c-electro">Ver los ${es.length.toLocaleString("es-AR")} productos →</a></div>
      <nav class="icats" aria-label="Rubros de electro y hogar">${rub.map(([c, n]) => `<a class="icat" href="#c-${c.id}"><span class="e" aria-hidden="true">${catIc(c)}</span><span>${esc(c.name)}</span><small class="sub">${n} productos</small></a>`).join("")}</nav></section>
    ${top.length ? `<section class="blk"><div class="blk-h"><h2>Donde más cambia el precio</h2></div><p class="sub isub">La mayor diferencia entre el comercio más caro y el más barato. Vale la pena comparar antes de comprar.</p><div class="grid ifgrid">${top.map(card).join("")}</div></section>` : ""}
  </div>`;
}
function vOfertas() {
  setTab("ofertas");
  if (vOfertas.de !== D.products) {   // se arma una vez por cada carga de datos (tipo y orden calculados de antemano)
    /* se descartan las ofertas que no cierran: más de 80% de descuento, o un porcentaje que no coincide con el del cartel
       ("15%" que da −99%); una sola por producto y comercio; y primero lo de todos los días (comida, bebida, limpieza, higiene) */
    const COMUN = new Set(["almacen", "bebidas", "lacteos", "limpieza", "perfumeria", "bebes_mascotas"]);
    const cierra = (pr, b) => { const off = 1 - pr.pu / b; if (!(off > 0) || off > 0.8) return false; const m = /(\d{1,2})\s*%/.exec(pr.txt || ""); return !m || pr.n > 1 || Math.abs(off * 100 - +m[1]) <= 12; };
    const vistos = new Set();
    vOfertas.all = D.products.filter(p => !esE(p)).flatMap(p => p.offers.flatMap(o => [["tienda", o.promo], ["online", o.promoo]].filter(x => x[1] && !o.anom && cierra(x[1], base(o, x[0]))).map(([c, pr]) => ({ p, o, c, pr, t: tipo(pr.txt), k: pr.pu / base(o, c) - (COMUN.has(p.cat) ? 1 : 0) + (bultoDe(o, c) ? 0.2 : 0) }))))
      .sort((a, b) => a.k - b.k).filter(x => { const key = `${nrm(x.p.name)}|${x.o.s}`; if (vistos.has(key)) return false; vistos.add(key); return true; });
    vOfertas.tipos = [...new Set(vOfertas.all.map(x => x.t))].sort(); vOfertas.de = D.products;
  }
  const tipos = vOfertas.tipos, list = vOfertas.all.filter(x => (!S.otipo || x.t === S.otipo) && (S.ostore ? x.o.s === S.ostore : mio(x.o.s)));
  $("#view").innerHTML = `<div class="wrap">${banner()}${anuncio("ofertas")}<section class="blk">
    <div class="toolbar"><div><h1>${ic("tag")} Ofertas vigentes</h1><span class="sub">${list.length.toLocaleString("es-AR")} ofertas · primero las de productos de todos los días, con el mayor descuento arriba</span></div>${storeSelect("ostore", S.ostore)}</div>
    <div class="chips" style="margin-bottom:8px">${misChip()}</div>
    <div class="chips" style="margin-bottom:18px"><button class="chip${S.otipo ? "" : " on"}" data-ot="">Todas</button>${tipos.map(t => `<button class="chip${S.otipo === t ? " on" : ""}" data-ot="${esc(t)}">${esc(t)}</button>`).join("")}</div>
    <div class="grid">${list.slice(((S.opage || 1) - 1) * PAGE, (S.opage || 1) * PAGE).map(({ p, o, c, pr }) => {
      const off = Math.round((1 - pr.pu / base(o, c)) * 100), b = best(p);
      return `<article class="prod" data-open="${p.id}" tabindex="0">${prodImg(p, "ph")}
        <div class="tags"><span class="tag">${ic("tag")} ${esc(pr.txt)}</span></div>
        <h3>${nomA(p, esc(p.name))}</h3>
        <div>${storeChip(o.s, c)}<div class="price">${money(pr.pu)} <span class="sub" style="font-size:12px;font-weight:600">c/u</span></div>
        <div class="unit">${bultoDe(o, c) ? `llevando el bulto de ${bultoDe(o, c)} · ` : pr.n > 1 ? `llevando ${pr.n} · ` : ""}<s>${money(base(o, c))}</s> · <b class="okc">−${off}%</b></div>
        ${b.o.s !== o.s && b.v < pr.pu ? `<div class="note">Ojo: sin oferta está más barato en ${esc(chanName(b.o.s, b.c))} (${money(b.v)})</div>` : ""}</div>
        <div class="meta"><span class="sub">${unitTxt(p, pr.pu)}</span>${addCtl(p.id)}</div></article>`;
    }).join("") || `<div class="empty" style="grid-column:1/-1">No hay ofertas con ese filtro.</div>`}
    <div class="more">${pager(list.length, S.opage || 1, "o")}</div></div></section></div>`;
  $$("[data-pg]").forEach(b => b.onclick = () => { S.opage = +b.dataset.pg.split("|")[1]; vOfertas(); scrollTo({ top: 0, behavior: "smooth" }); });
  $$("[data-ot]").forEach(b => b.onclick = () => { S.otipo = b.dataset.ot; S.opage = 1; vOfertas(); });
  $("#ostore").onchange = e => { S.ostore = e.target.value; S.opage = 1; vOfertas(); };
  bannerStart();
}

/* ---------- DESCUENTOS POR DÍA ---------- */
/* para qué productos NO vale: rubros resumidos de las bases (scripts/exclusiones.py) y las frases tal cual, como prueba */
function exclBloque(pr) {
  const x = pr.excluye;
  if (!x || !((x.no || []).length || (x.palabras || []).length || (x.marcas || []).length)) return `<div class="excl nd"><b>${ic("ban")} ¿Para qué productos no vale?</b> Todavía no tenemos la lista de esta promo. Antes de pagar, mirá las bases: en muchas quedan afuera las carnes, los vinos o los electrodomésticos.</div>`;
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const puntos = (x.palabras || []).map(w => cap(w.replace("azucar", "azúcar").replace("panales", "pañales").replace("cafe", "café").replace("carbon", "carbón")));
  return `<div class="excl"><b>${ic("ban")} No vale para:</b><div class="exchips">${[...x.no, ...puntos.filter(w => !x.no.some(n => nrm(n).includes(nrm(w))))].map(n => `<span class="exc">${esc(n)}</span>`).join("")}</div>
    ${(x.marcas || []).length ? `<div class="sub"><b>Ni estas marcas:</b> ${x.marcas.slice(0, 30).map(esc).join(", ")}${x.marcas.length > 30 ? ` y ${x.marcas.length - 30} más` : ""}</div>` : ""}
    ${x.nota ? `<div class="sub">${esc(x.nota)}</div>` : ""}
    <details class="exfr"><summary>Qué dicen ${x.tipo === "prensa" ? "(según una nota periodística, no las bases oficiales)" : "las bases"}${x.fecha ? ` · leídas el ${fechaDM(x.fecha)}` : ""}</summary>
      ${(x.frases || []).map(f => `<div class="acx">«${esc(f)}»</div>`).join("")}${x.fuente ? `<a href="${esc(x.fuente)}" target="_blank" rel="noopener">Ver la fuente ↗</a>` : ""}</details></div>`;
}
/* auditoría 18/12 · maqueta A2 (sb-m3-tarjeta-descuento): primero lo que decide la compra (cuánto, dónde, cómo pagar, tope,
   si se suma y para qué no vale); los bancos con su nombre completo (antes logos e iniciales como «SJ»), el detalle de cómo
   pagar, la vigencia, la fuente y la calculadora quedan plegados; al pie, solo «Agendar» y las bases */
function promoCard(pr) {
  const m = medio(pr), fp = k => P.formas_pago[k] || { t: k, d: "" }, bk = (pr.bancos || []).map(b => P.medioBy[b]).filter(Boolean);
  return `<div class="promo">
    <div class="top"><div class="mname">${medioBadge(m)}<div><b>${esc(m.name)}</b> <span class="tag gr sm">${esc(P.tipos[m.tipo] || "")}</span>${MEDIOS && mineOk(pr) ? ' <span class="tag g sm">Lo tenés</span>' : ""}
      ${needs(pr).length ? `<div class="req">Requiere además: ${needs(pr).map(r => esc((P.medioBy[r] || { name: r }).name)).join(", ")}</div>` : ""}</div></div>
      <div class="pp">${pr.pct ? pr.pct + "%" : pr.cuotas + " cuotas"}</div></div>
    <div class="stores">${pr.stores.filter(s => ST[s]).map(s => storeChip(s)).join(" ")}</div>
    <dl class="presu"><dt>Cómo pagar</dt><dd>${(pr.pago || []).map(k => `${fpIc(k)} ${esc(fp(k).t)}`).join(" o ") || "—"}</dd>
      <dt>Tope ${pr.tope ? tip("tope") : ""}</dt><dd>${pr.pct ? topeTxt(pr) : "—"}</dd>
      ${pr.minimo ? `<dt>Compra mínima</dt><dd>${money(pr.minimo)}</dd>` : ""}
      <dt>Días</dt><dd>${pr.dias.length === 7 ? "Todos los días" : pr.dias.map(d => DCORTO[d]).join(", ")}</dd></dl>
    ${pr.fuente && pr.fuente_tipo !== "oficial" ? '<div class="sub">Confirmá en la página del banco o del comercio antes de pagar.</div>' : ""}
    ${acumBadge(pr)}
    ${exclBloque(pr)}
    <details class="pmas"><summary>${bk.length ? `Bancos que participan (${bk.length}) y` : "Más"} condiciones</summary>
    ${bk.length ? `<p class="bancos"><span class="sub">${pr.medio === "cuentadni" ? "Billetera de" : "Vale con tarjetas de"}:</span> ${bk.map(m => esc(m.name)).join(", ")}.</p>` : ""}
    ${pr.stores.filter(s => ST[s] && ST[s].lista && ST[s].lista.length).map(s => `<div class="sub adher">Adheridos en ${esc(provCorto(PROV))}: ${ST[s].lista.map(esc).join(", ")}</div>`).join("")}
    <div class="howpay"><div class="k">Cómo pagar para que aplique</div>
      ${(pr.pago || []).map(k => { const f = fp(k); return `<div class="hp"><span class="i">${fpIc(k)}</span><div><b>${esc(f.t)}</b><div class="sub">${esc(f.d)}</div></div></div>`; }).join('<div class="or">o</div>')}
      ${pr.nota ? `<div class="sub" style="margin-top:6px">${esc(pr.nota)}</div>` : ""}</div>
    <dl>${pr.reintegro ? `<dt>Te lo devuelven ${pr.reintegro === "reintegro" ? tip("reintegro") : ""}</dt><dd>${esc({ "en la caja": "En el momento, en la caja", "reintegro": "Después, como reintegro en tu cuenta o resumen" }[pr.reintegro] || pr.reintegro)}</dd>` : ""}
      <dt>Dónde</dt><dd>${CANAL[pr.canal] || "—"}</dd>
      <dt>Vigencia</dt><dd>hasta el ${pr.hasta.split("-").reverse().join("/")}</dd>
      <dt>Fuente</dt><dd>${pr.fuente ? `<a href="${esc(pr.fuente)}" target="_blank" rel="noopener">${esc(FUENTE[pr.fuente_tipo] || "ver fuente")} ↗</a> · ${esc(pr.verificado.split("-").reverse().join("/"))}` : '<span class="tag gr sm">ejemplo, sin fuente</span>'}</dd></dl>
    ${pr.pct ? `<div class="tcalc" data-pct="${pr.pct}" data-tope="${pr.tope || ""}">
      ${pr.tope ? `<div>Rinde al máximo con compras de hasta <b>${money(pr.tope / pr.pct * 100)}</b>: ahí te descuentan los ${money(pr.tope)} del tope.</div>` : `<div>Sin tope: te descuentan el ${pr.pct}% de lo que gastes.</div>`}
      <label>¿Cuánto vas a gastar? <input type="text" inputmode="numeric" placeholder="Ej.: 50000" aria-label="Cuánto vas a gastar"></label><div class="tres" aria-live="polite"></div></div>` : ""}${referidoLink(pr)}</details>
    <div class="basesrow pbt"><button class="btn sm agb" data-agendar="${pr.id}">${ic("calendar")} Agendar</button>${basesBtns(pr)}</div>
  </div>`;
}
const mesTxt = d => { if (!d) return "este mes"; const [y, m] = d.split("-"); return ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][+m - 1] + " " + y; };
function vPagos() {
  setTab("pagos");
  const day = S.pday;
  const okF = pr => (S.pstore ? pr.stores.includes(S.pstore) : pr.stores.some(mio)) && (!S.pmine || mineOk(pr)) && (!S.ptipo || medio(pr).tipo === S.ptipo) && promoCerca(pr);
  const list = promosDia(day, okF).sort((a, b) => b.pct - a.pct || (b.cuotas || 0) - (a.cuotas || 0));
  const cellPct = (sid, d) => Math.max(0, ...P.promos.filter(pr => pr.stores.includes(sid) && pr.dias.includes(d) && (S.pmine ? mineOk(pr) : (!needs(pr).length || mineOk(pr))) && (!S.ptipo || medio(pr).tipo === S.ptipo)).map(pr => pr.pct));
  const ej = P.promos.some(p => p.ejemplo);
  $("#view").innerHTML = `<div class="wrap"><section class="blk">
    <div class="toolbar"><div><h1>${ic("credit-card")} Descuentos por día y medio de pago</h1><span class="sub">Bancos, billeteras virtuales, tarjetas y clubes de cada comercio, con cómo hay que pagar para que el descuento aplique.</span></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn sec sm" data-medios>${ic("credit-card")} ${MEDIOS ? `Mis medios (${MEDIOS.length})` : "Elegir mis medios"}</button>${misChip()}</div></div>
    ${ej ? `<div class="note" style="margin-bottom:14px">Estos descuentos son <b>de ejemplo</b>. En la versión real cada uno lleva el enlace a la página oficial y la fecha en que lo verificamos.</div>`
      : `<div class="note ok" style="margin-bottom:14px">${ic("check")} Descuentos reales de ${esc(mesTxt(P.relevado))}, relevados el ${esc((P.relevado || "").split("-").reverse().join("/"))} de páginas oficiales, relevamientos y notas periodísticas (cada uno dice su fuente). Cambian seguido: confirmalos antes de pagar.</div>`}
    ${anuncio("descuentos")}
    <details class="box legend-pay"><summary><b>¿QR, tarjeta física, MODO o celular? Cómo no confundirse</b> <span class="sub">— tocá para ver</span></summary>
      <p class="sub">Muchas promos aplican solo con una forma de pago. Pagar con la misma tarjeta pero de otra manera (por ejemplo, con QR en vez del plástico) puede dejarte sin el descuento.</p>
      <div class="hpgrid">${Object.values(P.formas_pago).map(f => `<div class="hp"><span class="i">${f.i}</span><div><b>${esc(f.t)}</b><div class="sub">${esc(f.d)}</div></div></div>`).join("")}</div></details>
    <div class="week">${DIAS.map((d, i) => `<button class="day${i === day ? " on" : ""}" data-day="${i}">${DCORTO[i]}${i === HOY ? '<span class="hoy">HOY</span>' : ""}<small>${promosDia(i, okF).length} desc.</small></button>`).join("")}</div>
    <div class="fbar">
      <div class="chips"><button class="chip${S.ptipo ? "" : " on"}" data-pt="">Todos</button>${Object.entries(P.tipos).map(([k, v]) => `<button class="chip${S.ptipo === k ? " on" : ""}" data-pt="${k}">${esc(v)}</button>`).join("")}</div>
      ${storeSelect("pstore", S.pstore)}
      <label class="chip" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" id="pmine" ${S.pmine ? "checked" : ""} ${MEDIOS ? "" : "disabled"}> Solo mis medios</label>
    </div>
    <h2 style="font-size:18px;margin:18px 0 10px">${DIAS[day]}${day === HOY ? " (hoy)" : ""}: ${list.length} ${list.length === 1 ? "descuento" : "descuentos"}</h2>
    <p class="sub" id="pcuenta">${S.pstore || S.pmine || S.ptipo || misOn() ? `Con los filtros que elegiste. Sin filtros hay ${cuentaTxt(promosDia(day, promoCerca), CERCA)}.` : `${cuentaTxt(list, CERCA)}.`}</p>
    ${list.length ? `<details class="acumleg"><summary><svg class="ic" aria-hidden="true"><use href="#i-info"/></svg> ¿Qué significa «se acumula»?</summary><p>Indica si el descuento del banco o la billetera <b>se suma a las ofertas del propio súper</b> (2x1, 2.ª unidad al 70%, precios rebajados). Si <b>no se acumula</b>, en los productos que ya están en oferta pagás el precio de oferta o el de lista con el descuento, no las dos cosas. En «Mi compra» ya lo tenemos en cuenta.</p><p>«Se suma a otros descuentos de bancos» quiere decir que las bases solo hablan de otros descuentos bancarios o de MODO, sin aclarar nada sobre las ofertas del súper. Debajo de cada aviso figura la frase de las bases en que nos basamos y el enlace para leerlas. Si dice «sin datos», conviene mirar las bases antes de pagar.</p><p>Aparte de eso, <b>dos descuentos por medio de pago nunca se suman</b> en una misma compra: pagás con un solo medio.</p></details>` : ""}
    <div class="plist">${list.map(promoCard).join("") || `<div class="empty">No hay beneficios para ese día con esos filtros.</div>`}</div>

    <h2 style="font-size:18px;margin:30px 0 10px">La semana de un vistazo <span class="sub" style="font-weight:500">· mayor descuento de cada día${S.ptipo ? " (" + esc(P.tipos[S.ptipo]) + ")" : ""}</span></h2>
    <div class="matrix"><table><thead><tr><th>Comercio</th>${DIAS.map((d, i) => `<th>${DCORTO[i]}${i === HOY ? " · hoy" : ""}</th>`).join("")}</tr></thead><tbody>
      ${grupos().map(([n, ss]) => [n, ss.filter(s => mio(s.id))]).filter(([, ss]) => ss.length).map(([n, ss]) => `<tr class="grp"><th colspan="8">${n}</th></tr>` + ss.map(s => `<tr><td>${storeChip(s.id)}</td>${DIAS.map((_, i) => { const v = cellPct(s.id, i); return `<td class="${i === HOY ? "tdhoy" : ""}">${v ? `<button class="cell" data-cell="${s.id}|${i}" style="--a:${Math.min(0.3, 0.08 + v / 80).toFixed(2)}" data-hi="${v >= 20 ? 1 : 0}">${v}%</button>` : '<span class="sub">—</span>'}</td>`; }).join("")}</tr>`).join("")).join("")}
    </tbody></table></div>
  </section></div>`;
  $$("[data-day]").forEach(b => b.onclick = () => { S.pday = +b.dataset.day; vPagos(); });
  $$("[data-pt]").forEach(b => b.onclick = () => { S.ptipo = b.dataset.pt; vPagos(); });
  $("#pstore").onchange = e => { S.pstore = e.target.value; vPagos(); };
  $$("[data-cell]").forEach(b => b.onclick = () => { const [s, d] = b.dataset.cell.split("|"); S.pstore = s; S.pday = +d; vPagos(); scrollTo({ top: 0, behavior: "smooth" }); });
  const pm = $("#pmine"); if (pm) pm.onchange = () => { S.pmine = pm.checked; vPagos(); };
}

/* ---------- MI CARRITO (lista propia) y ¿DÓNDE CONVIENE MI COMPRA? (comparador aparte) ---------- */
let PLAN = LS.get("cs_plan", {});            // productos del comparador "¿Dónde conviene?" {id: cantidad}
const savePlan = () => LS.set("cs_plan", PLAN);
/* el comparador recuerda qué carrito copió: si el carrito cambia después, se actualiza solo (o avisa, si ya cambiaste la lista acá) */
const firma = o => JSON.stringify(Object.entries(o).sort()), desdeCarrito = () => { PLAN = { ...LISTA }; savePlan(); LS.set("cs_plan_c", firma(LISTA)); };
const itemsOf = obj => Object.entries(obj).filter(([id]) => BY[id]).map(([id, qty]) => ({ p: BY[id], qty }));
const listItems = () => itemsOf(LISTA);
const shortName = p => p.name.split(" ").slice(0, 5).join(" ");
const optName = b => chanName(b.sid, b.c) + (b.c === "online" && !isApp(b.sid) ? " (online)" : "");
function qtyRow(p, qty, kind) {
  const b = best(p), sid = kind === "c" && PREF[p.id], o = sid && offerAt(p, sid);
  const at = o ? allChans(o).map(c => ({ c, v: price1(o, c) })).sort((x, y) => x.v - y.v)[0] : null;
  const hint = qtyHint(p, qty, sid || null);
  return `<div class="litem" style="view-transition-name:q${kind}${p.id}">${prodImg(p, "e")}
    <div><div class="n" data-open="${p.id}">${esc(p.name)}</div>
      <div class="sub">${at ? `Elegido en <b>${esc(chanName(sid, at.c))}</b>: ${money(at.v)} c/u <button class="linkbtn" data-unpref="${p.id}">quitar elección</button>` : `Desde ${money(b.v)} en ${esc(chanName(b.o.s, b.c))}${b.c === "online" ? " (+ envío)" : ""} · en ${p.offers.length} comercios`}</div>
      ${hint ? `<div class="qhint">${ic("tag")} ${esc(hint)}</div>` : ""}</div>
    <div class="qty"><button data-q="${kind}|${p.id}" data-d="-1" aria-label="Uno menos">−</button><span>${qty}</span><button data-q="${kind}|${p.id}" data-d="1" aria-label="Uno más">+</button></div>
    <button class="rm" data-rm="${kind}|${p.id}" aria-label="Sacar">✕</button></div>`;
}
function bindQty(rerender) {
  $$("[data-q]").forEach(b => b.onclick = () => {
    const [k, id] = b.dataset.q.split("|"), o = k === "c" ? LISTA : PLAN;
    o[id] = Math.max(1, Math.min(999, o[id] + +b.dataset.d)); k === "c" ? saveLista() : savePlan(); suave(rerender);
    const h = qtyHint(BY[id], o[id], k === "c" ? PREF[id] : null); if (h) toast(h, 4500);
  });
  $$("[data-rm]").forEach(b => b.onclick = () => { const [k, id] = b.dataset.rm.split("|"); delete (k === "c" ? LISTA : PLAN)[id]; if (k === "c") { delete PREF[id]; savePref(); } k === "c" ? saveLista() : savePlan(); suave(rerender); });
  $$("[data-unpref]").forEach(b => b.onclick = () => { delete PREF[b.dataset.unpref]; savePref(); rerender(); });
}

function vCarrito() {
  setTab("");
  const items = listItems();
  if (!items.length) {
    $("#view").innerHTML = `<div class="wrap"><section class="blk"><h1>${ic("shopping-cart")} Mi carrito</h1>
      <div class="empty" style="padding:50px"><div style="font-size:48px;color:var(--gtx)">${ic("shopping-cart")}</div><h3 class="ink">Tu carrito está vacío</h3>
      <p>Sumá productos con el botón <b>+</b>. Es tu lista: la podés mandar por WhatsApp o correo, y cuando quieras calcular dónde conviene comprarla.</p>
      <a class="btn" href="#buscar">Buscar productos</a></div></section>${Object.keys(LISTAS).length ? listasBox() : ""}</div>`;
    bindListas(); return;
  }
  const n = items.reduce((a, i) => a + i.qty, 0), approx = items.reduce((a, { p, qty }) => { const o = PREF[p.id] && offerAt(p, PREF[p.id]); return a + (o ? Math.min(...allChans(o).map(c => lineCost(o, c, qty).total)) : best(p).v * qty); }, 0);
  const link = shareLink(items), txt = shareText(items);
  $("#view").innerHTML = `<div class="wrap lgrid">
    <section class="box"><div class="blk-h"><h2>${ic("shopping-cart")} Mi carrito <span class="sub" style="font-weight:500">· ${items.length} productos, ${n} unidades</span></h2><button class="btn sec sm" id="lclear">Vaciar</button></div>
      ${items.map(({ p, qty }) => qtyRow(p, qty, "c")).join("")}
      <a class="btn superbtn" href="#super">${ic("shopping-bag")} Modo en el súper: ir tachando lo que compraste</a>
      <p class="sub" style="margin-top:12px">Comprando cada producto donde lo elegiste (o donde está más barato), sin envío ni descuentos de pago, sería alrededor de <b>${money(approx)}</b>. Para el total real en un comercio, con envío si es online, tocá «Calcular dónde conviene».</p></section>
    <aside class="res">
      <div class="win"><div class="k">¿Dónde lo compro?</div><div style="font-size:18px;font-weight:800;margin:4px 0 10px">Calculá en qué comercio, qué día y con qué medio de pago te sale menos</div>
        <button class="btn light" id="tocalc">${ic("chart-column")} Calcular dónde conviene este carrito</button></div>
      <section class="box infl" aria-labelledby="inflh"><h3 id="inflh">${ic("trending-up")} Tu inflación</h3>
        <p class="sub" style="margin:-4px 0 12px">Cuánto cambió el precio de los productos de tu carrito, con el historial de precios de cada comercio.</p>
        <button class="btn sec" id="inflbtn">Ver cuánto cambió mi carrito</button>
        <div id="inflres" aria-live="polite"></div></section>
      <section class="box share"><h3>${ic("share-2")} Compartir el carrito</h3>
        <p class="sub" style="margin:-4px 0 12px">Con los productos y las cantidades. Quien lo reciba lo abre acá con un toque.</p>
        <div class="sharebtns">
          <a class="btn wa" href="https://wa.me/?text=${encodeURIComponent(txt + "\n\nAbrir el carrito: " + link)}" target="_blank" rel="noopener">WhatsApp</a>
          <a class="btn sec" href="mailto:?subject=${encodeURIComponent("Mi carrito del súper")}&body=${encodeURIComponent(txt + "\n\nAbrir el carrito: " + link)}">${ic("mail")} Correo electrónico</a>
          <button class="btn sec" id="shcopy">${ic("clipboard")} Copiar texto</button>
          <button class="btn sec" id="shlink">${ic("link")} Copiar enlace</button>
          <button class="btn sec" id="shqr">${ic("smartphone")} Código QR</button></div>
        <details class="sub" style="margin-top:10px"><summary>Ver el mensaje</summary><pre class="msg">${esc(txt + "\n\nAbrir el carrito: " + link)}</pre></details></section>
      ${listasBox()}
    </aside></div>`;
  bindQty(vCarrito); bindListas();
  $("#lclear").onclick = () => { for (const k of Object.keys(LISTA)) delete LISTA[k]; saveLista(); vCarrito(); };
  $("#tocalc").onclick = () => { desdeCarrito(); location.hash = "conviene"; };
  $("#shcopy").onclick = () => copy(txt + "\n\nAbrir el carrito: " + link, "Texto copiado: pegalo donde quieras");
  $("#shlink").onclick = () => copy(link, "Enlace copiado");
  $("#shqr").onclick = () => modalQR(link);
  $("#inflbtn").onclick = () => tuInflacion(items);
}
/* Tu inflación: cuánto cambió el precio de los productos del carrito en un período. Por producto se toma la mediana de
   los comercios que tienen precio al principio y al final (así no cuenta como "suba" cambiar de comercio) y se pondera
   por la cantidad. El historial se baja recién al tocar el botón (es un archivo grande). */
const fechaCorta = iso => iso.split("-").reverse().slice(0, 2).join("/");
const mediana = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (x, dec = 1) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toLocaleString("es-AR", { maximumFractionDigits: dec, minimumFractionDigits: dec })}%`;
function inflCalc(h, items, dias) {
  const D2 = h.dates, fin = D2.length - 1;
  const lim = new Date(Date.parse(D2[fin]) - dias * 864e5).toISOString().slice(0, 10);
  const ini = Math.max(0, D2.findIndex(d => d >= lim));
  let antes = 0, ahora = 0; const cambios = [], sin = [];
  for (const { p, qty } of items) {
    const ser = histSer(h, p.id) || {}, a = [], b = [];
    for (const v of Object.values(ser)) if (v[ini] && v[fin]) { a.push(v[ini]); b.push(v[fin]); }
    if (!a.length) { sin.push(p); continue; }
    const pa = mediana(a), pb = mediana(b);
    antes += pa * qty; ahora += pb * qty; cambios.push({ p, pa, pb, c: pb / pa - 1 });
  }
  return { desde: D2[ini], hasta: D2[fin], dias: Math.round((Date.parse(D2[fin]) - Date.parse(D2[ini])) / 864e5), antes, ahora, total: antes ? ahora / antes - 1 : 0, cambios, sin };
}
async function tuInflacion(items, dias) {
  const box = $("#inflres"), btn = $("#inflbtn"); if (!box) return;
  btn.disabled = true; box.innerHTML = '<p class="sub">Cargando el historial de precios…</p>';
  const h = await hist(items.map(x => x.p.id)); btn.disabled = false;
  if ((h.dates || []).length < 2) { box.innerHTML = '<p class="sub">Todavía no hay historial suficiente para calcularlo.</p>'; return; }
  const span = Math.round((Date.parse(h.dates.at(-1)) - Date.parse(h.dates[0])) / 864e5);
  const opciones = [7, 30, 90].filter(d => d <= span || d === 7);
  dias = dias || (span >= 30 ? 30 : 7);
  const r = inflCalc(h, items, dias);
  if (!r.cambios.length) { box.innerHTML = '<p class="sub">Ninguno de tus productos tiene historial todavía.</p>'; return; }
  const sube = r.cambios.filter(x => x.c > 0.0005).sort((x, y) => y.c - x.c).slice(0, 5);
  const baja = r.cambios.filter(x => x.c < -0.0005).sort((x, y) => x.c - y.c).slice(0, 3);
  const linea = x => `<li><span>${esc(x.p.name)}</span> <b class="${x.c > 0 ? "up" : "dn"}">${pct(x.c)}</b> <span class="sub">(${money(x.pa)} → ${money(x.pb)})</span></li>`;
  const verbo = r.total > 0.0005 ? "subió" : r.total < -0.0005 ? "bajó" : "se mantuvo";
  box.innerHTML = `
    ${opciones.length > 1 ? `<div class="chips" role="group" aria-label="Período">${opciones.map(d => `<button class="chip${d === dias ? " on" : ""}" data-dias="${d}" aria-pressed="${d === dias}">${d} días</button>`).join("")}</div>` : ""}
    <p class="inflbig">Tu carrito <b>${verbo}${verbo === "se mantuvo" ? "" : " " + pct(Math.abs(r.total)).replace(/^[+−]/, "")}</b></p>
    <p class="sub">Del ${fechaCorta(r.desde)} al ${fechaCorta(r.hasta)} (${r.dias} días): de ${money(r.antes)} a ${money(r.ahora)}, con ${r.cambios.length} de ${items.length} productos${r.sin.length ? ` (${r.sin.length} sin historial)` : ""}.</p>
    ${sube.length ? `<h4>Los que más subieron</h4><ul class="infl-l">${sube.map(linea).join("")}</ul>` : ""}
    ${baja.length ? `<h4>Los que bajaron</h4><ul class="infl-l">${baja.map(linea).join("")}</ul>` : ""}
    ${span < 30 ? `<p class="sub">Guardamos precios desde el ${fechaCorta(h.dates[0])}: los períodos de 30 y 90 días aparecen cuando haya historial suficiente.</p>` : ""}
    <p class="sub">Precio de cada producto: el del medio entre los comercios que lo tenían en las dos fechas, sin descuentos.</p>`;
  for (const b of box.querySelectorAll("[data-dias]")) b.onclick = () => tuInflacion(items, +b.dataset.dias);
}
/* código QR del carrito (qrcode-generator, licencia MIT): para pasarlo de la compu al celular con la cámara */
let QR_P = null;
const loadQR = () => QR_P || (QR_P = new Promise((ok, ko) => { const s = document.createElement("script"); s.src = "js/vendor/qrcode.js"; s.onload = () => ok(window.qrcode); s.onerror = () => { QR_P = null; ko(); }; document.head.appendChild(s); }));
async function modalQR(link) {
  let svg = "";
  try { const qr = (await loadQR())(0, "L"); qr.addData(link); qr.make(); svg = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }
  catch { openModal(`<h2>${ic("smartphone")} Código QR</h2><p>Tu carrito tiene demasiados productos para un código QR. Usá «Copiar enlace» o WhatsApp.</p>`); return; }
  openModal(`<h2>${ic("smartphone")} Abrí tu carrito en otro celular</h2><p class="sub">Apuntá la cámara del otro teléfono a este código y tocá el enlace que aparece.</p><div class="qrbox">${svg}</div><div class="mfoot"><span></span><button class="btn sec" data-close>Cerrar</button></div>`);
}
function shareText(items, bst, day) {
  let t = `🛒 Mi carrito del súper (${items.length} productos)\n${items.map(({ p, qty }) => `• ${qty} × ${p.name}${PREF[p.id] && ST[PREF[p.id]] ? ` (en ${ST[PREF[p.id]].name})` : ""}`).join("\n")}`;
  if (bst) {
    t += `\n\n💡 Lo más barato el ${DIAS[day].toLowerCase()}: todo en ${optName(bst)}, ${money(bst.total).replace(" ", " ")}`;
    if (bst.pay.promo) t += `\n💳 Pagando con ${medioName(bst.pay.promo)} (${bst.pay.promo.pct}%) — cómo pagar: ${pagoTxt(bst.pay.promo)}`;
  }
  // revisión 16/12, tanda 3: cuánto sale todo en un mismo comercio (los 3 más baratos que tienen todo)
  if (!bst) { const tot = Object.keys(ST).map(sid => { let x = 0; for (const { p, qty } of items) { const o = offerAt(p, sid); if (!o || !allChans(o).length) return null; x += Math.min(...allChans(o).map(c => lineCost(o, c, qty).total)); } return [sid, x]; }).filter(Boolean).sort((a, b) => a[1] - b[1]).slice(0, 3);
    if (tot.length) t += `\n\n🏪 Todo en un mismo comercio (sin envío ni descuentos):\n${tot.map(([sid, x]) => `• ${ST[sid].name}: ${money(x)}`).join("\n")}`; }
  return t + `\n\nPrecios de SuperBarato del ${D.updated.split("-").reverse().join("/")}; pueden cambiar.`;
}
function siteBase() { if (CFG.sitio_url) return CFG.sitio_url.replace(/#.*$/, ""); return location.href.replace(/#.*$/, ""); }
const shareLink = items => siteBase() + "#l-" + items.map(({ p, qty }) => `${p.id}-${qty}`).join("-");
async function copy(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch { openModal(`<h2>Copiá el texto</h2><p class="sub">Tu navegador no deja copiar automáticamente. Seleccioná el texto y copialo.</p><textarea class="ta" readonly>${esc(text)}</textarea><div class="mfoot"><span></span><button class="btn sec sm" data-close>Cerrar</button></div>`); $("#modal textarea").select(); }
}
/* abrir un carrito compartido (#l-ID-cant-ID-cant…) */
function importList(code) {
  const parts = code.split("-"), got = {};
  for (let i = 0; i + 1 < parts.length; i += 2) { const id = parts[i], q = parseInt(parts[i + 1], 10); if (BY[id] && q > 0) got[id] = Math.min(99, q); }
  const n = Object.keys(got).length;
  setHash("#carrito");
  if (!n) { toast("El enlace del carrito no es válido"); route(); return; }
  const has = Object.keys(LISTA).length;
  const apply = mode => { if (mode === "rep") LISTA = {}; for (const [id, q] of Object.entries(got)) LISTA[id] = mode === "rep" ? q : Math.max(LISTA[id] || 0, q); saveLista(); closeModal(); route(); toast("Carrito cargado"); };
  if (!has) { apply("rep"); return; }
  route();
  openModal(`<h2>${ic("shopping-cart")} Te compartieron un carrito</h2><p class="sub">Tiene ${n} productos. Vos ya tenés ${has} en el tuyo.</p>
    <div class="alts" style="margin:12px 0">${Object.entries(got).map(([id, q]) => `<div class="alt" style="cursor:default"><span>${esc(BY[id].name)}</span><b>× ${q}</b></div>`).join("")}</div>
    <div class="mfoot"><button class="btn sec sm" data-close>Cancelar</button><span style="display:flex;gap:8px"><button class="btn sec sm" id="imadd">Sumar al mío</button><button class="btn sm" id="imrep">Reemplazar el mío</button></span></div>`);
  $("#imadd").onclick = () => apply("add"); $("#imrep").onclick = () => apply("rep");
}
/* carrito online automático: las tiendas VTEX aceptan un enlace que agrega varios productos al carrito */
function cartUrl(b) {
  const host = ST[b.sid].online && ST[b.sid].online.vtex;
  if (!host || b.miss.length || !b.lines.every(l => l.o.sku)) return null;
  return `https://${host}/checkout/cart/add?` + b.lines.map(l => `sku=${encodeURIComponent(l.o.sku)}&qty=${l.qty}&seller=${encodeURIComponent(l.o.seller || "1")}`).join("&") + "&sc=1";
}
const cartBtn = (b, sm) => { const u = cartUrl(b); return u ? `<a class="btn ${sm ? "sm " : ""}cartbtn" data-salida="carrito|${esc(b.sid)}" href="${esc(u)}" target="_blank" rel="noopener" title="Abre la tienda con estos productos ya cargados en el carrito">${ic("shopping-cart")} Armar el carrito en ${esc(ST[b.sid].name)}</a>` : (ST[b.sid].buscar ? "" : sinTienda(b.sid, sm)); };

/* panel de al lado cuando la página está vacía: productos vistos hace poco para sumar de un toque */
function ayudaVacia(modo) {
  const vis = VISTOS.filter(id => BY[id]).slice(0, 6);
  const extra = modo === "plan" ? `<p class="sub" style="margin:0 0 10px">¿No sabés por dónde empezar? <a href="#" data-canasta>Probá con la canasta básica</a>: 20 productos de todos los días.</p>` : "";
  return `<aside class="box ayudav"><h3 style="margin:0 0 8px">${ic("lightbulb")} Para empezar</h3>${extra}
    ${vis.length ? `<div class="sub" style="margin-bottom:6px">Vistos hace poco:</div>${vis.map(id => { const p = BY[id]; return `<div class="alt">${prodImg(p, "li")}<span class="an" data-open="${id}" role="button" tabindex="0" style="cursor:pointer;flex:1">${esc(p.name)}<br><span class="sub">${money(best(p).v)}</span></span>
      <button class="btn sec sm" type="button" ${modo === "plan" ? `data-plan="${id}" data-replan` : `data-cmp="${id}"`}>${modo === "plan" ? "+ Sumar" : ic("scale") + " Sumar"}</button></div>`; }).join("")}`
      : `<p class="sub" style="margin:0">Los productos que abras van a aparecer acá para sumarlos de un toque.</p>`}</aside>`;
}
/* Cuando ningún comercio tiene todo: "casi todo en X y lo que le falta, en el lugar más barato que lo tenga".
   Lo que falta se busca primero en locales (sin envío) y, si no hay, online. Así siempre hay una respuesta comparable. */
function completar(items, rk) {
  const mejor = new Map();
  for (const b of rk) for (const l of b.lines) {
    const m = mejor.get(l.p.id), local = b.c !== "online";
    if (!m || (local && !m.local) || (local === m.local && l.lc.total < m.t)) mejor.set(l.p.id, { t: l.lc.total, b, local });
  }
  let r = null;
  for (const b of rk.slice(0, 60)) {
    if (!b.miss.length || b.miss.length > Math.max(3, Math.ceil(items.length / 3))) continue;
    const resto = b.miss.map(p => ({ p, m: mejor.get(p.id) }));
    if (resto.some(x => !x.m)) continue;
    const extra = resto.reduce((a, x) => a + x.m.t, 0), tot = b.total + extra;
    if (!r || tot < r.tot) r = { b, resto, extra, tot };
  }
  return r;
}
/* Cuando ningún comercio tiene todo: los productos que más faltan y, para cada uno, uno parecido (misma categoría,
   mismo tipo de producto y tamaño parecido) que esté en más comercios. Es solo una sugerencia: la persona decide. */
function reemplazos(items, rk) {
  const top = rk.slice(0, Math.min(6, rk.length)); if (!top.length) return [];
  const falta = new Map();
  for (const b of top) for (const p of b.miss) falta.set(p.id, (falta.get(p.id) || 0) + 1);
  const culpables = items.filter(({ p }) => (falta.get(p.id) || 0) >= Math.ceil(top.length / 2)).sort((a, b) => a.p.offers.length - b.p.offers.length).slice(0, 3);
  // "tipo" de producto: las dos primeras palabras del nombre que no son marca, tamaño ni relleno ("pure tomate" ≠ "pure papas")
  const VACIAS = new Set("de del la el los las con sin en x y para tipo sabor marca".split(" "));
  const tipo = p => { const marca = new Set(nrm(p.brand || "").split(/[^a-z0-9ñ]+/)); return nrm(p.name).split(/[^a-z0-9ñ]+/).filter(w => w.length > 1 && !/\d/.test(w) && !VACIAS.has(w) && !marca.has(w)).slice(0, 2).join(" "); };
  const enPlan = new Set(items.map(x => x.p.id));
  return culpables.map(({ p, qty }) => {
    const t = tipo(p), t1 = t.split(" ")[0];
    const opc = D.products.filter(q => !enPlan.has(q.id) && q.cat === p.cat && q.offers.length >= p.offers.length + 3
      && (tipo(q) === t || (t.split(" ").length === 1 && tipo(q).split(" ")[0] === t1))
      && (!p.bq || !q.bq || (q.bu === p.bu && Math.abs(q.bq - p.bq) / p.bq <= 0.3)));
    if (!opc.length) return { p, qty, alts: [] };
    const precio = q => { const v = q.offers.map(o => price1(o, "tienda")).filter(x => x > 0); return v.length ? Math.min(...v) : Infinity; };
    opc.sort((a, b) => (b.offers.length - a.offers.length) || (precio(a) - precio(b)));
    return { p, qty, alts: opc.slice(0, 2) };
  });
}
function vConviene() {
  setTab("conviene");
  const ids = Object.keys(PLAN).filter(id => BY[id]);
  if (!linksListos(ids)) ensureLinks(ids).then(() => {   // vuelve a dibujar con los botones de carrito online, sin mover la pantalla ni el buscador
    if (!/^conviene/.test(location.hash.slice(1)) || !linksListos(ids)) return;
    const q = $("#pq"), foco = q && document.activeElement === q, val = q ? q.value : "", y = scrollY;
    vConviene(); scrollTo(0, y);
    const q2 = $("#pq"); if (q2 && val) { q2.value = val; q2.dispatchEvent(new Event("input")); } if (q2 && foco) q2.focus();
  });
  if (!vConviene.vista) {   // la primera vez en la visita: si no armaste nada acá y tenés carrito, se usa ese
    vConviene.vista = true;
    if (!Object.keys(PLAN).length && Object.keys(LISTA).some(id => BY[id])) { desdeCarrito(); vConviene.auto = true; }
  }
  const cc = LS.get("cs_plan_c", ""), cambio = cc && cc !== firma(LISTA);
  if (cambio && firma(PLAN) === cc) { desdeCarrito(); toast("Actualizamos la lista con los cambios de tu carrito"); }
  const items = itemsOf(PLAN);
  const day = S.lday;
  const head = `<div class="toolbar"><div><h1>${ic("chart-column")} Mi compra: dónde conviene</h1><span class="sub">Te decimos en qué comercio te sale más barata toda tu compra. Lo que cambies acá no toca tu carrito.</span>${vConviene.auto && items.length ? `<div class="note ok" style="margin-top:8px">${ic("check")} Usamos los productos de tu carrito. Podés sumar o sacar acá.</div>` : ""}<div class="chips" style="margin-top:10px">${misChip()}</div>${cambio && firma(PLAN) !== firma(LISTA) ? `<div class="note" id="ccambio" style="margin-top:8px">${ic("shopping-cart")} Tu carrito cambió desde que armaste esta lista. <button class="btn sec sm" id="ccact">Actualizar con mi carrito</button></div>` : ""}</div></div>`;
  const editor = `<section class="box"><div class="blk-h"><h2>Productos a comparar <span class="sub" style="font-weight:500">· ${items.length}</span></h2>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${Object.keys(LISTA).length ? `<button class="btn sec sm" id="fromcart">${ic("download")} Traer mi carrito</button>` : ""}<button class="btn sec sm" type="button" data-pegar>${ic("clipboard")} Pegar una lista</button>${items.length ? `<button class="btn sec sm" id="tocart">${ic("shopping-cart")} Enviar al carrito</button><button class="btn sec sm" id="pclear">Vaciar</button>` : ""}</div></div>
    <div class="psearch"><input id="pq" type="search" placeholder="Sumá un producto: leche, yerba, aceite…" autocomplete="off" aria-label="Buscar producto para sumar"><div class="pres" id="pres" hidden></div></div>
    ${!items.length ? `<p class="sub" style="margin:14px 0 4px">Buscá productos arriba, traé tu carrito o <a href="#" data-canasta>probá con la canasta básica</a>.</p>`
      // en el celular, una lista larga se pliega para que el resultado (dónde conviene) quede a la vista sin bajar tanto
      : items.length > 4 && !matchMedia("(min-width:900px)").matches ? `<details class="cvlista"${S.cvAbierta ? " open" : ""}><summary>Ver y cambiar los ${items.length} productos</summary>${items.map(({ p, qty }) => qtyRow(p, qty, "p")).join("")}</details>`
      : items.map(({ p, qty }) => qtyRow(p, qty, "p")).join("")}
  </section>`;
  if (!items.length) { $("#view").innerHTML = `<div class="wrap">${head}<div class="cv">${editor}${ayudaVacia("plan")}</div></div>`; bindPlanner(); return; }

  const rk = rankAll(items, day), full = rk.filter(b => !b.miss.length), bst = full[0], worst = full[full.length - 1];
  const split = bestSplit(items, day);
  const byDay = DIAS.map((_, d) => { const r = rankAll(items, d).filter(b => !b.miss.length)[0]; return r ? { d, b: r } : null; }).filter(Boolean).sort((a, b) => (a.b.total - b.b.total) || ((a.d === day ? 0 : 1) - (b.d === day ? 0 : 1)));
  let bd = byDay[0];
  if (bd && bst && bd.d !== day && bst.total - bd.b.total < 1) bd = { d: day, b: bst };   // ningún otro día es más barato: se queda con hoy
  const multi = bestMulti(items, day, bst, split);
  /* mejoras 27/12 · 1: qué pide el descuento, con los datos de la promo (reintegro o en la caja, tope y compra mínima) */
  const condPago = (b, pay = b.pay) => { const pr = pay.promo; return pr ? [pr.reintegro === "reintegro" ? "es un reintegro: te lo devuelven después, no en la caja" : pr.reintegro === "en la caja" ? "se descuenta en la caja" : "", pr.tope ? topeTxt(pr) : "",
    pr.minimo ? `pide gastar al menos ${money(pr.minimo)} en ${esc(ST[b.sid].name)} (con esta lista, ${money(acumDe(pr, b.sid) === "no" && b.reg > b.sub + 0.5 ? b.reg : b.sub)})` : ""].filter(Boolean).join(" · ") : ""; };
  const pagoDe = parts => { const ps = parts.filter(b => b.pay.promo && b.pay.disc > 0); return ps.length ? `Incluye ${ps.map(b => `${money(b.pay.disc)} de descuento con ${esc(medioName(b.pay.promo))} en ${esc(ST[b.sid].name)}${(c => (c ? ` (${c})` : ""))(condPago(b))}`).join(" y ")}.` : "Sin descuentos de medio de pago este día."; };
  const splitGain = split && bst ? bst.total - split.total : 0;
  const pct = (a, b2) => b2 ? Math.round(a / b2 * 100) : 0;

  const rmz = bst ? [] : reemplazos(items, rk);
  const reempHtml = rmz.length ? `<div class="reemp"><b>${ic("lightbulb")} Lo que más falta:</b>${rmz.map(r => `<div class="rz"><span>${esc(r.p.name)} <span class="sub">(en ${r.p.offers.length} ${r.p.offers.length === 1 ? "comercio" : "comercios"})</span></span>${r.alts.map(a => `<button class="btn sec sm" type="button" data-reemp="${esc(r.p.id)}|${esc(a.id)}">Cambiar por ${esc(a.name)} · en ${a.offers.length} comercios</button>`).join("")}<button class="btn sec sm" type="button" data-sacar="${esc(r.p.id)}">Sacarlo de la lista</button></div>`).join("")}</div>` : "";
  const comp = bst ? null : completar(items, rk);
  /* Auditoría 18/12 · S3: las tres opciones consiguen todos los productos, así que se comparan entre sí.
     Solo la más barata va destacada (si empatan, la de menos comercios) y los textos dicen la verdad frente a las otras. */
  const nC = parts => new Set(parts.map(b => b.sid)).size, nm = multi ? nC(multi.parts) : 0, noms = parts => [...new Set(parts.map(optName))];
  const ops = [bst ? { n: 1, tot: bst.total, k: 1, nom: [optName(bst)] } : comp && { n: nC([comp.b, ...comp.resto.map(x => x.m.b)]), tot: comp.tot, k: 1, nom: noms([comp.b, ...comp.resto.map(x => x.m.b)]) },
    split && { n: 2, tot: split.total, k: 2, parts: split.parts, nom: noms(split.parts) }, multi && { n: nm, tot: multi.total, k: 3, parts: multi.parts, nom: noms(multi.parts) }].filter(Boolean);
  const gana = ops.reduce((a, o) => (!a || o.tot < a.tot - 1 || (Math.abs(o.tot - a.tot) <= 1 && o.n < a.n) ? o : a), null), cls = k => (gana && gana.k === k ? "sumc win" : "sumc box"),
    wtag = k => (gana && gana.k === k ? `<div class="wtag">${ic("check")} Te conviene</div>` : "");   // mejoras 27/12 · 1: la ganadora no se distingue solo por el color
  const o1 = ops.find(o => o.k === 1);
  const card1 = bst ? `<div class="${cls(1)}">${wtag(1)}<div class="k">① Todo en un solo comercio</div><div class="t">${esc(optName(bst))}</div><div class="big">${money(bst.total)}</div>
      ${bst.pay.promo ? `<div class="sv">${ic("credit-card")} Pagando con <b>${esc(medioName(bst.pay.promo))}</b> (−${money(bst.pay.disc)})<br>${pagoIcon(bst.pay.promo)} ${esc(pagoTxt(bst.pay.promo))} ${acumBadge(bst.pay.promo, true)}${(c => (c ? `<br>${c}` : ""))(condPago(bst))}</div>`
        : bst.posible && bst.posible.promo ? `<div class="sv">Precio sin descuentos de pago. ${ic("credit-card")} Si tenés <b>${esc(medioName(bst.posible.promo))}</b>, quedaría en <b>${money(bst.total - bst.posible.disc)}</b> (−${money(bst.posible.disc)}${(c => (c ? `; ${c}` : ""))(condPago(bst, bst.posible))}). <a href="#" data-medios>Elegí tus medios</a> para calcularlo con los tuyos.</div>`
        : `<div class="sv">Sin descuentos de medio de pago este día</div>`}
      ${bst.c === "online" ? `<div class="sv">${ic("truck")} ${bst.env ? `Incluye envío ${money(bst.env)}` : "Envío gratis con esta compra"}${envLinea(bst.sid)}</div>` : ""}${minNota(bst)}
      ${cartBtn(bst) ? `<div style="margin-top:10px">${cartBtn(bst)}</div>` : ""}</div>`
    : comp ? `<div class="${cls(1)}">${wtag(1)}<div class="k">① Casi todo en un comercio, lo demás en otro${o1.n > 2 ? "s" : ""}</div><div class="t">${esc(optName(comp.b))}</div><div class="big">${money(comp.tot)}</div>
      <div class="sv">${money(comp.b.total)} en ${esc(optName(comp.b))}${comp.b.pay.promo ? ` (con ${esc(medioName(comp.b.pay.promo))}, −${money(comp.b.pay.disc)})` : ""} + ${money(comp.extra)} de lo que no tiene:</div>
      <ul class="faltan">${comp.resto.map(x => `<li>${esc(shortName(x.p))} → <b>${esc(optName(x.m.b))}</b> ${money(x.m.t)}</li>`).join("")}</ul>
      <div class="sub">Ningún comercio tiene los ${items.length} productos: así los conseguís yendo a ${o1.n} lugares, con la mayor parte en ${esc(optName(comp.b))}.</div>${reempHtml}</div>`
    : `<div class="sumc box"><div class="k">① Todo en un solo comercio</div><p>${misOn() ? "Ninguno de <b>tus comercios</b>" : "Ningún comercio"} tiene todos los productos. Mirá abajo cuáles faltan en cada uno, o probá mezclando dos.${misOn() ? ` <a href="#" data-solomios>Ver todos los comercios</a>` : ""}</p>${reempHtml}</div>`;
  const card2 = split ? `<div class="${cls(2)}">${wtag(2)}<div class="k">② Mezclando dos comercios</div><div class="t">${split.parts.map(b => esc(optName(b))).join(" + ")}</div><div class="big">${money(split.total)}</div>
      <div class="sub">${bst ? (splitGain > 0 ? `<b class="okc">Ahorrás ${money(splitGain)} (${pct(splitGain, bst.total)}%)</b> frente a todo en ${esc(optName(bst))}, pero tenés que ir a dos lugares. ${pagoDe(split.parts)}` : `No conviene: sale ${money(-splitGain)} más que todo en ${esc(optName(bst))}.`)
        : o1 ? (split.total < o1.tot - 1 ? `<b class="okc">${money(o1.tot - split.total)} menos</b> que la opción ①. ${pagoDe(split.parts)}` : `Sale ${money(Math.max(0, split.total - o1.tot))} más que la opción ①.`)
        : `Ningún comercio tiene todo: así lo conseguís yendo a dos lugares. ${pagoDe(split.parts)}`}</div></div>`
    : `<div class="sumc box"><div class="k">② Mezclando dos comercios</div><p class="sub">No hay una combinación de dos comercios que tenga todo.</p></div>`;
  const mismos = multi && split && multi.total >= split.total - 1;
  /* mejoras 27/12 · 1: antes decía «Ir a más comercios no baja el total» aunque hubiera repartos más baratos sin probar.
     Ahora dice lo que se comprobó, y si no se encontró nada mejor queda en un renglón (no ocupa una tarjeta entera). */
  const card3 = multi && !mismos && nm > 1 ? `<div class="${cls(3)}">${wtag(3)}<div class="k">③ Cada producto en su lugar más barato</div><div class="t">${nm} comercios</div><div class="big">${money(multi.total)}</div>
      <div class="sub">${split ? `<b class="okc">${money(split.total - multi.total)} menos</b> que mezclando dos, pero` : "Pero"} hay que ir a ${[...new Set(multi.parts.map(b => ST[b.sid].name))].map(esc).join(", ")}. ${pagoDe(multi.parts)}</div></div>` : "";
  const linea3 = multi && !card3 ? `<p class="sub cv3">③ Probamos repartir la compra entre más comercios y no encontramos nada más barato que ${nm === 1 ? "comprar todo en un solo lugar" : "la opción ②"}.</p>` : "";
  const card4 = bd ? `<div class="sumc box ${bst && bd.d !== day && bst.total - bd.b.total > 100 ? "good" : ""}"><div class="k">④ El mejor día de la semana</div><div class="t">${DIAS[bd.d]} en ${esc(optName(bd.b))}</div><div class="big">${money(bd.b.total)}</div>
      <div class="sub">${bd.b.pay.promo ? `con ${esc(medioName(bd.b.pay.promo))} (${esc(pagoTxt(bd.b.pay.promo))})` : "sin descuento de pago"}${bst && bd.d !== day ? ` · ${money(bst.total - bd.b.total)} menos que el ${DIAS[day].toLowerCase()}` : bd.d === day ? " · ningún otro día de la semana sale menos" : ""}</div>
      ${bd.d !== day ? `<button class="btn sec sm" data-ld="${bd.d}" style="margin-top:8px">Ver el ${DIAS[bd.d].toLowerCase()}</button>` : ""}</div>` : "";

  /* mejoras 27/12 · 1: la respuesta primero y con nombres («Te conviene comprar en Día y Disco: $37.546»). En PC queda
     fija en la columna derecha, debajo de «¿Cuándo y cómo comprás?»; en el celular va arriba de la lista (app.css). */
  const yy = l => (l.length > 1 ? `${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}` : l[0]);
  const ojo = gana ? (gana.parts || (bst ? [bst] : [])).filter(b => b.pay.disc && b.pay.promo.minimo).map(b => `para el descuento de ${esc(medioName(b.pay.promo))} tenés que gastar al menos ${money(b.pay.promo.minimo)} en ${esc(ST[b.sid].name)}`) : [];
  const ganaHtml = gana ? `<div class="note ok cvgana" role="status">${ic("check")}<div>Te conviene comprar ${gana.n === 1 ? "todo " : ""}en <b>${esc(yy(gana.nom))}</b>: <b>${money(gana.tot)}</b>${gana.n > 1 ? " en total" : ""}.${bst && gana.k !== 1 ? ` Si vas solo a ${esc(optName(bst))} pagás ${money(bst.total)} (${money(bst.total - gana.tot)} más).` : ""}${ojo.length ? ` Ojo: ${ojo.join(" y ")}; si sacás algo de la lista, podés perderlo.` : ""}
    <button type="button" class="linkbtn" data-cvver>Ver las opciones</button></div></div>` : "";
  const det = gana && gana.parts && gana.parts.length > 1 ? gana : null, dn = det ? det.parts.map(b => esc(optName(b))) : [];   // S3
  const splitTable = det ? `<section class="box"><h3>Detalle: cómo repartir la compra entre ${dn.slice(0, -1).join(", ")} y ${dn[dn.length - 1]}</h3>
      <div class="tscroll"><table class="cmp split"><thead><tr><th>Producto</th><th>Dónde</th><th class="r">Precio</th><th class="r">En ${esc(optName(bst || det.parts[0]))}</th></tr></thead><tbody>
      ${det.parts.flatMap(b => b.lines.map(l => {
        const alt = bst && bst.lines.find(x => x.p.id === l.p.id);
        return `<tr><td>${esc(l.p.name)}${l.qty > 1 ? ` <b>×${l.qty}</b>` : ""}${l.lc.promo ? `<div class="sub">${ic("tag")} ${esc(l.lc.promo.txt)}</div>` : ""}</td><td>${storeChip(b.sid, b.c)}</td><td class="r"><b>${money(l.lc.total)}</b></td><td class="r sub" data-l="${alt ? "Todo en " + esc(optName(bst)) + ":" : ""}">${alt ? money(alt.lc.total) : ""}</td></tr>`;
      })).join("")}</tbody>
      <tfoot>${det.parts.map(b => `<tr><td colspan="2">Subtotal en ${esc(optName(b))}${b.pay.promo ? ` <span class="sub">· ${ic("credit-card")} ${esc(medioName(b.pay.promo))} −${money(b.pay.disc)} (${esc(pagoTxt(b.pay.promo))})</span>` : ""}${b.env ? ` <span class="sub">· envío ${money(b.env)}</span>${envLinea(b.sid)}` : ""}</td><td class="r"><b>${money(b.total)}</b></td><td class="r">${cartBtn(b, true)}</td></tr>`).join("")}</tfoot></table></div></section>` : "";

  // de un vistazo: cuánto sale todo en cada comercio que tiene todos los productos (el más barato, en verde)
  const top8 = full.slice(0, 8), maxT = top8.length ? top8[top8.length - 1].total : 0;
  const barras = top8.length > 1 ? `<section class="box cvbar" aria-label="Total de la compra en cada comercio"><h3>Cuánto sale todo en cada comercio · ${DIAS[day]}</h3>
    ${top8.map(b => `<div class="cvb${b === bst ? " cv1" : ""}"><span class="cvn">${esc(optName(b))}</span><span class="cvt"><span style="width:${Math.max(6, Math.round(b.total / maxT * 100))}%"></span></span><span class="cvv"><b>${money(b.total)}</b>${b === bst ? "" : `<small>+${money(b.total - bst.total)} (+${pct(b.total - bst.total, bst.total)}%)</small>`}</span></div>`).join("")}
    <p class="sub" style="margin:8px 0 0">${MEDIOS ? "Con tus medios de pago." : "Sin descuentos de pago: elegí tus medios para sumarlos."} Solo comercios que tienen todos tus productos${rk.length > full.length ? `; ${rk.length - full.length} más no tienen alguno (los ves en la tabla de abajo)` : ""}.</p></section>` : "";
  const shown = rk.slice(0, 15);
  const optTable = `<section class="box"><h3>Todas las opciones comprando todo en un solo lugar · ${DIAS[day]}</h3>
    <div class="tscroll"><table class="cmp opt"><thead><tr><th>#</th><th>Comercio</th><th class="r">Sin descuentos</th><th>Medio de pago del día</th><th class="r">Envío</th><th class="r">Total</th><th class="r">Diferencia</th></tr></thead><tbody>
    ${shown.map((b, i) => `<tr class="${b === bst ? "top" : ""}${b.miss.length ? " inc" : ""}"><td>${b.miss.length ? "–" : i + 1}</td><td>${storeChip(b.sid, b.c)}${b.miss.length ? `<div class="miss">Le falta${b.miss.length > 1 ? "n" : ""}: ${b.miss.map(p => esc(shortName(p))).join(", ")}</div>` : ""}${(x => (x ? `<div class="cvcb">${x}</div>` : ""))(cartBtn(b, true))}</td>
      <td class="r" data-l="Sin descuentos">${money(b.reg)}${b.promoSave > 0 ? `<div class="okc">ofertas −${money(b.promoSave)}</div>` : ""}</td>
      <td class="${b.pay.promo ? "" : "nil"}" data-l="Medio de pago">${b.pay.promo ? `<span class="okc">−${money(b.pay.disc)}</span> ${esc(medioName(b.pay.promo))} ${b.pay.promo.pct}%<div class="sub">${esc(pagoTxt(b.pay.promo))} ${acumBadge(b.pay.promo, true)}</div>` : '<span class="sub">—</span>'}</td>
      <td class="r${b.c === "online" ? "" : " nil"}" data-l="Envío">${b.c === "online" ? `${b.env ? money(b.env) : "gratis"}<div class="sub envf">${envFuente(b.sid, true)}</div>${minNota(b)}` : "—"}</td>
      <td class="r"><b>${money(b.total)}</b>${b.miss.length ? '<div class="sub">sin lo que falta</div>' : ""}</td>
      <td class="r" data-l="Diferencia">${b.miss.length || !bst ? "" : b === bst ? '<span class="tag g sm">la mejor</span>' : `+${money(b.total - bst.total)}<div class="sub">+${pct(b.total - bst.total, bst.total)}%</div>`}</td></tr>`).join("")}</tbody></table></div>
    ${rk.length > shown.length ? `<p class="sub">${rk.length - shown.length === 1 ? "Hay 1 opción más cara." : `Hay ${rk.length - shown.length} opciones más caras.`}</p>` : ""}
    <p class="sub">El botón «Armar el carrito» abre la tienda online con los productos ya cargados; ahí elegís envío o retiro y pagás. Solo aparece en las tiendas online que lo permiten (Carrefour, ChangoMás, Día, Disco, Jumbo y Vea) y cuando tienen todos los productos.</p>
    <p class="sub">${ic("truck")} Envío a domicilio en CABA: «verificado» = lo comprobamos simulando una compra en la tienda (la fecha indica cuándo); «estimado» = la cadena no lo publica y puede cambiar según la zona. El costo final siempre lo ves en el carrito de la tienda.</p></section>`;

  $("#view").innerHTML = `<div class="wrap">${head}
    <div class="cv">${editor}
      <section class="box"><h3>¿Cuándo y cómo comprás?</h3>
        <div class="daysel">${DIAS.map((d, i) => `<button class="${i === day ? "on" : ""}" data-ld="${i}">${DCORTO[i]}${i === HOY ? " (hoy)" : ""}</button>`).join("")}</div>
        <div style="margin-top:10px">${canalChips()}</div>
        <p class="sub" style="margin:10px 0 0">Descuentos de pago: ${MEDIOS ? `solo con <b>tus ${MEDIOS.length} medios</b>` : "<b>no se restan</b> porque no elegiste tus medios (te mostramos aparte cuánto podrías ahorrar)"} · <a href="#" data-medios>cambiar</a></p></section>${ganaHtml}</div>
    ${(() => {   // el precio más bajo de algún producto es online, pero con el envío conviene otra opción: lo decimos para que no confunda
      if (!bst) return "";
      const on = [...new Set(items.map(({ p }) => best(p)).filter(b => b.c === "online" && !(b.o.s === bst.sid && bst.c === "online")).map(b => b.o.s))];
      if (!on.length) return "";
      const txt = on.map(s => `${esc(chanName(s, "online"))} (envío ${money((ST[s].online || {}).envio || 0)}, ${envFuente(s, true)}${(ST[s].online || {}).retiro ? ", o retiro en sucursal" : ""})`).join(", ");
      return `<p class="note">${ic("lightbulb")} Algunos productos tienen su precio más bajo online en ${txt}. Acá sumamos el envío, y con eso conviene otra opción. Si retirás en la sucursal, mirá su fila en la tabla sin contar el envío.</p>`;
    })()}
    <div class="sumgrid">${card1}${card2}${card3}${card4}</div>${linea3}${barras}
    ${splitTable}${optTable}${aporteLinea(bst && worst ? worst.total - bst.total : 0)}</div>`;
  bindPlanner();
  $$("[data-ld]").forEach(b => b.onclick = e => { e.preventDefault(); S.lday = +b.dataset.ld; vConviene(); });
  $$("[data-cvver]").forEach(b => b.onclick = () => $(".sumgrid").scrollIntoView({ behavior: "smooth" }));
}
function bindPlanner() {
  bindQty(vConviene);
  const cl = $(".cvlista"); if (cl) cl.ontoggle = () => { S.cvAbierta = cl.open; };   // recuerda si la dejaste abierta al cambiar cantidades
  const ca = $("#ccact"); if (ca) ca.onclick = () => { desdeCarrito(); toast("Carrito traído"); vConviene(); };
  const fc = $("#fromcart"); if (fc) fc.onclick = () => { for (const [id, q] of Object.entries(LISTA)) PLAN[id] = Math.max(PLAN[id] || 0, q); savePlan(); toast("Carrito traído"); vConviene(); };
  const tc = $("#tocart"); if (tc) tc.onclick = () => { for (const [id, q] of Object.entries(PLAN)) LISTA[id] = Math.max(LISTA[id] || 0, q); saveLista(); toast("Productos enviados a tu carrito"); };
  const pc = $("#pclear"); if (pc) pc.onclick = () => { PLAN = {}; savePlan(); vConviene.auto = false; vConviene(); };
  $$("[data-reemp]").forEach(b => b.onclick = () => { const [a, n] = b.dataset.reemp.split("|"); PLAN[n] = PLAN[a] || 1; delete PLAN[a]; savePlan(); toast("Cambiado: ahora comparamos con el reemplazo"); vConviene(); });
  $$("[data-sacar]").forEach(b => b.onclick = () => { delete PLAN[b.dataset.sacar]; savePlan(); vConviene(); });
  const q = $("#pq"), res = $("#pres");
  q.oninput = () => {
    if (!nrm(q.value).trim()) { res.hidden = true; return; }
    const r = buscarYa(q.value, true, () => q.oninput()); if (!r) return;
    const hits = r.ids.slice(0, 8).map(id => BY[id]).filter(Boolean);
    res.innerHTML = hits.map(p => `<button class="pr" data-padd="${p.id}">${prodImg(p, "e")}<span>${esc(p.name)}<br><span class="sub">desde ${money(best(p).v)} · en ${p.offers.length} comercios</span></span>${PLAN[p.id] ? "✓" : "+"}</button>`).join("") || `<div class="sub" style="padding:10px">Sin resultados</div>`;
    res.hidden = false;
    $$("[data-padd]", res).forEach(b => b.onclick = () => { PLAN[b.dataset.padd] = (PLAN[b.dataset.padd] || 0) + 1; savePlan(); vConviene(); setTimeout(() => $("#pq") && $("#pq").focus(), 0); });
  };
}

const API = () => (CFG.apps_script_url || "").trim();
/* auditoría 18/12 · S9: antes se mandaba «a ciegas» (no-cors) y siempre se decía «¡Gracias!», aunque no se guardara nada.
   Ahora se lee la respuesta del Apps Script ({ok}): true = guardado, false = no se guardó (se puede reintentar), null = salió
   pero no se pudo confirmar (no se reintenta solo, para no mandarlo dos veces). Sin conexión o si se repite el mismo envío
   enseguida, no se manda y se avisa (e.aviso). El límite de envíos del lado del servidor está en apps-script/Codigo.gs. */
const API_T = {};
async function apiPost(data) {
  const k = data.tipo + (data.id || ""), t = Date.now();
  if (t - (API_T[k] || 0) < 30000) throw { aviso: "Ya lo mandaste recién. Esperá un momento antes de mandar otro." };
  if (navigator.onLine === false) throw { aviso: "No hay conexión a internet. Revisá tu señal y probá de nuevo." };
  let r;
  try { r = await fetch(API(), { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) }); } catch { API_T[k] = t; return null; }
  const j = r.ok ? await r.json().catch(() => null) : { ok: false };
  if (!j || j.ok !== false) API_T[k] = t;
  return j && typeof j.ok === "boolean" ? j.ok : null;
}
/* lo que se le dice a la persona según cómo salió el envío */
const envioMsg = (r, si) => r ? si : r === false ? "No pudimos guardarlo. Probá de nuevo en un rato." : "Lo mandamos, pero no pudimos confirmar que haya llegado (puede ser la conexión). Si no lo ves en unos días, probá de nuevo.";
/* ---------- FICHA DE PRODUCTO (panel lateral) ---------- */
/* productos parecidos (mismo tipo y tamaño parecido) que salen menos por kilo o por litro */
const TIPO_STOP = new Set("de del la el los las con sin en x y para tipo sabor pack".split(" "));
const tipoDe = p => { const ws = nrm(p.name).split(/[^a-z]+/).filter(w => w.length > 2 && !TIPO_STOP.has(w)); return ws.slice(0, 2); };
function alternativas(p) {
  if (!p.bq || !p.bu) return [];
  const t = tipoDe(p); if (!t.length) return [];
  const mine = perUnit(p, best(p).v); if (!mine) return [];
  const out = [];
  for (const q of D.products) {
    if (q === p || q.cat !== p.cat || q.bu !== p.bu || !q.bq) continue;
    const r = q.bq / p.bq; if (r < 0.6 || r > 1.7) continue;
    const tq = tipoDe(q); if (tq[0] !== t[0] || (t[1] && tq[1] && tq[1] !== t[1] && !nrm(q.name).includes(t[1]))) continue;
    const b = best(q), u = perUnit(q, b.v); if (!u || u > mine * 0.95) continue;
    out.push({ q, b, u, ah: Math.round((1 - u / mine) * 100) });
  }
  return out.sort((a, b) => (b.q.offers.length >= 3) - (a.q.offers.length >= 3) || a.u - b.u).slice(0, 3);
}
/* ---------- información nutricional e ingredientes (se baja solo al abrir una ficha) ----------
   data/nutri/j/NN.json = ficha de Jumbo · data/nutri/o/NN.json = Open Food Facts (ODbL). NN = 2 últimos dígitos del código. */
const NUTRI = new Map();
const nutriParte = (f, nn) => {
  const k = f + nn;
  if (!NUTRI.has(k)) NUTRI.set(k, fetch(`data/nutri/${f}/${nn}.json`).then(r => r.ok ? r.json() : {}).catch(() => { NUTRI.delete(k); return {}; }));
  return NUTRI.get(k);
};
const numAR = v => v == null || v === "" ? "—" : (+v).toLocaleString("es-AR", { maximumFractionDigits: 1 });
async function nutriFicha(id) {
  const e = String(id).replace(/^0+/, ""), nn = e.slice(-2).padStart(2, "0");
  if (!/^\d{8,}$/.test(e)) return;
  const [j, o] = await Promise.all([nutriParte("j", nn), nutriParte("o", nn)]);
  if (openProduct.id !== id) return;   // ya se abrió otra ficha
  const dj = j[e], dof = o[e];
  const tab = dj?.tab ? [dj.tab, "j"] : dof?.tab ? [dof.tab, "o"] : null;
  const ing = dj?.ing ? [dj.ing, "j"] : dof?.ing ? [dof.ing, "o"] : null;
  const box = $("#pnutri"), cont = $("#pnutric");
  if (!box || !cont || (!tab && !ing)) return;
  const fuente = f => f === "j" ? "según la ficha del producto en Jumbo" : `de <a href="https://world.openfoodfacts.org/product/${esc(e)}" target="_blank" rel="noopener">Open Food Facts</a> (© Open Food Facts contributors, licencia ODbL)`;
  let h = "";
  if (tab) {
    const [t, f] = tab, por = t.porcion ? `${numAR(t.porcion)} ${esc(t.porcion_u)}${t.porcion_txt ? ` (${esc(t.porcion_txt)})` : ""}` : "";
    const conPorcion = !t.dudoso && t.filas.some(r => r[2] != null);   // dudoso: la fuente parece haber cargado la porción como si fuera por 100 ml
    h += `<h3 class="nh">Información nutricional</h3><table class="ntab"><thead><tr><th></th><th>Cada 100 ${esc(t.base)}</th>${conPorcion ? `<th>Por porción${por ? `<br><small>${por}</small>` : ""}</th>` : ""}</tr></thead><tbody>
      ${t.filas.map(([n, v, vp, u]) => `<tr${/Azúcares|saturadas|Sodio|energético/.test(n) ? ' class="nclave"' : ""}><th>${esc(n)}</th><td>${numAR(v)} ${esc(u)}</td>${conPorcion ? `<td>${numAR(vp)} ${esc(u)}</td>` : ""}</tr>`).join("")}</tbody></table>
      ${t.dudoso ? `<p class="nwarn">${ic("triangle-alert")} Estos valores parecen ser de una porción y no de 100 ${esc(t.base)}: confirmalos en el envase.</p>` : ""}<p class="sub nsrc">Datos ${fuente(f)}.</p>`;
  }
  if (ing) h += `<h3 class="nh">Ingredientes</h3><p class="ning">${esc(ing[0])}</p><p class="sub nsrc">Ingredientes ${fuente(ing[1])}.</p>`;
  if (dj?.cond?.length) h += `<p class="nwarn">${ic("triangle-alert")} Contiene: ${dj.cond.map(esc).join(", ")}</p>`;
  if (dj?.apto?.length) h += `<div class="napto">${dj.apto.map(a => `<span class="chip">${esc(a)}</span>`).join("")}</div>`;
  h += `<p class="nalerta">Ante alergias, celiaquía u otra condición, confirmá siempre en el envase: la información puede no estar actualizada.</p>`;
  cont.innerHTML = h; box.hidden = false;
}

async function openProduct(id) {
  const p = BY[id]; if (!p) return;
  if (!SUC) loadSuc();   // para "Cómo llegar" a la sucursal más cercana
  guardarVisto(id);
  const dr = $("#drawer"), sc = $("#scrim");
  if (openProduct.id !== id) { openProduct.mas = false; openProduct.menu = false; }
  openProduct.id = id;
  const b = best(p);
  /* mismo criterio que "Más barato" (best): lo online compite sumando el envío, y al final van los precios que no son
     de una unidad suelta (mayoristas que piden el bulto), los desactualizados y los inusuales. Antes se ordenaba por el
     menor precio de cualquier canal y la lista podía arrancar con un precio por bulto, más bajo que el "Más barato". */
  const envioDe = o => ((ST[o.s] || {}).online || {}).envio || 0;
  const clave = o => { const cs = chans(o).length ? chans(o) : allChans(o); return Math.min(...cs.map(c => price1(o, c) + (c === "online" ? envioDe(o) : 0))); };
  const aparte = o => (o.anom || allChans(o).every(c => bultoDe(o, c) || viejo(o, c)) ? 1 : 0);
  const rows = [...p.offers].sort((x, y) => aparte(x) - aparte(y) || clave(x) - clave(y));
  const watching = id in AVISOS;
  // el más barato pagando hoy con un descuento de medio de pago
  let bp = null;
  // auditoría 18/12 · S2: sin medios elegidos no se resta nada; solo se ve si habría algún descuento, para invitar a elegirlos
  for (const o of p.offers) for (const c of chans(o)) { if (bultoDe(o, c)) continue; const pay = payDiscount(o.s, HOY, c, price1(o, c), MEDIOS ? true : "posible", base(o, c), [{ p, qty: 1, o, lc: { total: price1(o, c) } }]); const v = price1(o, c) - pay.disc; if (pay.promo && (!bp || v < bp.v)) bp = { o, c, v, pay }; }
  const pq = promoQty(p), q = LISTA[id] || 0, hint = q ? qtyHint(p, q, PREF[id]) : "";
  const link = o => {
    const u0 = o.url || (o.lk && ST[o.s].online && ST[o.s].online.vtex ? `https://${ST[o.s].online.vtex}/${o.lk}/p` : null);
    if (u0) return `<a class="go" data-salida="producto|${o.s}" href="${esc(u0)}" target="_blank" rel="noopener">Ver en la tienda ↗</a>`;
    const u = goUrl(o.s, p);
    return u ? `<a class="go sec" data-salida="buscar|${o.s}" href="${esc(u)}" target="_blank" rel="noopener" title="Abre la búsqueda de la tienda; puede mostrar productos parecidos">Buscar en la tienda ↗</a>` : sinTienda(o.s);
  };
  const chanLine = (o, c) => {
    const v = base(o, c); if (!v) return "";
    const pr = promoOf(o, c), pay = payDiscount(o.s, HOY, c, price1(o, c), true, base(o, c), [{ p, qty: 1, o, lc: { total: price1(o, c) } }]);
    return `<div class="sline"><span class="k">${c === "online" ? ic("shopping-cart") + " Online " + tip("online") : ic("store") + " En el local " + tip("local")}</span> <b>${money(v)}</b>${(f => f && !viejo(o, c) ? ` <span class="sub">del ${fechaDM(f)}</span>` : "")(c === "online" ? D.online_updated : ST[o.s].fecha || D.updated)}${viejo(o, c) ? ` <span class="tag sm warn" title="Esta cadena no actualiza sus precios en la base oficial desde el ${fechaDM(ST[o.s].fecha)}: no lo contamos como el más barato">${ic("triangle-alert")} Desactualizado · del ${fechaDM(ST[o.s].fecha)}</span>` : ""}${bultoDe(o, c) ? ` <span class="tag sm">${ic("package")} c/u llevando el bulto de ${o.bulto}</span>` : ""}${c === "online" ? ` <span class="sub">+ envío${(ST[o.s].online || {}).envio ? " " + money(ST[o.s].online.envio) : ""}</span>` : ""}
      ${pr ? `<span class="tag sm">${ic("tag")} ${esc(pr.txt)}: ${money(pr.pu)} c/u${pr.n > 1 ? ` llevando ${pr.n}` : ""}</span>` : ""}
      ${pay.promo ? `<span class="tag g sm">${ic("credit-card")} Hoy ${money(price1(o, c) - pay.disc)} con ${esc(medioName(pay.promo))}</span> ${acumBadge(pay.promo, true)}` : ""}${c === "online" ? envLinea(o.s) : ""}</div>`;
  };
  const storeRow = o => {
    const mine = PREF[id] === o.s && q;
    return `<div class="srow${mine ? " mine" : ""}"><div class="sh">${storeChip(o.s)}${FAV.has(o.s) ? `<span class="tag y sm">${ic("star")} tu súper</span>` : ""}${CERCA && CERCA[o.s] ? `<span class="sub">${ic("map-pin")} a ${kmTxt(CERCA[o.s].d)}</span>` : ""}${o.anom ? `<span class="tag r sm">${ic("triangle-alert")} precio inusual</span>` : ""}</div>
      <div class="sp">${chanLine(o, "tienda")}${chanLine(o, "online")}</div>
      <div class="sa">${link(o)}<button class="linkbtn" type="button" data-aviso="${o.s}">¿Precio mal?</button>${o.p ? `<a class="go sec" data-mapa="${o.s}" href="${esc(mapaUrl(o.s))}" target="_blank" rel="noopener" title="Ver en Google Maps el local más cercano y cómo llegar">${ic("navigation")} Cómo llegar</a>` : ""}<button class="btn sm${mine ? " sec" : ""}" data-inc="${id}" data-sid="${o.s}">${mine ? `✓ Elegido · sumar otro` : `${ic("shopping-cart")} Agregar desde ${esc(ST[o.s].name)}`}</button></div></div>`;
  };
  dr.innerHTML = `<div class="dh"><button type="button" class="zoomb" ${p.img ? `data-zoom="${p.id}" aria-label="Ver la foto más grande"` : "disabled aria-hidden=\"true\""}>${prodImg(p, "ph")}</button><div><h2 id="dtitle">${esc(p.name)}</h2>
      <div class="sub">${MARCA_NO.has(nrm(p.brand || "").trim()) ? "" : esc(p.brand) + " · "}en ${p.offers.length} ${p.offers.length === 1 ? "comercio" : "comercios"}</div></div>
      <button class="x" id="dclose" aria-label="Cerrar">✕</button></div>
    <div class="db">
      <div class="box best">
        <div><div class="sub">Más barato ${alDia(b.c === "online" ? D.online_updated : ST[b.o.s].fecha || D.updated) || "hoy"} ${tip("sindto")}</div><div class="big">${money(b.v)}</div><div class="sub">${where(b)}${b.c === "online" ? ` · ${((ST[b.o.s] || {}).online || {}).envio ? `más envío ${money(ST[b.o.s].online.envio)} (${money(b.v + ST[b.o.s].online.envio)} en total)` : "envío según la tienda"}` : ` · <a data-mapa="${b.o.s}" href="${esc(mapaUrl(b.o.s))}" target="_blank" rel="noopener" title="Local más cercano en Google Maps">${ic("navigation")} Cómo llegar</a>`}</div><div class="sub">${unitTxt(p, b.v)} ${unitTxt(p, b.v) ? tip("kg") : ""}</div></div>
        ${(() => {   // revisión 16/12/2026: más de 40% por debajo del siguiente comercio suele ser un error de carga; se avisa, no se esconde
          const sig = p.offers.filter(o => o.s !== b.o.s && !o.anom).map(clave).sort((x, y) => x - y)[0];
          return sig && b.v < sig * 0.6 && !promoOf(b.o, b.c) ? `<div class="note raro">${ic("triangle-alert")} Es mucho más barato que en los demás comercios (el siguiente sale ${money(sig)}). Puede ser una oferta o un error: confirmalo en la tienda antes de ir.</div>` : ""; })()}
        ${(() => { const mb = p.offers.filter(o => bultoDe(o, "tienda") && !o.anom && price1(o, "tienda") < b.v).sort((x, y) => price1(x, "tienda") - price1(y, "tienda"))[0]; return mb ? `<div class="sub bultonote">${ic("package")} En ${esc(ST[mb.s].name)} sale ${money(price1(mb, "tienda"))} cada uno si llevás ${mb.bulto} juntos (${money(price1(mb, "tienda") * mb.bulto)} en total).</div>` : ""; })()}
        ${bp && bp.v < b.v && !MEDIOS ? `<div class="bestpay"><div class="sub">${ic("credit-card")} Hay descuentos con bancos o billeteras para este producto, pero solo los sumamos si tenés ese medio de pago.</div><button type="button" class="btn sec sm" data-medios>Elegí tus medios de pago</button></div>` : ""}
        ${bp && bp.v < b.v && MEDIOS ? `<div class="bestpay"><div class="sub">Pagando hoy con descuento ${tip("condto")}</div><div class="big">${money(bp.v)}</div><div class="sub">${storeChip(bp.o.s, bp.c)} con <b>${esc(medioName(bp.pay.promo))}</b></div><div class="sub">${pagoIcon(bp.pay.promo)} ${esc(pagoTxt(bp.pay.promo))}</div></div>` : ""}
        ${pq.length ? `<div class="qnote">${ic("tag")} ${esc(hint || qtyHint(p, 1))}</div>` : ""}
        <div class="bbtn">
          ${q ? `<div class="incart"><span>En tu carrito${PREF[id] ? ` (${esc(ST[PREF[id]].name)})` : ""}:</span> ${addCtl(id)}</div>` : `<button class="btn" data-inc="${id}">${ic("shopping-cart")} Agregar al carrito</button>`}
          <div class="pmas"><button class="btn sec" id="pmasb" type="button" aria-expanded="${!!openProduct.menu}" aria-controls="pmenu">${ic("ellipsis")} Más opciones</button>
          <div class="pmenu" id="pmenu" ${openProduct.menu ? "" : "hidden"}>
          <button type="button" data-plan="${id}">${ic("chart-column")} Sumar a Mi compra</button>
          <button type="button" id="watch">${ic("bell")} ${watching ? "Avisando si baja (tocá para quitar)" : "Avisarme si baja"}</button>
          <button type="button" data-cmp="${id}">${CMP.includes(id) ? ic("check") + " En comparación" : ic("scale") + " Comparar"}</button>
          <a id="pwa" target="_blank" rel="noopener" href="#">${ic("message-circle")} Mandar por WhatsApp</a>
          <button type="button" id="pshare">${ic("share-2")} Compartir</button></div></div></div>
        <div class="pbueno" id="pbueno"></div>
      </div>
      ${esE(p) ? `<div class="note">${ic("tv")} Son precios de supermercados. En casas de electrodomésticos puede estar más barato, y muchos descuentos bancarios del súper no valen para electro.</div>` : ""}
      <section class="slist" aria-labelledby="slh"><h3 class="slh" id="slh">Precios en ${p.offers.length} ${p.offers.length === 1 ? "comercio" : "comercios"}</h3>
        <p class="sub" style="margin:0 0 8px">Del más barato al más caro. Los precios online ya suman el envío. Los mayoristas que piden llevar varias unidades van al final. Podés agregar el producto al carrito desde el súper que prefieras. ${ic("tag")} = oferta del comercio ${tip("oferta")} · ${ic("credit-card")} = descuento con medio de pago ${tip("bancaria")}</p>
        ${rows.slice(0, 4).map(storeRow).join("")}
        ${rows.length > 4 ? `<div id="slist" ${openProduct.mas ? "" : "hidden"}>${rows.slice(4).map(storeRow).join("")}</div>
        <button class="btn sec vermas" id="vermas" type="button" aria-expanded="${!!openProduct.mas}" aria-controls="slist">${openProduct.mas ? "Ver menos ▲" : `Ver los otros ${rows.length - 4} ▼`}</button>` : ""}
        <p class="sub" style="margin:10px 0 0">Local: precio más común en los locales (base oficial SEPA), del ${esc(fechaDM(D.updated))}. Online: ${D.online_updated ? `leído el ${esc(fechaDM(D.online_updated))}, ` : ""}sin envío.</p>
      </section>
      ${(() => { const alt = alternativas(p); return alt.length ? `<div class="alts"><h3>${ic("lightbulb")} Parecidos y más baratos ${p.bu === "kg" ? "por kilo" : p.bu === "l" ? "por litro" : "por unidad"}</h3>${alt.map(({ q, b, ah }) => `<div class="alt" data-open="${q.id}">${prodImg(q, "li")}<div class="an" data-open="${q.id}" role="button" tabindex="0"><b>${esc(q.name)}</b><span class="sub">${money(b.v)} en ${esc(chanName(b.o.s, b.c))} · ${unitTxt(q, b.v)}</span></div><span class="tag g sm">−${ah}%</span>${addCtl(q.id)}</div>`).join("")}</div>` : ""; })()}
      <details class="hist" id="phist" ${openProduct.hist ? "open" : ""}><summary>${ic("history")} Historial de precios</summary>
        <div class="chips hper" role="group" aria-label="Período">${[[7, "7 días"], [30, "30 días"], [0, "Todo"]].map(([d, t]) => `<button type="button" class="chip${(openProduct.dias ?? 30) === d ? " on" : ""}" data-hdias="${d}">${t}</button>`).join("")}</div>
        <div id="chart" class="chart"></div></details>
      <details class="hist nutri" id="pnutri" hidden ${openProduct.nutri ? "open" : ""}><summary>${ic("salad")} Información nutricional e ingredientes</summary><div id="pnutric"></div></details>
      ${anuncio("ficha")}
    </div>`;
  if (dr.hidden) { dr.hidden = false; sc.hidden = false; document.body.style.overflow = "hidden"; openProduct.back = document.activeElement; dr.scrollTop = 0; }
  $("#dclose").onclick = closeDrawer;
  $("#pmasb").onclick = e => { e.stopPropagation(); openProduct.menu = !openProduct.menu; $("#pmenu").hidden = !openProduct.menu; $("#pmasb").setAttribute("aria-expanded", openProduct.menu);
    if (openProduct.fin) { openProduct.fin(); openProduct.fin = null; }
    if (openProduct.menu) openProduct.fin = flotar($("#pmasb"), $("#pmenu"), "bottom-end"); };
  buenPrecio(p, b.v, !!promoOf(b.o, b.c));
  /* «¿Precio mal?»: el formulario está en js/aviso.js y se baja solo al tocarlo */
  $$("[data-aviso]", dr).forEach(x => x.onclick = () => lib("js/aviso.js").then(() => window.avisoPrecio(p, x.dataset.aviso, x), () => toast("No se pudo cargar. Revisá tu conexión y probá de nuevo.")));
  $("#phist").ontoggle = () => { openProduct.hist = $("#phist").open; if (openProduct.hist) chartU(p, openProduct.dias ?? 30); };
  $("#pnutri").ontoggle = () => { openProduct.nutri = $("#pnutri").open; };
  nutriFicha(id);
  if (openProduct.hist) chartU(p, openProduct.dias ?? 30);
  $$("[data-hdias]").forEach(bt => bt.onclick = () => { openProduct.dias = +bt.dataset.hdias; $$("[data-hdias]").forEach(x => x.classList.toggle("on", x === bt)); chartU(p, openProduct.dias); });
  const site = (CFG.sitio_url || location.href.split("#")[0]).replace(/\/?$/, "/");
  const shUrl = p.offers.length >= 6 ? `${site}p/${id}.html` : `${site}#p-${id}`;   // con 6+ comercios hay página con vista previa
  // revisión 16/12, tanda 3: el texto ya armado para WhatsApp y el nombre del producto en la pestaña
  const waTxt = `Mirá: ${p.name} está a ${money(b.v)} en ${ST[b.o.s].name}${p.offers.length > 1 ? `, el más barato de ${p.offers.length} comercios` : ""}. Lo vi en SuperBarato: ${shUrl}`;
  $("#pwa").href = "https://wa.me/?text=" + encodeURIComponent(waTxt);
  document.title = `${p.name} · SuperBarato`;
  $("#pshare").onclick = async () => {
    const text = `${p.name}: desde ${money(b.v)} en ${ST[b.o.s].name} (comparado en ${p.offers.length} comercios)`;
    if (navigator.share) { try { await navigator.share({ title: p.name, text, url: shUrl }); } catch {} return; }
    openModal(`<h2>${ic("share-2")} Compartir</h2><p>${esc(text)}</p><div class="sharebtns"><a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text + " " + shUrl)}">WhatsApp</a><a class="btn sec" href="mailto:?subject=${encodeURIComponent(p.name)}&body=${encodeURIComponent(text + "\n" + shUrl)}">Correo</a><button class="btn sec" id="pcopy">Copiar link</button></div>`);
    $("#pcopy").onclick = () => navigator.clipboard.writeText(shUrl).then(() => toast("Link copiado"));
  };
  if ($("#vermas")) $("#vermas").onclick = () => { openProduct.mas = !openProduct.mas; const st = dr.scrollTop; openProduct(id); dr.scrollTop = st; };
  $("#watch").onclick = async () => {
    const btn = $("#watch"); btn.disabled = true;
    try {
      if (id in AVISOS) { await Cuenta.desmarcar(id); toast("Ya no te avisamos"); }
      else if (await Cuenta.marcar(id, b.v, p.name)) toast(Cuenta.doc && Cuenta.doc.bajas ? "Listo: te avisamos por correo cuando baje" : "Listo: lo ves con la campanita. Para recibirlo por correo, activalo en Mi cuenta", 4000);
    } catch { toast("No se pudo guardar. Revisá tu conexión y probá de nuevo."); }
    if (!$("#drawer").hidden && openProduct.id === id) openProduct(id);
  };
  const url = "#p-" + id;
  if (!ovEsta("drawer")) {
    if (location.hash !== url) ovOpen("drawer", closeDrawer, url);
    else if (history.state && history.state.ov === "drawer") ovReg("drawer", closeDrawer);
    else if (openProduct.fresh) { history.replaceState(null, "", "#" + (closeDrawer.under || "inicio")); ovOpen("drawer", closeDrawer, url); }   // llegaste por un link compartido
    else { history.replaceState({ ov: "drawer" }, "", url); ovReg("drawer", closeDrawer); OV.h = url; }
  } else if (location.hash !== url) ovHist(() => setHash(url));
  openProduct.fresh = false;
  if (!linksListos([id])) ensureLinks([id]).then(() => { if (!dr.hidden && openProduct.id === id) { const st = dr.scrollTop; openProduct(id); dr.scrollTop = st; } });
}
function closeDrawer() {
  $("#drawer").hidden = true; if ($("#modal").hidden) $("#scrim").hidden = true; document.body.style.overflow = "";
  if (!ovDone("drawer") && location.hash.startsWith("#p-")) setHash("#" + (closeDrawer.under || "inicio"));
  anunciarVista(false);   // la pestaña vuelve al nombre de la sección
  if (openProduct.back) openProduct.back.focus?.();
}

/* una línea con lo que pasó con el precio más bajo desde que lo seguimos (sin gráficos) */
async function buenPrecio(p, ahora, oferta) {
  const el = $("#pbueno"); if (!el) return;
  /* el veredicto (Buen precio / normal / más caro) usa la misma regla que la tarjeta de la lista: veredicto() */
  const v = veredicto(p, ahora);
  if (v) {
    const [t, c] = verTxt(v, oferta);   // mejoras 27/12 · 11: una frase corta (antes repetía «habitual»)
    el.innerHTML = `<span class="chg ${c}">${ic(c === "dn" ? "trending-down" : c ? "trending-up" : "minus")} ${t}</span>`;
    return;
  }
  /* sin historial suficiente para saber el precio habitual: solo cómo se movió desde que lo seguimos */
  const h = await hist([p.id]); if (openProduct.id !== p.id || !$("#pbueno")) return;
  const ser = histSer(h, p.id), n = h.dates.length; if (!ser || n < 3) return;
  const blt = s => (o => o && bultoDe(o, "tienda"))(p.offers.find(x => x.s === s));   // precio por bulto (mayoristas): no cuenta
  const minDia = i => { let m = null; for (const [s, l] of Object.entries(ser)) if (ST[s] && !FUERA.has(s) && !blt(s) && l[i]) m = m == null ? l[i] : Math.min(m, l[i]); return m; };
  const serie = h.dates.map((_, i) => minDia(i)).filter(v => v), desde = h.dates[0].split("-").reverse().slice(0, 2).join("/");
  if (serie.length < 3) return;
  const min = Math.min(...serie), ini = serie[0], dias = n === 1 ? "" : `desde el ${desde}`;
  const pct = Math.round((ahora - ini) / ini * 100);
  let t = "", c = "";
  if (ahora <= min && ahora < Math.max(...serie)) { t = `${ic("trending-down")} Es el precio más bajo ${dias}`; c = "dn"; }
  else if (pct <= -3) { t = `${ic("trending-down")} Bajó ${Math.abs(pct)}% ${dias} (falta historial para saber si es una oferta real)`; c = "dn"; }
  else if (pct >= 3) { t = `${ic("trending-up")} Subió ${pct}% ${dias}` + (min < ahora ? ` · llegó a estar a ${money(min)}` : ""); c = "up"; }
  else { t = `${ic("minus")} Precio estable ${dias}`; c = ""; }
  $("#pbueno").innerHTML = `<span class="chg ${c}">${t}</span>`;
}
/* historial de precios con uPlot (licencia MIT): liviano, se puede tocar para ver el precio de cada día */
let UP_P = null;
const loadUP = () => UP_P || (UP_P = new Promise((ok, ko) => {
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "js/vendor/uplot/uPlot.min.css"; document.head.appendChild(l);
  const s = document.createElement("script"); s.src = "js/vendor/uplot/uPlot.iife.min.js"; s.onload = () => ok(window.uPlot); s.onerror = () => { UP_P = null; ko(); }; document.head.appendChild(s);
}));
/* comercios que la persona sacó del gráfico (se recuerda entre productos). null = nunca eligió: se muestran los 5 más baratos */
let GRAF_OFF = LS.get("cs_graf_off", null);
async function chartU(p, dias) {
  const el = $("#chart"); if (!el) return;
  let h, U;
  try { [h, U] = await Promise.all([hist([p.id]), loadUP()]); } catch { return chart(p); }   // sin la librería: el gráfico simple
  if (!$("#chart") || openProduct.id !== p.id) return;
  const ser = histSer(h, p.id) || {}, n = h.dates.length, desde = dias ? Math.max(0, n - dias) : 0;
  const ultimo = s => { const v = ser[s].slice(desde); for (let i = v.length - 1; i >= 0; i--) if (v[i]) return v[i]; return Infinity; };
  const sids = D.stores.map(s => s.id).filter(s => ser[s] && ser[s].slice(desde).some(Boolean)).sort((a, b) => ultimo(a) - ultimo(b));   // del más barato al más caro
  if (n - desde < 2 || !sids.length) { el.innerHTML = '<div class="sub">Todavía no hay historial suficiente. Se completa día a día.</div>'; return; }
  const may = s => { const o = p.offers.find(x => x.s === s); return !!(o && bultoDe(o, "tienda")); };   // precio por bulto (mayoristas)
  const unidad = sids.filter(s => !may(s));
  const off = new Set(GRAF_OFF || sids.filter(s => may(s) || unidad.indexOf(s) >= 5));   // sin elección propia: los 5 más baratos por unidad
  if (sids.every(s => off.has(s))) off.clear();
  const xs = h.dates.slice(desde).map(d => Date.parse(d + "T12:00:00-03:00") / 1000);
  const css = getComputedStyle(document.documentElement), mut = css.getPropertyValue("--mut").trim() || "#888", line = css.getPropertyValue("--line").trim() || "#ddd";
  const eje = { stroke: mut, grid: { stroke: line, width: 1 }, ticks: { stroke: line, width: 1 }, font: "11px " + getComputedStyle(document.body).fontFamily };
  el.innerHTML = `<div class="ugraf"></div><div class="uinfo sub" aria-live="polite">Tocá o pasá el mouse por el gráfico para ver el precio de cada día.</div>
    <div class="uley-h"><span class="sub">Tocá un comercio para sacarlo o sumarlo al gráfico:</span>
      <span class="uley-acc"><button type="button" class="linkbtn" data-gall>Todos</button> · <button type="button" class="linkbtn" data-gtop>Los 3 más baratos</button></span></div>
    <div class="uley" role="group" aria-label="Comercios del gráfico">${sids.map((sd, k) => `<button type="button" class="ugb${off.has(sd) ? " off" : ""}" data-gs="${sd}" aria-pressed="${!off.has(sd)}">
      <i class="${may(sd) ? "dash" : ""}" style="--c:${ST[sd].color || "#16a34a"}"></i>${esc(ST[sd].name)} <b>${isFinite(ultimo(sd)) ? money(ultimo(sd)) : ""}</b>${may(sd) ? ` <span class="sub">c/u por bulto de ${p.offers.find(x => x.s === sd).bulto}</span>` : ""}</button>`).join("")}</div>
    <p class="sub ucap">Precios de lista de cada día (en el local, u online si el comercio no tiene local), sin ofertas ni descuentos con medios de pago. Por eso pueden no coincidir con el precio más barato de arriba.</p>
    <p class="sr">${resumenHist(h.dates.slice(desde), Object.fromEntries(sids.map(s => [s, ser[s].slice(desde)])), sids)}</p>`;
  const info = $(".uinfo", el), fecha = t => new Date(t * 1000).toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "numeric" });
  const datos = [xs, ...sids.map(s => ser[s].slice(desde).map(v => v || null))];
  const u = new U({
    width: el.clientWidth || 600, height: 220, cursor: { drag: { x: false, y: false }, points: { size: 8 } }, legend: { show: false },
    scales: { x: { time: true } },
    hooks: { setCursor: [u => { const i = u.cursor.idx; if (i == null) return; const filas = sids.map((sd, k) => [sd, datos[k + 1][i]]).filter(x => x[1] && !off.has(x[0])).sort((a, b) => a[1] - b[1]);
      info.innerHTML = `<b>${fecha(xs[i])}</b>: ` + filas.map(([sd, v], k) => k === 0 ? `<b>${esc(ST[sd].name)} ${money(v)}</b>` : `${esc(ST[sd].name)} ${money(v)}`).join(" · "); }] },
    axes: [{ ...eje, splits: () => xs.length <= 10 ? xs : xs.filter((_, i) => i % Math.ceil(xs.length / 8) === 0), values: (u, v) => v.map(t => { const d = new Date(t * 1000); return `${d.getDate()}/${d.getMonth() + 1}`; }) },
      { ...eje, size: 64, values: (u, v) => v.map(x => money(x)) }],
    series: [{ value: (u, t) => (t == null ? "" : new Date(t * 1000).toLocaleDateString("es-AR", { day: "numeric", month: "numeric" })) },
      ...sids.map(s => ({ label: ST[s].name, show: !off.has(s), stroke: ST[s].color || "#16a34a", width: 2.4, dash: may(s) ? [6, 4] : undefined, spanGaps: true, points: { show: n - desde <= 15, size: 6 }, value: (u, v) => (v == null ? "—" : money(v)) }))],
  }, datos, $(".ugraf", el));
  const aplicar = () => {
    sids.forEach((s, k) => { u.setSeries(k + 1, { show: !off.has(s) }); const b = $(`[data-gs="${s}"]`, el); b.classList.toggle("off", off.has(s)); b.setAttribute("aria-pressed", String(!off.has(s))); });
    GRAF_OFF = [...new Set([...(GRAF_OFF || []).filter(s => !sids.includes(s)), ...off])]; LS.set("cs_graf_off", GRAF_OFF);   // recuerda también los de otros productos
  };
  for (const b of $$("[data-gs]", el)) b.onclick = () => { const s = b.dataset.gs; if (off.has(s)) off.delete(s); else if (sids.filter(x => !off.has(x)).length > 1) off.add(s); else toast("Dejá al menos un comercio en el gráfico"); aplicar(); };
  $("[data-gall]", el).onclick = () => { off.clear(); aplicar(); };
  $("[data-gtop]", el).onclick = () => { off.clear(); sids.filter(s => may(s) || unidad.indexOf(s) >= 3).forEach(s => off.add(s)); aplicar(); };
}
/* texto del gráfico de historial para quien no lo ve: precio más bajo hoy, y mínimo y máximo del período */
function resumenHist(dates, ser, vis) {
  const fin = dates.length - 1, hoy = vis.filter(s => ser[s][fin]).sort((a, b) => ser[a][fin] - ser[b][fin]);
  const todos = vis.flatMap(s => ser[s].map((v, i) => v && { s, v, i }).filter(Boolean));
  if (!todos.length) return "";
  const mn = todos.reduce((a, b) => (b.v < a.v ? b : a)), mx = todos.reduce((a, b) => (b.v > a.v ? b : a));
  const f = i => dates[i].split("-").reverse().slice(0, 2).join("/");
  return `Del ${f(0)} al ${f(fin)}. ${hoy.length ? `Hoy el más barato es ${ST[hoy[0]].name}, ${money(ser[hoy[0]][fin])}. ` : ""}Precio más bajo del período: ${money(mn.v)} en ${ST[mn.s].name} el ${f(mn.i)}. Más alto: ${money(mx.v)} en ${ST[mx.s].name} el ${f(mx.i)}.`;
}
async function chart(p) {
  const h = await hist([p.id]), el = $("#chart"); if (!el) return;
  const ser = histSer(h, p.id) || {}, dates = h.dates, sids = D.stores.map(s => s.id).filter(s => ser[s]);
  if (dates.length < 2 || !sids.length) { el.innerHTML = '<div class="sub">Todavía no hay historial suficiente.</div>'; return; }
  const off = new Set();
  const draw = () => {
    const W = el.clientWidth || 600, H = 240, L = 58, R = 10, T = 10, B = 26;
    const vis = sids.filter(s => !off.has(s));
    const vals = vis.flatMap(s => ser[s].filter(Boolean));
    if (!vals.length) { el.innerHTML = '<div class="sub">Elegí al menos un comercio.</div>'; return; }
    let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.1 || hi * 0.05; lo -= pad; hi += pad;
    const x = i => L + i / (dates.length - 1) * (W - L - R), y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const ticks = [0, 1, 2, 3].map(k => lo + (hi - lo) * k / 3);
    const xt = [0, Math.floor(dates.length / 2), dates.length - 1];
    const path = s => { let d = "", pen = false; ser[s].forEach((v, i) => { if (v) { d += (pen ? "L" : "M") + x(i).toFixed(1) + "," + y(v).toFixed(1); pen = true; } else pen = false; }); return d; };
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Historial de precios de ${esc(p.name)}">
      ${ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" style="stroke:var(--line)"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end" font-size="11" style="fill:var(--mut)">${money(t)}</text>`).join("")}
      ${xt.map(i => `<text x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === dates.length - 1 ? "end" : "middle"}" font-size="11" style="fill:var(--mut)">${dates[i].slice(8, 10)}/${dates[i].slice(5, 7)}</text>`).join("")}
      ${vis.map(s => `<path d="${path(s)}" fill="none" stroke="${ST[s].color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`).join("")}
      <line id="cx" y1="${T}" y2="${H - B}" style="stroke:var(--ink)" stroke-dasharray="3 3" opacity="0"/>
      <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" id="hit"/></svg><div class="tip" id="tip" hidden></div>
      <p class="sr">${resumenHist(dates, ser, vis)}</p>`;
    const hit = $("#hit", el), tip = $("#tip", el), cx = $("#cx", el);
    const move = ev => {
      const r = el.getBoundingClientRect(), px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
      const i = Math.max(0, Math.min(dates.length - 1, Math.round((px * (W / r.width) - L) / (W - L - R) * (dates.length - 1))));
      cx.setAttribute("x1", x(i)); cx.setAttribute("x2", x(i)); cx.setAttribute("opacity", ".4");
      const rowsT = vis.filter(s => ser[s][i]).sort((a, b2) => ser[a][i] - ser[b2][i]);
      tip.innerHTML = `<b>${dates[i].split("-").reverse().join("/")}</b>` + rowsT.map(s => `<div><i style="width:8px;height:8px;border-radius:50%;background:${ST[s].color};display:inline-block"></i>${esc(ST[s].name)} ${money(ser[s][i])}</div>`).join("");
      tip.hidden = false; const tx = x(i) * r.width / W; tip.style.left = Math.min(r.width - 180, Math.max(0, tx + 12)) + "px"; tip.style.top = "6px";
    };
    hit.onmousemove = move; hit.ontouchmove = move; hit.onmouseleave = () => { tip.hidden = true; cx.setAttribute("opacity", "0"); };
  };
  $("#legend").innerHTML = sids.map(s => `<button data-lg="${s}"><i style="width:9px;height:9px;border-radius:50%;background:${ST[s].color};display:inline-block"></i>${esc(ST[s].name)}</button>`).join("");
  $$("[data-lg]").forEach(b => b.onclick = () => { const s = b.dataset.lg; off.has(s) ? off.delete(s) : off.add(s); b.classList.toggle("off", off.has(s)); draw(); });
  draw();
}

/* ---------- ventanas ---------- */
function openModal(html) { const m = $("#modal"); if (m.hidden) openModal.back = document.activeElement; m.innerHTML = `<button class="mx" type="button" data-close aria-label="Cerrar">✕</button>` + html; m.hidden = false; $("#scrim").hidden = false; ovOpen("modal", closeModal); const f = m.querySelector("input, button"); f && f.focus(); }
function closeModal() { if (FUERA_PEND) { FUERA_PEND = false; setTimeout(() => location.reload(), 300); } scanStop(); const was = !$("#modal").hidden; $("#modal").hidden = true; if ($("#drawer").hidden) $("#scrim").hidden = true; if (was || ovEsta("modal")) ovDone("modal");
  if (was && openModal.back && openModal.back.isConnected) { openModal.back.focus?.({ preventScroll: true }); openModal.back = null; } }
/* bancos de una sola provincia: fuera de su provincia van aparte, plegados (los que ya marcaste se ven siempre) */
const BANCO_PROV = { bsantafe: "AR-S", bancor: "AR-X", bentrerios: "AR-E", bcorrientes: "AR-W", bsantacruz: "AR-Z", bsanjuan: "AR-J", bpn: "AR-Q", bchubut: "AR-U", bsantiago: "AR-G" };
const deOtraProv = (m, sel) => !!BANCO_PROV[m.id] && BANCO_PROV[m.id] !== (PROV || "AR-C") && !sel.has(m.id);
function otrasProv(ms, fila) { return ms.length ? `<details class="motras"><summary>Bancos de otras provincias (${ms.length})</summary>${fila(ms)}</details>` : ""; }
function modalMedios() {
  const sel = new Set(MEDIOS || []);
  const groups = Object.entries(P.tipos).filter(([k]) => k !== "general").map(([k, v]) => [k, v, P.medios.filter(m => m.tipo === k && !deOtraProv(m, sel)).sort((a, b) => a.name.localeCompare(b.name, "es"))]).filter(g => g[2].length);
  const otras = P.medios.filter(m => deOtraProv(m, sel)).sort((a, b) => a.name.localeCompare(b.name, "es"));
  const fila = ms => `<div class="mgrid">${ms.map(m => `<label class="mopt"><input type="checkbox" value="${m.id}" ${sel.has(m.id) ? "checked" : ""}>${medioBadge(m)}<span>${esc(m.name)}<small>${promosDe(m.id).length} ${promosDe(m.id).length === 1 ? "descuento" : "descuentos"}</small></span></label>`).join("")}</div>`;
  openModal(`<h2>${ic("credit-card")} Mis medios de pago</h2><p class="sub">Marcá los bancos, billeteras, tarjetas y clubes que tenés. Calculamos los precios finales solo con esos descuentos. Se guarda en este navegador, no se manda a ningún lado.</p>
    ${groups.map(([k, v, ms]) => `<h4 class="mg">${esc(v)}</h4>${fila(ms)}`).join("")}${otrasProv(otras, fila)}
    <div class="mfoot"><button class="btn sec sm" id="mall">Ver todos (no filtrar)</button><button class="btn" id="msave">Guardar</button></div>`);
  $("#msave").onclick = () => { const v = $$("#modal input:checked").map(i => i.value); MEDIOS = v.length ? v : null; LS.set("cs_medios", MEDIOS); medioCuenta(); afterMedios(); };
  $("#mall").onclick = () => { MEDIOS = null; LS.set("cs_medios", null); medioCuenta(); afterMedios(); };
}
function afterMedios() { closeModal(); $("#mdot").hidden = !MEDIOS; toast(MEDIOS ? `Listo: ${MEDIOS.length} medios de pago` : "Mostrando todos los descuentos"); const id = location.hash.startsWith("#p-") && location.hash.slice(3); route(); if (id) openProduct(id); }
function avisoBajas() {
  const { bajaron } = refreshAvisos(); if (!bajaron.length) return;
  const visto = LS.get(PK("cs_avisos_vistos"), {}), nuevos = bajaron.filter(id => visto[id] !== best(BY[id]).v);
  if (!nuevos.length) return;
  const el = document.createElement("div"); el.className = "abaja"; el.setAttribute("role", "status");
  el.innerHTML = `<span>${ic("bell")} ${nuevos.length === 1 ? `Bajó <b>${esc(BY[nuevos[0]].name)}</b>` : `Bajaron <b>${nuevos.length} productos</b> que seguís`}</span><button class="btn sm" type="button">Ver</button><button class="ax" type="button" aria-label="Cerrar aviso">✕</button>`;
  const cerrar = () => { el.remove(); for (const id of bajaron) visto[id] = best(BY[id]).v; LS.set(PK("cs_avisos_vistos"), visto); };
  el.querySelector(".btn").onclick = () => { cerrar(); nuevos.length === 1 ? openProduct(nuevos[0]) : modalAvisos(); };
  el.querySelector(".ax").onclick = cerrar;
  document.body.appendChild(el); setTimeout(() => el.isConnected && el.classList.add("fuera"), 12000); setTimeout(() => el.isConnected && el.remove(), 12600);
}
function modalAvisos() {
  const { ids, bajaron } = refreshAvisos();
  openModal(`<h2>${ic("bell")} Mis avisos</h2><p class="sub">Te marcamos los productos que bajaron desde que pediste el aviso. ${Cuenta.doc && Cuenta.doc.bajas ? "También te avisamos por correo." : `¿Lo querés por correo? Activalo en <a href="#cuenta" data-close>Mi cuenta</a>.`}</p>
    <div class="alts" style="margin-top:12px">${ids.map(id => { const p = BY[id], now = best(p).v, d = bajaron.includes(id);
      return `<button class="avi" data-open="${id}"><span><b>${esc(p.name)}</b><br><span class="sub">Cuando lo guardaste: ${money(AVISOS[id])}</span></span><span style="text-align:right"><b>${money(now)}</b><br>${d ? `<span class="chg dn">▼ bajó ${money(AVISOS[id] - now)}</span>` : now > AVISOS[id] ? '<span class="chg up">▲ subió</span>' : '<span class="sub">igual</span>'}</span></button>`; }).join("")}</div>
    <div class="mfoot"><span></span><button class="btn sec sm" data-close>Cerrar</button></div>`);
}
/* los medios de pago elegidos viajan a la cuenta, para que el correo de promos del día muestre solo los tuyos */
function medioCuenta() {
  if (Cuenta.user && Cuenta.doc) Cuenta.guardar({ medios: MEDIOS || [] }).catch(() => {});
  if (location.hash.startsWith("#cuenta") && Cuenta.user) setTimeout(vCuenta, 0);   // el texto del interruptor dice cuántos medios
}
/* "Recibir novedades": ahora se elige desde la cuenta (js/cuenta.js) */
function modalNews() {
  if (!Cuenta.activa()) { toast("Muy pronto vas a poder recibir las novedades por correo"); return; }
  if (Cuenta.user) { location.hash = "#cuenta"; return; }
  Cuenta.abrir({ modo: "crear", semanal: true, motivo: "Creá tu cuenta gratis y elegí qué correos querés recibir: las ofertas de la semana, los avisos de los productos que marcás, o los dos." }).then(u => { if (u) location.hash = "#cuenta"; });
}

/* menú "⋯ Más opciones" de la ficha: se cierra al tocar afuera o al elegir algo */
document.addEventListener("click", e => {
  if (!openProduct.menu || e.target.closest("#pmasb")) return;
  const m = $("#pmenu"); openProduct.menu = false; if (openProduct.fin) { openProduct.fin(); openProduct.fin = null; }
  if (m) { m.hidden = true; const b = $("#pmasb"); b && b.setAttribute("aria-expanded", false); }
}, true);

/* ---------- FILAS QUE SE DESLIZAN: borde desvanecido si hay más para ver al costado ---------- */
const DESLIZ = ".qchips,.hscroll,.cmpgrid,.tscroll,.matrix,.chips,.week,.dayrow";
function fadeUpd(el) {
  if (el.scrollWidth <= el.clientWidth + 2) { el.classList.remove("fd-r", "fd-l"); return; }
  el.classList.toggle("fd-l", el.scrollLeft > 4); el.classList.toggle("fd-r", el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
}
const fadeAll = () => $$(DESLIZ).forEach(fadeUpd);
document.addEventListener("scroll", e => { if (e.target.matches && e.target.matches(DESLIZ)) fadeUpd(e.target); }, true);
addEventListener("resize", fadeAll);
new MutationObserver(() => { clearTimeout(fadeAll.t); fadeAll.t = setTimeout(fadeAll, 80); }).observe(document.getElementById("view"), { childList: true });
new MutationObserver(() => { clearTimeout(fadeAll.t); fadeAll.t = setTimeout(fadeAll, 80); }).observe(document.getElementById("drawer"), { childList: true });

/* ---------- ENCABEZADO QUE SE ACHICA AL BAJAR (celular) ----------
   Bajando queda solo el buscador; subiendo un poco vuelve todo. El encabezado queda fijo arriba y la página
   reserva su alto completo, así nada salta al achicarse. */
(() => {
  const hd = $("header.site"), cel = matchMedia("(max-width:640px)");
  let lastY = scrollY, tick = false;
  const medir = () => { if (!hd.classList.contains("min")) document.documentElement.style.setProperty("--hh", hd.offsetHeight + "px"); };
  new ResizeObserver(medir).observe(hd); addEventListener("resize", medir);
  const set = min => { if (hd.classList.contains("min") !== min) hd.classList.toggle("min", min); };
  addEventListener("scroll", () => {
    if (tick) return; tick = true;
    requestAnimationFrame(() => {
      tick = false; const y = scrollY, H = document.documentElement;
      /* «baja»: se está bajando la página; el botón «Ayuda» se corre para no tapar «Agregar» (css/app.css) */
      if (y < 90 || y < lastY - 10) H.classList.remove("baja"); else if (y > lastY + 6) H.classList.add("baja");
      if (!cel.matches || y < 90 || !$("#qsug").hidden || document.activeElement === $("#q")) set(false);
      else if (y > lastY + 6) set(true);
      else if (y < lastY - 10) set(false);
      lastY = y;
    });
  }, { passive: true });
})();

/* ---------- VENTANAS Y BOTÓN "ATRÁS" ----------
   Cada ventana (ficha de producto, ventanas emergentes, asistente, menú "Más", filtros, guía, mapa) deja una
   entrada en el historial al abrirse. Así el botón "atrás" del celular la cierra a ella sola, en vez de salir de la web. */
const OV = { pila: [], saltar: 0, cola: [], ir: null, ev: null, quieto: false, h: location.hash };
const ovEsta = n => OV.pila.some(o => o.n === n);
function ovHist(fn) { OV.saltar ? OV.cola.push(fn) : fn(); }          // espera si hay un "atrás" en camino
function ovOpen(n, cerrar, url) {
  if (ovEsta(n)) return; OV.pila.push({ n, cerrar });
  ovHist(() => { history.pushState({ ov: n }, "", url || location.href); OV.h = location.hash; });
}
function ovReg(n, cerrar) { if (!ovEsta(n)) OV.pila.push({ n, cerrar }); }   // la entrada ya existe (recarga o enlace)
function ovForget(n) { OV.pila = OV.pila.filter(o => o.n !== n); }
function ovDone(n) {   // la ventana se cerró con su ✕ o tocando afuera: quitamos su entrada del historial
  if (!ovEsta(n)) return false; ovForget(n);
  if (OV.ev) { OV.ev.preventDefault(); OV.ir = OV.ev.target.closest("a").getAttribute("href"); OV.ev = null; }   // se cerró por un enlace: navegamos después
  if (history.state && history.state.ov === n) { if (n === "drawer") OV.quieto = true; OV.saltar++; history.back(); return true; }
  if (OV.ir) { const h = OV.ir; OV.ir = null; location.hash === h ? route() : (location.hash = h); }
  return false;
}
document.addEventListener("click", e => { const a = e.target.closest && e.target.closest('a[href^="#"]'); OV.ev = a && a.getAttribute("href").length > 1 ? e : null; setTimeout(() => { OV.ev = null; }); }, true);
addEventListener("popstate", e => {
  if (OV.saltar) {
    OV.saltar--;
    if (!OV.saltar) { const c = OV.cola.splice(0); c.forEach(f => f()); if (OV.ir) { const h = OV.ir; OV.ir = null; setTimeout(() => { location.hash === h ? route() : (location.hash = h); }); } }
    OV.h = location.hash; return;
  }
  const top = OV.pila.pop();
  if (top) {
    // con la ficha abierta: si se volvió a la página de abajo, queda como estaba; si se fue a otra sección, se dibuja
    if (top.n === "drawer") { if (location.hash !== OV.h && (location.hash || "#inicio") === "#" + (closeDrawer.under || "inicio")) OV.quieto = true; }
    else if (location.hash !== OV.h) { history.replaceState(history.state, "", OV.h); OV.quieto = true; }   // la página de abajo queda igual
    top.cerrar(); OV.h = location.hash; return;
  }
  OV.h = location.hash;
  if (e.state && e.state.ov && e.state.ov !== "drawer") { OV.saltar++; history.back(); }   // entrada vieja de una ventana ya cerrada
});
if (history.state && history.state.ov && history.state.ov !== "drawer") { OV.saltar++; history.back(); }   // recargaste con una ventana abierta
/* ir a otra sección justo después de cerrar una ventana (espera a que termine el "atrás" de la ventana) */
function irA(h) { if (OV.saltar) OV.ir = "#" + h; else location.hash = h; }
function setHash(h) { history.replaceState(history.state, "", h); OV.h = location.hash; }
/* la búsqueda queda en la dirección (#buscar?q=yerba): se puede compartir, guardar o volver con «atrás» */
const qHash = () => (S.q ? `#buscar?q=${encodeURIComponent(S.q)}` : "#buscar");
const enBuscar = () => /^#buscar(\?|$)/.test(location.hash);
/* mostrar los resultados de S.q: cada búsqueda nueva arranca arriba de todo (antes quedaba a mitad de página) */
function irBuscar() {
  if (enBuscar()) { setHash(qHash()); vBuscar(); scrollTo({ top: 0, left: 0, behavior: "instant" }); }
  else { route.arriba = true; location.hash = qHash().slice(1); }
}

/* ---------- navegación ---------- */
function route() {
  if (OV.quieto) { OV.quieto = false; OV.h = location.hash; if (!location.hash.startsWith("#p-")) return; }
  OV.h = location.hash;
  if (!/^#(buscar|c-)/.test(location.hash)) { S.fopen = false; ovForget("filtros"); document.body.classList.remove("noscroll"); }
  if (location.hash.startsWith("#baja?")) { vBaja(location.hash.slice(6)); return; }   // baja desde un correo: no espera los precios
  if (!D) return;   // todavía cargando: load() llama a route() al terminar
  const h = location.hash.slice(1) || "inicio";
  /* auditoría 18/12 · S6: la ficha (#p-…) y ¿Dónde conviene? ya no esperan el catálogo completo (2,3 MB) si lo que muestran
     está entre los más comparados, que llegan antes; si falta algún producto, se espera como siempre */
  const conTop = TOPR && (/^(buscar|c-)/.test(h) || (h.startsWith("p-") && BY[h.slice(2)]) || (h === "conviene" && Object.keys({ ...PLAN, ...LISTA }).every(id => BY[id])));
  if (!READY && !/^(inicio|pagos|como|legal|sugerencias|cuenta|nosotros.*|legal.*)?$/.test(h) && !conTop) {   // super, comparar… esperan los productos
    $("#view").innerHTML = `<div class="wrap loading"><div class="sk sk-h"></div>${esqueleto(8)}<span class="sr">Cargando productos…</span></div>`;
    loadProducts().then(() => route()).catch(() => {}); return;
  }
  if (h.startsWith("l-")) { importList(h.slice(2)); return; }
  if (h.startsWith("p-")) { if (!$("#view").dataset.v) { closeDrawer.under = "inicio"; vInicio(); $("#view").dataset.v = "inicio"; openProduct.fresh = true; } openProduct(h.slice(2)); return; }
  if (!$("#drawer").hidden) { $("#drawer").hidden = true; $("#scrim").hidden = $("#modal").hidden; document.body.style.overflow = ""; ovForget("drawer"); }
  let v = h;
  if (h.startsWith("buscar?")) {   // #buscar?q=… (link compartido, «atrás» o recarga)
    const q = (new URLSearchParams(h.slice(7)).get("q") || "").trim();
    if (q !== S.q) { S.q = q; S.cat = ""; S.bpage = 1; }
    $("#q").value = q; v = "buscar";
  }
  if (h.startsWith("c-")) { S.cat = h.slice(2); S.q = ""; $("#q").value = ""; v = "buscar"; }
  if (v === "lista") v = "carrito";   // enlaces viejos
  const [v0, sec] = v.split("-");
  if (v0 === "nosotros" || v0 === "legal") { (v0 === "nosotros" ? vNosotros : vLegal)(); if (sec) setTimeout(() => { const el = document.getElementById("s-" + sec); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 30); else scrollTo(0, 0); return; }
  if (!READY && TOPR && v === "buscar") setTimeout(() => { const h1 = $("#view h1"); if (h1 && !READY && !$("#cargando")) h1.insertAdjacentHTML("afterend", '<div class="sub" id="cargando">Mostrando los más comparados mientras cargamos el resto…</div>'); });
  const antes = $("#view").dataset.v;   // la pantalla que se veía antes de esta
  ({ mapa: vMapa, inicio: vInicio, buscar: vBuscar, ofertas: vOfertas, pagos: vPagos, carrito: vCarrito, cuenta: vCuenta, conviene: vConviene, como: vComo, legal: vLegal, sugerencias: vSugerencias, super: vSuper, comparar: vComparar, electro: vElectro }[v] || vInicio)();
  /* al pasar a otra sección, arrancar arriba (antes quedaba a mitad de página, en la altura de la sección anterior).
     No se toca al redibujar la misma (búsqueda, filtros) ni al abrir o cerrar una ficha, para no perder el lugar. */
  if ((route.arriba || (antes && antes !== v)) && v0 !== "nosotros" && v0 !== "legal") scrollTo({ top: 0, left: 0, behavior: "instant" });
  route.arriba = false;
  $("#view").dataset.v = v; closeDrawer.under = h;
  contar(v); cmpBar();
}

document.addEventListener("click", e => {
  const vm = $("#vmenu"); if (vm && vm.open && !vm.contains(e.target)) vm.open = false;
  if (e.target.closest("[data-ubic]")) { e.preventDefault(); modalUbic(); return; }
  if (e.target.closest("[data-scan]")) { e.preventDefault(); modalScan(); return; }
  if (e.target.closest("[data-bot]")) { e.preventDefault(); if (!$("#bsheet").hidden) masShow(false); botOpen(true); return; }
  if (e.target.closest("[data-tour]")) { e.preventDefault(); if (!$("#bsheet").hidden) masShow(false); startTour(); return; }
  const ag = e.target.closest("[data-agendar]"); if (ag) { e.preventDefault(); modalAgendar(ag.dataset.agendar); return; }
  const cm = e.target.closest("[data-cmp]"); if (cm) { e.preventDefault(); cmpToggle(cm.dataset.cmp); if (!$("#drawer").hidden && openProduct.id) { const st = $("#drawer").scrollTop; openProduct(openProduct.id); $("#drawer").scrollTop = st; } return; }
  if (e.target.closest("[data-noubic]")) { UBIC = null; LS.set(PK("cs_ubic"), null); S.cerca = false; calcCerca(); updUbic(); closeModal(); route(); toast("Ubicación quitada"); ubicCambio(); return; }
  const inc = e.target.closest("[data-inc]"); if (inc) { e.stopPropagation(); const id = inc.dataset.inc; setQty(id, (LISTA[id] || 0) + 1, inc.dataset.sid); return; }
  const dec = e.target.closest("[data-dec]"); if (dec) { e.stopPropagation(); const id = dec.dataset.dec; setQty(id, (LISTA[id] || 0) - 1); return; }
  const add = e.target.closest("[data-add]"); if (add) { e.stopPropagation(); addToList(add.dataset.add); return; }
  const op = e.target.closest("[data-open]"); if (op) { if (e.target.closest("a.plink")) e.preventDefault(); closeModal(); openProduct(op.dataset.open); return; }   // mejoras 27/12 · 8
  if (e.target.closest("[data-close]")) { closeModal(); return; }
  if (e.target.closest("[data-medios]")) { e.preventDefault(); modalMedios(); return; }
  if (e.target.closest("[data-news]")) { e.preventDefault(); modalNews(); return; }
  if (e.target.closest("[data-marcarmapa]")) { e.preventDefault(); MAPA.marcar = true; closeModal(); if (location.hash === "#mapa") vMapa(); else irA("mapa"); return; }
  const zb = e.target.closest("[data-zoom]"); if (zb) { e.preventDefault(); zoomFoto(BY[zb.dataset.zoom]); return; }
  if (e.target.closest("[data-pegar]")) { e.preventDefault(); conTicket(() => window.modalLista("")); return; }
  if (e.target.closest("[data-ticket]")) { e.preventDefault(); scanStop(); if (!$("#bsheet").hidden) masShow(false); conTicket(() => window.modalTicket()); return; }
  const cn = e.target.closest("[data-canal]"); if (cn) { S.canal = cn.dataset.canal; route(); return; }
  if (e.target.closest("[data-canasta]")) { e.preventDefault(); canasta().forEach(({ p }) => (PLAN[p.id] = PLAN[p.id] || 1)); savePlan(); toast("Canasta básica cargada para comparar"); location.hash === "#conviene" ? route() : (location.hash = "conviene"); return; }
  const pl = e.target.closest("[data-plan]"); if (pl) { const id = pl.dataset.plan; PLAN[id] = (PLAN[id] || 0) + 1; savePlan(); if (pl.hasAttribute("data-replan")) vConviene(); const h = qtyHint(BY[id], PLAN[id]); toast(`Sumado a Mi compra (${PLAN[id]})${h ? " · " + h : ""}`, h ? 5500 : 4500); return; }
  const so = e.target.closest("[data-sort]"); if (so) { S.sort = so.dataset.sort; S.cat = ""; S.q = ""; }
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && S.fopen && $("#fx")) { $("#fx").click(); return; }
  if (e.key === "Escape") { if ($("#hmenu") && !$("#hmenu").hidden) { hmenuShow(false); $("#tmenu").focus(); return; } if (!$("#modal").hidden) closeModal(); else if (!$("#drawer").hidden) closeDrawer();
    else if (!$("#chat").hidden) { botOpen(false); ($("#botbtn").offsetParent ? $("#botbtn") : $("#fmas")).focus(); } }   // auditoría 18/12 · S8: Escape también cierra el asistente
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("article[data-open],[role=button][data-open]")) { e.preventDefault(); openProduct(e.target.dataset.open); }   // 19/12: también «Parecidos» y «Vistos hace poco»
});
$("#scrim").onclick = () => { if (!$("#modal").hidden) closeModal(); else closeDrawer(); };
$("#mbtn").onclick = modalMedios;
$("#abtn").onclick = modalAvisos;
$("#themebtn").onclick = () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; LS.set("cs_tema", t); applyTheme(t); if (!$("#drawer").hidden && location.hash.startsWith("#p-")) openProduct.hist && chartU(BY[location.hash.slice(3)], openProduct.dias ?? 30); };
// si alguien buscó antes de que cargara el programa (el formulario ya no recarga la página), se hace la búsqueda ahora
if (window.__qpend && $("#q").value.trim()) setTimeout(() => $("#hform").requestSubmit(), 0);
$("#hform").onsubmit = e => { e.preventDefault(); clearTimeout(qsugDraw.t); qsugShow(false); guardarBusq($("#q").value); $("#q").blur(); S.q = $("#q").value.trim(); S.cat = ""; S.bpage = 1; irBuscar(); };
$("#q").addEventListener("input", () => { clearTimeout(route.t); if (!enBuscar()) return;   // fuera de Productos: solo se abre la lista; se pasa con Enter o al elegir
  route.t = setTimeout(() => { const q = $("#q").value.trim(), nueva = q !== S.q; S.bpage = 1; S.q = q; S.cat = ""; setHash(qHash()); vBuscar(); if (nueva) scrollTo({ top: 0, left: 0, behavior: "instant" }); }, 250); });
/* cambio de sección con una transición suave (función nativa del navegador; si no la tiene, cambia como siempre) */
/* una transición que se corta porque empezó otra (navegar rápido) no es un error: se descarta en silencio */
function sinAviso(t) { for (const k of ["ready", "finished", "updateCallbackDone"]) t[k] && t[k].catch(() => {}); return t; }
const SUAVE = !!document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches;
/* accesibilidad: al cambiar de sección se actualiza el título de la pestaña y el foco pasa al título de la página,
   así los lectores de pantalla anuncian dónde estás (no se mueve si estás escribiendo o con una ventana abierta) */
const TITULO0 = document.title;
let VISTA_ANT = (location.hash.slice(1) || "inicio").split(/[-?=]/)[0], NAV_PEND = false;
function anunciarVista(mover) {
  const h = location.hash.slice(1) || "inicio"; if (h.startsWith("p-")) return;
  const v = h.split(/[-?=]/)[0], h1 = $("#view h1");
  const nom = h1 ? h1.textContent.replace(/^[^\p{L}\d]+/u, "").trim() : "";
  document.title = v === "inicio" || !nom ? TITULO0 : `${nom} · SuperBarato`;
  const quieto = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "") || !$("#drawer").hidden || !$("#modal").hidden;
  if (mover && v !== VISTA_ANT && h1 && !quieto) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
  if (h1) VISTA_ANT = v;
}
new MutationObserver(() => { const m = NAV_PEND && $("#view h1"); if (m) NAV_PEND = false; anunciarVista(!!m); }).observe($("#view"), { childList: true });
addEventListener("keydown", e => {
  if (e.key !== "Tab") return;
  const box = !$("#modal").hidden ? $("#modal") : !$("#drawer").hidden ? $("#drawer") : null; if (!box) return;
  const f = $$('a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select,textarea,[tabindex]:not([tabindex="-1"])', box).filter(x => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
window.addEventListener("hashchange", () => {
  NAV_PEND = true;
  if (SUAVE && !location.hash.startsWith("#p-") && $("#drawer").hidden && $("#modal").hidden && !OV.quieto && D) sinAviso(document.startViewTransition(() => route()));
  else route();
});
applyTheme(document.documentElement.dataset.theme);


/* ---------- BÚSQUEDAS RECIENTES Y VISTOS HACE POCO (solo en este navegador) ---------- */
let BUSQ = LS.get("cs_busq", []), VISTOS = LS.get(PK("cs_vistos"), []);
function guardarBusq(q) { q = (q || "").trim(); if (q.length < 2) return; BUSQ = [q, ...BUSQ.filter(x => nrm(x) !== nrm(q))].slice(0, 5); LS.set("cs_busq", BUSQ); }
function guardarVisto(id) { VISTOS = [id, ...VISTOS.filter(x => x !== id)].slice(0, 8); LS.set(PK("cs_vistos"), VISTOS); }
function recientesDraw() {
  const vis = VISTOS.filter(id => BY && BY[id]).slice(0, 5), box = $("#qsug");
  if (!BUSQ.length && !vis.length) { qsugShow(false); return; }
  box.innerHTML = (BUSQ.length ? `<div class="qs-h">Búsquedas recientes <button type="button" class="linkbtn" data-borrarbusq>Borrar</button></div>` + BUSQ.map(t => `<button type="button" class="qs-w" role="option" data-qs="${esc(t)}">${ic("history")} ${esc(t)}</button>`).join("") : "")
    + (vis.length ? `<div class="qs-h">Vistos hace poco</div>` + vis.map(id => { const p = BY[id], b = best(p); return `<button type="button" class="qs-p" role="option" data-open="${p.id}">${prodImg(p, "li")}<span class="qn">${conTam(p)}</span><span class="qp">${money(b.v)}<small>${esc(ST[b.o.s] ? ST[b.o.s].name : "")}</small></span></button>`; }).join("") : "");
  qsugShow(true);
}

/* ---------- SUGERENCIAS MIENTRAS ESCRIBÍS ---------- */
function qsugShow(show) { const b = $("#qsug"); b.hidden = !show; $("#q").setAttribute("aria-expanded", show); }
function qsugDraw() {
  const q = $("#q").value.trim(), box = $("#qsug");
  if (document.activeElement !== $("#q")) { qsugShow(false); return; }
  if (q.length < 2) { recientesDraw(); return; }   // buscador vacío: búsquedas recientes y vistos hace poco
  if (!READY && !TOPR) { qsugShow(false); return; }
  const ws = nrm(q).split(/\s+/).filter(Boolean), last = ws[ws.length - 1];
  const res = buscarYa(q, true, () => { if ($("#q").value.trim() === q) qsugDraw(); });
  if (!res) return;
  const comp = res.comp || [], fix = res.fix, prods = res.ids.slice(0, 6).map(id => BY[id]).filter(Boolean);
  const cats = D.cats.filter(c => nrm(c.name).includes(last)).slice(0, 2);
  if (!prods.length && !comp.length && !cats.length) { box.innerHTML = `<div class="qs-none">No encontramos «${esc(q)}». Probá con otra palabra o <button type="button" class="linkbtn" data-scan>escaneá el código</button>.</div>`; qsugShow(true); return; }
  box.innerHTML = (fix ? `<div class="qs-fix">¿Quisiste decir <button type="button" class="linkbtn" data-qs="${esc(fix)}">${esc(fix)}</button>?</div>` : "")
    + comp.map(t => `<button type="button" class="qs-w" role="option" data-qs="${esc(t)}">${ic("search")} ${esc(t)}</button>`).join("")
    + cats.map(c => `<a class="qs-w" role="option" href="#c-${c.id}">${catIc(c)} ${esc(c.name)}</a>`).join("")
    + prods.map(p => { const b = best(p); return `<button type="button" class="qs-p" role="option" data-open="${p.id}">${prodImg(p, "li")}<span class="qn">${esc(p.name)}</span><span class="qp">${money(b.v)}<small>${esc(ST[b.o.s] ? ST[b.o.s].name : "")}</small></span></button>`; }).join("")
    + `<button type="button" class="qs-all" data-qs="${esc(fix || q)}">Ver todos los resultados de «${esc(fix || q)}» →</button>`;
  qsugShow(true); animar(box);
}
$("#q").addEventListener("input", () => { clearTimeout(qsugDraw.t); qsugDraw.t = setTimeout(qsugDraw, 120); });
$("#q").addEventListener("focus", () => qsugDraw());
$("#q").addEventListener("click", () => { if ($("#qsug").hidden) qsugDraw(); });
$("#q").addEventListener("keydown", e => {
  const items = $$("#qsug [role=option], #qsug .qs-all"); if ($("#qsug").hidden || !items.length) return;
  const i = items.indexOf(document.activeElement);
  if (e.key === "ArrowDown") { e.preventDefault(); items[0].focus(); }
  if (e.key === "Escape") { qsugShow(false); $("#q").blur(); }   // en PC el buscador vuelve a su tamaño
});
$("#qsug").addEventListener("keydown", e => {
  const items = $$("#qsug [role=option], #qsug .qs-all"), i = items.indexOf(document.activeElement);
  if (e.key === "ArrowDown") { e.preventDefault(); (items[i + 1] || items[i]).focus(); }
  if (e.key === "ArrowUp") { e.preventDefault(); i > 0 ? items[i - 1].focus() : $("#q").focus(); }
  if (e.key === "Escape") { qsugShow(false); $("#q").blur(); }
});
$("#qsug").addEventListener("click", e => {
  const t = e.target.closest("[data-qs]");
  if (e.target.closest("[data-borrarbusq]")) { e.stopPropagation(); BUSQ = []; LS.set("cs_busq", BUSQ); recientesDraw(); $("#q").focus(); return; }
  if (t) { guardarBusq(t.dataset.qs); $("#q").value = t.dataset.qs; S.q = t.dataset.qs; S.cat = ""; S.bpage = 1; qsugShow(false); $("#q").blur(); irBuscar(); return; }
  const op = e.target.closest("[data-open]");
  if (op) {   // producto de la lista: pasa a Productos con esa búsqueda y abre el producto
    e.stopPropagation(); qsugShow(false); $("#q").blur();
    S.q = $("#q").value.trim(); S.cat = ""; S.bpage = 1; guardarBusq(S.q);
    if (!enBuscar()) { route.arriba = true; location.hash = qHash().slice(1); setTimeout(() => openProduct(op.dataset.open), 60); } else { setHash(qHash()); vBuscar(); openProduct(op.dataset.open); }
    return;
  }
  if (e.target.closest("a")) { qsugShow(false); $("#q").blur(); }
});
document.addEventListener("click", e => { if (!e.target.closest(".hsearch")) qsugShow(false); });

/* ---------- MENÚ DE ABAJO (celular) ---------- */
/* menú «Herramientas» del encabezado */
function hmenuPos() { const b = $("#tmenu").getBoundingClientRect(), m = $("#hmenu"); m.style.top = Math.round(b.bottom + 4) + "px"; m.style.left = Math.round(Math.max(8, Math.min(b.left, innerWidth - m.offsetWidth - 8))) + "px"; }
function hmenuShow(open) {
  const m = $("#hmenu"), b = $("#tmenu"); if (!m || m.hidden === !open) return;
  m.hidden = !open; b.setAttribute("aria-expanded", open);
  if (open) { hmenuPos(); ovOpen("hmenu", () => hmenuShow(false)); } else ovDone("hmenu");
}
if ($("#tmenu")) {
  $("#tmenu").onclick = e => { e.stopPropagation(); hmenuShow($("#hmenu").hidden); if (!$("#hmenu").hidden && e.detail === 0) $("#hmenu a").focus(); };
  document.addEventListener("click", e => { if (!$("#hmenu").hidden && (!e.target.closest("#hmenu") || e.target.closest("a, button"))) hmenuShow(false); });
  addEventListener("resize", () => { if (!$("#hmenu").hidden) hmenuPos(); });
  addEventListener("scroll", () => { if (!$("#hmenu").hidden) hmenuPos(); }, { passive: true });
  $("#hmenu").addEventListener("keydown", e => {
    const it = [...$$("#hmenu a")], i = it.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); it[(i + (e.key === "ArrowDown" ? 1 : -1) + it.length) % it.length].focus(); }
    else if (e.key === "Escape" || (e.key === "Tab" && ((e.shiftKey && i === 0) || (!e.shiftKey && i === it.length - 1)))) { if (e.key === "Escape") e.preventDefault(); hmenuShow(false); $("#tmenu").focus(); }
  });
}
function masShow(open) { const sh = $("#bsheet"); sh.hidden = !open; $("#bmore").setAttribute("aria-expanded", open); if (open) ovOpen("mas", () => masShow(false)); else ovDone("mas"); }
$("#bmore").onclick = e => { e.stopPropagation(); masShow($("#bsheet").hidden); };
document.addEventListener("click", e => { const sh = $("#bsheet"); if (!sh.hidden && (!e.target.closest("#bsheet") || e.target.closest("a, button"))) masShow(false); });

/* =====================================================================
   AYUDAS PARA ENTENDER Y USAR LA PÁGINA
   ===================================================================== */

/* ---------- explicaciones con la "i" ---------- */
const GLOS = {
  kg: ["Precio por kilo, litro o unidad", "Cuánto sale 1 kg, 1 litro o 1 unidad de ese producto. Sirve para comparar paquetes de distinto tamaño. Solo se puede comparar entre productos que se miden igual (kilos con kilos, litros con litros), y no dice nada de la calidad."],
  sindto: ["Más barato", "El último precio de góndola que tenemos (la fecha está en cada comercio), sin contar promos de bancos ni billeteras. Ya incluye las ofertas del propio comercio, si hay."],
  condto: ["Pagando con descuento", "Lo que te queda pagando hoy con un banco, billetera o tarjeta que tenga promo en ese comercio. Tenés que pagar como dice «Cómo pagar»."],
  oferta: ["Oferta del comercio", "Una rebaja que pone el propio súper (2x1, 2da al 70%, % de descuento). La tenés pagues como pagues."],
  bancaria: ["Descuento con medio de pago", "Una promo de un banco, billetera o tarjeta: solo vale si pagás con ese medio, ese día y de la forma indicada."],
  tope: ["Tope", "Lo máximo que te descuentan. Ejemplo: 25% con tope de $10.000 → en compras de más de $40.000 el descuento queda fijo en $10.000."],
  reintegro: ["Reintegro", "El descuento no se ve en la caja: te lo devuelven después en tu cuenta o en el resumen de la tarjeta (puede tardar días o semanas)."],
  online: ["Precio online", "El precio en la tienda web o la app del súper. No incluye el costo del envío."],
  local: ["Precio en el local", "El precio típico en los locales de esa cadena en tu provincia (CABA y el conurbano cuentan juntos), según la base oficial de precios (SEPA). En tu local puede ser distinto."],   // mejoras 27/12 · 11
};
const tip = k => GLOS[k] ? `<button type="button" class="ibtn" data-tip="${k}" aria-label="Qué significa: ${esc(GLOS[k][0])}">i</button>` : "";
function tipClose() { const t = $("#tippop"); if (t) { if (t.__fin) t.__fin(); t.remove(); } }
document.addEventListener("click", e => {
  const b = e.target.closest("[data-tip]");
  if (!b) { if (!e.target.closest("#tippop")) tipClose(); return; }
  e.preventDefault(); e.stopPropagation();
  const was = $("#tippop") && $("#tippop").dataset.k === b.dataset.tip; tipClose(); if (was) return;
  const [t, d] = GLOS[b.dataset.tip], pop = document.createElement("div");
  pop.id = "tippop"; pop.className = "tippop"; pop.dataset.k = b.dataset.tip; pop.setAttribute("role", "tooltip");
  pop.innerHTML = `<b>${esc(t)}</b><p>${esc(d)}</p>`; document.body.appendChild(pop);
  pop.__fin = flotar(b, pop, "bottom");   // sigue al botón aunque se mueva la pantalla
}, true);

/* ---------- mis súper (los que la persona elige como habituales) ---------- */
let FAV = new Set(LS.get("cs_fav", []));   // «Mis comercios» (antes «tus súper»): vacío = todos
const saveFav = () => { LS.set("cs_fav", [...FAV]); const d = $("#cdot"); if (d) d.hidden = !FAV.size; };
/* «Solo mis comercios»: un solo interruptor para toda la web (búsqueda, ofertas, descuentos, ¿dónde conviene?).
   Se prende solo al elegir comercios y se puede apagar en cada sección con un toque, sin perder la elección. */
let SOLOMIOS = LS.get("cs_solomios", true) !== false;
const misOn = () => SOLOMIOS && FAV.size > 0 && D.stores.some(s => FAV.has(s.id));
const mio = sid => !misOn() || FAV.has(sid);
function misChip(extra = "") {
  if (!FAV.size) return `<a href="#" class="chip mischip" data-miscom>${ic("store")} Elegir mis comercios</a>`;
  return `<span class="misgrp${extra}"><button type="button" class="chip mischip${misOn() ? " on" : ""}" data-solomios aria-pressed="${misOn()}">${ic("store")} ${misOn() ? `Solo mis comercios (${FAV.size})` : "Todos los comercios"}</button><a href="#" class="miseditar" data-miscom>${misOn() ? "cambiar" : `ver solo los míos (${FAV.size})`}</a></span>`;
}
function abrirMisComercios() {
  const cerca = CERCA ? Object.keys(CERCA) : [];
  const grupos = [["super", "Supermercados"], ["mayorista", "Mayoristas"], ["app", "Apps de compra"]];
  const orden = (a, b) => (cerca.includes(b.id) - cerca.includes(a.id)) || a.name.localeCompare(b.name, "es");
  const fila = st => `<label class="wchip"><input type="checkbox" value="${st.id}" ${FAV.has(st.id) ? "checked" : ""}>${badge("s", st.id, st.name, st.color, st.sigla)}<span>${esc(st.name)}${CERCA && CERCA[st.id] ? `<small>${kmTxt(CERCA[st.id].d)}</small>` : ""}${st.viejo ? "<small>precios desactualizados</small>" : ""}</span></label>`;
  openModal(`<h2>${ic("store")} Mis comercios</h2><p class="sub">Elegí dónde comprás o te queda cómodo ir. Las búsquedas, las ofertas, los descuentos y «Mi compra» van a mostrar solo esos comercios (podés ver todos con un toque en cada sección).</p>
    ${grupos.map(([t, n]) => { const xs = D.stores.filter(s => (s.tipo || "super") === t).sort(orden); return xs.length ? `<h3 class="misg">${n}</h3><div class="wchips st">${xs.map(fila).join("")}</div>` : ""; }).join("")}
    <div class="mfoot"><button class="btn sec sm" id="mcall">Usar todos</button><button class="btn" id="mcsave">Guardar</button></div>`);
  $("#mcsave").onclick = () => {
    FAV = new Set($$("#modal input:checked").map(i => i.value)); saveFav();
    SOLOMIOS = true; LS.set("cs_solomios", true); comerciosCuenta();
    closeModal(); toast(FAV.size ? `Listo: ${FAV.size} ${FAV.size === 1 ? "comercio" : "comercios"}` : "Mostrando todos los comercios"); route();
  };
  $("#mcall").onclick = () => { FAV = new Set(); saveFav(); comerciosCuenta(); closeModal(); toast("Mostrando todos los comercios"); route(); };
}
function comerciosCuenta() {   // viajan a la cuenta: el correo de promos del día usa los mismos comercios
  if (Cuenta.user && Cuenta.doc) Cuenta.guardar({ comercios: [...FAV].slice(0, 60) }).catch(() => {});
}
document.addEventListener("click", e => {
  if (e.target.closest("[data-miscom]")) { e.preventDefault(); abrirMisComercios(); return; }
  if (e.target.closest("[data-solomios]")) { SOLOMIOS = !misOn(); LS.set("cs_solomios", SOLOMIOS); toast(misOn() ? `Solo tus ${FAV.size} comercios` : "Mostrando todos los comercios"); route(); }
});

/* ---------- tamaño de letra ---------- */
const ZOOMS = [1, 1.12, 1.25];
function applyZoom(i) {
  /* en la compu se agranda todo (zoom). En el celular el zoom desarma la pantalla, así que ahí se suben las letras
     chicas con las clases letra1 / letra2 (css/app.css), con dos niveles igual que en la compu */
  const cel = innerWidth <= 640, h = document.documentElement;
  h.style.zoom = cel || ZOOMS[i] === 1 ? "" : ZOOMS[i];
  h.classList.toggle("letra1", cel && i === 1); h.classList.toggle("letra2", cel && i === 2);
  const b = $("#hsize"); if (b) { b.textContent = ["Aa", "Aa+", "Aa++"][i]; b.setAttribute("aria-label", `Tamaño de letra: ${["normal", "grande", "muy grande"][i]}. Tocá para cambiar`); b.classList.toggle("on", i > 0); }
  const bl = $("#bletra"); if (bl) bl.textContent = ["normal", "grande", "muy grande"][i];
}
let ZI = LS.get("cs_zoom", 0); applyZoom(ZI);
$("#hsize").onclick = () => { ZI = ZI >= 2 ? 0 : ZI + 1; LS.set("cs_zoom", ZI); applyZoom(ZI); toast(["Letra normal", "Letra grande", "Letra muy grande"][ZI]); };
/* en el celular, modo oscuro y tamaño de letra viven en el menú "Más" (el encabezado queda más bajo) */
document.addEventListener("click", e => { const t = e.target.closest("[data-tema], [data-letra]"); if (!t) return; e.preventDefault(); $(t.matches("[data-tema]") ? "#themebtn" : "#hsize").click(); });

/* ---------- calculadora de topes ---------- */
document.addEventListener("input", e => {
  const inp = e.target.closest(".tcalc input"); if (!inp) return;
  const box = inp.closest(".tcalc"), pct = +box.dataset.pct, tope = +box.dataset.tope || Infinity, g = +inp.value.replace(/\D/g, "") || 0, out = box.querySelector(".tres");
  if (!g) { out.textContent = ""; return; }
  const d = Math.min(g * pct / 100, tope);
  out.innerHTML = `Te descuentan <b>${money(d)}</b> y pagás <b>${money(g - d)}</b>${d >= tope ? ` <span class="tag r sm">llegaste al tope: lo que gastes de más no tiene descuento</span>` : ""}`;
});

/* ---------- listas guardadas ---------- */
let LISTAS = LS.get("cs_listas", {});
const saveListas = () => LS.set("cs_listas", LISTAS);
function listasBox() {
  const ns = Object.keys(LISTAS).sort((a, b) => (LISTAS[b].f || "").localeCompare(LISTAS[a].f || ""));
  return `<section class="box listas"><h3>${ic("bookmark")} Mis listas guardadas</h3>
    <p class="sub" style="margin:-4px 0 10px">Guardá este carrito con un nombre (por ejemplo «Compra del mes») para volver a cargarlo con un toque.</p>
    <form class="lsave" id="lsave"><input class="inp" id="lname" maxlength="40" placeholder="Nombre de la lista" aria-label="Nombre de la lista"><button class="btn sm">Guardar</button></form>
    ${ns.length ? `<div class="lls">${ns.map(n => { const l = LISTAS[n], k = Object.keys(l.items).length; return `<div class="ll"><div><b>${esc(n)}</b><span class="sub">${k} productos · ${esc((l.f || "").split("-").reverse().join("/"))}</span></div>
      <button class="btn sec sm" data-lcarga="${esc(n)}" title="Reemplaza tu carrito por esta lista">Cargar</button><button class="btn sec sm" data-lsuma="${esc(n)}" title="Suma la lista a lo que ya tenés">Sumar</button><button class="rm" data-lborra="${esc(n)}" aria-label="Borrar la lista ${esc(n)}">✕</button></div>`; }).join("")}</div>` : '<p class="sub">Todavía no guardaste ninguna lista.</p>'}</section>`;
}
function bindListas() {
  const f = $("#lsave"); if (!f) return;
  f.onsubmit = e => { e.preventDefault(); const n = $("#lname").value.trim(); if (!n) { $("#lname").focus(); return; } LISTAS[n] = { items: { ...LISTA }, pref: { ...PREF }, f: hoyAR() }; saveListas(); toast(`Lista «${n}» guardada`); route(); };
  const carga = (n, sumar) => { const l = LISTAS[n]; if (!l) return; if (!sumar) { for (const k of Object.keys(LISTA)) delete LISTA[k]; for (const k of Object.keys(PREF)) delete PREF[k]; }
    for (const [id, q] of Object.entries(l.items)) if (BY[id]) LISTA[id] = (sumar ? LISTA[id] || 0 : 0) + q;
    for (const [id, s] of Object.entries(l.pref || {})) if (BY[id] && !PREF[id]) PREF[id] = s;
    saveLista(); savePref(); toast(sumar ? `Sumaste «${n}» al carrito` : `Cargaste «${n}»`); route(); };
  $$("[data-lcarga]").forEach(b => b.onclick = () => carga(b.dataset.lcarga, false));
  $$("[data-lsuma]").forEach(b => b.onclick = () => carga(b.dataset.lsuma, true));
  $$("[data-lborra]").forEach(b => b.onclick = () => { delete LISTAS[b.dataset.lborra]; saveListas(); route(); });
}

/* ---------- comparar productos lado a lado ---------- */
let CMP = LS.get(PK("cs_cmp"), []).filter(Boolean);
function cmpToggle(id) {
  if (CMP.includes(id)) CMP = CMP.filter(x => x !== id);
  else { if (CMP.length >= 4) { toast("Podés comparar hasta 4 productos"); return; } CMP.push(id); }
  LS.set(PK("cs_cmp"), CMP); cmpBar(); toast(CMP.includes(id) ? `Para comparar: ${CMP.length} ${CMP.length === 1 ? "producto" : "productos"}` : "Sacado de la comparación");
}
function cmpBar() {
  let b = $("#cmpbar");
  if (!CMP.length || location.hash === "#comparar") { if (b) b.remove(); return; }
  if (!b) { document.body.insertAdjacentHTML("beforeend", `<div id="cmpbar" class="cmpbar"></div>`); b = $("#cmpbar"); }
  b.innerHTML = `<a href="#comparar" class="btn sm">${ic("scale")} Comparar (${CMP.length})</a><button class="x" id="cmpx" aria-label="Vaciar la comparación">✕</button>`;
  $("#cmpx").onclick = () => { CMP = []; LS.set(PK("cs_cmp"), CMP); cmpBar(); };
}
/* ---------- buscar hablando ---------- */
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, f = $("#hform");
  if (!SR || !f) return;
  f.classList.add("conmic");
  f.insertAdjacentHTML("beforeend", `<button class="qmic" type="button" id="qmic" title="Buscar hablando" aria-label="Buscar hablando"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>`);
  // En Android, si la persona empieza a escribir mientras escucha, el reconocimiento a veces nunca avisa que terminó
  // (no llega "onend") y el botón quedaba trabado en "escuchando". Por eso el estado se apaga desde acá, sin esperar
  // al navegador: al escribir, al volver a tocar el botón, ante un error o tras 10 s sin oír nada.
  let rec = null, reloj = 0;
  const btn = $("#qmic"), q = $("#q");
  const apagar = () => {
    const r = rec; rec = null; clearTimeout(reloj);
    btn.classList.remove("on"); btn.setAttribute("aria-pressed", "false");
    if (r) { r.onresult = r.onerror = r.onend = null; try { r.abort(); } catch { /* ya estaba cortado */ } }
  };
  const vigilar = () => { clearTimeout(reloj); reloj = setTimeout(apagar, 10000); };
  btn.onclick = () => {
    if (rec) { apagar(); return; }
    const r = rec = new SR(); r.lang = "es-AR"; r.interimResults = true; r.maxAlternatives = 1;
    btn.classList.add("on"); btn.setAttribute("aria-pressed", "true"); toast("Te escucho… decí qué producto buscás");
    r.onresult = e => {
      if (rec !== r) return;
      vigilar();
      q.value = [...e.results].map(x => x[0].transcript).join(" ");
      if (e.results[e.results.length - 1].isFinal) { apagar(); $("#hform").requestSubmit(); }
    };
    r.onerror = e => { if (rec !== r) return; apagar(); if (e.error !== "aborted") toast(e.error === "not-allowed" ? "No diste permiso para usar el micrófono" : "No te escuché bien, probá de nuevo"); };
    r.onend = () => { if (rec === r) apagar(); };
    try { r.start(); vigilar(); } catch { apagar(); toast("No se pudo usar el micrófono, probá de nuevo"); }
  };
  // escribir (o tocar el buscador para escribir) corta la escucha
  q.addEventListener("keydown", () => { if (rec) apagar(); });
  q.addEventListener("beforeinput", e => { if (rec && e.isTrusted) apagar(); });
  addEventListener("pagehide", apagar);
})();

/* ---------- instalar como app ---------- */
let INSTALL = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); INSTALL = e; $$(".inst").forEach(x => (x.hidden = false)); });
addEventListener("appinstalled", () => { INSTALL = null; $$(".inst").forEach(x => (x.hidden = true)); toast("¡Listo! SuperBarato quedó instalada"); });
document.addEventListener("click", e => { const mp = e.target.closest("a[data-mapa]"); if (mp) { mp.href = mapaUrl(mp.dataset.mapa); evento("mapa-" + mp.dataset.mapa, "Cómo llegar a " + mp.dataset.mapa); } }, true);
document.addEventListener("click", e => { if (e.target.closest("[data-instalar]")) { e.preventDefault(); instalar(); } });
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  // versión nueva publicada mientras la app estaba abierta: se avisa (con un botón) en vez de quedar con la vieja
  const habia = !!navigator.serviceWorker.controller, nuevaVer = () => {
    if (!$("#nuevaver")) document.body.insertAdjacentHTML("beforeend", `<div id="nuevaver" class="nuevaver" role="status">Hay una versión nueva de SuperBarato <button type="button" class="btn sm" onclick="location.reload()">Actualizar</button></div>`);
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (habia) nuevaVer(); });
  navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.t === "nueva") nuevaVer(); });   // mejoras 27/12 · 10: la página se abre desde lo guardado (sw.js)
}

/* ---------- ASISTENTE VIRTUAL ----------
   Funciona dentro de la página, sin servicios externos. Lo que entiende y responde está en js/asistente.js,
   que se baja la primera vez que alguien le pregunta algo. */
const BOT = { msgs: (() => { try { return JSON.parse(sessionStorage.getItem("cs_bot")) || []; } catch { return []; } })() };   // la charla sigue al cambiar de sección
const BOT_CHIPS = ["¿Qué descuentos puedo aprovechar hoy?", "¿Dónde consigo el aceite más barato?", "¿Qué súper me conviene para mi carrito?", "¿Cómo pago con MODO?"];
function botRender() {
  $("#chm").innerHTML = BOT.msgs.map(m => `<div class="cm ${m.who}">${m.html}</div>`).join("")
    + (BOT.msgs.length <= 1 ? `<div class="cchips">${BOT_CHIPS.map(c => `<button type="button" class="chip" data-botask="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : "");
  $("#chm").scrollTop = 1e6;
  try { sessionStorage.setItem("cs_bot", JSON.stringify(BOT.msgs.slice(-30))); } catch {}
}
async function botAsk(q) {
  BOT.msgs.push({ who: "u", html: esc(q) }); botRender();
  let r;
  try { await loadProducts(); await lib("js/asistente.js"); r = await window.botResponder(q); } catch { r = "No pude responder ahora: revisá tu conexión y probá de nuevo."; }
  BOT.msgs.push({ who: "b", html: r }); botRender();
}
function botOpen(open) {
  $("#chat").hidden = !open; $("#botbtn").setAttribute("aria-expanded", open);
  if (open) ovOpen("chat", () => botOpen(false)); else ovDone("chat");
  if (open && !BOT.msgs.length) { BOT.msgs.push({ who: "b", html: "¡Hola! Soy el asistente de SuperBarato. Te ayudo a encontrar precios, descuentos por día y banco, y a usar la página. ¿Qué necesitás?" }); botRender(); }
  if (open) $("#chq").focus();
}
$("#botbtn").onclick = () => botOpen($("#chat").hidden);
/* celular: los tres globos se juntan en uno ("Ayuda") para no tapar precios ni botones */
function fabsShow(open) { $("#fabs").classList.toggle("abierto", open); $("#fmas").setAttribute("aria-expanded", open); $("#fmas .fi").innerHTML = open ? ic("x") : ic("life-buoy"); $("#fmas .ft").textContent = open ? "Cerrar" : "Ayuda"; if (open) ovOpen("fabs", () => fabsShow(false)); else ovDone("fabs"); }
$("#fmas").onclick = e => { e.stopPropagation(); fabsShow(!$("#fabs").classList.contains("abierto")); };
document.addEventListener("click", e => { if ($("#fabs").classList.contains("abierto") && !e.target.closest("#fmas")) fabsShow(false); }, true);
$("#chatx").onclick = () => botOpen(false);
$("#chf").onsubmit = e => { e.preventDefault(); const q = $("#chq").value.trim(); if (!q || !D) return; $("#chq").value = ""; botAsk(q); };
$("#chm").addEventListener("click", e => {
  const c = e.target.closest("[data-botask]"); if (c) { botAsk(c.dataset.botask); return; }
  const bq = e.target.closest("[data-botq]"); if (bq) { S.q = bq.dataset.botq; $("#q").value = S.q; S.cat = ""; S.bpage = 1; if (innerWidth < 700) botOpen(false); }
  if (e.target.closest("a[href^='#']") && innerWidth < 700) botOpen(false);
  if (e.target.closest("[data-provbot]")) { botOpen(false); $("#pbtn").click(); }   // S8: «cambiá la provincia» desde el asistente
});

$("#pbtn").onclick = async () => {
  if (document.getElementById("pmapa")) return;
  const pr = elegirProv({ actual: PROV }); ovOpen("mapa", () => window.cerrarMapa && window.cerrarMapa());
  const v = await pr; ovDone("mapa");
  if (!v || v === PROV) return;
  const ir = () => { LS.set("cs_prov", v); setTimeout(() => location.reload(), 150); };
  /* auditoría 18/12 · S10: el carrito se guarda uno por provincia (CABA y provincia de Buenos Aires comparten). Antes, al
     cambiar, aparecía vacío sin avisar y parecía perdido: ahora se pregunta y se puede llevar a la otra provincia */
  const kv = AMBA_P.has(v) ? "cs_lista" : "cs_lista_" + v, n = Object.keys(LISTA).length;
  if (!n || kv === PK("cs_lista")) return ir();
  const de = provCorto(PROV), a = provNombre(v);
  openModal(`<h2>¿Cambiar a ${esc(a)}?</h2><p>Tu carrito de ${esc(de)} (${n} ${n === 1 ? "producto" : "productos"}) queda guardado y vuelve cuando elijas ${esc(de)} otra vez.</p>
    <p class="sub">En ${esc(a)} los comercios son otros: si lo llevás, se pasan los productos que también se venden ahí.</p>
    <div class="mfoot"><button class="btn sec" type="button" data-close>Cancelar</button><button class="btn sec" type="button" id="pvlleva">Llevar mi carrito</button><button class="btn" type="button" id="pvok">Cambiar a ${esc(a)}</button></div>`);
  $("#pvok").onclick = ir;
  $("#pvlleva").onclick = () => { const L = LS.get(kv, {}) || {}; for (const [id, q] of Object.entries(LISTA)) L[id] = Math.max(L[id] || 0, q); LS.set(kv, L); ir(); };
};
listaCompartida();
(async () => {
  if (location.hash.startsWith("#baja?") && !PROV) { await vBaja(location.hash.slice(6)); return new Promise(() => {}); }   // baja desde un correo en un navegador nuevo
  if (!PROV) {                         // primera visita: elegir la provincia antes de cargar precios
    $("#view").innerHTML = "";
    const v = await elegirProv({ primera: true });
    LS.set("cs_prov", v || "AR-C"); location.reload();
    return new Promise(() => {});
  }
  $("#plab").textContent = provCorto(PROV);
  return load();
})().then(() => {
  const pocas = !enAMBA() && D.stores.length <= 3;
  if (pocas) { $("#pocos").hidden = false; $("#pocos").innerHTML = `${ic("map-pin")} En <b>${esc(provNombre(PROV))}</b> todavía tenemos precios de pocas cadenas (${D.stores.map(s => esc(s.name)).join(", ")}). Los descuentos con bancos y billeteras sí están completos. <button type="button" class="lnk" data-pcambiar>Cambiar provincia</button>`; $("[data-pcambiar]").onclick = () => $("#pbtn").click(); }
  if (READY) trasCatalogo();   // si ya estaban (por ejemplo, entraste directo a una ficha)
  if (!LS.get("cs_bienvenida", 0) && /^#?(inicio)?$/.test(location.hash)) setTimeout(() => { if (!LS.get("cs_bienvenida") && /^#?(inicio)?$/.test(location.hash) && $("#modal").hidden) modalBienvenida(); }, 900);
  if (D.demo) { $("#demo").innerHTML = "<b>Prototipo:</b> los precios de productos son <b>de ejemplo</b>."; $("#demo").hidden = false; }   // auditoría 18/12 · S11: el texto ya no queda escondido en la página
  $("#year").textContent = new Date().getFullYear();
  Cuenta.cambios(u => {
    AVISOS = Cuenta.avisos(); refreshAvisos();
    const ub = $("#ubtn"); if (ub) { ub.hidden = !Cuenta.activa(); $(".hl", ub).textContent = u ? "Mi cuenta" : "Ingresar"; ub.title = u ? `Mi cuenta (${u.email})` : "Ingresar o crear cuenta"; }
    if (location.hash === "#cuenta") vCuenta();
    if (!$("#drawer").hidden && openProduct.id) openProduct(openProduct.id);
  });
  { const ub = $("#ubtn"); if (ub) ub.hidden = !Cuenta.activa(); }
  Cuenta.iniciar();
  if ((CFG.responsable || {}).email) { const m = CFG.responsable.email, f = $("#fcontacto"); if (f) f.innerHTML = ` · Contacto: <a href="mailto:${esc(m)}">${esc(m)}</a>`; }
  $("#fupd").textContent = `Precios del ${D.updated.split("-").reverse().join("/")} · ${D.region}`;
  { // aviso si la base oficial no publicó precios nuevos hace días (no usamos la fecha de la base como prueba de que sigan vigentes)
    const atraso = hace(D.updated);
    const viejas = D.stores.filter(st => st.viejo).map(st => st.name);
    const av = $("#avisodatos"), partes = [];
    // no se dice "la base no publicó": puede que sí publique y no la podamos descargar (ver docs/auditoria/2026-11-22/DIAGNOSTICO_ALERTAS_SEPA.md)
    const onl = D.online_updated && hace(D.online_updated) <= 1;
    if (atraso >= 2) partes.push(`${ic("clock")} <b>Los precios de sucursales son del ${fechaDM(D.updated)}</b>: hace ${atraso} días que no podemos actualizarlos desde la base oficial, así que pueden haber cambiado.${onl ? " Los precios online sí están al día." : ""}`);
    if (viejas.length) partes.push(`${ic("triangle-alert")} ${viejas.length === 1 ? "La cadena" : "Las cadenas"} <b>${esc(viejas.join(", "))}</b> no ${viejas.length === 1 ? "actualiza sus" : "actualizan sus"} precios hace más de ${DIAS_VIEJO} días: ${viejas.length === 1 ? "la mostramos" : "las mostramos"} como «desactualizado» y no ${viejas.length === 1 ? "cuenta" : "cuentan"} para «el más barato».`);
    const corto = atraso >= 2 ? `${ic("clock")} <b>Precios de sucursales del ${fechaDM(D.updated)}</b><span class="avl"> (hace ${atraso} días)${onl ? " · los online, al día" : ""}</span>`
      : `${ic("triangle-alert")} ${viejas.length === 1 ? `<b>${esc(viejas[0])}</b> no actualiza sus` : `<b>${viejas.length} cadenas</b> no actualizan sus`} precios hace más de ${DIAS_VIEJO} días`;
    if (av && partes.length) avisoArmar(av, partes, corto);
  }
  $("#mdot").hidden = !MEDIOS; $("#cdot").hidden = !FAV.size;
  saveLista(); refreshAvisos(); updUbic(); route();
}).catch(err => { $("#view").innerHTML = `<div class="wrap"><div class="empty" style="margin:40px 0">No se pudieron cargar los precios. Probá recargar la página.<br><span class="sub">${esc(err.message)}</span></div></div>`; });
