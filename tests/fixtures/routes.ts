export interface Route { status?: number; headers?: Record<string, string | string[]>; body: string }

const HTML = { 'content-type': 'text/html; charset=utf-8' };
const TEXT = { 'content-type': 'text/plain; charset=utf-8' };
const BINARY = { 'content-type': 'application/octet-stream' };

const SQL_DUMP = [
  '-- MySQL dump 10.13  Distrib 8.0.36, for Linux (x86_64)',
  '-- Host: localhost    Database: shop',
  'CREATE TABLE `users` (`id` int, `email` varchar(255), `password` varchar(255));',
  "INSERT INTO `users` VALUES (1,'admin@shop.test','hunter2'),(2,'ops@shop.test','sk_live_FAKE0000000000');",
  '',
].join('\n');

const JSON_TYPE = { 'content-type': 'application/json' };
const JS = { 'content-type': 'text/javascript; charset=UTF-8' };

const toolPage = (title: string, root: string) =>
  `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="csrf-token" content="hunter2">\n<title>${title}</title>\n</head>\n<body>\n<div id="${root}" v-cloak></div>\n</body>\n</html>`;

const djangoDebug404 = (path: string, extra = '') => [
  '<!DOCTYPE html>',
  '<html lang="en">',
  '<head>',
  '  <meta http-equiv="content-type" content="text/html; charset=utf-8">',
  `  <title>Page not found at ${path}</title>`,
  '  <meta name="color-scheme" content="light dark" />',
  '  <meta name="robots" content="NONE,NOARCHIVE">',
  '  <style>html * { padding:0; margin:0; }</style>',
  '</head>',
  '<body>',
  '  <header id="summary"><h1>Page not found <span>(404)</span></h1></header>',
  '  <main id="info"><p>Using the URLconf defined in <code>shop.urls</code>, Django tried these URL patterns, in this order:</p>',
  '    <ol><li><code>admin/</code></li><li><code>__debug__/</code></li></ol></main>',
  '  <footer id="explanation"><p>You’re seeing this error because you have <code>DEBUG = True</code> in',
  '      your Django settings file. Change that to <code>False</code>, and Django will display a standard 404 page.</p></footer>',
  extra,
  '</body>',
  '</html>',
].join('\n');

const LARAVEL: Record<string, Route> = {
  '/_ignition/health-check': { headers: JSON_TYPE, body: '{"can_execute_commands":true}' },
  '/telescope': { headers: HTML, body: toolPage('Telescope - Shop', 'telescope') },
  '/horizon': { headers: HTML, body: toolPage('Horizon - Shop', 'horizon') },
  '/_debugbar/assets/javascript': {
    headers: JS,
    body: '/*! jQuery v3.7.1 | (c) OpenJS Foundation and other contributors | jquery.org/license */\n!function(e,t){"use strict";"object"==typeof module?module.exports=t(e):t(e)}(this,function(e){});\n',
  },
  '/storage/logs/laravel.log': {
    headers: TEXT,
    body: '[2024-01-15 10:23:45] production.ERROR: SQLSTATE[HY000] [1045] Access denied for user \'shop\' (using password: hunter2) {"exception":"[object] (PDOException(code: 1045))"}\n',
  },
  '/log-viewer': { headers: HTML, body: toolPage('Log Viewer - Shop', 'log-viewer') },
};

const WORDPRESS: Record<string, Route> = {
  '/wp-json/wp/v2/users': {
    headers: JSON_TYPE,
    body: '[{"id":1,"name":"admin","url":"","description":"","link":"https://shop.test/author/admin/","slug":"admin","avatar_urls":{"24":"https://secure.gravatar.com/avatar/0?s=24"}}]',
  },
  '/xmlrpc.php': { status: 405, headers: { ...TEXT, allow: 'POST' }, body: 'XML-RPC server accepts POST requests only.' },
  '/wp-config.php.bak': {
    headers: BINARY,
    body: "<?php\ndefine( 'DB_NAME', 'shop' );\ndefine( 'DB_USER', 'shop' );\ndefine( 'DB_PASSWORD', 'hunter2' );\ndefine( 'AUTH_KEY', 'sk_live_FAKE0000000000' );\n",
  },
  '/wp-content/debug.log': {
    headers: TEXT,
    body: '[15-Jan-2024 10:23:45 UTC] PHP Warning:  Undefined array key "token" (value hunter2) in /var/www/html/wp-content/plugins/shop/shop.php on line 42\n',
  },
  '/wp-content/uploads/': {
    headers: HTML,
    body: '<html>\n<head><title>Index of /wp-content/uploads/</title></head>\n<body>\n<h1>Index of /wp-content/uploads/</h1><hr><pre><a href="../">../</a>\n<a href="2024/">2024/</a>\n</pre><hr></body>\n</html>',
  },
  '/wp-admin/install.php': {
    headers: HTML,
    body: '<!DOCTYPE html>\n<html lang="en-US">\n<head>\n\t<meta name="viewport" content="width=device-width" />\n\t<meta name="robots" content="noindex,nofollow" />\n\t<title>WordPress &rsaquo; Installation</title>\n</head>\n<body class="wp-core-ui admin-color-modern">\n<p id="logo">WordPress</p>\n<h1>Welcome</h1>\n<form id="setup" method="post" action="install.php?step=2" novalidate="novalidate">\n\t<input name="weblog_title" type="text" id="weblog_title" value="" />\n</form>\n</body>\n</html>',
  },
  '/wp-admin/setup-config.php': {
    headers: HTML,
    body: '<!DOCTYPE html>\n<html lang="en-US">\n<head>\n\t<meta name="robots" content="noindex,nofollow" />\n\t<title>WordPress &rsaquo; Setup Configuration File</title>\n</head>\n<body class="wp-core-ui">\n<p id="logo">WordPress</p>\n<h1 class="screen-reader-text">Before getting started</h1>\n<p>Welcome to WordPress. Before getting started, you will need to know the following items.</p>\n<p class="step"><a href="setup-config.php?step=1" class="button button-large">Let&#8217;s go!</a></p>\n</body>\n</html>',
  },
};

const STACKS: Record<string, Route> = {
  '/.next/BUILD_ID': { headers: BINARY, body: 'k3Xq9_ZtR2mVb7LpWc1aD' },
  '/__gudbot_404__': { status: 404, headers: HTML, body: djangoDebug404('/__gudbot_404__') },
  '/__debug__/render_panel/': {
    headers: JSON_TYPE,
    body: '{"content": "<p>Data for this panel isn&#x27;t available anymore. Please reload the page and retry.</p>", "scripts": []}',
  },
  '/admin/login/': {
    headers: HTML,
    body: '<!DOCTYPE html>\n<html lang="es" dir="ltr">\n<head>\n<title>Iniciar sesión | Sitio de administración de Django</title>\n<link rel="stylesheet" href="/static/admin/css/base.css">\n<link rel="stylesheet" href="/static/admin/css/login.css">\n</head>\n<body class=" login">\n<div id="header">\n<div id="site-name"><a href="/admin/">Administración de Django</a></div>\n</div>\n<form action="/admin/login/?next=/admin/" method="post" id="login-form"></form>\n</body>\n</html>',
  },
  '/docs': {
    headers: HTML,
    body: '<!DOCTYPE html>\n<html>\n<head>\n<link type="text/css" rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css">\n<title>Shop - Swagger UI</title>\n</head>\n<body>\n<div id="swagger-ui">\n</div>\n<script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>\n</body>\n</html>',
  },
  '/openapi.json': { headers: JSON_TYPE, body: '{"openapi":"3.1.0","info":{"title":"Shop","version":"0.1.0"},"paths":{}}' },
};

const APIS: Record<string, Route> = {
  '/graphql': { headers: JSON_TYPE, body: '{"data":{"__schema":{"queryType":{"name":"Query"}}}}' },
  '/swagger.json': { headers: JSON_TYPE, body: '{"swagger":"2.0","info":{"title":"Shop","version":"1.0"},"paths":{}}' },
  '/actuator/env': {
    headers: { 'content-type': 'application/vnd.spring-boot.actuator.v3+json' },
    body: '{"activeProfiles":["prod"],"propertySources":[{"name":"systemEnvironment","properties":{"DB_PASSWORD":{"value":"hunter2"}}}]}',
  },
  '/debug/pprof/': {
    headers: HTML,
    body: '<html>\n<head>\n<title>/debug/pprof/</title>\n</head>\n<body>\n/debug/pprof/\n<br>\n<p>Set debug=1 as a query parameter to export in legacy text format</p>\n<br>\nTypes of profiles available:\n<table>\n<thead><td>Count</td><td>Profile</td></thead>\n<tr><td>12</td><td><a href="goroutine?debug=1">goroutine</a></td></tr>\n</table>\n</body>\n</html>',
  },
  '/metrics': {
    headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' },
    body: '# HELP go_goroutines Number of goroutines that currently exist.\n# TYPE go_goroutines gauge\ngo_goroutines 12\n',
  },
};

export const VULNERABLE: Record<string, Route> = {
  '/': {
    headers: {
      ...HTML,
      server: 'nginx/1.18.0',
      'x-powered-by': 'PHP/8.1.2',
      'set-cookie': ['session=sk_live_FAKE0000000000; Path=/', 'XSRF-TOKEN=hunter2; Path=/'],
      'access-control-allow-origin': 'https://gudbot-test.invalid',
      'access-control-allow-credentials': 'true',
    },
    body: '<!doctype html><html><head><title>Vulnerable shop</title>'
      + '<script type="module" src="/@vite/client"></script>'
      + '<script src="https://cdn.polyfill.io/v3/polyfill.min.js"></script>'
      + '</head><body><h1>Welcome</h1><form method="post" action="http://shop.test/login"><input name="user"></form></body></html>',
  },
  '/.env': { headers: TEXT, body: 'DB_PASSWORD=hunter2\nAPP_NAME=Shop\nAPP_ENV=production\n' },
  '/.env.local': { headers: TEXT, body: 'STRIPE_SECRET=sk_live_FAKE0000000000\nDEBUG=true\n' },
  '/.env.production': { headers: TEXT, body: '# production\nDB_PASSWORD=hunter2\n' },
  '/.env.bak': { headers: TEXT, body: 'APP_KEY=hunter2\n' },
  '/.git/HEAD': { headers: TEXT, body: 'ref: refs/heads/main\n' },
  '/.git/config': {
    headers: TEXT,
    body: '[core]\n\trepositoryformatversion = 0\n[remote "origin"]\n\turl = https://deploy:hunter2@git.example.com/shop.git\n',
  },
  '/.svn/entries': { headers: TEXT, body: '12\n\ndir\n0\nhttps://svn.example.com/shop/trunk\n' },
  '/.DS_Store': { headers: BINARY, body: '\u0000\u0000\u0000\u0001Bud1\u0000\u0000\u0010\u0000\u0000\u0000\b\u0000backup.zip' },
  // A stored (uncompressed) entry: the first line runs from the zip header into the file content.
  '/backup.zip': { headers: BINARY, body: 'PK\u0003\u0004\u0014\u0000\u0000\u0000\u0000\u0000notes.txtsk_live_FAKE0000000000 hunter2\n' },
  '/backup.sql': { headers: TEXT, body: SQL_DUMP },
  '/dump.sql': { headers: TEXT, body: '--\n-- PostgreSQL database dump\n--\nCOPY users (id, password) FROM stdin;\n1\thunter2\n' },
  '/database.sql': { headers: TEXT, body: "PRAGMA foreign_keys=OFF;\nCREATE TABLE users(id INTEGER, password TEXT);\nINSERT INTO users VALUES(1,'hunter2');\n" },
  '/.htpasswd': { headers: TEXT, body: 'admin:$apr1$hunter2$FAKEFAKEFAKEFAKEFAKE0\n' },
  '/.aws/credentials': {
    headers: TEXT,
    body: '[default]\naws_access_key_id = AKIAFAKEFAKEFAKEFAKE\naws_secret_access_key = sk_live_FAKE0000000000\n',
  },
  '/docker-compose.yml': {
    headers: TEXT,
    body: 'services:\n  db:\n    image: postgres:16\n    environment:\n      POSTGRES_PASSWORD: hunter2\n',
  },
  '/phpinfo.php': {
    headers: HTML,
    body: '<!DOCTYPE html>\n<html><head>\n<title>PHP 8.1.2 - phpinfo()</title>\n</head><body>\n<h1 class="p">PHP Version 8.1.2</h1>\n<tr><td class="e">DB_PASSWORD</td><td class="v">hunter2</td></tr>\n</body></html>',
  },
  '/info.php': {
    headers: HTML,
    body: '<!DOCTYPE html>\n<html><body>\n<h1 class="p">PHP Version 7.4.33</h1>\n<tr><td class="e">STRIPE_SECRET</td><td class="v">sk_live_FAKE0000000000</td></tr>\n</body></html>',
  },
  '/server-status': {
    headers: HTML,
    body: '<html><head>\n<title>Apache Status</title>\n</head><body>\n<h1>Apache Server Status for shop.test (via 10.0.0.5)</h1>\n</body></html>',
  },
  '/adminer.php': { headers: HTML, body: '<!DOCTYPE html>\n<html lang="en">\n<head>\n<title>Login - Adminer</title>\n</head><body></body></html>' },
  '/phpmyadmin/': { headers: HTML, body: '<!DOCTYPE html>\n<html><head>\n<title>phpMyAdmin</title>\n</head><body></body></html>' },
  '/assets/': {
    headers: HTML,
    body: '<html>\n<head><title>Index of /assets/</title></head>\n<body>\n<h1>Index of /assets/</h1><hr><pre><a href="../">../</a>\n<a href="app.js">app.js</a>\n</pre><hr></body>\n</html>',
  },
  ...LARAVEL,
  ...WORDPRESS,
  ...STACKS,
  ...APIS,
};

export const SAFE: Record<string, Route> = {
  '/': {
    headers: {
      ...HTML,
      server: 'nginx',
      'strict-transport-security': 'max-age=31536000; includeSubDomains',
      'content-security-policy': "default-src 'self'; frame-ancestors 'self'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'set-cookie': ['session=abc123; Path=/; Secure; HttpOnly; SameSite=Lax', 'XSRF-TOKEN=def456; Path=/; Secure; SameSite=Lax'],
    },
    body: '<!doctype html><html><head><title>Safe shop</title>'
      + '<script type="module" src="/assets/index-4f2a.js"></script>'
      + '<script src="https://cdnjs.cloudflare.com/polyfill/v3/polyfill.min.js"></script>'
      + '</head><body><h1>Welcome</h1><form method="post" action="https://shop.test/login"><input name="user"></form><p>Never publish with /@vite/client in your page.</p></body></html>',
  },
  '/.well-known/security.txt': { headers: TEXT, body: 'Contact: mailto:security@example.com\nExpires: 2030-01-01T00:00:00.000Z\n' },
  '/wp-admin/install.php': {
    headers: HTML,
    body: '<!DOCTYPE html>\n<html lang="en-US">\n<head>\n\t<meta name="robots" content="noindex,nofollow" />\n\t<title>WordPress &rsaquo; Installation</title>\n</head>\n<body class="wp-core-ui admin-color-modern">\n<p id="logo">WordPress</p>\n<h1>Already Installed</h1><p>You appear to have already installed WordPress. To reinstall please clear your old database tables first.</p><p class="step"><a href="https://shop.test/wp-login.php">Log In</a></p></body></html>',
  },
  '/wp-admin/setup-config.php': {
    status: 409,
    headers: HTML,
    body: '<!DOCTYPE html>\n<html lang="en-US">\n<head>\n\t<title>WordPress &rsaquo; Error</title>\n</head>\n<body id="error-page">\n\t<div class="wp-die-message"><p>The file <code>wp-config.php</code> already exists. If you need to reset any of the configuration items in this file, please delete it first. You may try <a href="install.php">installing now</a>.</p></div></body>\n</html>',
  },
  '/__gudbot_404__': {
    status: 404,
    headers: HTML,
    body: '\n<!doctype html>\n<html lang="en">\n<head>\n  <title>Not Found</title>\n</head>\n<body>\n  <h1>Not Found</h1><p>The requested resource was not found on this server.</p>\n</body>\n</html>\n',
  },
};
