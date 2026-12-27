# Documentación de Histograph

Se escribe en español y vive junto al código: un cambio que altera el comportamiento, la arquitectura o los datos actualiza su documento en el mismo pull request.

| Documento | Para qué sirve |
| --- | --- |
| [Roadmap](roadmap.md) | Fases, entregables y criterio de salida de cada una |
| [Arquitectura](architecture/README.md) | Componentes, flujos y presupuestos de rendimiento |
| [Modelo conceptual](architecture/domain-model.md) | Qué cosas existen y cómo se relacionan, tal como se ha acordado |
| [Modelo de datos](architecture/data-model.md) | Entidades, tiempo, territorios y relaciones, tal como están programados |
| [Diagrama de despliegue](architecture/deployment.md) | Dónde se ejecuta cada componente |
| [API de escritura](api/README.md) | Cómo envía datos un programa de fuera |
| [Fuentes de datos](data/sources.md) | Procedencia, licencia y lagunas de cada fuente |
| [Proceso de calidad](quality/process.md) | Qué debe cumplir un cambio y cómo se comprueba |
| [Reglas para los commits](quality/commits.md) | Formato, tipos permitidos y plantilla. Los mensajes van en inglés |
| [Decisiones (ADR)](adr/README.md) | Por qué se eligió cada tecnología |
| [Prueba de la línea temporal](trials/timeline.md) | Fluidez al cambiar de año y tiempo del primer mapa |
| [Prueba de memoria](trials/server-memory.md) | Cuánta memoria necesita el servidor, medida |
| [Prueba del relieve](trials/relief.md) | Tamaño del relieve y licencias de sus fuentes |
| [Prueba de la API en la CDN](trials/api-cache.md) | Consultas que guarda la CDN y límites de coste |
| [Modelo de costes](costs/README.md) | Excel configurable con la estimación |
| [Producción](operations/production.md) | Qué contratar, cómo configurarlo y qué hacer si algo falla |
| [Entorno local](development/local-environment.md) | Levantar el proyecto con Docker y `make` |
