/* SuperBarato: asistente virtual. Funciona dentro de la página, sin servicios externos ni costo: entiende preguntas sobre
   precios, descuentos, electro, tu compra y cómo usar cada sección, y responde SOLO con los datos cargados (no inventa nada).
   Cada respuesta con precios dice su fecha y lleva el enlace a la ficha, la página de descuentos o la sección que sirve.
   Se baja la primera vez que alguien le pregunta algo. Usa funciones y datos de app.js. */
const DIAS_N = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const STOP = new Set("donde esta estan mas barato barata baratos baratas precio precios cuanto cuesta cuestan sale salen vale valen conviene comprar compro consigo conseguir el la los las lo un una unos unas de del en que para por con y o me mi hay a al es son busco buscar quiero necesito super supermercado hoy ahora kilo kilos kg litro litros lt paquete unidad valor".split(" "));
const BOT_RELLENO = new Set("che porfa favor dale encuentro encontrar buscame mostrame decime dame tenes tienen sabes calidad buena bueno buenas buenos economica economico economicas economicos rica rico mejor mejores marca marcas recomendas recomendame".split(" "));
const fdm = iso => (iso || "").split("-").reverse().slice(0, 2).join("/");
const slugM = m => nrm(m.name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");   // igual que scripts/make_descuentos.py
const linkMedio = m => m.tipo !== "general" ? `<a href="descuentos/${slugM(m)}.html">Ver todos los descuentos de ${esc(m.name)} →</a>` : "";
const AYUDA = ["¿Dónde está más barata la yerba?", "¿Qué descuentos hay hoy?", "¿Cuánto sale una heladera?", "¿Qué es el tope de reintegro?"];
const chipsB = xs => `<div class="cchips">${xs.map(c => `<button type="button" class="chip" data-botask="${esc(c)}">${esc(c)}</button>`).join("")}</div>`;
const tiendas = pr => pr.stores.map(x => ST[x] ? ST[x].name : x[0].toUpperCase() + x.slice(1)).join(", ");
/* fecha de los precios: toda respuesta con precios de productos la dice, para que nadie crea que son de este momento */
function conFecha(r) {
  const hoyAR = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10), dias = Math.round((new Date(hoyAR) - new Date(D.updated)) / 864e5);
  const on = D.online_updated && D.online_updated !== D.updated ? `; los online, del ${fdm(D.online_updated)}` : "";
  return `${r}<div class="sub" style="margin-top:6px">${ic("calendar")} Precios de los locales del ${fdm(D.updated)}${on}.${dias >= 2 ? " Pueden haber cambiado." : ""}</div>`;
}
const DATOS = () => `Los precios de los locales son del <b>${fdm(D.updated)}</b> y salen de la <b>base oficial SEPA</b>, donde las cadenas informan sus precios.${D.online_updated ? ` Los de las tiendas online son del <b>${fdm(D.online_updated)}</b>.` : ""} Los descuentos de bancos y billeteras se revisaron el ${fdm(P.relevado)} y cada uno dice su fuente. Se actualiza todos los días. <a href="#nosotros-datos">Más sobre de dónde salen los precios</a>`;
/* preguntas frecuentes: van antes que todo porque usan palabras (tope, reintegro, comprar) que confundirían a la búsqueda */
const BOT_FAQ = [
  [/(que es|que significa|como funciona|no entiendo|explica).*(tope|reintegro|devolucion)|^(el |que )?(tope|reintegro)$/, () => `<b>Reintegro</b>: el descuento no se resta en la caja; te lo devuelven después, en tu cuenta o en el resumen de la tarjeta.<br><b>Tope</b>: es lo máximo que te devuelven. Ejemplo: 20% con tope de $ 10.000. Si gastás $ 50.000, te devuelven $ 10.000. Si gastás $ 100.000, te siguen devolviendo $ 10.000 (no $ 20.000). Por eso conviene no pasar de $ 50.000.<br>Cada descuento dice si es en la caja o con reintegro, y su tope. <a href="descuentos/">Ver los descuentos de hoy →</a>`],
  [/(son|estan) (de hoy|actualizad|al dia)|de (que dia|que fecha|cuando) son|cada cuanto|se actualiz|actualizan|de donde (sacan|salen|son)|son (confiables|reales|oficiales)|\bsepa\b/, DATOS],
  [/gratis|cobran|es pago|cuesta (usar|la pagina)|(hay que|tengo que) pagar (para|por) (usar|entrar)/, () => `Sí, SuperBarato es <b>gratis</b>. No hace falta registrarse para ver precios ni descuentos. Solo pedimos una cuenta si querés que te avisemos cuando baja un producto.`],
  [/(puedo|se puede) (comprar|pedir|encargar)( (aca|desde|en) (la |esta )?(pagina|web|app))?$|hacen (envios|delivery)|venden ustedes|me lo (traen|mandan)/, () => `No vendemos nada: <b>solo comparamos precios</b>. Para comprar, andá al súper o entrá a su tienda online. En la ficha de cada producto con precio online hay un botón para verlo en esa tienda.`],
  [/hablar con (alguien|una persona|un humano)|persona real|humano|contacto|contactar|(mail|correo|telefono|whatsapp) de (ustedes|superbarato)|queja/, () => `Soy un asistente automático. Para hablar con una persona, escribí a <a href="mailto:contacto@superbarato.com.ar">contacto@superbarato.com.ar</a> o dejá tu mensaje en <a href="#sugerencias">Sugerencias</a>.`],
  [/horario|a que hora|\b(abre|cierra|atiende)n?\b|esta abierto|direccion de|donde queda/, () => `No tenemos los horarios ni la dirección exacta de cada local. En el <a href="#mapa">Mapa</a> ves los comercios cerca tuyo; el horario está en la página de cada cadena.`],
  [/(cual|que) (es el )?(super|supermercado|comercio)( es)? (mas barato|mas economico|conviene)|(super|supermercado) mas (barato|economico)|canasta/, () => botCanasta()],
  [/que es (super ?barato|esta (pagina|web|app))|para que sirve|como funciona (la pagina|esto|esta pagina|super ?barato)/, () => `SuperBarato compara gratis los precios de ${D.stores.filter(s => !s.viejo).length} comercios (${esc(D.region || "tu zona")}) y los descuentos de bancos y billeteras, para que sepas dónde te conviene comprar. No vendemos nada. <a href="#como">Cómo funciona</a>`],
];
const BOT_TEMAS = [
  [/carrit|lista/, () => `<b>${ic("shopping-cart")} Mi carrito</b>: tocá el <b>+</b> de cualquier producto para sumarlo; si ya está, aparecen <b>− cantidad +</b>. Desde el carrito lo compartís por WhatsApp o correo. <a href="#carrito">Ir a mi carrito</a>`],
  [/(donde|que) conviene (mi |la |hacer la )?compra$|calcul|compar.*compra|mezcl/, () => `<b>${ic("chart-column")} Mi compra</b>: cargá productos (o traé tu carrito) y te muestra cuánto sale todo en cada comercio, mezclando dos, y el mejor día con tus medios de pago. <a href="#conviene">Abrir</a>`],
  [/medio|tarjeta mia|mis tarjetas|mis bancos/, () => `<b>${ic("credit-card")} Mis medios</b>: arriba a la derecha marcás tus bancos, billeteras y tarjetas, y te mostramos solo los descuentos que podés usar. <button class="linkbtn" data-medios>Elegir mis medios</button>`],
  [/ubicaci|cerca|barrio|localidad|gps/, () => `<b>${ic("map-pin")} Ubicación</b>: tocá «Elegí tu ubicación» debajo del logo. Podés usar el GPS o escribir tu barrio, y te mostramos los comercios cercanos y sus promos. <button class="linkbtn" data-ubic>Marcar mi ubicación</button>`],
  [/aviso|alerta|baje|bajo de precio|avisame/, () => `<b>${ic("bell")} Avisos</b>: en la ficha de un producto tocá «Avisarme si baja». Cuando baje, aparece una campanita arriba.`],
  [/sugerenc|reclam|idea|mejora/, () => `<b>${ic("message-circle")} Sugerencias</b>: tocá el globo de abajo a la derecha o <a href="#sugerencias">entrá acá</a>. Se publican después de revisarlas y todos pueden votarlas.`],
  [/oscuro|claro|tema|color de la pagina/, () => `Arriba tenés el botón <b>Modo Oscuro / Modo Claro</b> para cambiar los colores.`],
  [/vista|columna|lista de productos|iconos/, () => `En <a href="#buscar">Productos</a> el botón <b>«Ver»</b> cambia entre íconos grandes, íconos chicos o lista.`],
  [/de donde|datos|fuente|confiable|oficial/, DATOS],
  [/envio|online|delivery|a domicilio/, () => `Mostramos el precio <b>online</b> de cada cadena aparte del precio en el local. El envío se suma en <a href="#conviene">Mi compra</a>.`],
  [/oferta|2x1|3x2|2da|segunda unidad/, () => `En <a href="#ofertas">Ofertas</a> están todas las ofertas vigentes de los comercios (2x1, 2da al 70%, etc.). Al sumar una al carrito te avisa cuántas unidades llevar.`],
];
/* electro y hogar: van a su rubro, así «heladera» no trae desodorantes ni accesorios */
const ELEC = [[/heladera|freezer|frigobar/, "e-heladeras"], [/\btele\b|televisor|\btv\b|smart ?tv/, "e-tv"], [/lavarropa|secarropa/, "e-lavado"], [/aire acondicionado|\baires\b|\baire split|^aire$/, "e-aires"],
  [/microondas|horno electrico|anafe|cocina (a gas|electrica)/, "e-cocina"], [/ventilador|estufa|calefactor|caloventor|termotanque|radiador|calefon/, "e-clima"],
  [/licuadora|pava electrica|tostadora|cafetera|batidora|procesadora|aspiradora|minipimer|freidora|sandwichera/, "e-pequenos"], [/secador de pelo|planchita|afeitadora|depiladora/, "e-cuidado"], [/celular|auricular|notebook|parlante|tablet/, "e-tecno"]];
const filaProd = (p, b, porU) => `<div class="bprod">${prodImg(p, "li")}<div><button type="button" class="linkbtn" data-open="${p.id}"><b>${esc(p.name)}</b></button><br><b>${money(b.v)}</b> en ${esc(chanName(b.o.s, b.c))}${porU ? ` <span class="sub">(${unitTxt(p, b.v)})</span>` : ""}</div></div>`;
function botElectro(n, cat, re) {
  const cn = (D.cats.find(c => c.id === cat) || { name: "Electro y hogar" }).name, todos = D.products.filter(p => p.cat === cat), kw = (n.match(re) || [""])[0].replace(/s$/, "");
  if (!todos.length) return null;
  const ws = n.replace(/[¿?¡!.,]/g, " ").split(/\s+/).filter(w => w.length > 1 && !STOP.has(w) && !BOT_RELLENO.has(w) && !ELEC.some(([re]) => re.test(w)) && !/^(tele|smart|led|pulgadas|electrica|electrico|acondicionado|split)$/.test(w));
  const conPal = ws.length ? todos.filter(p => { const pn = nrm(p.name); return ws.every(w => pn.includes(w)); }) : todos;
  if (ws.length && !conPal.length) return null;   // «vanish para lavarropas»: no es un electro, que lo busque el buscador
  const pref = kw.length > 3 ? conPal.filter(p => nrm(p.name).includes(kw)) : [], hits = [...(pref.length ? pref : conPal)].sort((a, b) => best(a).v - best(b).v).slice(0, 3);
  return conFecha(`${esc(cn)}: lo más barato que encontré${ws.length ? ` de «${esc(ws.join(" "))}»` : ""}:${hits.map(p => filaProd(p, best(p))).join("")}
    <span class="sub">Tocá un producto para ver su precio en cada comercio.</span><br><a href="#c-${cat}">Ver los ${todos.length} productos de ${esc(cn)} →</a><div class="sub" style="margin-top:6px">${ic("tv")} ${esc(ENOTA)}</div>`);
}
/* una promo en palabras simples: cuánto, dónde, cómo se paga y hasta cuánto te devuelven */
function promoTxt(pr, conDias) {
  const caja = pr.reintegro === "en la caja", como = caja ? "Se descuenta en la caja" : pr.reintegro ? "Te lo devuelven después" : "Descuento";
  const tope = pr.tope ? `${como}, hasta ${money(pr.tope)}${pr.periodo_tope ? " por " + pr.periodo_tope : ""}` : `${como}, sin tope`;
  const dias = conDias ? ` · ${pr.dias.length === 7 ? "todos los días" : pr.dias.map(d => DIAS[d].toLowerCase()).join(", ")}` : "";
  return `<li><b>${pr.pct}%</b> en ${esc(tiendas(pr))} con <b>${esc(medioName(pr))}</b>${dias}${needs(pr).includes("jubilados") ? " (solo jubilados)" : ""}<br><span class="sub">${pagoIcon(pr)} Cómo pagar: ${esc(pagoTxt(pr) || "con el medio indicado")}. ${tope}.</span></li>`;
}
function botPromos(q, mios) {
  const n = nrm(q);
  let day = DIAS_N.findIndex(d => n.includes(d)); if (/manana/.test(n)) day = (HOY + 1) % 7; if (day < 0 && /hoy/.test(n)) day = HOY;
  const w = t => new RegExp("(^|[^a-z0-9])" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^a-z0-9]|$)").test(n);
  const sts = D.stores.filter(st => st.id === "dia" ? /(en|del|de|al) dia([^a-z]|$)|supermercados? dia|dia%/.test(n) : (w(nrm(st.name)) || w(st.id)));
  const corto = m => nrm(m.name).replace(/^(banco|tarjeta) /, "").replace(/ \(.*\)$/, "");
  // «ofertas en Carrefour» habla del súper, no de la Tarjeta Carrefour (salvo que diga «tarjeta»)
  const meds = P.medios.filter(m => m.id !== "todos" && m.id !== "credito" && (w(corto(m)) || (m.id.length > 3 && w(m.id))) && (/tarjeta/.test(n) || !sts.some(st => nrm(st.name) === corto(m))));
  if (sts.length && !meds.length && /oferta/.test(n) && !/descuent|banco|billetera|tarjeta/.test(n)) return botTienda(sts[0]);
  // un banco o billetera conocido que no tiene descuentos en esta zona (Cuenta DNI en CABA): decirlo, no mostrar todos
  const falta = !meds.length && !sts.length && (n.match(/cuenta dni|banco provincia|bapro|uala|brubank|naranja x|personal pay|mercado pago|galicia|santander|bbva|macro|nacion|banco ciudad|icbc|patagonia|supervielle|credicoop|hipotecario|comafi|prex|lemon|openbank|reba/) || [])[0];
  if (falta) return `En ${esc(zonaPromos())} no tengo descuentos cargados con «${esc(falta)}». <a href="descuentos/">Ver los descuentos que sí hay →</a>`;
  const queDia = day < 0 && /que dia|cuando|mejor dia|dia conviene/.test(n);
  if (day < 0 && !meds.length && !sts.length) day = HOY;
  const filtro = d => P.promos.filter(pr => pr.pct > 0 && (!mios || mineOk(pr)) && (d < 0 || pr.dias.includes(d)) && (!meds.length || meds.some(m => pr.medio === m.id || (pr.bancos || []).includes(m.id))) && (!sts.length || sts.some(st => pr.stores.includes(st.id))));
  const ps = filtro(day).sort((a, b) => b.pct - a.pct);
  const quien = [mios && MEDIOS ? "con tus medios de pago" : "", meds.length ? "con " + meds.map(m => m.name).join(" o ") : "", sts.length ? "en " + sts.map(x => x.name).join(" o ") : ""].filter(Boolean).join(" ");
  const cuando = day >= 0 ? (day === HOY ? "Hoy " + DIAS[day].toLowerCase() : "El " + DIAS[day].toLowerCase()) : "Esta semana";
  const links = `<br>${meds.slice(0, 2).map(linkMedio).filter(Boolean).join("<br>") || `<a href="descuentos/">Ver todos los descuentos de hoy →</a>`}<br><a href="#pagos" data-bir="pagos|${day < 0 ? HOY : day}|${sts.length === 1 ? sts[0].id : ""}">Ver el calendario de descuentos por día →</a>`;
  if (!ps.length) {
    const otros = day >= 0 ? [...new Set(filtro(-1).flatMap(pr => pr.dias))].sort().map(d => DIAS[d].toLowerCase()) : [];
    return `${cuando} no hay descuentos cargados ${esc(quien)}.${otros.length ? ` Otros días sí: <b>${otros.join(", ")}</b>.` : ""}${links}`;
  }
  const mejor = queDia ? `El mejor día es el <b>${ps[0].dias.length === 7 ? "que quieras (vale todos los días)" : DIAS[ps[0].dias[0]].toLowerCase()}</b>: ${ps[0].pct}% en ${esc(tiendas(ps[0]))}.<br>` : "";
  return `${mejor}${cuando} ${quien ? esc(quien) + " " : ""}hay <b>${ps.length} descuento${ps.length > 1 ? "s" : ""}</b>:<ul>${ps.slice(0, 5).map(pr => promoTxt(pr, day < 0)).join("")}</ul>${ps.length > 5 ? `<span class="sub">Y ${ps.length - 5} más.</span> ` : ""}<span class="sub">Antes de pagar, mirá las condiciones: algunos productos no entran.</span>${links}`;
}
/* «¿qué ofertas hay en Carrefour?»: las ofertas del súper (2x1, 2da unidad) y los descuentos de pago de hoy ahí */
function botTienda(st) {
  const nof = D.products.some(p => !esE(p) && p.offers.some(o => o.s === st.id && (o.promo || o.promoo))), hoy = P.promos.filter(pr => pr.pct > 0 && pr.dias.includes(HOY) && pr.stores.includes(st.id) && !needs(pr).length).sort((a, b) => b.pct - a.pct), dh = DIAS[HOY].toLowerCase();
  return (nof ? `En <b>${esc(st.name)}</b> hay productos en oferta (2x1, segunda unidad, precio rebajado). <a href="#ofertas" data-bir="ofertas|${st.id}">Ver las ofertas de ${esc(st.name)} →</a><br>` : `En <b>${esc(st.name)}</b> no tenemos ofertas de productos cargadas ahora.<br>`)
    + (hoy.length ? `Además, hoy ${dh} hay ${hoy.length} descuento${hoy.length > 1 ? "s" : ""} pagando con bancos o billeteras:<ul>${hoy.slice(0, 3).map(pr => promoTxt(pr)).join("")}</ul>` : `Hoy ${dh} no hay descuentos de bancos o billeteras cargados ahí.<br>`)
    + `<a href="#pagos" data-bir="pagos|${HOY}|${st.id}">Ver los descuentos de ${esc(st.name)} por día →</a>`;
}
/* «¿cuál es el súper más barato?»: depende de la compra; con la canasta básica se ve en números */
function botCanasta() {
  const items = canasta(), rk = rankAll(items, HOY).filter(b => !b.miss.length).slice(0, 3);
  const intro = `Depende de lo que compres y de cómo pagues: un súper puede tener la yerba más barata y la carne más cara.`;
  if (!rk.length) return `${intro} Cargá tu compra en <a href="#conviene">Mi compra</a> y te digo dónde sale menos.`;
  return conFecha(`${intro} Con una <b>canasta básica de ${items.length} productos</b>, hoy sale menos en:<ul>${rk.map(b => `<li><b>${money(b.total)}</b> en ${esc(chanName(b.sid, b.c))}</li>`).join("")}</ul><span class="sub">${MEDIOS ? "Con tus medios de pago." : "Sin descuentos de bancos (no elegiste tus medios de pago)."}</span><br><button type="button" class="linkbtn" data-canasta>Ver la canasta producto por producto →</button><br>Para tu propia compra, sumá productos al carrito y abrí <a href="#conviene">Mi compra</a>.`);
}
/* productos que pide: los más baratos de la búsqueda. Si se miden igual (kg, litros), se ordenan por precio por kilo
   o litro, que es lo justo entre paquetes de distinto tamaño; si no, por precio. Primero los que tienen todas las palabras. */
let ULT = null;   // auditoría 18/12 · S8: la última búsqueda de productos, para «¿y en Coto?» o «¿y más barato?»
async function botProductos(q, calidad) {
  const q2 = nrm(q).replace(/(\d),(\d)/g, "$1.$2");
  // S8: «2 kilos de azúcar» o «3 leches» es lo que vas a llevar, no el tamaño del paquete
  const cm = q2.match(/(?:^|\s)(\d+)\s+(?:(kilos?|kg|litros?|unidades|paquetes)\s+de\s+)?(?!(?:kilos?|kgs?|k|gr?s?|gramos?|litros?|lts?|l|ml|cc|unidad(?:es)?|un|u|x|pulgadas|de)\b)[a-zñ]{3}/),
    cant = cm ? +cm[1] : 0, cu = cm && /^[kl]/.test(cm[2] || "") ? (cm[2][0] === "k" ? "kg" : "l") : "", nums = (q2.match(/\d+(\.\d+)?/g) || []).filter(x => !cm || x !== cm[1]);
  const words = q2.replace(/[¿?¡!,]/g, " ").replace(/(^|\s)\.|\.(\s|$)/g, " ").split(/\s+/).filter(w => w.length > 1 && !/^\d/.test(w) && !STOP.has(w) && !BOT_RELLENO.has(w));
  if (!words.length) return null;
  const r = await buscarProm(words.join(" "), false), que = `«${esc(words.join(" "))}»`, ver = `<a href="#buscar" data-botq="${esc(words.join(" "))}">`;
  let ps = r.ids.slice(0, 60).map(id => BY[id]).filter(p => p && !esE(p));
  if (!ps.length) return `No encontré ${que} en los comercios que comparamos. Probá con otra palabra o sin la marca. ${ver}Buscar en Productos</a>`;
  const nom = p => nrm(p.name).replace(/(\d),(\d)/g, "$1.$2"), raiz = w => (w.length > 4 ? w.replace(/(es|s)$/, "") : w);
  const todas = ps.filter(p => words.every(w => nom(p).includes(raiz(w)))); if (todas.length) ps = todas;
  const sinX = ps.filter(p => !words.some(w => !q2.includes("sin " + w) && nom(p).includes("sin " + raiz(w)))); if (sinX.length) ps = sinX;   // S8: «azúcar» no es «sin azúcar»
  const conNum = ps.filter(p => nums.every(x => new RegExp(`(^|[^\\d.])${x.replace(".", "\\.")}([^\\d]|$)`).test(nom(p)))); if (nums.length && conNum.length) ps = conNum;
  const cuenta = {}; for (const p of ps) if (perUnit(p, 1)) cuenta[p.bu] = (cuenta[p.bu] || 0) + 1;
  const u = Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a])[0], porU = u && cuenta[u] >= ps.length * 0.6;
  let lista = porU ? ps.filter(p => p.bu === u && perUnit(p, 1)) : ps;
  if (calidad) lista = lista.filter(p => p.offers.length >= 5);   // "buena": de las que se venden en muchos comercios
  const val = p => { const v = best(p).v; return porU ? perUnit(p, v) : v; };
  const ord = [...lista].sort((a, b) => val(a) - val(b)), hits = ord.slice(0, 3);
  if (!hits.length) return null;
  ULT = { q: words.join(" "), ps: ord, porU, i: 3 };
  const b0 = best(hits[0]), tot = !cant ? 0 : !cu ? cant * b0.v : porU && u === cu ? cant * perUnit(hits[0], b0.v) : 0;
  const intro = (r.fix ? `Busqué «${esc(r.fix)}», que se parece a lo que escribiste. ` : "")
    + (calidad ? "No tenemos calificaciones de calidad, así que no puedo decirte cuál es mejor. Te muestro las más baratas entre las que se venden en muchos comercios (suelen ser las más conocidas):" : porU ? `Lo más barato de ${que}, comparando el precio por ${UNIT[u]} (así es justo entre paquetes de distinto tamaño):` : `Lo más barato de ${que}:`);
  return conFecha(`${intro}${hits.map(p => filaProd(p, best(p), porU)).join("")}${tot ? `Para ${cant} ${cu ? (cu === "kg" ? "kilos" : "litros") : cant > 1 ? "unidades" : "unidad"} del primero: <b>${money(tot)}</b>${cu ? ` (a ${unitTxt(hits[0], b0.v)})` : ""}.<br>` : ""}<span class="sub">Tocá un producto para ver su precio en cada comercio.</span><br>${ver}Ver todos los resultados →</a>`);
}
/* S8: repreguntas sobre la última búsqueda. «¿y en Coto?»: lo más barato de eso en ese comercio */
function botEnTienda(st) {
  const f = new Set([st.id]), k = ([p, b]) => (ULT.porU ? perUnit(p, b.v) : b.v), xs = ULT.ps.map(p => [p, best(p, f)]).filter(x => x[1]).sort((a, b) => k(a) - k(b)).slice(0, 3);
  if (!xs.length) return `En <b>${esc(st.name)}</b> no encontré «${esc(ULT.q)}» entre los productos que comparamos.`;
  return conFecha(`«${esc(ULT.q)}» en <b>${esc(st.name)}</b>, lo más barato:${xs.map(([p, b]) => filaProd(p, b, ULT.porU)).join("")}`);
}
/* «¿y más barato?»: los que se mostraron ya eran los más baratos; se ofrecen los que siguen */
function botSiguen() {
  const xs = ULT.ps.slice(ULT.i, ULT.i + 3); ULT.i += 3;
  return xs.length ? conFecha(`Los que te mostré ya son los más baratos de «${esc(ULT.q)}» que encontramos. Les siguen:${xs.map(p => filaProd(p, best(p), ULT.porU)).join("")}`) : `No hay más resultados de «${esc(ULT.q)}».`;
}
/* el producto que la persona está mirando (ficha abierta): para no tener que escribir su nombre */
const botCtx = () => (openProduct.id && !$("#drawer").hidden && BY[openProduct.id]) || null;
function botDeProducto(p, n) {
  // auditoría 18/12 · S1: la misma regla que la ficha (candidatos, js/app.js): sin precios por bulto ni de más de 3 días
  let ofs = candidatos(p);
  if (!ofs.length) ofs = p.offers.flatMap(o => allChans(o).map(c => ({ o, c, v: price1(o, c) }))).sort((a, b) => a.v - b.v);   // solo hay precios por bulto
  const blt = x => (bultoDe(x.o, x.c) ? ` <span class='sub'>(c/u llevando el bulto de ${x.o.bulto})</span>` : viejo(x.o, x.c) ? " <span class='sub'>(precio desactualizado)</span>" : "");
  if (!ofs.length) return `De <b>${esc(p.name)}</b> no tenemos precios ahora.`;
  const lo = ofs[0], hi = ofs.reduce((a, x) => (x.v > a.v ? x : a)), nom = `<b>${esc(p.name)}</b>`;
  if (/descuent|promo|tarjeta|banco|billetera|pagando/.test(n)) {
    if (!MEDIOS) return conFecha(`Los descuentos de bancos y billeteras los sumo solo si elegís tus medios de pago (puede que no tengas esa tarjeta). Sin descuentos, ${nom} está a ${money(lo.v)} en ${esc(chanName(lo.o.s, lo.c))}${blt(lo)}. <button type="button" class="linkbtn" data-medios>Elegir mis medios</button>`);   // auditoría 18/12 · S2
    let mj = null; for (const { o, c, v } of ofs) { const pay = payDiscount(o.s, HOY, c, v, true, base(o, c), [{ p, qty: 1, o, lc: { total: v } }]); if (pay.promo && (!mj || v - pay.disc < mj.v)) mj = { o, c, v: v - pay.disc, pay }; }
    if (!mj) return conFecha(`Hoy no encontré descuentos de pago para ${nom} con tus medios. Lo más barato es ${money(lo.v)} en ${esc(chanName(lo.o.s, lo.c))}${blt(lo)}.`);
    return conFecha(`Pagando hoy, ${nom} te queda en <b>${money(mj.v)}</b> en ${esc(chanName(mj.o.s, mj.c))} con ${esc(medioName(mj.pay.promo))}.`);
  }
  if (/ahorr|diferencia|cuanto (me )?sale|caro/.test(n)) {
    if (ofs.length < 2) return conFecha(`${nom} tiene un solo precio para comparar hoy: ${money(lo.v)} en ${esc(chanName(lo.o.s, lo.c))}${blt(lo)}.`);
    const ah = hi.v - lo.v;
    return conFecha(`${nom}: lo más barato es ${money(lo.v)} en ${esc(chanName(lo.o.s, lo.c))}${blt(lo)} y lo más caro ${money(hi.v)} en ${esc(chanName(hi.o.s, hi.c))}. Comprándolo en el más barato ahorrás <b>${money(ah)}</b> (${Math.round(ah / hi.v * 100)}%) por unidad, sin contar descuentos de pago.`);
  }
  return conFecha(`${nom} está más barato en:<ul>${ofs.slice(0, 3).map(x => `<li><b>${money(x.v)}</b> en ${esc(chanName(x.o.s, x.c))}${blt(x)}</li>`).join("")}</ul>${unitTxt(p, lo.v) ? `<span class="sub">${unitTxt(p, lo.v)}</span>` : ""}`);
}
/* "¿qué súper me conviene para esta lista?": la de ¿Dónde conviene? si estás ahí; si no, el carrito */
function botLista() {
  const enPlan = location.hash === "#conviene" && Object.keys(PLAN).length, src = enPlan ? PLAN : LISTA;
  const items = Object.entries(src).map(([id, qty]) => ({ p: BY[id], qty })).filter(x => x.p);
  if (!items.length) return `Tu ${enPlan ? "lista" : "carrito"} está vacío. Sumá productos con el <b>+</b> y te digo dónde conviene. <a href="#conviene">Abrir Mi compra</a>`;
  const rk = rankAll(items, HOY).filter(b => b.lines.length >= Math.ceil(items.length * 0.7)).slice(0, 3);   // con poca cobertura no compite
  if (!rk.length) return `Ningún comercio tiene la mayoría de tus ${items.length} productos. Mirá el detalle en <a href="#conviene">Mi compra</a>, donde se puede mezclar comercios.`;
  return conFecha(`Para tus ${items.length} productos, hoy:<ul>${rk.map(b => `<li><b>${money(b.total)}</b> en ${esc(chanName(b.sid, b.c))}${b.miss.length ? ` <span class="sub">(le faltan ${b.miss.length})</span>` : ""}</li>`).join("")}</ul><span class="sub">${MEDIOS ? "Con tus medios de pago." : "Sin descuentos de pago (no elegiste tus medios)."}</span> <a href="#conviene">Ver el detalle y mezclar comercios</a>`);
}
/* "comparame X y Y": busca cada uno y los manda a Comparar */
async function botComparar(q, n) {
  const ctx = botCtx(), partes = n.replace(/^.*?compar(a|á)?(me|r)?( los| las| el| la)?/, "").split(/\s+(?:y|vs|contra|con|o)\s+|,/).map(x => x.trim()).filter(x => x.length > 2 && !/^(estos|estas|esos|dos|productos?)$/.test(x));
  const ids = [];
  if (ctx) ids.push(ctx.id);
  for (const t of partes.slice(0, 4)) { const r = await buscarProm(t, false); if (r.ids[0] && !ids.includes(r.ids[0])) ids.push(r.ids[0]); }
  if (ids.length) { CMP = [...new Set([...ids, ...CMP])].slice(0, 4); LS.set(PK("cs_cmp"), CMP); cmpBar(); }
  if (CMP.length >= 2) return `Listo: tenés ${CMP.length} productos para comparar (${CMP.map(id => esc(BY[id] ? BY[id].name : "")).join(", ")}). <a href="#comparar">Ver la comparación</a>, con precio por kilo o litro.`;
  return `Para comparar necesito dos productos. Abrí uno y tocá «Comparar», o escribime por ejemplo «comparame yerba playadito y yerba taragüí».`;
}
/* "agregá yerba al carrito": muestra opciones y solo agrega si la persona toca el botón */
async function botAgregar(n) {
  const t = n.replace(/^(agrega|agregame|suma|sumame|pone|poneme|anota|anotame|quiero agregar|sumar|agregar)\s+/, "").replace(/\s+(al|a mi|en mi|en el|a la)\s+(carrito|lista|compra)\b.*$/, "").replace(/\b(un|una|unos|unas|el|la|los|las|\d+)\b/g, " ").trim();
  if (t.length < 3) return "¿Qué producto querés agregar? Por ejemplo: «agregá yerba al carrito».";
  const r = await buscarProm(t, false), ps = r.ids.slice(0, 4).map(id => BY[id]).filter(Boolean);
  if (!ps.length) return `No encontré «${esc(t)}». Probá con otra palabra.`;
  return `Elegí cuál agregar a tu carrito (no agrego nada hasta que toques el botón):${ps.map(p => { const b = best(p); return `<div class="bprod">${prodImg(p, "li")}<div><button type="button" class="linkbtn" data-open="${p.id}"><b>${esc(p.name)}</b></button><br>${money(b.v)} en ${esc(chanName(b.o.s, b.c))}<br><button type="button" class="btn sm sec" data-add="${p.id}">+ Agregar al carrito</button></div></div>`; }).join("")}`;
}
/* "¿hay algo parecido más barato?" con la ficha abierta: los parecidos que salen menos por kilo o litro */
function botParecidos(p) {
  const alt = alternativas(p);
  if (!alt.length) return `No encontré productos parecidos a <b>${esc(p.name)}</b> que salgan menos por kilo o litro. Puede que ya sea de los más baratos de su tipo.`;
  return conFecha(`Parecidos a <b>${esc(p.name)}</b> que salen menos por kilo o litro (ojo: la marca y la calidad pueden ser distintas):${alt.map(({ q, b, ah }) => `<div class="bprod">${prodImg(q, "li")}<div><button type="button" class="linkbtn" data-open="${q.id}"><b>${esc(q.name)}</b></button><br>${money(b.v)} en ${esc(chanName(b.o.s, b.c))} · <span class="sub">${unitTxt(q, b.v)}, ${ah}% menos</span></div></div>`).join("")}`);
}
function botFormas(q) {
  const n = nrm(q), f = Object.values(P.formas_pago).find(f => { const t = nrm(f.t); return (/modo/.test(n) && /modo/.test(t)) || (/nfc|contactless|celular/.test(n) && /nfc/.test(t)) || (/qr/.test(n) && /qr de la billetera/.test(t)); });
  return f ? `<b>${f.i} ${esc(f.t)}</b>: ${esc(f.d)}` : null;
}
/* enlaces del asistente que además eligen el comercio o el día en la sección a la que llevan */
document.getElementById("chm").addEventListener("click", e => {
  const a = e.target.closest("[data-bir]"); if (!a) return;
  const [v, x, y] = a.dataset.bir.split("|");
  if (v === "ofertas") { S.ostore = x || ""; S.opage = 1; }
  if (v === "pagos") { S.pday = +x; S.pstore = y || ""; }
  if (location.hash === "#" + v) setTimeout(route);
}, true);
async function botResponder(q) {
  const n = nrm(q).trim().replace(/[¿?¡!]/g, "");
  if (!n) return "";
  if (!D || !D.products) return "Todavía estoy cargando los precios. Probá de nuevo en unos segundos.";
  if (/^(hola|buenas|buen dia|buenas tardes|buenas noches|hey|que tal)\b/.test(n) && n.length < 20) return `¡Hola! Preguntame lo que quieras sobre precios y descuentos. Por ejemplo:${chipsB(AYUDA)}`;
  if (/gracias|genial|buenisimo/.test(n) && n.length < 25) return "¡De nada! Si necesitás algo más, preguntame.";
  for (const [re, f] of BOT_FAQ) if (re.test(n)) return f();
  if (/(como|que es).*(pago|pagar|modo|qr|nfc|contactless)|pagar con (qr|nfc|el celular)/.test(n)) { const r = botFormas(q); if (r) return r; }
  if (/compar(a|á|ame|ar)\b|comparame|\bvs\b/.test(n)) return botComparar(q, n);
  if (/^(agrega|agregame|suma|sumame|pone|poneme|anota|anotame|quiero agregar|sumar|agregar)\b/.test(n)) return botAgregar(n);
  if (/\b(lista|carrito|compra)\b/.test(n) && /(conviene|super|supermercado|donde|cual|mas barat|cuanto)/.test(n) && !/como (armo|hago|uso)/.test(n)) return botLista();
  // la ficha de un producto abierta: "¿dónde está más barato?", "¿cuánto ahorro?", "¿tiene descuento?" se refieren a ese
  const ctx = botCtx(), sinNombre = !n.split(/\s+/).some(w => w.length > 2 && !STOP.has(w) && !BOT_RELLENO.has(w) && !/^(este|esta|esto|aca|ahi|producto|descuento|descuentos|promo|promos|ahorro|tiene|tarjeta|tarjetas|banco|pagando|diferencia|caro)$/.test(w));
  if (ctx && /parecid|equivalent|alternativ|reemplaz|algo (mas )?barato|otra marca/.test(n)) return botParecidos(ctx);
  if (ctx && (sinNombre || /\b(este|esta|esto|aca)\b/.test(n))) return botDeProducto(ctx, n);
  // S8: repreguntas («¿y en Coto?», «¿y más barato?») y otra provincia nombrada
  const r0 = n.replace(/^y\s+/, "").replace(/^(en|del?|al)\s+(el\s+|la\s+)?/, ""), stY = ULT && r0 !== n && D.stores.find(x => r0 === nrm(x.name) || r0 === x.id);
  if (stY) return botEnTienda(stY);
  if (ULT && /^(y )?(algo |alguno |alguna )?mas barat[oa]s?$|^y (otros?|otras?)$/.test(n)) return botSiguen();
  const B = /^AR-[BC]$/, pv = PROVINCIAS.find(x => x.code !== PROV && !(B.test(PROV) && B.test(x.code)) && new RegExp(`\\b(en|de|para) (la provincia de )?${nrm(x.name)}\\b`).test(n));
  if (pv) return `Estás viendo los precios y descuentos de <b>${esc(provCorto(PROV) || D.region)}</b>. Para ver los de ${esc(pv.name)}, cambiá la provincia. <button type="button" class="linkbtn" data-provbot>Cambiar de provincia</button>`;
  const mios = /\b(mi|mis)\b.*(tarjeta|banco|medio|billetera|cuenta)|\btengo\b|puedo aprovechar|me corresponde/.test(n);
  const promoQ = /descuent|promo|reintegro|beneficio|banco|billetera|tarjeta|cuenta dni|mercado pago|modo|jubilad|que dia|dia conviene|ofertas? (tengo|hay)/.test(n) && !/carrit|mis medios$/.test(n);
  if (promoQ && mios && !MEDIOS) return `Para decirte qué descuentos podés usar necesito saber tus medios de pago (bancos, billeteras, tarjetas). <button type="button" class="linkbtn" data-medios>Elegir mis medios</button> Mientras tanto, estos son todos los de hoy:<br>${botPromos(q.replace(/mis?|tengo/gi, " "))}`;
  if (promoQ) return botPromos(q, mios);
  for (const [re, cat] of ELEC) if (re.test(n)) { const r = botElectro(n, cat, re); if (r) return r; }
  if (/\b(asado|vacio|bifes?|matambre|costillas?|cuadril|entrana|osobuco|colita|peceto|nalga|lomo|carne picada|carne vacuna|carne de vaca|kilo de carne|carniceria)\b/.test(n) && !/milanes|medallon|hamburgues|aderezo|carbon|sal |condimento|chimichurri/.test(n)) {
    const w = (n.match(/asado|vacio|bifes?|matambre|costillas?|cuadril|entrana|osobuco|colita|peceto|nalga|lomo|carne/) || ["carne"])[0];
    return `Por ahora no tenemos precios de cortes de carne fresca, como asado, vacío o bifes. Sí comparamos milanesas, hamburguesas, fiambres y otros productos envasados. <a href="#buscar" data-botq="${esc(w)}">Buscar productos con «${esc(w)}»</a>`;
  }
  for (const [re, f] of BOT_TEMAS) if (re.test(n)) return f();
  const st = D.stores.find(x => n === nrm(x.name) || n === x.id);
  if (st) return botTienda(st);
  if (ctx && /barat|conviene|ahorr|donde/.test(n) && sinNombre) return botDeProducto(ctx, n);
  return (await botProductos(q, /calidad|buena|bueno|mejor|recomend/.test(n))) || `No estoy seguro de haber entendido. Probá con una pregunta corta, por ejemplo:${chipsB(AYUDA)}También puedo explicarte cómo usar la página: carrito, mis medios de pago, ubicación y avisos.`;
}
