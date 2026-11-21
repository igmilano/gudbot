import type { Check } from '../shared/types';
import { httpCheck } from './shared';

// WordPress writes PHP errors as "[15-Jan-2024 10:23:45 UTC] PHP Warning:  ...".
const PHP_ERROR_LINE = '^\\[[^\\]\\n]{1,40}\\] PHP (?:Fatal error|Parse error|Warning|Notice|Deprecated|Strict Standards|Catchable fatal error|Recoverable fatal error):';

// Only a fresh install renders the setup form (language chooser or step 1); an installed site answers "Already Installed".
const INSTALL_FORM = '<form id="setup" method="post" action="(?:\\?step=1|install\\.php\\?step=2)"';

// Without wp-config.php the setup starts with the language chooser or the step 1 button; with it, WordPress answers 409.
const SETUP_CONFIG = '<form id="setup" method="post" action="\\?step=0"|<a href="setup-config\\.php\\?step=1';

export const wordpressChecks: Check[] = [
  httpCheck('wp-users', { es: 'Usuarios de WordPress por API', en: 'WordPress users via API' }, ['wordpress'], 'medium', '/wp-json/wp/v2/users', { failWhen: 'match', bodyRegex: '"slug"[ \\t]*:[ \\t]*"', notHtml: true },
    { es: 'La API de WordPress lista los usuarios', en: 'The WordPress API lists the users' },
    {
      es: 'Cualquiera ve los nombres de usuario del sitio, y con eso le queda solo adivinar la contraseña para entrar.',
      en: 'Anyone can see the site\'s user names, and then only the password is left to guess.',
    },
    {
      generic: {
        es: 'Con un plugin de seguridad o un filtro rest_endpoints, pedí sesión iniciada para /wp/v2/users. No lo bloquees en el servidor web: el editor de bloques lo usa.',
        en: 'With a security plugin or a rest_endpoints filter, require a logged-in user for /wp/v2/users. Do not block it in the web server: the block editor uses it.',
      },
    }),
  httpCheck('wp-xmlrpc', { es: 'XML-RPC de WordPress', en: 'WordPress XML-RPC' }, ['wordpress'], 'medium', '/xmlrpc.php', { failWhen: 'match', status: [405, 200], bodyRegex: 'XML-RPC server accepts POST requests only' },
    { es: 'XML-RPC de WordPress está activo', en: 'WordPress XML-RPC is enabled' },
    {
      es: 'XML-RPC puede dejar probar cientos de contraseñas en un solo pedido y se usa para ataques de fuerza bruta y de denegación de servicio.',
      en: 'XML-RPC can let anyone try hundreds of passwords in a single request and is used for brute force and denial of service attacks.',
    },
    {
      generic: {
        es: 'Si no usás Jetpack ni la app móvil de WordPress, bloqueá xmlrpc.php en el servidor web.',
        en: 'If you do not use Jetpack or the WordPress mobile app, block xmlrpc.php in the web server.',
      },
      nginx: 'location = /xmlrpc.php { deny all; }',
      apache: '<Files "xmlrpc.php">\n\tRequire all denied\n</Files>',
      caddy: 'respond /xmlrpc.php 404',
    }),
  httpCheck('wp-config-backup', { es: 'Copia de wp-config.php', en: 'wp-config.php backup' }, ['wordpress'], 'critical', '/wp-config.php.bak',
    { failWhen: 'match', bodyRegex: '^[ \\t]*define\\([ \\t]*[\'"]DB_PASSWORD[\'"]', notHtml: true, noEvidence: true },
    { es: 'Hay una copia de wp-config.php que se puede descargar', en: 'A copy of wp-config.php can be downloaded' },
    {
      es: 'El servidor no ejecuta la copia como PHP y la entrega como texto, con la contraseña de la base y las claves secretas de WordPress.',
      en: 'The server does not run the copy as PHP and hands it out as text, with the database password and WordPress secret keys.',
    },
    {
      generic: {
        es: 'Borrá la copia del servidor, cambiá la contraseña de la base y generá nuevas claves secretas en wp-config.php.',
        en: 'Delete the copy from the server, change the database password and generate new secret keys in wp-config.php.',
      },
      nginx: 'location ~* \\.(?:bak|old|orig|save|swp)$ { deny all; }',
      apache: '<FilesMatch "\\.(bak|old|orig|save|swp)$">\n\tRequire all denied\n</FilesMatch>',
      caddy: '@backups path *.bak *.old *.orig *.save *.swp\nrespond @backups 404',
    }),
  httpCheck('wp-debug-log', { es: 'debug.log de WordPress', en: 'WordPress debug.log' }, ['wordpress'], 'high', '/wp-content/debug.log', { failWhen: 'match', bodyRegex: PHP_ERROR_LINE, notHtml: true, noEvidence: true },
    { es: 'El debug.log de WordPress se puede leer', en: 'The WordPress debug.log can be read' },
    {
      es: 'El log muestra rutas del servidor, plugins con errores y a veces datos de usuarios o claves que pasaron por un error.',
      en: 'The log shows server paths, failing plugins and sometimes user data or keys that went through an error.',
    },
    {
      generic: {
        es: 'Poné WP_DEBUG_LOG en false o apuntalo a un archivo fuera de la carpeta pública, y borrá el debug.log actual.',
        en: 'Set WP_DEBUG_LOG to false or point it at a file outside the public folder, and delete the current debug.log.',
      },
      nginx: 'location = /wp-content/debug.log { deny all; }',
      apache: '<Files "debug.log">\n\tRequire all denied\n</Files>',
      caddy: 'respond /wp-content/debug.log 404',
    }),
  httpCheck('wp-uploads-listing', { es: 'Carpeta uploads de WordPress', en: 'WordPress uploads folder' }, ['wordpress'], 'medium', '/wp-content/uploads/', { failWhen: 'match', bodyRegex: 'Index of /' },
    { es: 'La carpeta de subidas de WordPress se puede listar', en: 'The WordPress uploads folder can be listed' },
    {
      es: 'Cualquiera ve todos los archivos subidos, incluso los que no publicaste, como borradores, facturas o backups de plugins.',
      en: 'Anyone can see every uploaded file, even the ones you never published, like drafts, invoices or plugin backups.',
    },
    {
      generic: {
        es: 'Apagá el listado de carpetas en el servidor web. En Caddy, sacá browse de file_server.',
        en: 'Turn off directory listing in your web server. In Caddy, remove browse from file_server.',
      },
      nginx: 'autoindex off;',
      apache: 'Options -Indexes',
      caddy: 'file_server  # without browse',
    }),
  httpCheck('wp-install', { es: 'Instalación de WordPress', en: 'WordPress install' }, ['wordpress'], 'critical', '/wp-admin/install.php', { failWhen: 'match', bodyRegex: INSTALL_FORM },
    { es: 'La instalación de WordPress está sin terminar', en: 'The WordPress install is unfinished' },
    {
      es: 'Quien llegue primero completa la instalación, crea su usuario administrador y puede subir código al servidor.',
      en: 'Whoever gets there first finishes the install, creates their own admin user and can upload code to the server.',
    },
    {
      generic: {
        es: 'Terminá la instalación ahora o sacá los archivos de WordPress del servidor hasta que la vayas a hacer.',
        en: 'Finish the install now or take the WordPress files off the server until you are ready to do it.',
      },
    }),
  httpCheck('wp-setup-config', { es: 'Configuración inicial de WordPress', en: 'WordPress initial setup' }, ['wordpress'], 'critical', '/wp-admin/setup-config.php', { failWhen: 'match', bodyRegex: SETUP_CONFIG },
    { es: 'WordPress está sin configurar', en: 'WordPress is not configured' },
    {
      es: 'Falta wp-config.php, así que cualquiera puede abrir la configuración, conectar el sitio a una base suya y quedarse con el control del servidor.',
      en: 'wp-config.php is missing, so anyone can open the setup, connect the site to a database of their own and take over the server.',
    },
    {
      generic: {
        es: 'Creá wp-config.php ahora con los datos de tu base o sacá los archivos de WordPress del servidor hasta que lo vayas a configurar.',
        en: 'Create wp-config.php now with your database details or take the WordPress files off the server until you are ready to set it up.',
      },
    }),
];
