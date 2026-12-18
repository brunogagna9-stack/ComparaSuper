/* SuperBarato: lee el archivo de productos. Lo usan la página y el proceso de fondo (buscador.js).
   Entiende los dos formatos: el de siempre ({products: [...]}) y el "por columnas" (v2), que arma
   scripts/build_data.py: pesa menos y se lee más rápido. */
(function (g) {
  const K = ["p", "po", "pon", "pmax", "bulto", "promo", "chg", "anom", "low"];
  /* "70% en la 2da": algunas cadenas (Nini) informan como precio unitario el de la 2.ª unidad sola
     (precio × 0,30), no el promedio de las dos. Así la web mostraba "$9.977 c/u · −70%" cuando llevando 2
     cada una sale $21.618 (−35%), y el carrito cobraba de menos. Si el número coincide con ese error, se pasa
     al promedio real: precio × (1 − X/200), llevando 2. Si la cadena ya informa bien el promedio, no se toca. */
  g.arreglarSegunda = function (pr, p) {
    const m = /(\d{1,2})\s*%[^\d]{0,25}?\b2\s*(?:da|do|°|º|a)\b/i.exec(pr.txt || "") || /\b2\s*(?:da|do|°|º)\b[^\d]{0,20}?(\d{1,2})\s*%/i.exec(pr.txt || "");
    if (!m) return pr;
    const x = +m[1] / 100;
    if (x > 0 && x <= 1 && Math.abs(pr.pu - p * (1 - x)) <= p * 0.02) { pr.pu = Math.round(p * (1 - x / 2)); pr.n = Math.max(pr.n || 0, 2); }
    return pr;
  };
  /* Auditoría 18/12 · S5: «Oferta hasta 17/12» ya no vale el 18/12, y los precios nuevos llegan recién a la tarde.
     Fecha de Argentina; sin año, el más cercano (en diciembre, «hasta 05/01» es de enero que viene). */
  g.vencida = function (txt, hoy) {
    hoy = hoy || g.HOY || new Date(Date.now() - 108e5).toISOString().slice(0, 10);
    const m = /hasta\D{0,12}?(?:(\d{4})-(\d\d)-(\d\d)|(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?)/i.exec(txt || "");
    if (!m) return false;
    if (m[1]) return `${m[1]}-${m[2]}-${m[3]}` < hoy;
    const mm = +m[5], dd = +m[4], ma = +hoy.slice(5, 7);
    let y = m[6] ? +m[6] % 100 + 2000 : +hoy.slice(0, 4) + (mm - ma > 6 ? -1 : mm - ma < -6 ? 1 : 0);
    return !(mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) ? false : `${y}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}` < hoy;
  };
  g.decodificar = function (d, fuera) {
    let L;
    if (d.products) L = d.products;
    else {
      const P = d.P, n = P.id.length;
      L = new Array(n);
      for (let i = 0; i < n; i++) {
        const offers = d.O[i].map(a => {
          const o = { s: d.sids[a[0]] };
          for (let j = 1; j < a.length; j++) {
            const v = a[j]; if (v == null) continue;
            const k = K[j - 1];
            o[k] = k === "promo" ? { txt: v[0], pu: v[1], n: v[2] } : k === "chg" ? { prev: v[0], pct: v[1] } : v;
          }
          return o;
        });
        const x = { id: P.id[i], name: P.name[i], brand: P.brand[i], cat: P.cat[i] >= 0 ? d.cats_i[P.cat[i]] : "", bq: P.bq[i], bu: P.bu[i] >= 0 ? d.bus[P.bu[i]] : null, offers };
        if (P.img[i]) x.img = P.img[i];
        if (P.hab && P.hab[i]) x.hab = P.hab[i];   // precio habitual [mediana, días, subió hace poco] (scripts/build_data.py, habitual)
        L[i] = x;
      }
    }
    if (fuera && fuera.length) { const F = new Set(fuera); L = L.filter(x => (x.offers = x.offers.filter(o => !F.has(o.s))).length); }
    for (const x of L) {
      if (x.img && !/^https?:/.test(x.img) && d.imghosts) { const [h, id, f] = x.img.split("/"); x.img = `https://${d.imghosts[+h]}/arquivos/ids/${id}-300-300/${f}`; }
      for (const o of x.offers) {
        if (o.pon && o.po) o.promoo = { txt: `${Math.round((1 - o.pon / o.po) * 100)}% menos comprando online`, pu: o.pon, n: 1 };
        if (o.promo && g.vencida(o.promo.txt)) delete o.promo;
        if (o.promo && o.p) g.arreglarSegunda(o.promo, o.p);
      }
    }
    return L;
  };
})(self);
