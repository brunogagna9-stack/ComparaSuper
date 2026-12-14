// Páginas de descuentos para Google (scripts/make_descuentos.py): «Descuentos de hoy» y una por banco o billetera.
// Se arman al publicar; en las pruebas de GitHub se arman antes de correr esto (ver publicar.yml).
const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;
const fs = require("fs");
const path = require("path");

const hay = fs.existsSync(path.join(__dirname, "..", "site", "descuentos", "index.html"));

test("las páginas de descuentos de hoy y por banco se ven y se pueden leer bien", async ({ page }) => {
  test.skip(!hay, "Primero: python3 scripts/make_descuentos.py");
  const errores = []; page.on("pageerror", e => errores.push(String(e)));
  await page.goto("descuentos/");
  await expect(page.locator("h1")).toHaveText("Descuentos de hoy en supermercados");
  await expect(page).toHaveTitle(/Descuentos de hoy en supermercados/);
  expect(await page.locator('meta[name="description"]').getAttribute("content")).toMatch(/descuento/);
  expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toMatch(/\/descuentos\/$/);
  await expect(page.locator("section.hoy h2")).toContainText("Hoy");
  // sin barra de desplazamiento hacia el costado (celular)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(r.violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => v.id)).toEqual([]);
  // la página de un banco
  const banco = page.locator(".medios a").first();
  await expect(banco).toBeVisible();
  await banco.click();
  await expect(page.locator("h1")).toContainText(/^Descuentos de /);
  await expect(page).toHaveTitle(/en supermercados/);
  await expect(page.locator("table.sem tr")).toHaveCount(7);
  expect(await page.locator(".promo").count()).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  const r2 = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(r2.violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => v.id)).toEqual([]);
  expect(errores).toEqual([]);
});
