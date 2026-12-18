/* Páginas fijas para las tiendas de apps (Google Play y App Store piden una dirección propia):
     site/privacidad.html    términos de uso y política de privacidad (el mismo texto que la web, de site/js/legal.js)
     site/borrar-cuenta.html cómo borrar la cuenta y qué datos se borran
   Uso: node scripts/legal_estatico.js   (volver a correrlo cada vez que cambia legal.js; tests/run_tests.py lo controla) */
const fs = require("fs"), path = require("path"), vm = require("vm");
const SITE = path.join(__dirname, "..", "site");
const CFG = JSON.parse(fs.readFileSync(path.join(SITE, "config.json"), "utf8"));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let html = "";
const ctx = { CFG, esc, setTab() {}, $: () => ({ set innerHTML(v) { html = v; } }), console, PROV: null, enAMBA: () => false, provNombre: () => "todo el país" };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(SITE, "js", "legal.js"), "utf8") + "\nvLegalPagina();", ctx);
const fecha = (html.match(/Última actualización: ([^<.]+)/) || [])[1] || "";
const absol = h => h.replace(/href="#/g, 'href="/#');

const pagina = (titulo, cuerpo) => `<!DOCTYPE html>
<html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo} · SuperBarato</title><meta name="robots" content="index,follow"><link rel="icon" href="/img/icon-192.png">
<link rel="stylesheet" href="/css/app.css"><style>body{padding:0}.fija{max-width:860px;margin:0 auto;padding:24px 18px 60px}.fija .vuelta{display:inline-block;margin-bottom:12px;font-weight:600}</style></head>
<body><main class="fija"><a class="vuelta" href="/">← Volver a SuperBarato</a>
${cuerpo}
</main></body></html>
`;
fs.writeFileSync(path.join(SITE, "privacidad.html"), pagina("Términos de uso y privacidad", absol(html)));

const R = CFG.responsable || {};
const contacto = R.email ? `escribinos a <a href="mailto:${esc(R.email)}">${esc(R.email)}</a>` : `escribinos desde <a href="/#sugerencias">Contacto y sugerencias</a>`;
fs.writeFileSync(path.join(SITE, "borrar-cuenta.html"), pagina("Cómo borrar tu cuenta", `<section class="blk first legal">
<h1>🗑️ Cómo borrar tu cuenta de SuperBarato</h1><p class="sub">Última actualización: ${esc(fecha)}.</p>
<p>Usar SuperBarato no requiere cuenta. Si creaste una (para recibir correos o avisos de baja de precio), la podés borrar cuando quieras, desde la web o desde la app:</p>
<ol><li>Entrá a <a href="/#cuenta">Mi cuenta</a> con tu correo o con Google.</li>
<li>Tocá <b>«Borrar mi cuenta»</b> y confirmá (si entraste con contraseña, te la pedimos de nuevo por seguridad).</li></ol>
<p><b>Qué se borra, en el momento y para siempre:</b> tu correo y tu nombre, la zona, los correos que elegiste recibir, los productos que marcaste con la 🔔, y los bancos, billeteras y comercios que elegiste en «Mis medios» y «Mis comercios». No guardamos copias.</p>
<p><b>Qué no se guarda nunca en nuestros servidores:</b> tu carrito, tus listas y tus preferencias de la web quedan solo en tu teléfono o computadora; se borran desde los ajustes del navegador o desinstalando la app.</p>
<p>Si no podés entrar a tu cuenta, ${contacto} pidiendo que la borremos, desde el mismo correo de la cuenta. Lo hacemos en un plazo máximo de 5 días hábiles, como dice la <a href="privacidad.html">política de privacidad</a>.</p>
<p>Más detalles en los <a href="/privacidad.html">Términos de uso y la política de privacidad</a>.</p></section>`));
console.log("Listo: privacidad.html y borrar-cuenta.html (versión del", fecha + ")");
