// TEMPORAL (rama de prueba): la web como se va a ver en enero de 2027, con los descuentos nuevos. No va a main.
const { test, expect } = require("@playwright/test");
const listo = async page => { await page.waitForFunction(() => typeof READY !== "undefined" && READY, null, { timeout: 45000 }); await page.waitForTimeout(800); };
const pre = page => page.addInitScript(o => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, JSON.stringify(v)); }, { cs_prov: "AR-C", cs_tour: 1, cs_wiz: 1, cs_bienvenida: 1 });
const foto = (page, info, n, full) => page.screenshot({ path: `capturas-temp/${info.project.name}-${n}.png`, fullPage: !!full });
const enero = page => page.clock.setFixedTime(new Date("2027-01-05T13:00:00Z"));   // martes 5 de enero, 10 h de Argentina
test("en enero se ven los descuentos de enero y no los de diciembre", async ({ page }) => {
  await enero(page); await pre(page); await page.goto("#pagos"); await listo(page);
  const r = await page.evaluate(`({ ids: P.promos.map(p => p.id), dic: P.promos.filter(p => p.hasta < "2027-01-01").length })`);
  console.log("Descuentos visibles el 5/1/2027:", r.ids.length, r.ids.join(" "));
  expect(r.dic).toBe(0);
  await expect(page.locator("#view")).toContainText("Descuentos reales de enero 2027");
  for (const id of ["e002", "e003", "e004", "e005"]) expect(r.ids).toContain(id);
});
test("capturas descuentos enero", async ({ page }, info) => { await enero(page); await pre(page); await page.goto("#pagos"); await listo(page); await page.waitForTimeout(2500); await foto(page, info, "1-descuentos-enero", true); });
test("capturas inicio enero", async ({ page }, info) => { await enero(page); await pre(page); await page.goto("#inicio"); await listo(page); await page.waitForTimeout(2500); await foto(page, info, "2-inicio-enero", true); });
test("capturas descuentos hoy", async ({ page }, info) => { await pre(page); await page.goto("#pagos"); await listo(page); await page.waitForTimeout(2500); await foto(page, info, "3-descuentos-hoy"); });
