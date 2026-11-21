import type { Check } from '../shared/types';
import { httpCheck } from './shared';

export const apisChecks: Check[] = [
  // Apollo Server 4 rejects a GET without this header (CSRF prevention), so without it introspection looks closed.
  httpCheck('graphql-introspection', { es: 'Introspección de GraphQL', en: 'GraphQL introspection' }, ['*'], 'medium', {
    kind: 'http', path: '/graphql', query: 'query=' + encodeURIComponent('{__schema{queryType{name}}}'),
    headers: { 'apollo-require-preflight': 'true' },
  },
    { failWhen: 'match', bodyRegex: '"queryType"[ \\t\\r\\n]*:[ \\t\\r\\n]*\\{[ \\t\\r\\n]*"name"', notHtml: true },
    { es: 'La introspección de GraphQL está abierta', en: 'GraphQL introspection is open' },
    {
      es: 'Cualquiera puede pedirle a tu API el esquema completo: todos los tipos, campos y operaciones, incluidas las que no usa tu sitio.',
      en: 'Anyone can ask your API for its full schema: every type, field and operation, including the ones your site does not use.',
    },
    {
      generic: {
        es: 'Apagá la introspección en producción. En Apollo Server es introspection: false; otros servidores tienen una opción parecida.',
        en: 'Turn off introspection in production. In Apollo Server it is introspection: false; other servers have a similar option.',
      },
    }),
  httpCheck('swagger-json', { es: 'Archivo swagger.json', en: 'swagger.json file' }, ['*'], 'medium', '/swagger.json',
    { failWhen: 'match', bodyRegex: '"(?:swagger|openapi)"[ \\t]*:[ \\t]*"[23]\\.', notHtml: true },
    { es: 'La especificación Swagger de la API es pública', en: 'The API Swagger spec is public' },
    {
      es: 'La especificación describe cada ruta de tu API, incluso las internas, con sus parámetros y modelos de datos.',
      en: 'The spec describes every route of your API, internal ones included, with their parameters and data models.',
    },
    {
      generic: {
        es: 'Publicá la especificación solo en entornos de desarrollo o ponela detrás de un login.',
        en: 'Publish the spec only in development environments or put it behind a login.',
      },
    }),
  httpCheck('actuator-env', { es: 'Actuator de Spring Boot', en: 'Spring Boot Actuator' }, ['*'], 'critical', '/actuator/env',
    { failWhen: 'match', bodyRegex: '"propertySources"[ \\t]*:[ \\t]*\\[', notHtml: true, noEvidence: true },
    { es: 'El endpoint /actuator/env de Spring Boot es público', en: 'The Spring Boot /actuator/env endpoint is public' },
    {
      es: 'Muestra toda la configuración de la app: URLs de bases de datos, usuarios y, según la versión, contraseñas y claves. Suelen venir abiertos también otros endpoints del actuator, como heapdump, que entrega una copia de la memoria con sesiones y claves.',
      en: 'It shows the whole app configuration: database URLs, users and, depending on the version, passwords and keys. Other actuator endpoints usually come open along with it, like heapdump, which hands out a copy of the memory with sessions and keys.',
    },
    {
      generic: {
        es: 'Exponé por web solo health con management.endpoints.web.exposure.include=health, o mové el actuator a otro puerto interno con management.server.port. Después cambiá las claves que se vieron.',
        en: 'Expose only health over the web with management.endpoints.web.exposure.include=health, or move the actuator to an internal port with management.server.port. Then rotate the keys that were visible.',
      },
    }),
  httpCheck('go-pprof', { es: 'pprof de Go', en: 'Go pprof' }, ['*'], 'high', '/debug/pprof/', { failWhen: 'match', bodyRegex: 'Types of profiles available' },
    { es: 'El pprof de Go es público', en: 'Go pprof is public' },
    {
      es: 'pprof muestra el estado interno del programa, deja bajar volcados de memoria y puede usarse para frenar el servidor con perfiles largos.',
      en: 'pprof shows the program\'s internal state, lets anyone download memory profiles and can be used to slow the server down with long profiles.',
    },
    {
      generic: {
        es: 'No importes net/http/pprof en el servidor público. Si lo necesitás, servilo en otro puerto que escuche solo en localhost.',
        en: 'Do not import net/http/pprof in the public server. If you need it, serve it on another port that listens only on localhost.',
      },
      nginx: 'location ^~ /debug/pprof/ { deny all; }',
      apache: '<Location "/debug/pprof/">\n\tRequire all denied\n</Location>',
      caddy: 'respond /debug/pprof/* 404',
    }),
  httpCheck('metrics', { es: 'Métricas de Prometheus', en: 'Prometheus metrics' }, ['*'], 'low', '/metrics', { failWhen: 'match', bodyRegex: '^# HELP [a-zA-Z_:][a-zA-Z0-9_:]* ', notHtml: true },
    { es: 'Las métricas de Prometheus son públicas', en: 'The Prometheus metrics are public' },
    {
      es: 'Las métricas muestran versiones, rutas internas, uso de recursos y a veces nombres de clientes o colas.',
      en: 'The metrics show versions, internal routes, resource usage and sometimes customer or queue names.',
    },
    {
      generic: {
        es: 'Serví /metrics en un puerto interno o limitalo a la IP de tu Prometheus.',
        en: 'Serve /metrics on an internal port or limit it to your Prometheus IP.',
      },
    }),
];
