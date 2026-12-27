/* mejoras 27/12 · 8 y 11: el veredicto de precio («Buen precio», «Precio normal», «Más caro que lo normal») de la web
   (site/js/app.js: veredicto y verTxt) corrido en Node, para comprobar que las páginas /p/ y /precios/ (Python,
   scripts/regla_precio.py) dicen lo mismo. Como mas_barato.mjs: saca las funciones del propio app.js.
   Uso: node tests/regla/veredicto.mjs entrada.json  → imprime JSON
   entrada.json = [{hab: [...], ahora: n, oferta: bool}, …] */
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../../site/js/app.js", import.meta.url), "utf8");
function sacar(nombre) {
  let i = app.search(new RegExp(`^function ${nombre}\\(`, "m"));
  if (i < 0) { const m = new RegExp(`^const ${nombre} = .*$`, "m").exec(app); if (!m) throw new Error(nombre); return m[0].replace(/^const /, "var "); }
  let k = app.indexOf("{", i), n = 0;
  for (; k < app.length; k++) { if (app[k] === "{") n++; else if (app[k] === "}" && !--n) break; }
  return app.slice(i, k + 1);
}
const ctx = { Math, Number, String, D: { regionales: [] }, ST: {} };
vm.createContext(ctx);
vm.runInContext([sacar("money"), sacar("veredicto"), sacar("verTxt")].join("\n"), ctx);
const casos = JSON.parse(readFileSync(process.argv[2], "utf8"));
const ver = vm.runInContext("veredicto", ctx), txt = vm.runInContext("verTxt", ctx);
console.log(JSON.stringify(casos.map(c => { const v = ver({ hab: c.hab }, c.ahora); return v ? txt(v, c.oferta) : null; })));
