// Robot de coherencia (revisión del 16/12/2026, sugerencia 5): revisa que las distintas pantallas digan lo mismo.
// Corre con las demás pruebas antes de publicar un cambio, y todos los días contra la web publicada
// (vigilancia.yml, con BASE=https://superbarato.com.ar/), después de la actualización de precios.
// Si algo no cierra, la prueba falla y llega el correo de la vigilancia con el detalle.
const { test, expect } = require("@playwright/test");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("cs_test")) return;
    sessionStorage.setItem("cs_test", "1");
    for (const [k, v] of Object.entries({ cs_prov: "AR-C", cs_tour: 1, cs_wiz: 1, cs_bienvenida: 1 })) localStorage.setItem(k, JSON.stringify(v));
  });
});
const listo = page => page.waitForFunction(() => typeof READY !== "undefined" && READY, null, { timeout: 45000 });

test("robot de coherencia: lista, ficha y rubros dicen lo mismo", async ({ page }) => {
  await page.goto("#inicio"); await listo(page);
  // como texto: D, BY, best, stFilter, card, veredicto, catsE y esE son de la web (Biome no los conoce)
  const r = await page.evaluate(`(() => {
    const mal = [], ps = D.products.slice(0, 200);
    for (const p of ps) {
      const b = best(p, stFilter()), bf = best(p), v = veredicto(p, bf.v), c = card(p);
      if (b.v !== bf.v) mal.push(p.name + ": la lista muestra " + b.v + " y la ficha " + bf.v);
      const buen = c.includes("Buen precio"), dn = !!(v && v.k === "dn");
      if (buen !== dn) mal.push(p.name + ": la lista " + (buen ? "dice" : "no dice") + " Buen precio y la ficha " + (dn ? "sí" : "no"));
      if (c.includes("▼") && v && v.k !== "dn") mal.push(p.name + ": flecha de baja en la lista y la ficha dice " + (v.k === "up" ? "más caro" : "precio normal"));
    }
    // regla «nunca 0»: ningún rubro que se ofrece queda vacío
    const vacios = D.cats.filter(c => !D.products.some(p => p.cat === c.id)).map(c => c.name);
    const electro = D.products.filter(esE).length;
    return { n: ps.length, mal: mal.slice(0, 20), vacios, electro };
  })()`);
  expect(r.n).toBeGreaterThan(20);
  expect(r.mal, "la lista y la ficha no coinciden").toEqual([]);
  expect(r.vacios, "rubros sin productos").toEqual([]);
  // en la web publicada Electro y hogar tiene que tener productos (la copia local de las pruebas es vieja y no tiene)
  if (process.env.BASE) expect(r.electro, "Electro y hogar sin productos").toBeGreaterThan(0);
});

test("robot de coherencia: el número de descuentos de hoy es el mismo en todos lados", async ({ page, request }) => {
  await page.goto("#inicio"); await listo(page);
  const enInicio = page.locator("#icuenta b");
  await expect(enInicio).toContainText(/descuento/);
  const n1 = await enInicio.textContent(), esHoy = /^Hoy hay/.test(await page.locator("#icuenta").textContent());
  await page.goto("#pagos");
  await expect(page.locator("#pcuenta b").first()).toContainText(/descuento/);
  expect(await page.locator("#pcuenta b").first().textContent()).toBe(n1);
  // /descuentos/ se arma con la actualización de precios: en la copia local de las pruebas no está
  const r = await request.get("descuentos/");
  if (!r.ok() || !esHoy) return;
  const html = await r.text(), m = /En CABA valen (\d+)/.exec(html), hoy = /<b>([^<]+)<\/b>: hay/.exec(html);
  const f = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", weekday: "long", day: "2-digit", month: "2-digit" }).formatToParts(new Date());
  const de = t => f.find(x => x.type === t).value, fecha = `${de("weekday")[0].toUpperCase()}${de("weekday").slice(1)} ${de("day")}/${de("month")}`;
  // la página todavía es de ayer (se rehace con la próxima actualización), o la portada ya muestra el día siguiente
  if (!m || !hoy || hoy[1] !== fecha) return;
  expect(+m[1], "/descuentos/ dice otro número para CABA").toBe(Number.parseInt(n1, 10));
});
