# Notas de revisión — App Store Connect

Pega el bloque de abajo en **App Store Connect → App Review Information → Notes**
en cada subida. Responde además en el chat de la revisión apuntando al revisor a
la ruta de ejemplo (no necesita login).

---
FINALIDAD Y PÚBLICO (Punto 2)
Ruta Escolà es un planificador y optimizador de rutas de reparto. El usuario
introduce una lista de paradas (dirección, teléfono, franja horaria de
entrega, notas). La app geocodifica las direcciones, calcula los tiempos de
viaje con tráfico en directo y ordena las paradas para llegar dentro del
horario de cada cliente conduciendo lo menos posible. Durante la ruta
recalcula desde la ubicación actual del conductor y abre Waze o Google Maps
para la navegación paso a paso. Público objetivo: conductores de reparto y
pequeños distribuidores que planifican rutas con varias paradas.

CÓMO PROBAR LA APP — SIN NECESIDAD DE LOGIN (Punto 3)
La app no necesita ninguna cuenta.
1. Abra la app y vaya a la pestaña "Ruta".
2. Pulse "Probar una ruta de ejemplo" / "Practicar con una ruta de ejemplo":
   se cargan 6 paradas de muestra. (También puede añadir paradas a mano o
   pegar una lista.)
3. Pulse "Optimizar ruta" para ordenarlas por tráfico y franjas horarias.
4. Pulse "Empezar ruta"; "Waze"/"Maps" abre la navegación y "Siguiente"
   avanza y recalcula.
5. Las pestañas "Clientes" y "Ajustes" muestran clientes y opciones.
El botón opcional "Traer mi ruta" importa una ruta desde el portal privado de
reparto de una empresa; requiere cuenta de empleado y NO es necesario para
revisar la app.

SERVICIOS EXTERNOS (Punto 4)
- Geocodificación: ICGC, CartoCiudad (IGN, España), Nominatim (OpenStreetMap).
- Tiempos/distancias: openrouteservice (HeiGIT, Univ. de Heidelberg).
- Tráfico: TomTom. Teselas del mapa: ICGC.
- Navegación: abre Waze o Google Maps del usuario.
Solo se envía la dirección/coordenadas de cada consulta; nunca nombres ni
teléfonos. No hay servidor propio ni analítica/seguimiento.

DIFERENCIAS REGIONALES (Punto 5)
Funciona igual en todas las regiones. Mapa y geocodificación optimizados para
España (Cataluña); fuera de ahí usa OpenStreetMap. Nada bloqueado por región.

SECTOR REGULADO / MATERIAL DE TERCEROS (Punto 6)
No aplica. Servicios de mapas públicos y con licencia abierta (ICGC y
CartoCiudad CC BY 4.0; OpenStreetMap ODbL), usados dentro de sus condiciones.

COMPRAS DENTRO DE LA APP (Punto 7)
Ninguna. Sin compras, sin suscripciones, sin contenido de pago.

CUENTAS / CONTENIDO DE USUARIO
Sin cuentas (sin registro, login ni borrado de cuenta) y sin contenido
generado por usuarios compartido. Todos los datos se guardan solo en el
dispositivo y se borran al desinstalar.

GRABACIÓN DE PANTALLA (Punto 1) — guion:
iPhone físico, vertical. 1) Abrir app → pestaña Ruta. 2) "Probar una ruta de
ejemplo" → 6 paradas. 3) "Optimizar ruta". 4) "Empezar ruta" → pulsar
Waze/Maps (que se vea abrir) y "Siguiente". 5) Pestañas Clientes y Ajustes.
---

## Nota sobre la versión (interna, no pegar en Apple)

La versión del código (service worker y JS) es la que marca `VERSION` en
`sw.js` y `js/app.js`. **Antes de enviar, alinea la versión visible de la ficha
de App Store Connect (el número "1.0" / CFBundleShortVersionString) con el
estado real de la app.** El "1.0" del rechazo es solo la etiqueta de la ficha,
no la versión del código.
