/* SuperBarato: funciona sin internet con lo último que se vio (por ejemplo, adentro del súper sin señal).
   Usa Workbox (de Google, código abierto, licencia MIT), guardado en js/vendor/workbox/.
   - Página principal, código y estilos: lo guardado al instante, y se revisa en segundo plano si hay una versión
     nueva (si la hay, la web avisa «Hay una versión nueva» con un botón). mejoras 27/12 · 10: antes se esperaba a la
     red hasta 2,5 s por la página y otros 2,5 s por el código, así que con «una rayita» de señal adentro del súper la
     pantalla quedaba en blanco 5 a 8 s aunque todo estuviera guardado.
   - Datos de precios y las demás páginas (descuentos, guías, productos): primero la red (siempre lo más nuevo); si no
     hay señal o tarda demasiado, lo guardado.
   - Librerías (mapa, escáner, gráficos) y fotos de productos: lo guardado al instante.
   - Mapas (OpenStreetMap): se guardan los pedazos que ya viste. */
importScripts("js/vendor/workbox/workbox-sw.js");
workbox.setConfig({ modulePathPrefix: "js/vendor/workbox/", debug: false });

const VERSION = "cs-v19";   // mejoras 27/12 · 3: «Conviene» pasa a «Mi compra» (antes v18: página y código se abren desde lo guardado)
const { registerRoute, setCatchHandler } = workbox.routing;
const { NetworkFirst, CacheFirst, StaleWhileRevalidate } = workbox.strategies;
const { ExpirationPlugin } = workbox.expiration;
const { CacheableResponsePlugin } = workbox.cacheableResponse;

const APP = `${VERSION}-app`, DATOS = `${VERSION}-datos`;
// lo básico para que la web abra sin señal; las herramientas que se bajan al usarlas (asistente, tickets, elegir
// provincia, lector de tickets) se guardan la primera vez que se usan, no antes. js/secciones.js (mapa, escáner, modo
// «En el súper»…) no se baja al entrar, pero se guarda acá para que funcione en el súper aunque no haya señal
const BASE = ["./", "index.html", "css/app.css", "js/app.js", "js/datos.js", "js/provincias.js", "js/cuenta.js", "js/buscador.js", "js/motor.js", "js/secciones.js", "fonts/plus-jakarta-sans-latin-wght-normal.woff2", "js/vendor/idb-keyval.js", "config.json", "manifest.webmanifest", "img/icon-192.png"];

self.addEventListener("install", e => { e.waitUntil(caches.open(APP).then(c => c.addAll(BASE)).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", e => {
  const vivas = new Set([APP, DATOS, "cs-libs", "cs-fotos", "cs-mapas"]);
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => !vivas.has(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const mismo = u => u.origin === self.location.origin;
// librerías pesadas (se bajan solo cuando se usan): no cambian, se guardan
registerRoute(({ url }) => (mismo(url) && /\/js\/vendor\//.test(url.pathname)) || /cdn\.jsdelivr\.net|tessdata/.test(url.host + url.pathname),
  new CacheFirst({ cacheName: "cs-libs", plugins: [new CacheableResponsePlugin({ statuses: [0, 200] }), new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 24 * 3600 })] }));
// precios, descuentos, sucursales: lo más nuevo; sin señal, lo último guardado
registerRoute(({ url }) => mismo(url) && /\/data\/.*\.json$/.test(url.pathname),
  new NetworkFirst({ cacheName: DATOS, networkTimeoutSeconds: 2, plugins: [new CacheableResponsePlugin({ statuses: [200] })] }));   // mejoras 27/12 · 10: antes 3,5 s
// mejoras 27/12 · 10: página principal, código, estilos y tipografía: lo guardado al instante y se revisa en segundo
// plano. Si la página que llegó es distinta de la guardada (se publicó una versión nueva), se avisa a la web.
const raiz = u => { const b = new URL("./", self.registration.scope).pathname; return u.pathname === b || u.pathname === b + "index.html"; };
const distinta = (a, b) => ["etag", "last-modified", "content-length"].some(k => a.headers.get(k) !== b.headers.get(k));
const avisaNueva = { cacheDidUpdate: async ({ request, oldResponse, newResponse }) => {
  if (oldResponse && request.mode === "navigate" && distinta(oldResponse, newResponse)) (await self.clients.matchAll({ type: "window" })).forEach(c => c.postMessage({ t: "nueva" }));
} };
registerRoute(({ url, request }) => mismo(url) && ((request.mode === "navigate" && raiz(url)) || /\.(js|css|webmanifest|woff2)$/.test(url.pathname) || /\/config\.json$/.test(url.pathname)),
  new StaleWhileRevalidate({ cacheName: APP, matchOptions: { ignoreSearch: true }, plugins: [new CacheableResponsePlugin({ statuses: [200] }), avisaNueva] }));
// las demás páginas propias (descuentos, guías, productos) e imágenes propias: primero la red
registerRoute(({ url, request }) => mismo(url) && (request.mode === "navigate" || /\.(js|css|json|webmanifest|png|svg)$/.test(url.pathname)),
  new NetworkFirst({ cacheName: APP, networkTimeoutSeconds: 2.5, plugins: [new CacheableResponsePlugin({ statuses: [200] })] }));
// fotos de productos (de las tiendas)
registerRoute(({ request, url }) => request.destination === "image" && !/tile\.openstreetmap/.test(url.host),
  new StaleWhileRevalidate({ cacheName: "cs-fotos", plugins: [new CacheableResponsePlugin({ statuses: [0, 200] }), new ExpirationPlugin({ maxEntries: 600, maxAgeSeconds: 30 * 24 * 3600, purgeOnQuotaError: true })] }));
// pedazos del mapa de OpenStreetMap
registerRoute(({ url }) => /tile\.openstreetmap\.org$/.test(url.host) || (/tiles\.openfreemap\.org$/.test(url.host) && /\.(pbf|png|webp)$/.test(url.pathname)),
  new CacheFirst({ cacheName: "cs-mapas", plugins: [new CacheableResponsePlugin({ statuses: [0, 200] }), new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 14 * 24 * 3600, purgeOnQuotaError: true })] }));

// sin señal y sin nada guardado para esa dirección: se muestra la página principal guardada
// (una página de producto /p/CODIGO.html se abre en la web principal con esa ficha: si se devolviera la página principal
// en la dirección /p/..., los archivos de diseño no se encontrarían y se vería sin estilos)
setCatchHandler(async ({ request, url }) => {
  const base = new URL("./", self.registration.scope).pathname;
  if (request.mode === "navigate" && url.pathname !== base && url.pathname !== base + "index.html") {
    const m = url.pathname.match(/\/p\/(\d+)\.html$/);
    return Response.redirect(self.registration.scope + (m ? `#p-${m[1]}` : url.hash), 302);
  }
  if (request.mode === "navigate") return (await caches.match("index.html", { ignoreSearch: true })) || (await caches.match("./")) || Response.error();
  return Response.error();
});
