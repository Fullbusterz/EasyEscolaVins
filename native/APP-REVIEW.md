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

Hay **tres numeraciones distintas** y no tienen por qué coincidir:

- **App Store Connect (ficha / binario iOS):** la build rechazada es
  **1.20.4 (8)** (`CFBundleShortVersionString` 1.20.4, `CFBundleVersion` 8).
  Estos valores los pone el CI al compilar, no el repo: el `project.pbxproj`
  commiteado aún dice `MARKETING_VERSION = 1.0` y build `1`.
- **Caché del PWA:** `VERSION` en `sw.js` y `js/app.js` está en **1.20.2**. Es
  la versión de la caché web (service worker), independiente del número de iOS.

Para resolver **este** rechazo (Guideline 2.1, "Information Needed") **no hace
falta una build nueva**: se responde en el Resolution Center con la info y el
vídeo, se rellena el campo Notes, y Apple vuelve a revisar la misma build 8.
Solo sube un binario nuevo si cambias código nativo; en ese caso, incrementa el
build de iOS (9).

---

## Mensaje de respuesta a App Review (pegar en "Responder al equipo de revisión")

En inglés, que es como se comunica App Review. Antes de enviarlo, adjunta la
grabación de pantalla (guion arriba).

> Hello, and thank you for the review.
>
> **Purpose and audience.** Ruta Escolà is a general-purpose delivery route
> planner and optimizer. The user enters a list of stops (address, phone,
> delivery time window, notes); the app geocodes them, computes travel times
> with live traffic, and orders the stops to arrive within each stop's time
> window while driving as little as possible. During the route it recalculates
> from the driver's current location and opens Waze or Google Maps for
> turn-by-turn navigation. Target audience: delivery drivers and small
> distributors who plan multi-stop routes.
>
> **No account is needed — there are no accounts.** The app has no
> registration, no login and no account deletion, because it creates no
> accounts. To review the full flow without any credentials:
> 1. Open the app and go to the "Ruta" (Route) tab.
> 2. Tap "Probar una ruta de ejemplo" (Try a sample route): 6 sample stops are
>    loaded. (You can also add stops manually or paste a list.)
> 3. Tap "Optimizar ruta" (Optimize route).
> 4. Tap "Empezar ruta" (Start route); "Waze"/"Maps" opens navigation and
>    "Siguiente" (Next) advances and recalculates.
> 5. The "Clientes" (Customers) and "Ajustes" (Settings) tabs show customers
>    and options.
>
> **Guideline 3.2.** The app is not restricted to a single company's employees.
> Anyone who plans multi-stop delivery routes can use it by entering stops
> manually or by optimizing the sample route. The "Traer mi ruta" (Import my
> route) button is an optional integration that imports a route from a delivery
> company's private portal; it requires an employee account of that company and
> is not needed to use or review the app. The core features — entering,
> optimizing and navigating routes — work for any user without it.
>
> Complete answers to points 1–7 are in the App Review Information → Notes
> field, and a screen recording of the sample-route flow is attached.
>
> Thank you.
