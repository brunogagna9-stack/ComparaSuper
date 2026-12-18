/* Auditoría 18/12/2026 · S1: la regla de «el más barato» de la web (site/js/app.js: candidatos, best, fueraDe) corrida
   en Node sobre los mismos productos que la de Python (scripts/regla_precio.py), para comprobar que dicen lo mismo.
   No copia la regla: saca las funciones del propio app.js y las evalúa aparte (sin página ni navegador).
   Uso: node tests/regla/mas_barato.mjs entrada.json  → imprime JSON
   entrada.json = {stores: [{id, fecha, online}], updated, online_updated, suc: {comercio: [[lat, lon, dir, barrio, prov]]},
                   products: [...] (formato de products.json "de siempre")} */
import { readFileSync } from "node:fs";
import vm from "node:vm";

const raiz = new URL("../../site/js/", import.meta.url);
const app = readFileSync(new URL("app.js", raiz), "utf8");
const datos = readFileSync(new URL("datos.js", raiz), "utf8");

/* el texto de una declaración de app.js: «function nombre(…) {…}» (contando llaves) o «const nombre = …;» (una línea) */
function sacar(nombre) {
  let i = app.search(new RegExp(`^function ${nombre}\\(`, "m"));
  if (i >= 0) {
    let k = app.indexOf("{", i), n = 0;
    for (; k < app.length; k++) { if (app[k] === "{") n++; else if (app[k] === "}" && !--n) break; }
    return app.slice(i, k + 1);
  }
  const m = new RegExp(`^const ${nombre} = .*$`, "m").exec(app);
  if (!m) throw new Error(`No encontré ${nombre} en app.js`);
  return m[0].replace(/^const /, "var ");
}
// constantes que van en la misma línea (const A = …, B = …;)
const linea = nombre => { const m = new RegExp(`^const .*\\b${nombre} = .*$`, "m").exec(app); if (!m) throw new Error(nombre); return m[0].replace(/^const /, "var "); };

const ent = JSON.parse(readFileSync(process.argv[2], "utf8"));
const ctx = { self: {}, Math, Set, Object, Array, Number, String, JSON, Date, RegExp, console };
vm.createContext(ctx);
if (ent.hoy) ctx.self.HOY = ent.hoy;   // fecha fija para las ofertas «hasta DD/MM» (S5)
vm.runInContext(datos, ctx);   // decodificar: rebaja online como oferta y «70% en la 2da» corregido
const codigo = [linea("DIAS_VIEJO"), linea("OBELISCO"), linea("LEJOS_SIN_DATOS"), linea("VIRTUAL"), linea("CABA_POLY"),
  sacar("enCABA"), sacar("sucValida"), sacar("dist"), sacar("fueraDe"), sacar("viejo"),
  sacar("base"), sacar("promoOf"), sacar("chans"), sacar("allChans"), sacar("bultoDe"), sacar("price1"), sacar("candidatos"), sacar("best")].join("\n");
vm.runInContext(codigo, ctx);
ctx.S = { canal: "ambos" };
ctx.SUC = ent.suc || null; ctx.PROV = "AR-C"; ctx.UBIC = null;
const fuera = vm.runInContext("fueraDe", ctx)(ent.stores, null);
// como app.js al cargar: la fecha de cada cadena contra la lectura más nueva (refD)
const refD = [ent.updated, ent.online_updated].filter(Boolean).sort().pop();
ctx.ST = Object.fromEntries(ent.stores.map(s => { const dias = s.fecha ? Math.round((new Date(refD) - new Date(s.fecha)) / 864e5) : 0; return [s.id, { ...s, dias, viejo: dias > ctx.DIAS_VIEJO }]; }));
const L = ctx.self.decodificar({ products: ent.products, imghosts: [] }, [...fuera]);
const cand = vm.runInContext("candidatos", ctx), best = vm.runInContext("best", ctx);
const out = { fuera: [...fuera].sort(), viejas: Object.values(ctx.ST).filter(s => s.viejo).map(s => s.id).sort(), productos: {} };
for (const p of L) out.productos[p.id] = { cand: cand(p).map(x => [x.e, x.v, x.o.s, x.c]), best: (b => [b.v, b.o.s, b.c])(best(p)) };
console.log(JSON.stringify(out));
