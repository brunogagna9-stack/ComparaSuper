/* mejoras 27/12 · 10: la portada dibuja «Ofertas destacadas» y «Lo más buscado» con el archivo chico data/inicio.json
   (scripts/make_inicio.py) antes de que llegue el catálogo. Este script corre las funciones de la propia web
   (destacadasTodas y canasta de site/js/app.js) con el archivo chico y con el catálogo entero, para comprobar que eligen
   los mismos productos. Uso: node tests/regla/inicio.mjs products.json inicio.json [regionales,separadas,por,coma]
   → imprime JSON {ofertas: [ids con el chico, ids con el entero], canasta: [...]} */
import { readFileSync } from "node:fs";
import vm from "node:vm";

const raiz = new URL("../../site/js/", import.meta.url);
const app = readFileSync(new URL("app.js", raiz), "utf8");
function sacar(nombre) {
  let i = app.search(new RegExp(`^function ${nombre}\\(`, "m"));
  if (i < 0) { const m = new RegExp(`^const ${nombre} = .*$`, "m").exec(app); if (!m) throw new Error(nombre); return m[0].replace(/^const /, "var "); }
  let k = app.indexOf("{", i), n = 0;
  for (; k < app.length; k++) { if (app[k] === "{") n++; else if (app[k] === "}" && !--n) break; }
  return app.slice(i, k + 1);
}
const ctx = { self: { HOY: "2026-11-11" }, Math, Set, Object, Array, Number, String, JSON, Date, RegExp, console };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL("datos.js", raiz), "utf8"), ctx);
const canastaLista = /^const CANASTA = \[[\s\S]*?\];/m.exec(app)[0].replace(/^const /, "var ");
vm.runInContext([sacar("nrm"), sacar("base"), sacar("veredicto"), canastaLista, "var CAN = null, CAN_DE = null;", "var esE = p => (p.cat || \"\").startsWith(\"e-\");",
  sacar("canasta"), sacar("destacadasTodas")].join("\n"), ctx);
const fuera = (process.argv[4] || "").split(",").filter(Boolean);
ctx.D = { regionales: [], products: [] }; ctx.ST = {};
const leer = f => ctx.self.decodificar(JSON.parse(readFileSync(f, "utf8")), fuera);
const chico = leer(process.argv[3]), entero = leer(process.argv[2]);
const top = L => ({ o: vm.runInContext("destacadasTodas", ctx)(L).slice(0, 8).map(x => x.p.id), c: vm.runInContext("canasta", ctx)(L).slice(0, 8).map(x => x.p.id) });
const a = top(chico), b = top(entero);
console.log(JSON.stringify({ ofertas: [a.o, b.o], canasta: [a.c, b.c], productos: chico.length }));
