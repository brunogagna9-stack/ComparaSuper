/* Mejoras 27/12 · 1: «¿Dónde conviene?» (site/js/app.js: bestSplit, bestMulti) corrido en Node sobre un carrito de
   ejemplo. Como tests/regla/mas_barato.mjs, no copia la lógica: saca las funciones del propio app.js y las evalúa aparte.
   Uso: node tests/regla/conviene.mjs entrada.json [otro/app.js]  → imprime JSON
   entrada.json = {stores: [{id, name, tipo, online}], promos: [...] (formato de promos.json), medios: ["modo"] o null,
                   products: [{id, name, offers: [{s, p, po}]}], items: [[id, cantidad]], day: 0-6,
                   exhaustivo: true (además prueba TODAS las formas de repartir entre dos comercios, para comparar)} */
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(process.argv[3] || new URL("../../site/js/app.js", import.meta.url), "utf8");   // 3.º argumento: otro app.js (p. ej. la versión anterior)
/* el texto de una declaración de app.js: «function nombre(…) {…}» o «const nombre = …» (contando llaves y paréntesis) */
function sacar(nombre) {
  const m = new RegExp(`^(?:function ${nombre}\\(|const ${nombre} = )`, "m").exec(app);
  if (!m) throw new Error(`No encontré ${nombre} en app.js`);
  let k = m.index, n = 0, abrio = false;
  for (; k < app.length; k++) {
    const ch = app[k];
    if ("{([".includes(ch)) { n++; abrio = true; } else if ("})]".includes(ch)) n--;
    if (abrio && !n && (app[m.index] === "f" ? ch === "}" : app[k + 1] === ";" || (app[k + 1] === "\n" && !/^\s*[.?:]/.test(app.slice(k + 2, k + 40))))) break;   // sigue si la línea de abajo continúa la expresión (.sort…)
    if (!abrio && ch === "\n") break;
  }
  return app.slice(m.index, k + 1).replace(/^const /, "var ") + ";";
}
const ent = JSON.parse(readFileSync(process.argv[2], "utf8"));
const ctx = { Math, Set, Map, Object, Array, Number, String, JSON, RegExp, Infinity, isFinite, console };
vm.createContext(ctx);
vm.runInContext(["nrm", "RUBRO_RX", "base", "promoOf", "bultoDe", "usable", "lineCost", "offerAt", "needs", "mineOk", "canalOk", "promosFor",
  "sinTilde", "acumDe", "PUNT_RX", "exclRx", "excluido", "payDiscount", "shipping", "isApp", "misOn", "mio", "options", "basketAt",
  "costos", "reparto", "mejorar", "bestSplit", "bestMulti"].filter(n => n === "nrm" || new RegExp(`^(function ${n}\\(|const ${n} = )`, "m").test(app)).map(sacar).join("\n"), ctx);
Object.assign(ctx, { S: { canal: ent.canal || "ambos" }, MEDIOS: ent.medios || null, SOLOMIOS: false, FAV: new Set(),
  P: { promos: ent.promos || [] }, D: { stores: ent.stores }, ST: Object.fromEntries(ent.stores.map(s => [s.id, s])) });
const BY = Object.fromEntries(ent.products.map(p => [p.id, p]));
const items = ent.items.map(([id, qty]) => ({ p: BY[id], qty }));
const run = c => vm.runInContext(c, ctx);
ctx.items = items; ctx.day = ent.day;
const parte = b => ({ s: b.sid, c: b.c, ids: b.lines.map(l => l.p.id), total: Math.round(b.total), desc: Math.round(b.pay.disc) });
const res = r => r && { total: Math.round(r.total), parts: r.parts.map(parte) };
const t0 = performance.now();
const split = run("bestSplit(items, day)");
const t1 = performance.now();
const rk = run("options().map(x => basketAt(x.sid, x.c, items, day)).filter(b => !b.miss.length).sort((a, b) => a.total - b.total)");
const t2 = performance.now(), multi = run("bestMulti")(items, ent.day, rk[0], split), t3 = performance.now();
const out = { split: res(split), multi: res(multi), uno: rk[0] ? parte(rk[0]) : null, ms: Math.round(t1 - t0 + t3 - t2) };   // ms: lo que tardaron las opciones ② y ③
if (ent.exhaustivo && ctx.reparto) {   // todas las formas de repartir los productos entre cada par de comercios
  const opts = run("options()"), reparto = run("reparto"); let mejor = null;
  for (let i = 0; i < opts.length; i++) for (let j = i + 1; j < opts.length; j++) {
    if (opts[i].sid === opts[j].sid) continue;
    for (let m = 1; m < (1 << items.length) - 1; m++) {
      const r = reparto(items, items.map((_, k) => (m >> k & 1 ? i : j)), opts, ent.day);
      if (r && (!mejor || r.total < mejor.total)) mejor = r;
    }
  }
  out.exhaustivo = res(mejor);
}
if (ent.html) {   // dibuja la pantalla entera (vConviene) con lo mínimo de página simulado, para revisar los textos
  vm.runInContext(["esc", "money", "ic", "DIAS", "DCORTO", "medio", "medioName", "topeTxt", "chanName", "optName", "price1", "rankAll", "completar", "reemplazos", "vConviene"].map(sacar).join("\n"), ctx);
  const view = { innerHTML: "" };
  Object.assign(ctx, { HOY: ent.day, PLAN: Object.fromEntries(ent.items), LISTA: {}, BY, S: { ...ctx.S, lday: ent.day }, LS: { get: (k, d) => d },
    setTab() {}, linksListos: () => true, ensureLinks: () => Promise.resolve(), firma: () => "", itemsOf: () => items, misChip: () => "", misOn: () => false,
    qtyRow: p => `<div>${p.name}</div>`, ayudaVacia: () => "", matchMedia: () => ({ matches: true }), cartBtn: () => "", storeChip: s => s,
    shortName: p => p.name, acumBadge: () => "", pagoIcon: () => "", pagoTxt: () => "", envFuente: () => "", envLinea: () => "", minNota: () => "",
    aporteLinea: () => "", canalChips: () => "", bindPlanner() {}, toast() {}, best: p => ({ c: "tienda", o: p.offers[0] }),
    $: () => view, $$: () => [], location: { hash: "#conviene" } });
  ctx.D.products = ent.products;
  ctx.P.medioBy = Object.fromEntries((ent.medios || []).map(id => [id, { id, name: id.toUpperCase() }]));
  run("vConviene()");
  out.html = view.innerHTML;
}
console.log(JSON.stringify(out));
