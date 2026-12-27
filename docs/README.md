# Documentación de Histograph

Se escribe en español y vive junto al código: un cambio que altera el comportamiento, la arquitectura o los datos actualiza su documento en el mismo pull request.

| Documento | Para qué sirve |
| --- | --- |
| [Roadmap](roadmap.md) | Fases, entregables y criterio de salida de cada una |
| [Arquitectura](architecture/README.md) | Componentes, flujos y presupuestos de rendimiento |
| [Modelo de datos](architecture/data-model.md) | Entidades, tiempo, territorios y relaciones |
| [Diagrama de despliegue](architecture/deployment.md) | Dónde se ejecuta cada componente |
| [Fuentes de datos](data/sources.md) | Procedencia, licencia y lagunas de cada fuente |
| [Proceso de calidad](quality/process.md) | Qué debe cumplir un cambio y cómo se comprueba |
| [Reglas para los commits](quality/commits.md) | Formato, tipos permitidos y plantilla. Los mensajes van en inglés |
| [Decisiones (ADR)](adr/README.md) | Por qué se eligió cada tecnología |
| [Modelo de costes](costs/README.md) | Excel configurable con la estimación |
| [Entorno local](development/local-environment.md) | Levantar el proyecto con Docker y `make` |

El despliegue, el ADR 0010 y los costes se entregan en un pull request, y el entorno local en otro. Sus enlaces no funcionan hasta que se fusionen.
