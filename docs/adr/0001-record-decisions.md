# 0001. Registrar las decisiones como ADR

- **Estado:** aceptado
- **Fecha:** 2026-12-27

## Contexto

El proyecto abarca muchas funcionalidades que llegarán a lo largo del tiempo. Sin un registro, el motivo de cada elección se pierde y se vuelve a discutir.

## Decisión

Las decisiones difíciles de revertir se escriben como ADR en `docs/adr`, en español, y se aprueban en un pull request. Los nombres de los ficheros van en inglés, como los commits.

## Alternativas

- **Una wiki externa.** Se separa del código y se queda atrás.
- **Solo los pull requests.** Explican un cambio, pero cuesta encontrar en ellos una decisión meses después.

## Consecuencias

Cada decisión cuesta algo más de tiempo. A cambio, quien llegue nuevo entiende el proyecto sin preguntar.
