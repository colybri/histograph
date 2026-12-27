# Reglas para los commits

Seguimos [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/). **Los mensajes y los títulos de los pull requests se escriben en inglés.** Así el historial se entiende de un vistazo y permite generar la lista de cambios de cada versión.

## Formato

```text
type(scope): description

Why the change is needed and what to know about it.

Closes #12
```

## Reglas

1. **Un commit, un propósito.** Si la descripción necesita un «and», probablemente son dos commits.
2. **Descripción** en imperativo, en minúscula, sin punto final. La primera línea completa no pasa de 72 caracteres.
3. **El cuerpo explica el porqué.** El qué ya se ve en el código. Es opcional si el motivo es evidente.
4. **Ámbito** opcional, con uno de los nombres de la lista.
5. **Cambio incompatible:** añade `!` antes de los dos puntos y un pie `BREAKING CHANGE:` que diga cómo adaptarse.
6. **Datos históricos:** todo commit `data` lleva un pie `Source:` con el origen y su licencia.
7. **Incidencias:** `Closes #12` si la cierra y `Refs #12` si solo se relaciona.
8. **Ayuda de IA:** se indica con un pie `Co-Authored-By:`.
9. **Nunca** se incluyen secretos, datos personales ni ficheros generados.

El título del pull request sigue el mismo formato. Al fusionar, sus commits se unen en uno solo y ese título es lo que queda en `main`.

## Tipos

| Tipo | Cuándo se usa |
| --- | --- |
| `feat` | Funcionalidad nueva para quien usa la web, el panel o la API |
| `fix` | Corrección de un error |
| `data` | Alta o corrección de datos históricos |
| `docs` | Solo documentación |
| `refactor` | Cambio interno que no altera el comportamiento |
| `perf` | Mejora de rendimiento |
| `test` | Solo pruebas |
| `build` | Dependencias, empaquetado o contenedores |
| `ci` | Integración continua y despliegue automático |
| `chore` | Mantenimiento que no encaja en los anteriores |
| `revert` | Deshace un commit anterior e indica cuál |

`data` es un tipo propio, que no está entre los habituales. Separa «la frontera estaba mal» de «el programa fallaba».

## Ámbitos

`web`, `admin`, `api`, `worker`, `domain`, `contracts`, `map`, `db`, `adr` y `costs`. Los ocho primeros son las carpetas de `apps/` y `packages/`. Si el cambio afecta a varios, se omite.

## Ejemplos

```text
feat(map): add timeline playback
```

```text
fix(domain): correct the step between 1 BC and AD 1

The historical calendar has no year zero, and the conversion shifted
every earlier date by one year.

Closes #31
```

```text
data: correct the extent of the Roman Empire in 117

Source: Cliopatria, CC BY 4.0
```

```text
feat(api)!: return dates in EDTF format

BREAKING CHANGE: the `year` field is replaced by `date`.
```

Mejor evitar mensajes como `changes`, `several fixes` o `fix: fix bug`, que no dicen nada a quien los lea después.

## Plantilla

El fichero [.gitmessage](../../.gitmessage) recuerda el formato al escribir un commit. Se activa una vez en cada copia del repositorio:

```bash
git config commit.template .gitmessage
```

Las líneas que empiezan por `#` no se guardan en el mensaje.

## Comprobación automática

commitlint aplica estas reglas en cada pull request, tanto al título como a cada commit. Los pull requests de Dependabot quedan exentos, porque redacta sus propios títulos. Quien ejecute `pnpm install` en su copia del repositorio tiene además la comprobación al crear el commit.
