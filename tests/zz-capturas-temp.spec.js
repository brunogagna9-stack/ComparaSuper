// TEMPORAL (rama de prueba): capturas para mostrarle a Bruno las tarjetas de ChangoMás. No va a main.
const { test } = require("@playwright/test");
const listo = async page => { await page.waitForFunction(() => typeof READY !== "undefined" && READY, null, { timeout: 45000 }); await page.waitForTimeout(800); };
const pre = page => page.addInitScript(o => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, JSON.stringify(v)); }, { cs_prov: "AR-C", cs_tour: 1, cs_wiz: 1, cs_bienvenida: 1 });
const esCel = page => (page.viewportSize() || {}).width < 700;
const foto = (page, info, n, full) => page.screenshot({ path: `capturas-temp/${info.project.name}-${n}.png`, fullPage: !!full });
test("capturas changomas", async ({ page }, info) => {
  await pre(page); await page.goto("#buscar"); await listo(page);
  await page.evaluate(`S.stores = new Set(["changomas"]); S.bpage = 1; vBuscar()`);
  await page.locator("#view .grid .prod .logo-img.wide").first().waitFor().catch(() => {}); await page.waitForTimeout(2500);
  await page.locator("#view .grid .prod").first().scrollIntoViewIfNeeded(); { const dy = esCel(page) ? 380 : -120; await page.evaluate(d => window.scrollBy(0, d), dy); }
  await page.waitForTimeout(500); await foto(page, info, "1-productos-changomas");
});
test("capturas changomas 360", async ({ page }, info) => {
  test.skip(info.project.name !== "celular");
  await page.setViewportSize({ width: 360, height: 780 });
  await pre(page); await page.goto("#buscar"); await listo(page);
  await page.evaluate(`S.stores = new Set(["changomas"]); S.bpage = 1; vBuscar()`);
  await page.locator("#view .grid .prod .logo-img.wide").first().waitFor().catch(() => {}); await page.waitForTimeout(2500);
  await page.locator("#view .grid .prod").first().scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 200));
  await page.waitForTimeout(500); await foto(page, info, "5-productos-changomas-360");
});
test("capturas productos todos", async ({ page }, info) => { await pre(page); await page.goto("#buscar"); await listo(page); await page.waitForTimeout(2500); await foto(page, info, "2-productos-todos"); });
test("capturas inicio", async ({ page }, info) => { await pre(page); await page.goto("#inicio"); await listo(page); await page.waitForTimeout(2500); await foto(page, info, "3-inicio", true); });
test("capturas ofertas", async ({ page }, info) => { await pre(page); await page.goto("#ofertas"); await listo(page); await page.waitForTimeout(2500); await foto(page, info, "4-ofertas"); });
