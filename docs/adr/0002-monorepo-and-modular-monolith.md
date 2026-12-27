# 0002. Monorepo en TypeScript y monolito modular

- **Estado:** aceptado
- **Fecha:** 2026-12-27

## Contexto

La web, la administración, la API y los trabajos comparten reglas delicadas, sobre todo las fechas anteriores a Cristo y los tipos de relación. El equipo es muy pequeño y el alojamiento debe ser barato.

## Decisión

- Un solo repositorio con espacios de trabajo de pnpm.
- TypeScript en todas las aplicaciones, sobre Node.js 26, la versión LTS más reciente.
- **El frontal y el backend son aplicaciones separadas** dentro del mismo repositorio. La web y el panel solo hablan con el backend a través de su API, y cada parte se despliega por su cuenta.
- Un backend único dividido en módulos con límites comprobados automáticamente. El worker es otro proceso del mismo código.
- La versión de TypeScript se fija en la fase 0. La última es la 7.1, pero el comprobador de Astro (`@astrojs/check` 0.9.12) declara compatibilidad solo con las versiones 5 y 6.

## Alternativas

- **Python con Django o FastAPI.** Tiene mejores bibliotecas geográficas y un panel de administración casi gratis. Obliga a duplicar en el navegador las reglas de fechas y los contratos, y la parte más compleja del proyecto es el mapa, que es JavaScript. Python sigue siendo válido para análisis puntuales de datos.
- **Microservicios.** Añaden coste y operación sin resolver ningún problema actual.
- **Un repositorio por aplicación.** Un cambio de contrato exigiría coordinar varios pull requests.

## Consecuencias

Las reglas se escriben una sola vez y un cambio completo cabe en un pull request. Los trabajos geográficos pesados se delegan en PostGIS y tippecanoe. Si un módulo necesita escalar por separado, sus límites permiten extraerlo.
