// TEMPORAL (rama de prueba): capturas para mostrarle a Bruno cómo quedan los íconos. No va a main.
const { test } = require("@playwright/test");
const listo = async page => { await page.waitForFunction(() => typeof READY !== "undefined" && READY, null, { timeout: 45000 }); await page.waitForTimeout(800); };
const pre = (page, extra = {}) => page.addInitScript(o => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, JSON.stringify(v)); }, { cs_prov: "AR-C", cs_tour: 1, cs_wiz: 1, cs_bienvenida: 1, ...extra });
const foto = (page, info, n, full) => page.screenshot({ path: `capturas-temp/${info.project.name}-${n}.png`, fullPage: !!full });
test("capturas inicio", async ({ page }, info) => { await pre(page); await page.goto("#inicio"); await listo(page); await foto(page, info, "1-inicio", true); });
test("capturas conocenos", async ({ page }, info) => { await pre(page); await page.goto("#nosotros"); await listo(page); await foto(page, info, "2-conocenos"); });
test("capturas mi compra", async ({ page }, info) => { await pre(page); await page.goto("#conviene"); await listo(page); await page.locator("[data-canasta]").first().click().catch(() => {}); await page.waitForTimeout(1500); await foto(page, info, "3-mi-compra", true); });
test("capturas cuenta", async ({ page }, info) => { await pre(page); await page.goto("#cuenta"); await listo(page); await page.waitForTimeout(1500); await foto(page, info, "4-mi-cuenta"); });
test("capturas bienvenida", async ({ page }, info) => { await page.addInitScript(() => localStorage.setItem("cs_prov", JSON.stringify("AR-C"))); await page.goto(""); await listo(page); await page.waitForTimeout(1500); await foto(page, info, "5-bienvenida"); });
test("capturas descuentos", async ({ page }, info) => { await pre(page); await page.goto("#pagos"); await listo(page); await foto(page, info, "6-descuentos"); });
test("capturas asistente", async ({ page }, info) => { await pre(page); await page.goto("#inicio"); await listo(page); await page.evaluate(async () => { window.botOpen(true); await window.botAsk("¿cómo uso el carrito?"); }); await page.waitForTimeout(2500); await foto(page, info, "7-asistente"); });
test("capturas sugerencias", async ({ page }, info) => { await pre(page); await page.goto("#sugerencias"); await listo(page); await page.waitForTimeout(1500); await foto(page, info, "8-sugerencias"); });
