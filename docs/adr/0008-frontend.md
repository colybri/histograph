# 0008. Astro para la web y React para el mapa y la administración

- **Estado:** aceptado
- **Fecha:** 2026-12-27

## Contexto

La web tiene dos naturalezas. El mapa es una aplicación muy interactiva. La wiki son miles de páginas de texto que deben cargar rápido y aparecer en los buscadores.

## Decisión

- **Astro 7** para el sitio público. El mapa es un componente de React dentro de la página.
- En la fase 1 todo el sitio es estático.
- Desde la fase 3, la wiki se genera en el servidor al pedirla y la CDN guarda el resultado. Así un artículo editado se ve sin reconstruir el sitio.
- **React con Vite** para la administración, como aplicación aparte. Nadie que visite el mapa descarga su código.
- Los textos de la interfaz se escriben en ficheros de traducción desde el primer día.

## Alternativas

- **Next.js.** Resuelve ambas cosas, pero envía más JavaScript en las páginas de texto y su despliegue fuera de Vercel pide más cuidado.
- **Solo una aplicación React.** Es suficiente para el mapa, pero perjudica a la wiki en buscadores y en carga inicial.
- **Vue o Svelte.** Son igual de capaces. React tiene más componentes listos para paneles y editores.

## Consecuencias

Las páginas de texto llegan casi sin JavaScript y la fase 1 no necesita servidor web. Hay dos aplicaciones que mantener, que comparten el mapa y los tipos de la API. Desde la fase 3 hace falta un proceso más en el servidor.
