# 0003. MapLibre GL JS como motor de mapas

- **Estado:** aceptado
- **Fecha:** 2026-12-27

## Contexto

El mapa debe mostrar relieve, miles de polígonos que cambian con el tiempo y animaciones de campañas. Las campañas deben verse en el mapa principal, mientras que el relieve en 3D puede ir en páginas anexas. Debe funcionar en móvil y no depender de un proveedor de pago.

## Decisión

MapLibre GL JS, con licencia BSD-3-Clause. Dibuja con la GPU, filtra por propiedades en el navegador, admite relieve y vista de globo, y lee PMTiles con un complemento.

Las campañas se dibujan en capas propias sobre el mismo mapa, por encima de los territorios.

El código propio del mapa se aísla en `packages/map`, para que el mapa de religiones lo reutilice.

## Alternativas

- **Mapbox GL JS.** Es muy parecido, pero con licencia propietaria y cobro por uso.
- **Leaflet.** Es sencillo, pero no está pensado para dibujar con la GPU tantos polígonos ni para el relieve.
- **OpenLayers.** Es muy completo en proyecciones. Su relieve y su animación exigen más trabajo propio.
- **CesiumJS.** Es excelente en 3D, pero demasiado pesado para un mapa que casi siempre se ve en plano. Se puede valorar en la fase 6 para las páginas anexas con relieve o ciudades en 3D.

## Consecuencias

No hay coste por visita ni dependencia de un proveedor. Las campañas de la fase 4 podrán usar deck.gl encima si las capas propias se quedan cortas. El riesgo es la fluidez al cambiar de año en móviles modestos, que se mide en la fase 0.
