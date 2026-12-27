# 0005. Relieve propio y zoom máximo 8

- **Estado:** aceptado
- **Fecha:** 2026-12-27

## Contexto

Mario pide que se aprecie el relieve y que el mapa tenga un zoom máximo. Las fronteras históricas disponibles tienen una precisión de unos 8 km, así que acercarse mucho sugeriría una exactitud que no existe. Además, cada nivel de zoom añadido multiplica el tamaño del relieve.

## Decisión

- **Zoom de 0 a 8** en el mapa general. Con teselas de 512 px, el nivel 8 equivale a unos 300 m por píxel en el ecuador: se distinguen valles y sierras, y una región llena la pantalla.
- Los territorios se generan hasta el nivel 6 y se amplían en los dos últimos.
- **Relieve sombreado** a partir de un modelo de elevación, en formato Terrarium y WebP, extraído de Mapterhorn y servido desde nuestro almacenamiento.
- El mapa base usa Natural Earth, sin carreteras ni fronteras actuales, que serían un anacronismo.
- Lo que necesite más detalle, como una batalla, una excavación o una ciudad, se abre en su propio mapa con su propio límite de zoom.
- El relieve del mapa principal es sombreado y plano. El 3D queda para las páginas anexas.

## Alternativas

- **Zoom 10 o más.** Una muestra de 90 teselas por nivel estima entre 3 y 4 GB hasta el nivel 8, y más de 10 GB adicionales solo para el nivel 10. No aporta nada a fronteras con 8 km de error.
- **Zoom 6.** Ocuparía muy poco, pero el relieve perdería interés al mirar una región.
- **Un servicio comercial de relieve.** Cobra por uso y crea dependencia.
- **AWS Terrain Tiles.** Es la alternativa si la licencia de alguna fuente de Mapterhorn no encaja.

## Consecuencias

El relieve cabe en una cuota de almacenamiento pequeña y apenas cambia. La fase 0 debe medir el tamaño real y revisar las licencias de las fuentes de Mapterhorn, porque todavía no hemos podido consultar su lista completa. El zoom máximo es un parámetro: subirlo solo exige generar más niveles.
