// Cuentas de las ofertas "X% en la 2da" (js/datos.js), sin navegador.
const { test, expect } = require("@playwright/test");
const path = require("path");
globalThis.self = globalThis;
require(path.join(__dirname, "../site/js/datos.js"));
const arreglar = (txt, p, pu, n = 2) => globalThis.arreglarSegunda({ txt, pu, n }, p);

test("«70% en la 2da» informado como precio de la 2.ª unidad se pasa al promedio de las dos", () => {
  const pr = arreglar("70% en la 2da", 33258, 9977);   // caso real de Nini (Dermaglos)
  expect(pr.pu).toBe(21618);   // 33.258 × (1 + 0,30) / 2
  expect(pr.n).toBe(2);
});
test("si la cadena ya informa el promedio, no se toca", () => {
  expect(arreglar("70% en la 2da", 33258, 21618).pu).toBe(21618);
  expect(arreglar("40% en la 2da", 1000, 800).pu).toBe(800);
});
test("otras promos no se tocan", () => {
  expect(arreglar("2x1", 1000, 500).pu).toBe(500);
  expect(arreglar("20% de descuento", 1000, 800, 1).pu).toBe(800);
  expect(arreglar("Precio rebajado", 1000, 700, 1).pu).toBe(700);
});
test("también entiende «2do al 50%»", () => {
  expect(arreglar("2do al 50%", 1000, 500).pu).toBe(750);
});
test("en el catálogo real ninguna oferta de la 2da queda con un descuento mayor al que promete", () => {
  const d = require(path.join(__dirname, "../site/data/products.json"));
  const L = globalThis.decodificar(d, []);
  let vistas = 0;
  for (const p of L) for (const o of p.offers) {
    const m = o.promo && /(\d{1,2})\s*%[^\d]{0,25}?\b2\s*(?:da|do)\b/i.exec(o.promo.txt);
    if (!m || !o.p) continue;
    vistas++;
    const desc = 1 - o.promo.pu / o.p;
    expect(desc).toBeLessThanOrEqual(+m[1] / 200 + 0.02);
  }
  expect(vistas).toBeGreaterThan(0);
});
