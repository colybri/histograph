# 0011. Integración continua sobre una rama principal

- **Estado:** propuesto
- **Fecha:** 2026-12-27

## Contexto

El equipo es pequeño y parte del trabajo lo hará una IA. La revisión humana es el recurso más escaso, así que debe dedicarse a lo que una máquina no puede juzgar.

## Decisión

- Una rama principal siempre desplegable, con ramas cortas y pull requests.
- Los controles automáticos bloquean la fusión, y Mario da la aprobación final.
- Los datos históricos pasan controles igual que el código.
- Pocas pruebas de recorrido completo y muchas en las reglas de dominio.
- Biome para formato y estilo, y GitHub Actions para la integración continua.

El detalle está en el [proceso de calidad](../calidad/proceso.md).

## Alternativas

- **GitFlow.** Está pensado para versiones paralelas, y aquí solo hay una en producción.
- **ESLint y Prettier.** Tienen más reglas disponibles, pero son dos herramientas y más configuración. Se revisará si falta alguna regla importante.
- **Exigir un porcentaje global de cobertura.** Fomenta pruebas que no comprueban nada útil.

## Consecuencias

Cada cambio tarda unos minutos más en entrar. A cambio, los errores de fechas, de fronteras y de contrato se detectan antes de publicarse.
