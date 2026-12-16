# Guía de estilo común · KyraNoHard y SuperBarato

Dos marcas, una familia (revisión del 16/12/2026, punto 12). Cada web mantiene su logo y su color principal; lo que se comparte es cómo hablamos, cómo mostramos un precio y cómo se ven los avisos. Este archivo es igual en los dos repositorios: si se cambia uno, se cambia el otro.

## Cómo hablamos
- De vos, en castellano rioplatense, con frases cortas y palabras de todos los días.
- Primero lo que importa: el precio, dónde y si conviene. Después, el detalle.
- Sin exagerar: nada de «increíble», «imperdible» ni signos de exclamación de más.
- Cuando algo no se sabe, se dice («todavía no tenemos 14 días de precios para opinar»).
- Lo que dice una tienda o un banco se cuenta como suyo («la tienda lo anuncia como oferta»).

## Palabras fijas (iguales en las dos webs)
| Situación | Texto |
|---|---|
| 5% o más debajo del precio habitual | **Buen precio** |
| Entre −5% y +5% | **Precio normal** |
| 5% o más arriba | **Más caro que lo habitual** |
| Bajó, pero antes había subido | **Oferta inflada** |
| La tienda más barata que dice tener stock | **Más barata con stock** |
| La más barata está 40% o más debajo de la siguiente | **Mucho más barato que en las demás**: puede ser oferta o error |
| Cuotas | «12 cuotas de $2.162, total $25.944, 33% más que en efectivo». «Sin interés» solo si el total no supera el contado |
| Fecha del precio | «leído hace 2 h» o «precio del 12/12» |

El precio habitual es la mediana del mejor precio de cada día (KyraNoHard: con el historial que guardamos; SuperBarato: últimos 30 días). Hacen falta 14 días.

## Formatos
- Plata: `$1.234.567`, sin centavos, punto de miles. En cuotas, el valor de cada cuota redondeado.
- Fechas: `16/12` en listas, «16 de diciembre de 2026» en páginas para Google.
- Porcentajes: sin decimales salvo que haga falta (`▼ 48,5%` en bajas grandes está bien).

## Colores de estado (semáforo)
Los dos sitios usan los mismos significados, cada uno con su tono:
- Verde: buen precio, baja real, con stock.
- Gris: precio normal, dato sin opinión.
- Naranja: más caro que lo habitual, oferta inflada o dudosa, dato viejo.
- Rojo: solo errores (sin stock, no se pudo leer).

## Botones y lectura
- Texto de botón: verbo + qué hace («Mandar por WhatsApp», «Ver todas las bajas»).
- Cada ícono del encabezado lleva su palabra debajo (Letra, Historial, Carrito…).
- Botón de letra «Aa» siempre a la vista; tres tamaños.
- Un solo botón flotante, que se corre al bajar para no tapar «Agregar» o «Ir a la tienda».
- Zonas para tocar de 44 px o más; letra base de 16 px o más; contraste AA.

## Compartir
Texto armado para WhatsApp: «Mirá: {producto} está a {precio} en {comercio}, el más barato de N. Lo vi en {web}: {link}». Para listas y armados: una línea por producto y el total.

## Pie de página
- Cada web enlaza a la otra en el pie: «De la misma familia: …».
- Las dos tienen la página «Cómo calculamos» con estas reglas.

## Aporte voluntario
- Texto: «☕ Invitanos un café» y «{web} es gratis y se sostiene con aportes voluntarios».
- Va al lado del ahorro que la web acaba de mostrar, nunca tapando nada ni interrumpiendo.
- Se prende solo si `config.json` tiene el link en `"aporte"`. Vacío = no aparece. No se muestra dentro de apps de tiendas (Google Play).
