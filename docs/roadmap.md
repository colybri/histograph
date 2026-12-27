# Roadmap

Empezamos por el mapa de naciones y estados. Cada fase entrega algo que se puede usar y termina cuando cumple su criterio de salida, no en una fecha. El tamaño (S, M, L) compara unas fases con otras y no equivale a semanas.

| Fase | Resultado | Tamaño | Depende de |
| --- | --- | --- | --- |
| 0. Cimientos | Repositorio, integración continua y despliegue funcionando | S | – |
| 1. Mapa de estados | Mapa público con relieve y línea temporal | L | 0 |
| 2. Administración y API pública | Añadir y corregir entidades, a mano o desde fuera | L | 1 |
| 3. Wiki | Una página por entidad, enlazada con el mapa | M | 2 |
| 4. Campañas y batallas | Conflictos animados sobre el mapa | M | 2 |
| 5. Genealogías | Árboles de familias y afinidad entre casas | L | 3 |
| 6. Recursos históricos | Excavaciones, ciudades en 3D y timelapses | L | 3 |
| 7. Mapa de religiones | Segundo mapa con una cronología por religión | M | 3 |
| 8. Optimización para móvil | El mapa va fluido en un móvil real | S | 1 a 7 |

Las fases 4 a 7 no dependen entre sí, así que su orden puede cambiar.

## Fase 0. Cimientos

- Monorepo con la web, la administración, la API y el worker vacíos pero desplegables.
- Integración continua con los controles del [proceso de calidad](quality/process.md).
- [Entorno local](development/local-environment.md) con todas las aplicaciones, que arranca con `make up`.
- Entorno de producción en [OVHcloud y Cloudflare](adr/0010-cloud-platform.md).
- Migraciones de base de datos, y copia de seguridad con una restauración probada.
- Cuatro pruebas técnicas que confirman o corrigen los ADR:
  1. Mover la línea temporal por 1795-1945, el tramo más denso, dentro del [presupuesto de rendimiento](architecture/README.md#presupuestos-de-rendimiento). **Hecha:** [va fluida](trials/timeline.md), con el primer mapa por mejorar en conexiones lentas.
  2. Extraer el relieve de z0 a z8, medir lo que ocupa y revisar la licencia de sus fuentes. **Hecha:** [3,2 GB, y las licencias encajan](trials/relief.md), con un permiso por confirmar.
  3. Medir la memoria de la API y del worker al generar las teselas, para dimensionar el servidor. **Hecha:** [bastan 4 GB](trials/server-memory.md).
  4. Guardar en la CDN una consulta GraphQL fijada, y rechazar otra demasiado costosa. **Hecha en local:** [funcionan las dos](trials/api-cache.md), y falta repetirlo en Cloudflare al desplegar.

**Criterio de salida:** un cambio fusionado en `main` llega a producción sin pasos manuales, y las cuatro pruebas tienen resultado escrito. La primera parte se cumplirá al contratar el servidor. Mientras tanto, el despliegue se ensaya en local en cada pull request.

## Fase 1. Mapa de estados

1. **Mapa base.** Relieve sombreado, costas, ríos y lagos, sin fronteras ni carreteras modernas. Zoom de 0 a 8.
2. **Línea temporal.** De 4000 a. C. al presente, con reproducción, salto a un año y paso de un año. El año viaja en la URL para poder compartir la vista.
3. **Territorios.** Importación de Cliopatria, colores estables por entidad y etiquetas.
4. **Ficha y búsqueda.** Al pulsar un territorio se ven su nombre, fechas, superficie y fuente. Buscar una entidad lleva a su lugar y su época.
5. **Ciudades y topónimos.** Primera selección, con el nombre que corresponde a cada época. Cada ciudad se asocia al estado al que perteneció en cada año, y la ficha de un estado muestra las suyas.
6. **Incertidumbre.** Las fronteras aproximadas se distinguen de las que coinciden con las actuales, y los tramos sin datos se avisan.

**Fuera de esta fase:** edición, cuentas de usuario, batallas y wiki. Las correcciones se hacen en los ficheros de importación.

**Criterio de salida:** cualquiera puede recorrer de 4000 a. C. al presente y saber de qué fuente sale cada frontera. **Cumplido el 27-12-2026.** La fluidez en móviles pasa a la [fase 8](#fase-8-optimización-para-móvil), por decisión de Mario.

**Riesgo principal: los datos.** La fuente elegida no tiene ningún estado antes de 3400 a. C., solo 4 en 3000 a. C. y 12 en 1000 a. C. Ese tramo se completa con aportaciones propias citadas, empezando por lo mejor documentado, y el mapa avisa donde faltan datos. El detalle está en [Fuentes de datos](data/sources.md).

## Fase 2. Administración y API pública

- Panel con acceso por [roles](architecture/README.md#roles): lector, editor y administrador. **Hecho.**
- Edición de territorios y ciudades sobre el mapa, con sus fechas y su fuente obligatoria. **Hecho.**
- Relaciones entre entidades. **Hecho.** Los tipos nuevos se añaden desde el panel.
- Borrador, revisión y publicación, con historial y vuelta atrás. **Hecho.**
- API GraphQL pública, de lectura y, con clave, de [escritura](api/README.md). Lo que llega de fuera entra en revisión salvo que la clave sea de confianza. **Hecho.**
- [Carga por lotes](api/README.md#enviar-un-fichero) en GeoJSON y CSV por HTTP, con informe de errores por fila. **Hecho.**

**Criterio de salida:** un territorio publicado desde el panel o la API aparece en el mapa en menos de cinco minutos, y se puede deshacer. **Cumplido** en local con los datos reales: 2.000 años de fronteras de un estado tardan menos de dos minutos.

## Fase 3. Wiki

- Páginas de personas, familias, entidades territoriales y conceptos religiosos o etnográficos.
- Texto con citas, imágenes con su licencia y enlaces entre páginas.
- Mapa pequeño situado en la época de la entidad, y salto de vuelta al mapa principal.
- Páginas indexables por buscadores.

**Criterio de salida:** toda entidad del mapa tiene página, y editarla no exige tocar código.

## Fase 4. Campañas y batallas

- Guerras, campañas y batallas con participantes, resultado y fechas de precisión variable.
- Rutas de ejércitos animadas en el mapa principal con la línea temporal, que admite pasos de mes y de día.
- Páginas anexas con el detalle de una batalla, con relieve en 3D cuando aporte, por encima del zoom máximo del mapa general.

**Criterio de salida:** una campaña completa se reproduce de principio a fin y cada movimiento cita su fuente.

## Fase 5. Genealogías

- Personas, casas y dinastías, con filiaciones, matrimonios y adopciones, incluidos los vínculos dudosos.
- Neo4j [actualizado a la vez que PostgreSQL](adr/0015-graph-in-step.md), también en el entorno local.
- Árbol navegable y grafo de conexiones entre casas.
- Medida de afinidad entre casas. La fórmula se decide en un ADR al empezar la fase; el punto de partida es contar los matrimonios y los descendientes comunes por periodo.
- Conexión con el mapa: quién gobernaba cada territorio en el año elegido.

**Criterio de salida:** se puede preguntar qué casas tienen más afinidad con una dada en un periodo, y ver los vínculos que lo explican.

## Fase 6. Recursos históricos

- Recursos que aparecen en el mapa solo durante su intervalo de fechas: planos de excavaciones, reconstrucciones 3D y timelapses de una ciudad, estado o imperio.
- Visor adecuado a cada tipo, cargado solo al abrirlo.

**Criterio de salida:** hay al menos un ejemplo real de cada tipo, accesible desde el mapa.

## Fase 7. Mapa de religiones

- Segundo mapa que reutiliza el motor de territorios y tiempo.
- Cronología propia y configurable por religión.
- Extensión, lugares sagrados, cismas y concilios.

**Criterio de salida:** se añade una religión nueva desde el panel, sin cambios de código.

## Fase 8. Optimización para móvil

- Medir en móviles reales el primer mapa y el cambio de año. En la simulación, sin tarjeta gráfica, el cambio de año tarda unos 520 ms y el objetivo son 100.
- Reducir lo que se dibuja en cada cambio: ciudades, etiquetas, relieve y contornos.
- Revisar los paneles y los gestos en pantallas pequeñas.

Hasta entonces, cada fase sigue comprobando que el mapa funciona y es accesible en un móvil simulado.

**Criterio de salida:** el mapa cumple el [presupuesto de rendimiento](architecture/README.md#presupuestos-de-rendimiento) en un móvil real de gama media.

## Decisiones abiertas

| Decisión | Cuándo hace falta | Propuesta |
| --- | --- | --- |
| Contratar el servidor | Cuando el mapa de la fase 1 funcione en local | VPS-1, porque [bastan 4 GB](trials/server-memory.md). Mario decidió el 27-12-2026 esperar a tener el mapa. La [guía de producción](operations/production.md) dice qué contratar |
| Licencia del código | Antes de aceptar código de terceros | Sin decidir. El repositorio es público y sin licencia, lo que reserva todos los derechos |
| Licencia de los datos propios | Antes de abrir la API pública | CC BY 4.0, la misma que la fuente principal |
| Idiomas de la web | Fase 1 | Español primero, con textos y nombres preparados para más idiomas |
| Quién revisa las aportaciones externas | Fase 2 | Los administradores |
| Representación de fronteras actuales en disputa | Fase 1 | Hecho: el mapa muestra la disputa y sus fuentes, sin elegir una versión |
