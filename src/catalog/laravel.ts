import type { Check } from '../shared/types';
import { AT_START, httpCheck } from './shared';

// Telescope, Horizon and Log Viewer render "<title>Name - App name</title>"; an exact shape keeps pages about telescopes out.
const toolTitle = (name: string) => `<title>${name}(?: - [^<\\n]{0,200})?</title>`;

// Monolog's line format as Laravel configures it: "[2024-01-15 10:23:45] production.ERROR: message".
const LOG_LINE = '^\\[\\d{4}-\\d\\d-\\d\\d[ T]\\d\\d:\\d\\d:\\d\\d[^\\]\\n]{0,40}\\] [A-Za-z0-9_-]+\\.(?:DEBUG|INFO|NOTICE|WARNING|ERROR|CRITICAL|ALERT|EMERGENCY):';

// The asset dump starts with the bundled jQuery (~90 KB), so PhpDebugBar itself is usually past the body limit.
const DEBUGBAR_JS = `PhpDebugBar|${AT_START}/\\*! jQuery v\\d`;

export const laravelChecks: Check[] = [
  httpCheck('laravel-ignition', { es: 'Laravel Ignition', en: 'Laravel Ignition' }, ['laravel', 'php'], 'high', '/_ignition/health-check',
    { failWhen: 'match', bodyRegex: '"can_execute_commands"[ \\t]*:[ \\t]*(?:true|false)', notHtml: true },
    { es: 'Ignition está activo en producción', en: 'Ignition is active in production' },
    {
      es: 'Ignition solo responde con el modo debug prendido. Muestra errores con código y configuración, y en versiones viejas deja ejecutar comandos en el servidor.',
      en: 'Ignition only answers with debug mode on. It shows errors with code and configuration, and old versions let anyone run commands on the server.',
    },
    {
      generic: {
        es: 'Poné APP_DEBUG=false en el .env de producción y actualizá Ignition. Bloquear la ruta en el servidor es una segunda barrera.',
        en: 'Set APP_DEBUG=false in the production .env and update Ignition. Blocking the path in the web server is a second barrier.',
      },
      nginx: 'location ^~ /_ignition/ { deny all; }',
      apache: 'RedirectMatch 404 ^/_ignition/',
      caddy: 'respond /_ignition/* 404',
    }),
  httpCheck('laravel-telescope', { es: 'Laravel Telescope', en: 'Laravel Telescope' }, ['laravel'], 'high', '/telescope', { failWhen: 'match', bodyRegex: toolTitle('Telescope') },
    { es: 'Telescope está abierto al público', en: 'Telescope is open to the public' },
    {
      es: 'Telescope muestra cada pedido, consulta a la base, mail y error de tu app, con datos de usuarios y a veces tokens de sesión.',
      en: 'Telescope shows every request, database query, email and error in your app, with user data and sometimes session tokens.',
    },
    {
      generic: {
        es: 'Definí el gate viewTelescope para que solo entren usuarios autorizados y revisá que APP_ENV no sea local en producción. Si no lo usás ahí, apagalo con TELESCOPE_ENABLED=false.',
        en: 'Define the viewTelescope gate so only authorized users get in and make sure APP_ENV is not local in production. If you do not use it there, turn it off with TELESCOPE_ENABLED=false.',
      },
    }),
  httpCheck('laravel-horizon', { es: 'Laravel Horizon', en: 'Laravel Horizon' }, ['laravel'], 'high', '/horizon', { failWhen: 'match', bodyRegex: toolTitle('Horizon') },
    { es: 'Horizon está abierto al público', en: 'Horizon is open to the public' },
    {
      es: 'Horizon muestra tus colas y los datos de cada trabajo, y deja reintentar o borrar trabajos fallidos.',
      en: 'Horizon shows your queues and the data of every job, and lets anyone retry or delete failed jobs.',
    },
    {
      generic: {
        es: 'Definí el gate viewHorizon para que solo entren usuarios autorizados y revisá que APP_ENV no sea local en producción.',
        en: 'Define the viewHorizon gate so only authorized users get in and make sure APP_ENV is not local in production.',
      },
    }),
  httpCheck('laravel-debugbar', { es: 'Laravel Debugbar', en: 'Laravel Debugbar' }, ['laravel'], 'high', '/_debugbar/assets/javascript', { failWhen: 'match', bodyRegex: DEBUGBAR_JS, notHtml: true },
    { es: 'Laravel Debugbar está activo en producción', en: 'Laravel Debugbar is active in production' },
    {
      es: 'La barra de debug muestra consultas a la base, variables de sesión y configuración de cada pedido a quien visite el sitio.',
      en: 'The debug bar shows database queries, session variables and configuration of every request to anyone who visits the site.',
    },
    {
      generic: {
        es: 'Poné APP_DEBUG=false y DEBUGBAR_ENABLED=false en producción. Mejor todavía: instalalo con composer require --dev y desplegá con composer install --no-dev.',
        en: 'Set APP_DEBUG=false and DEBUGBAR_ENABLED=false in production. Better still: install it with composer require --dev and deploy with composer install --no-dev.',
      },
      nginx: 'location ^~ /_debugbar/ { deny all; }',
      apache: 'RedirectMatch 404 ^/_debugbar/',
      caddy: 'respond /_debugbar/* 404',
    }),
  httpCheck('laravel-log', { es: 'Archivo laravel.log', en: 'laravel.log file' }, ['laravel', 'php'], 'critical', '/storage/logs/laravel.log', { failWhen: 'match', bodyRegex: LOG_LINE, notHtml: true, noEvidence: true },
    { es: 'El log de Laravel se puede descargar', en: 'The Laravel log can be downloaded' },
    {
      es: 'El log guarda errores con rutas internas, consultas y a veces contraseñas o tokens. Si se ve, el servidor publica la raíz del proyecto y no solo public/.',
      en: 'The log keeps errors with internal paths, queries and sometimes passwords or tokens. If it is reachable, the server publishes the project root, not just public/.',
    },
    {
      generic: {
        es: 'Apuntá el servidor web a la carpeta public/ de Laravel, no a la raíz del proyecto. Después revisá el log y cambiá las claves que aparezcan.',
        en: 'Point the web server at Laravel\'s public/ folder, not the project root. Then read the log and rotate any keys that show up.',
      },
      nginx: 'location ^~ /storage/logs/ { deny all; }',
      apache: 'RedirectMatch 404 ^/storage/logs/',
      caddy: 'respond /storage/logs/* 404',
    }),
  httpCheck('laravel-log-viewer', { es: 'Laravel Log Viewer', en: 'Laravel Log Viewer' }, ['laravel'], 'high', '/log-viewer', { failWhen: 'match', bodyRegex: toolTitle('Log Viewer') },
    { es: 'El visor de logs está abierto al público', en: 'The log viewer is open to the public' },
    {
      es: 'Cualquiera puede leer los logs de tu app desde el navegador, con errores, rutas internas y datos de usuarios.',
      en: 'Anyone can read your app logs from the browser, with errors, internal paths and user data.',
    },
    {
      generic: {
        es: 'Limitá el acceso con el gate viewLogViewer o LogViewer::auth() para que solo entren usuarios autorizados.',
        en: 'Limit access with the viewLogViewer gate or LogViewer::auth() so only authorized users get in.',
      },
    }),
];
