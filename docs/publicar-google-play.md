# Publicar SuperBarato en Google Play

La app de Android es la misma web dentro de un "Trusted Web Activity" (TWA): no hay que mantener otro código.
Lo que cambia en la web se ve en la app sin publicar una versión nueva.

## Ya está listo en la web

- Manifest completo (`site/manifest.webmanifest`): nombre, íconos (también "maskable"), capturas, categorías, `id`.
- Funciona sin conexión (service worker) y avisa cuando hay una versión nueva.
- Páginas fijas que pide Google:
  - Política de privacidad: https://superbarato.com.ar/privacidad.html
  - Borrado de cuenta: https://superbarato.com.ar/borrar-cuenta.html
  (se arman con `node scripts/legal_estatico.js`; las pruebas avisan si quedan desactualizadas)
- Dentro de la app de Play no se muestra el botón de aportes (Cafecito): las tiendas no permiten links de pago externos.

## Lo que falta (lo hace el dueño de la cuenta)

1. **Cuenta de desarrollador de Google Play**: https://play.google.com/console · pago único de USD 25 · verificación de identidad.
   Las cuentas personales nuevas tienen que hacer una **prueba cerrada con 12 personas durante 14 días** antes de publicar.
2. **Armar la app** en https://www.pwabuilder.com con la dirección `https://superbarato.com.ar/` → "Package for stores" → Android.
   - Nombre del paquete sugerido: `ar.com.superbarato.app`
   - PWABuilder entrega el archivo `.aab` para subir a Play y un archivo `assetlinks.json`.
3. **Subir `assetlinks.json`** a `site/.well-known/assetlinks.json` (lo puede hacer Claude con el archivo que da PWABuilder).
   Sin ese archivo la app se abre con la barra de dirección arriba, como un navegador.
   Ojo: si se usa la "firma de apps de Google Play", la huella (SHA-256) correcta es la que muestra Play Console
   en *Integridad de la app → Firma de apps*, no la de la clave de subida.
4. En Play Console completar:
   - **Seguridad de los datos (Data safety)**: se recopilan correo y nombre (solo con cuenta, opcional), zona,
     preferencias (medios de pago, comercios, productos seguidos) y datos de uso sin identificar (contador de visitas).
     No se venden ni se comparten. Se pueden borrar (link de arriba). Datos cifrados en tránsito: sí.
   - **Clasificación de contenido**: cuestionario → apto para todo público.
   - **Público objetivo**: mayores de 18 (evita requisitos de apps para chicos).
   - Ficha: ícono 512 px (`site/img/icon-512.png`), gráfico de 1024×500 y 2 a 8 capturas (`site/img/capturas/`).
5. Subir el `.aab` a la prueba cerrada, invitar a los 12 testers y, pasados los 14 días, pedir el pase a producción.

## iPhone (App Store), más adelante

Apple suele rechazar apps que son "solo una web" (regla 4.2) y exige "Iniciar sesión con Apple" si hay inicio con Google
(regla 4.8). El camino es Capacitor con funciones nativas (escáner, notificaciones, widget). Cuenta de Apple Developer:
USD 99 por año.
