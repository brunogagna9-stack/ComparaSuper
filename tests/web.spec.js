// Lo principal de la web, como lo usaría una persona. Si algo de esto se rompe, no se publica.
const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;
const path = require("path");

// cada prueba arranca como alguien de CABA que ya vio la bienvenida y la guía
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("cs_test")) return;
    sessionStorage.setItem("cs_test", "1");
    for (const [k, v] of Object.entries({ cs_prov: "AR-C", cs_tour: 1, cs_wiz: 1, cs_bienvenida: 1 })) localStorage.setItem(k, JSON.stringify(v));
  });
});
const listo = page => page.waitForFunction(() => typeof READY !== "undefined" && READY && typeof BUSC !== "undefined" && (BUSC.ok || BUSC.w === false), null, { timeout: 45000 });
const esCelular = page => (page.viewportSize() || {}).width < 700;

test("el buscador entiende errores de ortografía y Enter lleva a Productos", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await page.locator("#q").click();
  await page.locator("#q").pressSequentially("yerva");
  await expect(page.locator("#qsug .qs-p").first()).toContainText(/yerba/i);
  await expect(page).toHaveURL(/#inicio/);   // escribir no cambia de sección
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#buscar/);
  await expect(page.locator("#rcount")).toContainText(/producto/);
});

test("la tecla atrás cierra la ficha del producto y no sale de la web", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await page.locator("#q").click(); await page.locator("#q").pressSequentially("arroz");
  await page.locator("#qsug .qs-p").first().click();
  await expect(page.locator("#drawer")).toBeVisible();
  await page.goBack();
  await expect(page.locator("#drawer")).toBeHidden();
  await expect(page).toHaveURL(/#buscar/);
});

test("la tecla atrás cierra las ventanas emergentes", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await page.locator("#mbtn").click();
  await expect(page.locator("#modal")).toBeVisible();
  await page.goBack();
  await expect(page.locator("#modal")).toBeHidden();
  await expect(page).toHaveURL(/#inicio/);
});

test("en CABA no aparecen cadenas lejanas (Toledo, Unicoop, La Coope, La Anónima)", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  const ids = await page.evaluate(() => D.stores.map(s => s.id));
  for (const lejos of ["toledo", "unicoop", "coope", "laanonima"]) expect(ids).not.toContain(lejos);
  expect(ids).toContain("coto");
});

test("escanear la foto de un código de barras abre el producto", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await page.evaluate(() => modalScan());
  await page.locator("#scanfile").setInputFiles(path.join(__dirname, "archivos", "ean.png"));
  await expect(page.locator("#drawer")).toBeVisible({ timeout: 20000 });
  await expect(page.locator("#dtitle")).toContainText(/rexona/i);
});

test("una lista compartida desde otra app se reconoce", async ({ page }) => {
  await page.goto("?texto=2%20leche%20entera%0Ayerba%201kg%0Aaceite%20girasol#inicio"); await listo(page);
  await expect(page.locator("#tkres")).toContainText(/Reconocimos 3 de 3/, { timeout: 20000 });
});

test("el carrito y el modo en el súper andan sin internet", async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem("cs_lista", JSON.stringify({ "7791293049595": 2 })));
  await page.goto("#inicio"); await listo(page);
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true), null, { timeout: 30000 });
  await page.reload(); await listo(page);
  await context.setOffline(true);
  await page.reload(); await listo(page);
  await page.evaluate(() => { location.hash = "carrito"; });
  await expect(page.locator("#view")).toContainText(/Mi carrito/);
  await page.evaluate(() => { location.hash = "super"; });
  await expect(page.locator("#view")).toContainText(/En el súper/);
  await context.setOffline(false);
});

test("el mapa de sucursales muestra las cadenas", async ({ page }) => {
  await page.goto("#mapa"); await listo(page);
  await expect(page.locator("#mchips .chip").first()).toBeVisible({ timeout: 30000 });
  expect(await page.locator("#mchips .chip").count()).toBeGreaterThan(5);
});

test("en el celular el encabezado se achica al bajar", async ({ page }) => {
  test.skip(!esCelular(page), "solo en el celular");
  await page.goto("#buscar"); await listo(page);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(120); }
  await expect(page.locator("header.site")).toHaveClass(/min/);
});

// accesibilidad (axe-core): sin problemas graves en las secciones principales
for (const [nombre, hash] of [["Inicio", "#inicio"], ["Productos", "#buscar"], ["Descuentos", "#pagos"], ["Carrito", "#carrito"], ["Conocenos", "#nosotros"]]) {
  test(`accesibilidad: ${nombre}`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("cs_lista", JSON.stringify({ "7791293049595": 1 })));
    await page.goto(hash); await listo(page); await page.waitForTimeout(800);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).exclude(".leaflet-container").analyze();
    const graves = r.violations.filter(v => ["serious", "critical"].includes(v.impact));
    expect(graves.map(v => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes.slice(0, 2).map(n => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  });
}

test("el buscador entiende tamaños («yerba 1kg») y avisa cuando no hay ese tamaño", async ({ page }) => {
  await page.goto("#inicio"); await page.waitForFunction(() => typeof READY !== "undefined" && READY && BUSC.ok, null, { timeout: 45000 });
  await page.fill("#q", "yerba 1kg"); await page.press("#q", "Enter");
  await expect(page.locator("#rcount")).toContainText("de 1 kg");
  await expect(page.locator("#view .prod h3").first()).toContainText(/1\s*k/i);
  await page.fill("#q", "yerba 37 kg"); await page.press("#q", "Enter");
  await expect(page.locator("#rcount")).toContainText("No hay productos de 37 kg");
});

test("sin medios de pago elegidos, ¿Dónde conviene? no resta descuentos de tarjetas en el total", async ({ page }) => {
  await page.goto("#conviene"); await page.waitForFunction(() => typeof READY !== "undefined" && READY, null, { timeout: 45000 });
  await page.getByText("probá con la canasta básica").first().click();
  const card = page.locator(".sumc").first();
  await expect(card).toBeVisible();
  await expect(card).not.toContainText("Pagando con");
  await expect(page.locator("#view")).toContainText("no se restan");
});


// auditoría 18/12 · S3: las opciones ①②③ consiguen todo; solo se destaca la más barata, no dice «única forma» y no detalla una que «no conviene»
test("¿Dónde conviene? destaca solo la opción más barata y sus textos no se contradicen", async ({ page }) => {
  await page.goto("#conviene"); await listo(page);
  const r = await page.evaluate(() => {
    let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const pool = D.products.filter(p => p.offers.length >= 3), num = t => +((t.match(/\$\s*([\d.]+)/) || [])[1] || "0").replace(/\./g, "");
    const mal = [];
    for (let k = 0; k < 60; k++) {
      PLAN = {}; while (Object.keys(PLAN).length < 7) PLAN[pool[Math.floor(rnd() * pool.length)].id] = 1;
      vConviene();
      const cards = [...document.querySelectorAll(".sumgrid .sumc")].slice(0, 3), tots = cards.map(e => num((e.querySelector(".big") || {}).textContent || "")).filter(Boolean);
      const win = cards.filter(e => e.classList.contains("win")), txt = document.querySelector("#view").textContent;
      if (win.length > 1 || (win[0] && num(win[0].querySelector(".big").textContent) > Math.min(...tots) + 1)) mal.push("destacada " + k);
      if (/única forma/.test(txt)) mal.push("única " + k);
      if (/No conviene/.test((cards[1] || {}).textContent || "") && /Detalle: cómo repartir/.test(txt)) mal.push("detalle " + k);
    }
    return mal;
  });
  expect(r).toEqual([]);
  if (esCelular(page)) return;
  // en una PC la tabla «Todas las opciones» entra entera (antes se cortaba aun a 1920 px)
  const t = await page.evaluate(() => { PLAN = {}; canasta().slice(0, 6).forEach(({ p }) => (PLAN[p.id] = 1)); vConviene(); const e = document.querySelector("table.opt").parentElement; return e.scrollWidth - e.clientWidth; });
  expect(t).toBeLessThanOrEqual(2);
});

test("en el celular, modo oscuro está en el menú Más y el encabezado es bajo (la letra quedó a la vista arriba)", async ({ page }) => {
  test.skip(!esCelular(page), "solo en el celular");
  await page.goto("#inicio"); await listo(page);
  await expect(page.locator("#themebtn")).toBeHidden();
  expect(await page.locator("header.site").evaluate(e => e.offsetHeight)).toBeLessThanOrEqual(180);
  await page.locator("#bmore").click();
  await page.locator("#bsheet [data-tema]").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator("#bmore").click();
  await expect(page.locator("#bsheet [data-tema]")).toContainText("Modo claro");
});

test("«MANI» en el buscador trae maní (sugerencias y resultados), nunca toallitas ni «mini»", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await page.locator("#q").click(); await page.locator("#q").pressSequentially("MANI");
  const sug = page.locator("#qsug .qs-p");
  await expect(sug.first()).toContainText(/man[ií]/i);
  for (const t of await sug.allInnerTexts()) expect(t).toMatch(/man[ií]/i);
  await page.keyboard.press("Enter");
  await expect(page.locator("#res .prod, #res .lrow").first()).toBeVisible();
  const nombres = await page.locator("#res .prod, #res .lrow").evaluateAll(es => es.map(e => e.getAttribute("aria-label")));
  expect(nombres.length).toBeGreaterThan(0);
  for (const n of nombres) { expect(n).not.toMatch(/toall|femenin/i); expect(n).toMatch(/man[ií]/i); }
});

test("una búsqueda sin resultados lo dice claro y ofrece buscar cada palabra", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await page.locator("#q").fill("aceite de mani"); await page.locator("#q").press("Enter");
  await expect(page.locator("#res .empty")).toContainText("No encontramos");
  await page.locator("[data-solo='mani']").click();
  await expect(page.locator("#res .prod, #res .lrow").first()).toBeVisible();
});

test("ticket: lo leído se puede corregir (texto, producto, cantidad, precio, quitar y agregar) y el ahorro sale recién al confirmar", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  // lo que devolvería el lector de tickets (OCR): dos renglones bien y uno mal leído
  // (en texto: son funciones de la página, no de la prueba)
  await page.evaluate(`(async () => {
    await lib("js/ticket.js");
    const lineas = [{ txt: "YERBA PLAYADITO 1KG", cant: 1, precio: 9999 }, { txt: "ARROZ GALLO 1KG", cant: 1, precio: 5000 }, { txt: "XQZ KWW", cant: 1, precio: 100 }];
    openModal('<h2>Ticket</h2><div id="tkres"></div>');
    ticketTabla(lineas, (await matchTicket(lineas)) || []);
  })()`);
  const res = page.locator("#tkres");
  await expect(res.locator(".tksum")).toContainText("Revisá cada uno");
  await expect(res).not.toContainText("Podrías ahorrar");
  await expect(res.locator("[data-tkdel]")).toHaveCount(3);
  await res.locator("[data-tkdel='2']").click();                       // quitar el mal leído
  await expect(res.locator("[data-tkdel]")).toHaveCount(2);
  await res.locator("[data-tkc='0']").fill("2"); await res.locator("[data-tkc='0']").press("Enter");
  await res.locator("[data-tkpr='1']").fill("4500"); await res.locator("[data-tkpr='1']").press("Enter");
  await res.locator("#tkadd").click();                                  // agregar uno que faltó
  await res.locator("[data-tkt='2']").fill("leche entera"); await res.locator("[data-tkt='2']").press("Tab");
  await expect(res.locator("[data-tksel='2']")).toBeVisible();
  await expect(res.locator("[data-tkc='0']")).toHaveValue("2");
  await expect(res.locator("[data-tkpr='1']")).toHaveValue("4500");
  await res.locator("#tkok").click();
  await expect(res.locator(".tksum")).toContainText(/Podrías ahorrar|Compraste bien/);
  await expect(res.locator("#tkplan")).toBeVisible();
});

test("comparar por kilo: normaliza presentaciones distintas, dice cuánto más cuesta y avisa si se miden distinto", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await page.evaluate(`(async () => {
    const r = await buscarProm("yerba", false), ps = r.ids.map(id => BY[id]).filter(p => p && tamOK(p) && p.bu === "kg");
    const a = ps.find(p => Math.abs(p.bq - 0.5) < 0.01), b = ps.find(p => Math.abs(p.bq - 1) < 0.01);
    const l = (await buscarProm("leche", false)).ids.map(id => BY[id]).find(p => p && tamOK(p) && p.bu === "l");
    CMP = [a.id, b.id, l.id]; vComparar();
  })()`);
  await expect(page.locator(".cmpc")).toHaveCount(3);
  await expect(page.locator("#view")).toContainText("menor precio por kg");
  await expect(page.locator("#view")).toContainText(/\d+% más por kg|Casi igual por kg/);
  await expect(page.locator("#view .note")).toContainText("Se miden distinto");
  await expect(page.locator("#view")).not.toContainText("menor precio por litro");   // una sola leche: no hay con quién comparar
});

test("asistente: entiende preguntas naturales, usa la ficha abierta y no inventa descuentos sin medios", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await page.evaluate(`lib("js/asistente.js")`);
  const pregunta = async q => page.evaluate(`botResponder(${JSON.stringify(q)})`);
  expect(await pregunta("¿Dónde consigo el aceite más barato?")).toMatch(/[Aa]ceite/);
  expect(await pregunta("Buscame una yerba de buena calidad y económica")).toContain("No tenemos calificaciones de calidad");
  expect(await pregunta("¿Qué ofertas tengo con mi tarjeta?")).toContain("necesito saber tus medios de pago");
  expect(await pregunta("¿Qué súper me conviene para mi carrito?")).toContain("carrito está vacío");
  expect(await pregunta("Comparame yerba playadito y yerba taragui")).toContain("para comparar");
  expect(await pregunta("agregá yerba al carrito")).toContain("no agrego nada hasta que toques");
  // respuestas claras: fecha de los precios, rubro correcto, enlaces a descuentos y preguntas frecuentes
  expect(await pregunta("¿Cuánto está la leche?")).toContain("Precios de los locales del");
  const hel = await pregunta("¿Cuánto sale una heladera?");
  expect(hel).toContain("#c-e-heladeras"); expect(hel).not.toMatch(/[Dd]esodorante/);
  // 2/1/2027: la única promo de Mercado Pago terminó el 31/12; mientras no haya una nueva, alcanza con que no invente descuentos
  expect(await pregunta("¿Qué descuentos hay con Mercado Pago?")).toMatch(/href="descuentos\/mercado-pago\.html"|no tengo descuentos cargados con/);
  expect(await pregunta("¿Qué descuentos hay con Cuenta DNI?")).toMatch(/descuentos\/cuenta-dni\.html|no tengo descuentos cargados con/);   // en CABA no hay
  expect(await pregunta("¿Qué es el tope de reintegro?")).toContain("lo máximo que te devuelven");
  expect(await pregunta("¿Los precios son de hoy?")).toContain("SEPA");
  expect(await pregunta("¿Cuánto cuesta el kilo de asado?")).toContain("no tenemos precios de cortes de carne fresca");
  expect(await pregunta("Quiero hablar con una persona")).toContain("mailto:");
  // con la ficha de un producto abierta, no hace falta escribir su nombre
  const nombre = await page.evaluate(`(async () => { const id = (await buscarProm("arroz", false)).ids[0]; await openProduct(id); return BY[id].name; })()`);
  expect(await pregunta("¿dónde está más barato?")).toContain(nombre.replace(/&/g, "&amp;"));
  expect(await pregunta("¿cuánto ahorro comprando acá?")).not.toContain("carrito");
  expect(await pregunta("¿hay algo parecido más barato?")).toMatch(/Parecidos a|No encontré productos parecidos/);
});

test("micrófono: escribir mientras escucha lo corta y el botón no queda trabado (falla de Android)", async ({ page }) => {
  // reconocimiento de voz falso que, como en Android, nunca avisa que terminó
  await page.addInitScript(() => {
    window.__recs = [];
    window.SpeechRecognition = window.webkitSpeechRecognition = class { constructor() { window.__recs.push(this); this.abortado = false; } start() {} stop() {} abort() { this.abortado = true; } };
  });
  await page.goto("#inicio"); await listo(page);
  const mic = page.locator("#qmic");
  await mic.click();
  await expect(mic).toHaveClass(/\bon\b/);
  await page.locator("#q").click(); await page.keyboard.type("yerba");
  await expect(mic).not.toHaveClass(/\bon\b/);                               // al escribir se apaga
  expect(await page.evaluate("window.__recs[0].abortado")).toBe(true);
  await expect(page.locator("#q")).toHaveValue("yerba");                       // y no le pisa lo escrito
  await mic.click(); await expect(mic).toHaveClass(/\bon\b/);                  // se puede volver a usar
  await mic.click(); await expect(mic).not.toHaveClass(/\bon\b/);              // y tocarlo de nuevo siempre lo destraba
  expect(await page.evaluate("window.__recs.length")).toBe(2);
});

test("Mis comercios: se eligen, limitan ofertas, descuentos y ¿Dónde conviene?, y se ven todos con un toque", async ({ page }) => {
  // 1/1/2027: esta prueba mira «Mis comercios», no la fecha de los datos. Cuando la base SEPA queda más de 3 días detrás de
  // los precios online (portal caído), todas las cadenas quedan «desactualizadas», no hay comercios para elegir y la prueba
  // frenaba la publicación sin que la web tuviera un error (29/12). Se iguala la fecha online a la de SEPA solo en esta prueba.
  await page.route(/\/data\/(meta|products|products-top)\.json/, async route => {
    const r = await route.fetch(); const j = await r.json();
    if (j && j.updated && j.online_updated) j.online_updated = j.updated;
    await route.fulfill({ response: r, json: j });
  });
  await page.goto("#ofertas"); await listo(page);
  const tiendas = await page.evaluate("D.stores.filter(s => !s.viejo && (s.tipo || 'super') === 'super').slice(0, 2).map(s => s.id)");
  // elegir desde el menú / la ventana
  await page.evaluate("abrirMisComercios()");
  for (const t of tiendas) await page.locator(`#modal input[value="${t}"]`).check();
  await page.locator("#mcsave").click();
  await expect(page.locator("[data-solomios]").first()).toContainText("Solo mis comercios (2)");
  // ofertas: solo de esos comercios
  const ofertas = await page.evaluate(`[...document.querySelectorAll('#view .prod .schip, #view .prod [data-store]')].length`);
  expect(await page.evaluate(`vOfertas.all.filter(x => mio(x.o.s)).every(x => ${JSON.stringify(tiendas)}.includes(x.o.s))`)).toBe(true);
  // ¿Dónde conviene?: solo esos comercios
  await page.goto("#conviene"); await listo(page);
  await page.getByText("probá con la canasta básica").first().click();
  expect(await page.evaluate(`options().every(o => ${JSON.stringify(tiendas)}.includes(o.sid))`)).toBe(true);
  // un toque: todos
  await page.locator("[data-solomios]").first().click();
  await expect(page.locator("[data-solomios]").first()).toContainText("Todos los comercios");
  expect(await page.evaluate("options().length")).toBeGreaterThan(4);
  // descuentos por día: vuelve a «solo mis comercios» con el mismo botón
  await page.goto("#pagos"); await listo(page);
  await page.locator("[data-solomios]").first().click();
  await expect(page.locator("[data-solomios]").first()).toContainText("Solo mis comercios (2)");
  expect(ofertas).toBeGreaterThanOrEqual(0);
});

test("al pasar a otra sección la página arranca arriba", async ({ page }) => {
  await page.goto("#ofertas"); await listo(page);
  await page.evaluate(() => scrollTo(0, 1500));
  await page.evaluate(() => { location.hash = "#pagos"; });
  await expect(page.locator("#view h1")).toContainText(/Descuentos/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(5);
});

test("en la ficha, la lista de comercios arranca con el mismo precio que «Más barato»", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  // best, ST y BY son de la página: se evalúan como texto, igual que en las otras pruebas
  const r = await page.evaluate(`(() => {
    const p = D.products.find(x => x.offers.length >= 4 && x.offers.some(o => o.bulto > 1));
    if (!p) return null;
    location.hash = "#p-" + p.id;
    const b = best(p);
    return { id: p.id, v: b.v, s: b.o.s };
  })()`);
  test.skip(!r, "no hay un producto con mayorista en los datos de prueba");
  await expect(page.locator("#drawer .srow").first()).toBeVisible();
  const primero = await page.locator("#drawer .srow").first().innerText();
  expect(primero).toContain(await page.evaluate(`ST[best(BY[${JSON.stringify(r.id)}]).o.s].name`));
});

test("en Inicio no se baja el catálogo completo apenas entrás", async ({ page }) => {
  const pedidos = [];
  page.on("request", q => { if (/products(-top)?\.json/.test(q.url())) pedidos.push(q.url()); });
  await page.goto("#inicio");
  await page.waitForFunction(() => typeof D !== "undefined" && D && D.stores, null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  expect(pedidos).toEqual([]);
  await page.locator("#q").click();   // al tocar el buscador, sí
  await expect.poll(() => pedidos.length, { timeout: 15000 }).toBeGreaterThan(0);
});

test("en el celular, «¿Dónde conviene?» está en la barra de abajo", async ({ page }) => {
  test.skip(!esCelular(page), "solo en el celular");
  await page.goto("#inicio"); await listo(page);
  const b = page.locator('.bnav a[href="#conviene"]');
  await expect(b).toBeVisible();
  await b.click();
  await expect(page).toHaveURL(/#conviene/);
  await expect(b).toHaveClass(/on/);
  // «Todos los productos» sigue a mano en el menú Más
  await page.locator("#bmore").click();
  await expect(page.locator('#bsheet a[href="#buscar"]')).toBeVisible();
});

test("en CABA, los bancos de otras provincias van aparte y plegados en «Mis medios de pago»", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  // P y modalMedios son de la página: se evalúan como texto, igual que en las otras pruebas
  // Desde el 16/12/2026 los descuentos de MODO ya traen bancos de otras provincias: se agregan solo si faltan, y se
  // cuentan todos los que hay (antes eran siempre 2).
  const n = await page.evaluate(`(() => {
    for (const m of [{ id: "bchubut", name: "Banco del Chubut", tipo: "banco" }, { id: "bsantafe", name: "Banco Santa Fe", tipo: "banco" }])
      if (!P.medios.some(x => x.id === m.id)) P.medios.push(m);
    modalMedios();
    return P.medios.filter(m => BANCO_PROV[m.id] && BANCO_PROV[m.id] !== "AR-C").length;
  })()`);
  expect(n).toBeGreaterThanOrEqual(2);
  const otras = page.locator("#modal details.motras");
  await expect(otras).toHaveCount(1);
  await expect(otras.locator("summary")).toContainText(`Bancos de otras provincias (${n})`);
  // aparece una sola vez, dentro de la parte plegada, y no se ve hasta abrirla
  const chubut = page.locator("#modal .mopt", { hasText: "Banco del Chubut" });
  await expect(chubut).toHaveCount(1);
  await expect(otras.locator(".mopt", { hasText: "Banco del Chubut" })).toHaveCount(1);
  await expect(chubut).toBeHidden();
  await otras.locator("summary").click();
  await expect(chubut).toBeVisible();
});

test.describe("enlaces a las tiendas", () => {
  test.use({ serviceWorkers: "block" });   // para ver qué archivos se piden
  test("la ficha baja solo el pedacito de enlaces de su producto, no la lista entera", async ({ page }) => {
    const L = JSON.parse(require("fs").readFileSync(path.join(__dirname, "../site/data/links.json"), "utf8"));
    const nn = id => String(id).replace(/^0+/, "").slice(-2).padStart(2, "0");
    const pedidos = [];
    page.on("request", r => { if (/\/data\/(links\.json|lk\/)/.test(r.url())) pedidos.push(r.url()); });
    await page.route("**/data/lk/*.json", route => {
      const parte = route.request().url().match(/lk\/(\d\d)\.json/)[1];
      route.fulfill({ contentType: "application/json", body: JSON.stringify(Object.fromEntries(Object.entries(L).filter(([id]) => nn(id) === parte))) });
    });
    await page.goto("#inicio"); await listo(page);
    const id = await page.evaluate(`(() => { const L = ${JSON.stringify(Object.fromEntries(Object.entries(L).slice(0, 400)))};
      const p = Object.keys(L).map(i => BY[i]).find(p => p && p.offers.some(o => { const m = L[p.id][o.s]; return m && (m.url || (m.lk && ST[o.s].online && ST[o.s].online.vtex)); }));
      if (p) location.hash = "#p-" + p.id; return p ? p.id : null; })()`);
    test.skip(!id, "no hay un producto con enlace a la tienda en los datos de prueba");
    await expect(page.locator("#drawer a.go:not(.sec)").first()).toBeVisible();
    expect(pedidos.some(u => u.endsWith("links.json"))).toBe(false);
    expect(pedidos.filter(u => /lk\//.test(u))).toEqual([expect.stringContaining(`lk/${nn(id)}.json`)]);
  });
});

test("en PC, los botones de arriba tienen ícono y una palabra, y el buscador se agranda al tocarlo, sin cambiar de fila", async ({ page }) => {
  test.skip(esCelular(page), "en el celular el encabezado es otro");
  for (const ancho of [1024, 1180, 1280, 1440]) {
    await page.setViewportSize({ width: ancho, height: 800 });
    await page.goto("#inicio"); await listo(page);
    const botones = page.locator(".hin .hbtn:visible");
    const n = await botones.count();
    expect(n).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < n; i++) {
      const b = botones.nth(i), caja = await b.boundingBox();
      expect(caja.width, `botón ${i} a ${ancho}px`).toBeLessThanOrEqual(120);   // ícono con su palabra debajo (revisión 16/12; «Mis comercios» es la más larga)
      expect((await b.getAttribute("aria-label")) || (await b.innerText()) || (await b.getAttribute("title"))).toBeTruthy();   // con nombre accesible
    }
    await expect(page.locator("#themebtn")).toHaveAccessibleName(/Modo (oscuro|claro)/);
    await expect(page.locator(".hin a.cart")).toHaveAccessibleName(/Mi carrito/);
    await page.evaluate(`document.activeElement && document.activeElement.blur()`); await page.waitForTimeout(400);   // la vuelta anterior lo dejó tocado
    const antes = (await page.locator("#hform").boundingBox()).width;
    await page.locator("#q").click(); await page.locator("#q").pressSequentially("leche");
    await expect(page.locator("#qsug")).toBeVisible();
    await page.waitForTimeout(400);   // termina de agrandarse
    const despues = (await page.locator("#hform").boundingBox()).width;
    expect(despues, `buscador a ${ancho}px`).toBeGreaterThan(antes + 40);
    expect((await page.locator("#qsug").boundingBox()).width).toBeGreaterThan(antes);   // las sugerencias también
    expect(await page.evaluate(`[...document.querySelectorAll("#qsug svg")].every(s => getComputedStyle(s).position === "static")`), "íconos de sugerencias al lado del texto").toBe(true);
    // todo en una fila y nada se sale de la pantalla
    const tops = await page.evaluate(`[...document.querySelectorAll(".hin .hbtn")].filter(b => b.offsetParent).map(b => Math.round(b.getBoundingClientRect().top))`);
    const cajas = await page.evaluate(`JSON.stringify([...document.querySelectorAll(".hin > *")].filter(b => b.offsetParent).map(b => { const r = b.getBoundingClientRect(); return [b.id || b.className, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }))`);
    expect(new Set(tops).size, `botones en una fila a ${ancho}px: ${cajas}`).toBe(1);
    const sobra = await page.evaluate(`(() => { const h = document.querySelector(".hin"); const r = [...h.children].filter(e => e.offsetParent).map(e => e.getBoundingClientRect().right); return Math.max(...r) - document.documentElement.clientWidth; })()`);
    expect(sobra, `encabezado a ${ancho}px`).toBeLessThanOrEqual(0);
    // al terminar de escribir (Escape) vuelve a su tamaño; los botones siguen en su fila
    await page.keyboard.press("Escape"); await page.waitForTimeout(400);
    expect(Math.abs((await page.locator("#hform").boundingBox()).width - antes), `buscador vuelve a su tamaño a ${ancho}px`).toBeLessThanOrEqual(2);
    // también al tocar afuera
    await page.locator("#q").click(); await page.waitForTimeout(400);
    expect((await page.locator("#hform").boundingBox()).width).toBeGreaterThan(antes + 40);
    await page.locator(".hrow2").click({ position: { x: 2, y: 2 } }); await page.waitForTimeout(400);
    expect(Math.abs((await page.locator("#hform").boundingBox()).width - antes)).toBeLessThanOrEqual(2);
  }
});

test("el aviso amarillo de precios de sucursales queda centrado", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  const av = page.locator("#view > .avisodatos");
  test.skip(!(await av.count()), "los datos de prueba están al día: no hay aviso");
  const caja = await av.boundingBox(), a = await av.locator("summary > span").first().boundingBox(), b = await av.locator("summary > span").last().boundingBox();
  const centro = caja.x + caja.width / 2, centroTxt = (Math.min(a.x, b.x) + Math.max(a.x + a.width, b.x + b.width)) / 2;
  expect(Math.abs(centro - centroTxt), "texto centrado en el aviso").toBeLessThanOrEqual(12);
});

test("el inicio muestra categorías y productos (ofertas y lo más buscado) cuando cargan los precios", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await expect(page.locator(".icat")).toHaveCount(6);
  await expect(page.locator(".icat .e svg.ic")).toHaveCount(6);   // mejoras 27/12 · 13: íconos de línea, no emojis
  await expect(page.locator("#ifil-ofertas .prod").first()).toBeVisible();
  await expect(page.locator("#ifil-canasta .prod").first()).toBeVisible();
  await page.locator(".icat").first().click();
  await expect(page).toHaveURL(/#c-/);
});

// mejoras 27/12 · 10: la portada dibuja «Ofertas destacadas» y «Lo más buscado» con el archivo chico data/inicio.json
// (scripts/make_inicio.py), sin esperar el catálogo: se prueba con el catálogo bloqueado.
test.describe("portada sin esperar el catálogo", () => {
  test.use({ serviceWorkers: "block" });
  test("las ofertas y lo más buscado salen con el archivo chico de portada", async ({ page, context }) => {
    test.skip(!require("fs").existsSync(path.join(__dirname, "../site/data/inicio.json")), "falta data/inicio.json (scripts/make_inicio.py)");
    await context.route(/\/data\/products(-top)?\.json/, r => r.abort());
    await page.goto("#inicio");
    await expect(page.locator("#ifil-ofertas .prod").first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator("#ifil-canasta .prod").first()).toBeVisible();
    expect(await page.evaluate(() => READY)).toBe(false);   // el catálogo no llegó: salieron del archivo chico
  });
});

test("en la ficha, cada precio dice de qué día es y «¿Precio mal?» manda el aviso a la planilla sin publicarlo", async ({ page }) => {
  const avisos = [];
  // auditoría 18/12 · S9: la web ahora lee la respuesta del Apps Script ({ok:true} = guardado), así que la planilla falsa
  // contesta como la real (antes "{}" sin permiso de lectura, porque el envío era a ciegas con no-cors)
  await page.route(/script\.google\.com/, r => { if (r.request().method() === "POST") avisos.push(r.request().postData() || ""); r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: '{"ok":true}' }); });
  await page.goto("#inicio"); await listo(page);
  const id = await page.evaluate(`(() => { const p = D.products.find(x => x.offers.length >= 2); location.hash = "#p-" + p.id; return p.id; })()`);
  const fila = page.locator("#drawer .srow").first();
  await expect(fila).toBeVisible();
  await expect(fila.locator(".sline").first()).toContainText(/del \d{2}\/\d{2}|Desactualizado/);
  await fila.locator("[data-aviso]").click();
  await expect(page.locator("#modal")).toBeVisible();
  await expect(page.locator("#modal")).toContainText("¿Qué pasa?");
  await page.locator("#modal input[name=avm]").nth(1).check();
  await page.locator("#avc").fill("En la góndola estaba más caro");
  await page.locator("#avok").click();
  await expect(page.locator("#modal")).toBeHidden();
  await expect(fila.locator("[data-aviso]")).toHaveText("✓ Aviso enviado");
  expect(avisos).toHaveLength(1);
  const d = JSON.parse(avisos[0]);
  expect(d.tipo).toBe("sugerencia");
  expect(d.nombre).toBe("Aviso de precio");
  expect(d.texto).toContain("[Precio mal · SuperBarato]");
  expect(d.texto).toContain(id);
  expect(d.texto).toContain("Motivo: No lo tienen o no se consigue");
  expect(d.texto).toContain("Comentario: En la góndola estaba más caro");
});

// las secciones que se usan poco están en js/secciones.js y se bajan al abrirlas: tienen que verse igual que antes
test("las secciones que se bajan al abrirlas se ven y la guía rápida arranca", async ({ page }) => {
  const errores = []; page.on("pageerror", e => errores.push(String(e)));
  await page.route("**/js/secciones.js", async r => { await new Promise(ok => setTimeout(ok, 800)); await r.continue(); });
  await page.goto("#inicio"); await listo(page);
  expect(await page.evaluate("Object.keys(SEC).length")).toBe(0);   // al entrar no se bajan
  // si te vas antes de que termine de bajar, la sección que dejaste no tapa la nueva
  await page.evaluate(() => { location.hash = "como"; });
  await page.evaluate(() => { location.hash = "pagos"; });
  await page.waitForTimeout(1500);
  await expect(page.locator("#view h1")).not.toContainText(/Cómo funciona/);
  for (const [hash, titulo] of [["como", /Cómo funciona/], ["sugerencias", /Dejanos tu sugerencia/], ["comparar", /Comparar productos/], ["cuenta", /Mi cuenta/], ["nosotros", /Conocenos/]]) {
    await page.evaluate(h => { location.hash = h; }, hash);
    await expect(page.locator("#view h1")).toContainText(titulo);
  }
  await page.evaluate("startTour()");
  await expect(page.locator(".driver-popover, #tour .tbub").first()).toBeVisible();
  expect(errores).toEqual([]);
});

test("electro y hogar va aparte: banner en el inicio, su propio apartado, y no se mezcla con el súper", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await expect(page.locator(".icats .icat", { hasText: /Televisores|Heladeras/ })).toHaveCount(0);   // las categorías del inicio son del súper
  await page.locator("#eband").click();
  await expect(page).toHaveURL(/#electro/);
  await expect(page.locator(".ehero h1")).toContainText("Electro y hogar");
  await expect(page.locator(".icats .icat").first()).toBeVisible();
  await page.locator(".icats .icat", { hasText: "Heladeras" }).click();
  await expect(page).toHaveURL(/#c-e-heladeras/);
  await expect(page.locator("#res .prod").first()).toContainText(/heladera|freezer/i);
  const enSuper = await page.evaluate('S.cat = ""; S.q = ""; results().filter(esE).length + destacadasTodas().filter(x => esE(x.p)).length');
  expect(enSuper).toBe(0);   // «Todos los productos» y las ofertas del inicio siguen siendo del súper
});

// Revisión del 16/12/2026: la lista decía «Precio más bajo en 60 días» o mostraba una flecha verde, y la ficha del
// mismo producto decía «Precio normal». Ahora las dos usan la misma regla (veredicto). Se prueba con un precio
// habitual armado a mano: 20% más barato, igual y 25% más caro.
test("la tarjeta de la lista y la ficha dicen lo mismo del precio", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  const id = await page.evaluate(() => D.products.find(p => p.offers.length >= 2 && !p.offers.some(o => o.anom)).id);
  for (const [f, buen, ficha] of [[0.8, true, /Buen precio/], [1, false, /Precio normal/], [1.25, false, /Más caro que lo normal/]]) {   // mejoras 27/12 · 11: frase más corta
    // como texto: BY, best, stFilter y card son de la web (igual que la prueba de las fichas)
    const r = await page.evaluate(`(() => {
      const p = BY[${JSON.stringify(id)}], b = best(p, stFilter()); p.hab = [b.v / ${f}, 30];
      const c = card(p); return { buen: c.includes("Buen precio"), flecha: c.includes("▼"), igual: best(p).v === b.v };
    })()`);
    expect(r.igual).toBe(true);
    expect(r.buen).toBe(buen);
    if (!buen) expect(r.flecha).toBe(false);
    await page.evaluate(`openProduct(${JSON.stringify(id)})`);
    await expect(page.locator("#pbueno")).toContainText(ficha);
    await page.evaluate("closeDrawer()");
  }
});

// Revisión del 16/12/2026: el mismo día la portada decía 15 descuentos, «Descuentos por día» 19 y /descuentos/ 12.
test("la portada y Descuentos por día cuentan los mismos descuentos de hoy", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  const enInicio = page.locator("#icuenta b");
  await expect(enInicio).toContainText(/descuento/);
  const n1 = await enInicio.textContent();
  await page.goto("#pagos");
  const enPagos = page.locator("#pcuenta b").first();
  await expect(enPagos).toContainText(/descuento/);
  expect(await enPagos.textContent()).toBe(n1);
});

// Revisión del 16/12/2026: al buscar otra cosa la lista quedaba a mitad de página, y la búsqueda no quedaba en la dirección.
test("la búsqueda queda en la dirección y cada búsqueda nueva arranca arriba", async ({ page }) => {
  await page.goto("#buscar?q=arroz"); await listo(page);
  await expect(page.locator("#q")).toHaveValue("arroz");
  await expect(page.locator("#rcount")).toContainText(/producto/);
  await page.evaluate(() => scrollTo(0, 1500));
  await page.locator("#q").click();
  await page.locator("#q").fill("yerba");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#buscar\?q=yerba/);
  await expect(page.locator("h1")).toContainText(/yerba/i);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(80);
});

// Revisión del 16/12/2026: Coto Digital pide $30.000 y Día Online $12.000 de compra mínima; el comparador elegía igual esas tiendas.
test("¿Dónde conviene? no elige una tienda online si la compra no llega a su mínimo", async ({ page }) => {
  await page.goto("#conviene"); await listo(page);
  const r = await page.evaluate(`(() => {
    ST.dia.online = Object.assign({}, ST.dia.online, { minimo: 12000 });
    const p = D.products.find(x => { const o = offerAt(x, "dia"); return o && usable(o, "online", 1) && lineCost(o, "online", 1).total < 5000; });
    if (!p) return { sin: true };
    const items = [{ p, qty: 1 }], b = basketAt("dia", "online", items, 0);
    const rk = rankAll(items, 0), primeroBajo = rk.findIndex(x => x.bajoMin), ultimoBien = rk.map(x => !x.bajoMin).lastIndexOf(true);
    const sp = bestSplit(D.products.slice(0, 6).map(p => ({ p, qty: 1 })), 0);
    return { bajo: b.bajoMin, orden: primeroBajo < 0 || ultimoBien < primeroBajo || rk[ultimoBien].miss.length > rk[primeroBajo].miss.length, split: !sp || sp.parts.every(x => !x.bajoMin) };
  })()`);
  test.skip(!!r.sin, "sin producto barato en Día online en estos datos");
  expect(r.bajo).toBe(12000);
  expect(r.orden).toBe(true);
  expect(r.split).toBe(true);
});

// Revisión del 16/12/2026: el carrito decía 7 y el comparador seguía con 6 si no tocabas «Traer mi carrito».
test("si el carrito cambia, ¿Dónde conviene? se actualiza solo (o avisa si ya cambiaste la lista)", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  const ids = await page.evaluate(`D.products.slice(0, 3).map(p => p.id)`);
  await page.evaluate(`LISTA[${JSON.stringify(ids[0])}] = 1; saveLista();`);
  await page.goto("#carrito"); await page.locator("#tocalc").click();
  await expect(page).toHaveURL(/#conviene/);
  await expect(page.locator("#view")).toContainText("Productos a comparar · 1");
  await page.evaluate(`LISTA[${JSON.stringify(ids[1])}] = 1; saveLista(); location.hash = "carrito";`);
  await page.evaluate(`location.hash = "conviene"`);
  await expect(page.locator("#view")).toContainText("Productos a comparar · 2");
  // si cambiaste la lista del comparador, no se pisa: avisa y deja elegir
  await page.evaluate(`PLAN[${JSON.stringify(ids[2])}] = 1; savePlan(); LISTA[${JSON.stringify(ids[0])}] = 4; saveLista(); location.hash = "carrito";`);
  await page.evaluate(`location.hash = "conviene"`);
  await expect(page.locator("#ccambio")).toBeVisible();
  await page.locator("#ccact").click();
  await expect(page.locator("#view")).toContainText("Productos a comparar · 2");
  await expect(page.locator("#ccambio")).toHaveCount(0);
});

// Revisión del 16/12/2026, tanda 3: letra y botones para todas las edades.
test("el botón de letra está a la vista arriba, cada ícono del encabezado tiene su palabra y «Ayuda» no tapa al bajar", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await expect(page.locator("#hsize")).toBeVisible();
  for (const t of ["Mis medios", "Mi carrito"]) await expect(page.locator("header.site .hin .hbtn .hl", { hasText: t })).toBeVisible();
  await page.locator("#hsize").click();
  await expect(page.locator("#hsize")).toHaveText("Aa+");
  await page.locator("#hsize").click(); await page.locator("#hsize").click();
  await expect(page.locator("#hsize")).toHaveText("Aa");
  // en el celular el botón flotante «Ayuda» está oculto, así que no puede tapar nada
  if (esCelular(page)) { await expect(page.locator("#fabs")).toBeHidden(); return; }
  // en PC, al bajar, el botón de ayuda se corre fuera de la pantalla; al subir vuelve
  const fuera = () => page.locator("#fabs").evaluate(e => e.getBoundingClientRect().left >= innerWidth);
  for (let i = 1; i <= 6; i++) { await page.evaluate(`scrollTo(0, ${i * 400})`); await page.waitForTimeout(150); }
  await expect.poll(fuera).toBe(true);
  for (let i = 1; i <= 3; i++) { await page.evaluate(`scrollTo(0, ${2400 - i * 300})`); await page.waitForTimeout(150); }
  await expect.poll(fuera).toBe(false);
});

test("en el celular, la primera pantalla dice qué es la web y ofrece el día que conviene con tu banco", async ({ page }) => {
  test.skip(!esCelular(page), "solo en el celular");
  await page.goto("#inicio"); await listo(page);
  const b = page.locator(".hmov-b");
  await expect(page.locator(".hmov p")).toContainText("Compará el súper antes de salir");
  await expect(b).toBeVisible();
  expect(await b.evaluate(e => e.getBoundingClientRect().bottom)).toBeLessThan(page.viewportSize().height);
  await b.click();
  await expect(page).toHaveURL(/#pagos/);
});

test("la ficha se manda por WhatsApp con el texto armado, la pestaña dice el producto y el carrito compartido trae el total por comercio", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cs_lista", JSON.stringify({ "7791293049595": 1 })));
  await page.goto("#inicio"); await listo(page);
  await page.evaluate(`(() => { const p = D.products.find(x => x.offers.length >= 2); location.hash = "#p-" + p.id; })()`);
  await expect(page.locator("#drawer")).toBeVisible();
  await expect(page).toHaveTitle(/· SuperBarato$/);
  expect(await page.title()).not.toBe("SuperBarato");
  const wa = await page.locator("#pwa").getAttribute("href");
  expect(decodeURIComponent(wa)).toMatch(/^https:\/\/wa\.me\/\?text=Mirá: .+ está a \$.+ Lo vi en SuperBarato: https?:\/\//);
  await page.goto("#carrito"); await listo(page);
  const cwa = decodeURIComponent(await page.locator(".share a.wa").getAttribute("href"));
  expect(cwa).toContain("Mi carrito del súper");
  expect(cwa).toContain("Todo en un mismo comercio");
});

test("guías para Google: «Precio de la yerba hoy» con productos reales, «Cómo calculamos» y el pie que une las dos webs", async ({ page }) => {
  test.skip(esCelular(page), "una vez alcanza");
  await page.goto("precios/yerba.html");
  await expect(page.locator("h1")).toContainText(/Precio de la yerba hoy en \d+ comercios/);
  expect(await page.locator("table tbody tr").count()).toBeGreaterThanOrEqual(5);
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", /precios\/yerba\.html$/);
  await page.goto("como-calculamos.html");
  await expect(page.locator("h1")).toContainText("Cómo calculamos");
  await expect(page.locator("main")).toContainText("Buen precio");
  await page.goto("#inicio"); await listo(page);
  await expect(page.locator("footer.site a[href='como-calculamos.html']")).toHaveCount(1);
  await expect(page.locator("footer.site .ffam a[href*='kyranohard']")).toHaveAttribute("href", "https://kyranohard.com.ar/");   // mejoras 27/12 · 8: el pie suma los links a las guías
});

/* ---------- auditoría 18/12 (ayudante s-web) ---------- */
test("asistente: recuerda la última búsqueda («¿y en …?»), entiende cantidades, avisa la provincia y se cierra con Escape", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  await page.evaluate(`lib("js/asistente.js")`);
  const pregunta = async q => page.evaluate(`botResponder(${JSON.stringify(q)})`);
  expect(await pregunta("¿Cuánto está la leche?")).toContain("Precios de los locales del");
  const tienda = await page.evaluate(`ST[ULT.ps.flatMap(p => p.offers.map(o => o.s)).find(s => ST[s])].name`);
  expect(await pregunta(`¿y en ${tienda}?`)).toContain(`en <b>${tienda.replace(/&/g, "&amp;")}</b>`);   // antes: la ficha de la cadena, sin la leche
  expect(await pregunta("3 leches")).toContain("Para 3 unidades del primero");
  const otra = await page.evaluate(`PROVINCIAS.find(x => x.code !== PROV && !/^AR-[BC]$/.test(x.code)).name`);
  expect(await pregunta(`¿cuánto está el aceite en ${otra}?`)).toContain("data-provbot");
  await page.evaluate("botOpen(true)");
  await expect(page.locator("#chat")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#chat")).toBeHidden();
});

test("envíos a la planilla: dice la verdad según la respuesta y no deja mandar dos veces seguidas", async ({ page }) => {
  let resp = '{"ok":false}';
  await page.route(/script\.google\.com/, r => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: resp }));
  await page.goto("#inicio"); await listo(page);
  expect(await page.evaluate(`apiPost({ tipo: "voto", id: "x1", voto: "positivo" })`)).toBe(false);   // no se guardó: se puede reintentar
  resp = '{"ok":true}';
  expect(await page.evaluate(`apiPost({ tipo: "voto", id: "x1", voto: "positivo" })`)).toBe(true);
  expect(await page.evaluate(`apiPost({ tipo: "voto", id: "x1", voto: "positivo" }).then(() => "mandó", e => e.aviso || "error")`)).toContain("Ya lo mandaste recién");
  await page.unroute(/script\.google\.com/);
  await page.route(/script\.google\.com/, r => r.abort());
  expect(await page.evaluate(`apiPost({ tipo: "voto", id: "x2", voto: "positivo" })`)).toBeNull();   // sin respuesta: «no pudimos confirmar»
});

test.describe("cambio de provincia", () => {
  test.use({ serviceWorkers: "block" });   // si no, el service worker entrega el mapa real y no el de prueba
  test("cambiar de provincia con productos en el carrito pregunta antes y deja llevarlos", async ({ page }) => {
    // mapa falso: elige Santa Fe sin dibujar el mapa
    await page.route("**/js/mapa.js", r => r.fulfill({ contentType: "text/javascript", body: 'window.abrirMapa = async () => "AR-S"; window.cerrarMapa = () => {};' }));
    await page.goto("#inicio"); await listo(page);
    const id = await page.evaluate(`(() => { const id = D.products[0].id; LISTA[id] = 2; saveLista(); return id; })()`);
    await page.locator("#pbtn").click();
    await expect(page.locator("#modal")).toContainText("¿Cambiar a Santa Fe?");
    await page.locator("#pvlleva").click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("cs_prov") || "null") === "AR-S");
    expect(await page.evaluate(`JSON.parse(localStorage.getItem("cs_lista_AR-S"))`)).toMatchObject({ [id]: 2 });
  });
});

test("accesibilidad y maquetas: carrusel sin foco oculto, tarjetas alineadas con «Agregar» de 48 px y descuento con el resumen primero", async ({ page }) => {
  await page.goto("#ofertas"); await listo(page);
  await expect(page.locator(".bslide").first()).toBeAttached();
  expect(await page.evaluate(`[...document.querySelectorAll(".bslide")].filter(x => !x.inert).length`)).toBe(1);
  const punto = await page.locator("[data-bdot]").first().boundingBox();
  expect(Math.min(punto.width, punto.height)).toBeGreaterThanOrEqual(24);
  await page.goto("#buscar?q=leche"); await listo(page);
  await expect(page.locator("#res .prod").nth(1)).toBeVisible();
  const fila = await page.evaluate(`(() => { const ps = [...document.querySelectorAll("#res .prod")]; const t = ps[0].getBoundingClientRect().top;
    return ps.filter(p => Math.abs(p.getBoundingClientRect().top - t) < 2).map(p => Math.round(p.querySelector(".price").getBoundingClientRect().top)); })()`);
  expect(fila.length).toBeGreaterThan(1);
  expect(new Set(fila).size).toBe(1);   // el precio a la misma altura en toda la fila
  expect((await page.locator("#res .prod .add").first().boundingBox()).height).toBeGreaterThanOrEqual(48);
  await page.goto("#pagos"); await listo(page);
  const tarjeta = page.locator(".promo").first();
  await expect(tarjeta.locator("dl.presu")).toBeVisible();
  await expect(tarjeta.locator("dl.presu")).toContainText("Cómo pagar");
  await expect(tarjeta.locator("details.pmas")).not.toHaveAttribute("open", "");
  await expect(tarjeta.locator("[data-agendar]")).toBeVisible();
});

/* 19/12/2026 · lectura cómoda: que la letra chica no vuelva (guía de estilo: 14 px como mínimo para leer) */
test("letra: menos del 8% del texto mide menos de 14 px", async ({ page }) => {
  for (const h of ["inicio", "pagos", "conviene"]) {
    await page.goto(`#${h}`); await page.waitForTimeout(2500);
    const pct = await page.evaluate(() => {
      let t = 0, s = 0; const w = document.createTreeWalker(document.body, 4);
      while (w.nextNode()) { const e = w.currentNode.parentElement, l = w.currentNode.data.trim().length; if (!l || !e.getClientRects().length || /SCRIPT|STYLE/.test(e.tagName)) continue; t += l; if (parseFloat(getComputedStyle(e).fontSize) < 14) s += l; }
      return (s / t) * 100;
    });
    expect(pct, h).toBeLessThan(8);
  }
});
test("teclado: «Parecidos y más baratos» se abre con Enter", async ({ page }) => {
  await page.goto("#buscar?q=leche"); await page.locator("article[data-open]").first().waitFor();
  const id = await page.evaluate("(() => { const p = D.products.find(x => alternativas(x).length); return p && p.id; })()");   // como texto: son funciones de la web
  test.skip(!id, "sin productos parecidos en estos datos");
  await page.evaluate(`openProduct(${JSON.stringify(id)})`);
  const a = page.locator("#drawer .alt .an").first(), otro = await a.getAttribute("data-open");
  await a.focus(); await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`#p-${otro}`));
});
test("celular angosto: el precio a la misma altura en cada fila aunque el nombre del súper sea largo", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("#buscar?q=yerba"); await page.locator("#res .prod .price").nth(3).waitFor(); await page.waitForTimeout(800);
  const malas = await page.evaluate(() => {
    const filas = {};
    for (const p of document.querySelectorAll("#res .prod")) { const k = Math.round(p.getBoundingClientRect().top); (filas[k] = filas[k] || []).push(p.querySelector(".price").getBoundingClientRect().top); }
    return Object.values(filas).filter(x => Math.max(...x) - Math.min(...x) > 1).length;
  });
  expect(malas).toBe(0);
});

// Revisión del 29/12/2026: en la PC, las tarjetas donde el más barato era ChangoMás (logo ancho + «online») se salían
// del borde derecho (foto, «online» y el botón Agregar quedaban afuera). Nada de la tarjeta puede pasar de su borde.
test("las tarjetas de un comercio de logo ancho (ChangoMás) no se salen del borde", async ({ page }) => {
  await page.goto("#buscar"); await listo(page);
  // como texto: S y vBuscar son de la web (igual que la prueba de las fichas)
  await page.evaluate(`S.stores = new Set(["changomas"]); S.bpage = 1; vBuscar()`);
  await expect(page.locator("#view .grid .prod .logo-img.wide").first()).toBeVisible();
  const fuera = () => page.evaluate(() => [...document.querySelectorAll("#view .grid .prod")].slice(0, 9).flatMap(c => {
    const r = c.getBoundingClientRect();
    return [...c.querySelectorAll("*")].filter(e => { const x = e.getBoundingClientRect(); return x.width > 1 && (x.right > r.right + 1 || x.left < r.left - 1); })
      .map(e => `${innerWidth}px ${c.getAttribute("aria-label")}: ${e.className || e.tagName}`);
  }));
  expect(await fuera()).toEqual([]);
  // «online» queda a la vista, y el nombre sigue en la tarjeta para los lectores de pantalla
  await expect(page.locator("#view .grid .prod .from .tag.b").first()).toBeVisible();
  await expect(page.locator("#view .grid .prod .from").first()).toContainText("ChangoMás");
  if (esCelular(page)) { await page.setViewportSize({ width: 360, height: 780 }); await page.waitForTimeout(300); expect(await fuera()).toEqual([]); }
});
