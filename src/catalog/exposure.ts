import type { Check } from '../shared/types';
import { AT_START, httpCheck } from './shared';

// Only lines with no data on them (dump headers, CREATE TABLE) so the evidence never shows a row.
const ARCHIVE_OR_DUMP = `${AT_START}PK\\x03\\x04|^(?:-- MySQL dump|-- PostgreSQL database dump|CREATE TABLE )`;

const DOTFILES_FIX = {
  generic: {
    es: 'Bloqueá en el servidor web todas las rutas que empiezan con punto (salvo /.well-known/) y sacá ese archivo de la carpeta pública.',
    en: 'Block every path that starts with a dot in your web server (except /.well-known/) and move the file out of the public folder.',
  },
  nginx: 'location ~ /\\.(?!well-known/) { deny all; }',
  apache: 'RedirectMatch 404 /\\.(?!well-known/)',
  caddy: '@dotfiles {\n\tpath */.*\n\tnot path /.well-known/*\n}\nrespond @dotfiles 404',
};

const ENV_FIX = {
  ...DOTFILES_FIX,
  generic: {
    es: 'Bloqueá en el servidor web las rutas que empiezan con punto (salvo /.well-known/), dejá el archivo fuera de la carpeta pública y cambiá todas las claves que tenía.',
    en: 'Block paths that start with a dot in your web server (except /.well-known/), keep the file outside the public folder and rotate every key it contained.',
  },
};

const SQL_FIX = {
  generic: {
    es: 'Borrá el archivo del servidor y guardá los backups fuera de la carpeta pública. Si tenía datos de usuarios o contraseñas, tratalo como una filtración.',
    en: 'Delete the file from the server and keep backups outside the public folder. If it held user data or passwords, treat it as a leak.',
  },
  nginx: 'location ~* \\.sql$ { deny all; }',
  apache: '<FilesMatch "\\.sql$">\n\tRequire all denied\n</FilesMatch>',
  caddy: '@dumps path *.sql\nrespond @dumps 404',
};

function envCheck(id: string, path: string): Check {
  const file = path.slice(1);
  return httpCheck(id, { es: `Archivo ${file}`, en: `${file} file` }, ['*'], 'critical', path, { failWhen: 'match', bodyRegex: '^(?:export[ \\t]+)?[A-Z][A-Z0-9_]*=', notHtml: true },
    { es: `El archivo ${file} se puede descargar`, en: `The ${file} file can be downloaded` },
    {
      es: `El ${file} suele tener contraseñas de la base, claves de APIs y secretos de la app. Cualquiera que lo baje puede entrar a tus servicios.`,
      en: `The ${file} file usually holds database passwords, API keys and app secrets. Anyone who downloads it can get into your services.`,
    },
    ENV_FIX);
}

function dumpCheck(id: string, path: string, fix: Check['fix']): Check {
  const file = path.slice(1);
  return httpCheck(id, { es: `Archivo ${file}`, en: `${file} file` }, ['*'], 'critical', path, { failWhen: 'match', bodyRegex: ARCHIVE_OR_DUMP, notHtml: true, noEvidence: true },
    { es: `Hay un backup público en ${file}`, en: `A backup is public at ${file}` },
    {
      es: 'Un backup de la base o del sitio trae datos de usuarios, contraseñas y configuración. Quien lo baje tiene una copia de todo.',
      en: 'A database or site backup carries user data, passwords and configuration. Whoever downloads it has a copy of everything.',
    },
    fix);
}

function phpinfoCheck(id: string, path: string): Check {
  const file = path.slice(1);
  // The PHP 8 logo is a large inline image before "PHP Version", so the title is what fits in the body limit.
  return httpCheck(id, { es: `Página ${file}`, en: `${file} page` }, ['*'], 'high', path, { failWhen: 'match', bodyRegex: 'PHP Version \\d|phpinfo\\(\\)</title>' },
    { es: `La página ${file} muestra la configuración de PHP`, en: `The ${file} page shows the PHP configuration` },
    {
      es: 'Muestra versiones, rutas internas y variables de entorno, que a veces incluyen claves. Es un mapa para atacar el servidor.',
      en: 'It shows versions, internal paths and environment variables, which sometimes include keys. It is a map for attacking the server.',
    },
    {
      generic: {
        es: 'Borrá ese archivo del servidor. Si necesitás ver la configuración, hacelo desde la consola.',
        en: 'Delete that file from the server. If you need to see the configuration, use the command line.',
      },
    });
}

export const exposureChecks: Check[] = [
  envCheck('env-file', '/.env'),
  envCheck('env-local', '/.env.local'),
  envCheck('env-production', '/.env.production'),
  envCheck('env-backup', '/.env.bak'),
  httpCheck('git-head', { es: 'Carpeta .git', en: '.git folder' }, ['*'], 'critical', '/.git/HEAD', { failWhen: 'match', bodyRegex: `${AT_START}(?:ref: refs/|[0-9a-f]{40}\\r?$)`, notHtml: true },
    { es: 'La carpeta .git está publicada', en: 'The .git folder is published' },
    {
      es: 'Con la carpeta .git se puede bajar todo el código del sitio y su historial, incluidas claves que alguna vez se subieron.',
      en: 'With the .git folder anyone can download the whole source code and its history, including keys that were ever committed.',
    },
    DOTFILES_FIX),
  httpCheck('git-config', { es: 'Archivo .git/config', en: '.git/config file' }, ['*'], 'critical', '/.git/config', { failWhen: 'match', bodyRegex: '^\\[core\\]', notHtml: true },
    { es: 'El archivo .git/config se puede leer', en: 'The .git/config file can be read' },
    {
      es: 'Muestra de dónde sale tu código y a veces trae usuario y token del repositorio. Es la puerta para bajar todo el proyecto.',
      en: 'It shows where your code comes from and sometimes carries a repository user and token. It is the door to downloading the whole project.',
    },
    DOTFILES_FIX),
  httpCheck('svn-entries', { es: 'Carpeta .svn', en: '.svn folder' }, ['*'], 'high', '/.svn/entries', { failWhen: 'match', bodyRegex: `${AT_START}\\d+\\r?$`, notHtml: true },
    { es: 'La carpeta .svn está publicada', en: 'The .svn folder is published' },
    {
      es: 'Con la carpeta .svn se puede reconstruir el código del sitio, con nombres de archivos internos y a veces configuraciones con claves.',
      en: 'With the .svn folder anyone can rebuild the site source code, internal file names and sometimes config files with keys.',
    },
    DOTFILES_FIX),
  httpCheck('ds-store', { es: 'Archivo .DS_Store', en: '.DS_Store file' }, ['*'], 'medium', '/.DS_Store', { failWhen: 'match', bodyRegex: `${AT_START}\\x00\\x00\\x00\\x01Bud1`, notHtml: true, noEvidence: true },
    { es: 'Hay un archivo .DS_Store publicado', en: 'A .DS_Store file is published' },
    {
      es: 'Lista los nombres de los archivos de la carpeta, incluso los que no enlazaste, como backups o paneles.',
      en: 'It lists the file names in the folder, even those you never linked, like backups or admin panels.',
    },
    DOTFILES_FIX),
  dumpCheck('backup-zip', '/backup.zip', { generic: SQL_FIX.generic }),
  dumpCheck('backup-sql', '/backup.sql', SQL_FIX),
  dumpCheck('dump-sql', '/dump.sql', SQL_FIX),
  dumpCheck('database-sql', '/database.sql', SQL_FIX),
  httpCheck('htpasswd', { es: 'Archivo .htpasswd', en: '.htpasswd file' }, ['*'], 'critical', '/.htpasswd',
    { failWhen: 'match', bodyRegex: '^[^:\\s]+:(?:\\$(?:apr1|2[aby]|5|6)\\$|\\{SHA\\}|[./0-9A-Za-z]{13}$)', notHtml: true },
    { es: 'El archivo .htpasswd se puede descargar', en: 'The .htpasswd file can be downloaded' },
    {
      es: 'Trae los usuarios y las contraseñas cifradas de las zonas protegidas. Las contraseñas débiles se rompen en minutos.',
      en: 'It holds the users and hashed passwords of your protected areas. Weak passwords crack in minutes.',
    },
    {
      ...DOTFILES_FIX,
      generic: {
        es: 'Mové el .htpasswd fuera de la carpeta pública, bloqueá las rutas que empiezan con punto y cambiá esas contraseñas.',
        en: 'Move .htpasswd out of the public folder, block paths that start with a dot and change those passwords.',
      },
    }),
  httpCheck('aws-credentials', { es: 'Archivo .aws/credentials', en: '.aws/credentials file' }, ['*'], 'critical', '/.aws/credentials', { failWhen: 'match', bodyRegex: '^[ \\t]*aws_access_key_id[ \\t]*=', notHtml: true },
    { es: 'Las credenciales de AWS se pueden descargar', en: 'The AWS credentials file can be downloaded' },
    {
      es: 'Con esas claves alguien puede usar tu cuenta de AWS: leer tus datos, borrarlos o levantar servidores a tu costo.',
      en: 'With those keys someone can use your AWS account: read your data, delete it or run servers on your bill.',
    },
    {
      ...DOTFILES_FIX,
      generic: {
        es: 'Desactivá esas claves en AWS ya mismo, creá otras y sacá la carpeta .aws del servidor web.',
        en: 'Disable those keys in AWS right now, create new ones and take the .aws folder off the web server.',
      },
    }),
  httpCheck('docker-compose', { es: 'Archivo docker-compose.yml', en: 'docker-compose.yml file' }, ['*'], 'high', '/docker-compose.yml', { failWhen: 'match', bodyRegex: '^services:', notHtml: true },
    { es: 'El docker-compose.yml se puede leer', en: 'The docker-compose.yml file can be read' },
    {
      es: 'Muestra cómo está armado tu servidor: servicios, puertos internos y muchas veces contraseñas de la base.',
      en: 'It shows how your server is built: services, internal ports and often database passwords.',
    },
    {
      generic: {
        es: 'Sacá el docker-compose.yml de la carpeta que sirve el sitio y cambiá las contraseñas que tenía.',
        en: 'Move docker-compose.yml out of the folder that serves the site and change the passwords it held.',
      },
    }),
  phpinfoCheck('phpinfo', '/phpinfo.php'),
  phpinfoCheck('info-php', '/info.php'),
  httpCheck('server-status', { es: 'Página de estado de Apache', en: 'Apache status page' }, ['*'], 'medium', '/server-status', { failWhen: 'match', bodyRegex: 'Apache Server Status' },
    { es: 'El estado de Apache es público', en: 'The Apache status page is public' },
    {
      es: 'Muestra en vivo quién visita qué páginas, IPs internas y la versión del servidor.',
      en: 'It shows live who visits which pages, internal IPs and the server version.',
    },
    {
      generic: {
        es: 'Bloqueá /server-status del todo o desactivá mod_status. Require local no alcanza si hay un proxy en la misma máquina: para Apache, todo lo que llega por el proxy es local.',
        en: 'Block /server-status entirely or turn off mod_status. Require local is not enough with a proxy on the same machine: to Apache, everything coming through the proxy is local.',
      },
      apache: '<Location "/server-status">\n\tRequire all denied\n</Location>',
    }),
  httpCheck('adminer', { es: 'Adminer', en: 'Adminer' }, ['*'], 'high', '/adminer.php', { failWhen: 'match', bodyRegex: '<title>[^<]*Adminer' },
    { es: 'Adminer está publicado', en: 'Adminer is published' },
    {
      es: 'Es un panel para manejar la base de datos desde el navegador. Con una contraseña adivinada o filtrada, alguien entra a todos tus datos.',
      en: 'It is a panel to manage the database from the browser. With a guessed or leaked password, someone gets into all your data.',
    },
    {
      generic: {
        es: 'Borrá adminer.php del servidor. Si lo necesitás, subilo solo mientras lo usás o ponelo detrás de una VPN.',
        en: 'Delete adminer.php from the server. If you need it, upload it only while you use it or put it behind a VPN.',
      },
    }),
  httpCheck('phpmyadmin', { es: 'phpMyAdmin', en: 'phpMyAdmin' }, ['*'], 'high', '/phpmyadmin/', { failWhen: 'match', bodyRegex: 'phpMyAdmin' },
    { es: 'phpMyAdmin está publicado', en: 'phpMyAdmin is published' },
    {
      es: 'Cualquiera puede intentar entrar a tu base de datos probando contraseñas, y cada falla de phpMyAdmin te afecta directo.',
      en: 'Anyone can try to log into your database by guessing passwords, and every phpMyAdmin flaw hits you directly.',
    },
    {
      generic: {
        es: 'Sacá phpMyAdmin de internet o limitá el acceso a tu IP o a una VPN.',
        en: 'Take phpMyAdmin off the internet or limit access to your IP or a VPN.',
      },
    }),
  httpCheck('dir-listing', { es: 'Listado de carpetas', en: 'Directory listing' }, ['*'], 'medium', '/assets/', { failWhen: 'match', bodyRegex: 'Index of /' },
    { es: 'El servidor lista el contenido de las carpetas', en: 'The server lists folder contents' },
    {
      es: 'Cualquiera ve todos los archivos de la carpeta, incluso los que no enlazaste, como backups o archivos viejos.',
      en: 'Anyone can see every file in the folder, even those you never linked, like backups or old files.',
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
];
