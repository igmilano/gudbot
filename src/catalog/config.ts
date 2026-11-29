import type { Check, L10n, Match, Severity } from '../shared/types';

const CORS_TEST_ORIGIN = 'https://gudbot-test.invalid';

// The lookahead stops the name from backing off char by char, and skips nameless cookies whose text is the value.
const COOKIE_NAME = '[^=;\\s]+(?=\\s*=)';
const NO_SECURE = '(?!.*;\\s*secure\\s*(?:;|$))';
const NO_HTTPONLY = '(?!.*;\\s*httponly\\s*(?:;|$))';
// Only cookies named like a session or credential need HttpOnly; csrf/xsrf cookies must stay readable by scripts.
const SESSION_NAME = '(?![^=]*(?:csrf|xsrf))(?=[^=;\\s]*(?:sess|sid|auth|token|jwt))';
// A cookie sent with Max-Age=0 or a 1970 Expires is being deleted, so its flags protect nothing.
const NOT_DELETED = '(?!.*;\\s*max-age\\s*=\\s*(?:0+|-\\d+)\\s*(?:;|$))(?!.*;\\s*expires\\s*=[^;]*\\b1970\\b)';
// Matches only the cookie name so the evidence never carries its value.
const BAD_COOKIE = `^${NOT_DELETED}(?:${COOKIE_NAME}${NO_SECURE}|${SESSION_NAME}${COOKIE_NAME}${NO_HTTPONLY})`;

// The lookbehind allows a product token to start only after a delimiter, so a long token is scanned once.
const VERSION = '(?<![^\\s(,])[^\\s/(),;]+/\\d+\\.\\d+(?:\\.\\d+)*';

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function missingHeader(id: string, name: L10n, severity: Severity, headers: Pick<Match, 'header' | 'anyHeader'>,
  title: L10n, why: L10n, fix: Check['fix'], htmlOnly = false): Check {
  return { id, name, section: 'security', stacks: ['*'], severity, probe: { kind: 'header', ...(htmlOnly && { htmlOnly }) },
    match: { failWhen: 'no-match', ...headers }, title, why, fix };
}

export const configChecks: Check[] = [
  {
    id: 'https-redirect',
    name: { es: 'Redirección de http a https', en: 'http to https redirect' },
    section: 'security',
    stacks: ['*'],
    skipOn: ['hsts-preloaded'],
    severity: 'high',
    probe: { kind: 'http', path: '/', scheme: 'http' },
    match: { failWhen: 'no-match', status: [301, 302, 307, 308], header: { name: 'location', regex: '^https://' } },
    title: { es: 'El sitio no redirige de http a https', en: 'The site does not redirect http to https' },
    why: {
      es: 'Quien entra por http navega sin cifrar. En un wifi público alguien puede leer o cambiar lo que ve, incluidas contraseñas.',
      en: 'Visitors who arrive over http browse unencrypted. On public wifi someone can read or change what they see, passwords included.',
    },
    fix: {
      generic: {
        es: 'Redirigí todo el tráfico http a https con un 301.',
        en: 'Redirect all http traffic to https with a 301.',
      },
      nginx: 'server {\n\tlisten 80;\n\tserver_name _;\n\treturn 301 https://$host$request_uri;\n}',
      apache: 'RewriteEngine On\nRewriteCond %{HTTPS} off\nRewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]',
      caddy: 'http:// {\n\tredir https://{host}{uri} permanent\n}',
    },
  },
  { ...missingHeader('hsts', { es: 'HSTS', en: 'HSTS' }, 'medium', { header: { name: 'strict-transport-security', regex: 'max-age\\s*=\\s*"?[1-9]' } },
    { es: 'Falta el header HSTS', en: 'The HSTS header is missing' },
    {
      es: 'Sin HSTS el navegador puede volver a entrar por http, y ahí alguien en la misma red puede espiar o desviar la visita.',
      en: 'Without HSTS the browser may come back over http, where someone on the same network can spy on or hijack the visit.',
    },
    {
      generic: {
        es: 'Mandá Strict-Transport-Security con un max-age mayor a cero en todas las respuestas por https. Sumá includeSubDomains solo cuando todos tus subdominios funcionen por https.',
        en: 'Send Strict-Transport-Security with a max-age above zero on every https response. Add includeSubDomains only once every subdomain serves https.',
      },
      nginx: 'add_header Strict-Transport-Security "max-age=31536000" always;',
      apache: 'Header always set Strict-Transport-Security "max-age=31536000"',
      caddy: 'header Strict-Transport-Security "max-age=31536000"',
    }), skipOn: ['hsts-preloaded'] },
  missingHeader('csp', { es: 'Content Security Policy', en: 'Content Security Policy' }, 'medium', { header: { name: 'content-security-policy', meta: true } },
    { es: 'No hay Content Security Policy', en: 'There is no Content Security Policy' },
    {
      es: 'Si alguien logra meter un script en tu página, nada le impide correrlo y robar sesiones o datos de tus usuarios.',
      en: 'If someone manages to inject a script into your page, nothing stops it from running and stealing your users\' sessions or data.',
    },
    {
      generic: {
        es: 'Definí una Content-Security-Policy en dos pasos. Paso 1: mandala como Content-Security-Policy-Report-Only, que avisa lo que bloquearía sin romper nada, y ajustala hasta que no queden avisos. Paso 2: mandá la misma política en el header Content-Security-Policy. Ese es el que la aplica, y con él esta revisión pasa.',
        en: 'Set a Content-Security-Policy in two steps. Step 1: send it as Content-Security-Policy-Report-Only, which reports what it would block without breaking anything, and adjust it until no reports are left. Step 2: send the same policy in the Content-Security-Policy header. That one enforces it, and with it this check passes.',
      },
      nginx: '# Step 1 / Paso 1\nadd_header Content-Security-Policy-Report-Only "default-src \'self\'" always;',
      apache: '# Step 1 / Paso 1\nHeader always set Content-Security-Policy-Report-Only "default-src \'self\'"',
      caddy: '# Step 1 / Paso 1\nheader Content-Security-Policy-Report-Only "default-src \'self\'"',
    }, true),
  missingHeader('x-content-type', { es: 'X-Content-Type-Options', en: 'X-Content-Type-Options' }, 'low', { header: { name: 'x-content-type-options', regex: 'nosniff' } },
    { es: 'Falta X-Content-Type-Options', en: 'X-Content-Type-Options is missing' },
    {
      es: 'El navegador puede adivinar el tipo de un archivo y ejecutar como script algo que se subió como imagen o texto.',
      en: 'The browser may guess a file type and run as a script something that was uploaded as an image or text.',
    },
    {
      generic: {
        es: 'Mandá X-Content-Type-Options: nosniff en todas las respuestas.',
        en: 'Send X-Content-Type-Options: nosniff on every response.',
      },
      nginx: 'add_header X-Content-Type-Options "nosniff" always;',
      apache: 'Header always set X-Content-Type-Options "nosniff"',
      caddy: 'header X-Content-Type-Options "nosniff"',
    }),
  missingHeader('frame-ancestors', { es: 'Protección contra iframes', en: 'Iframe protection' }, 'medium', { anyHeader: [
    { name: 'x-frame-options', regex: '^\\s*(?:deny|sameorigin)\\s*$' },
    { name: 'content-security-policy', regex: 'frame-ancestors' },
  ] },
    { es: 'Tu sitio se puede meter dentro de otra página', en: 'Your site can be framed by another page' },
    {
      es: 'Otra página puede mostrar la tuya escondida y engañar a tus usuarios para que hagan clic donde no quieren.',
      en: 'Another page can show yours hidden and trick your users into clicking where they did not mean to.',
    },
    {
      generic: {
        es: 'Mandá X-Frame-Options: SAMEORIGIN o una CSP con frame-ancestors.',
        en: 'Send X-Frame-Options: SAMEORIGIN or a CSP with frame-ancestors.',
      },
      nginx: 'add_header X-Frame-Options "SAMEORIGIN" always;',
      apache: 'Header always set X-Frame-Options "SAMEORIGIN"',
      caddy: 'header X-Frame-Options "SAMEORIGIN"',
    }, true),
  missingHeader('referrer-policy', { es: 'Referrer-Policy', en: 'Referrer-Policy' }, 'low', { header: { name: 'referrer-policy' } },
    { es: 'Falta Referrer-Policy', en: 'Referrer-Policy is missing' },
    {
      es: 'Sin este header dependés de lo que haga cada navegador. Los más viejos mandan a otros sitios la dirección completa de tus páginas, con lo que traiga la URL.',
      en: 'Without this header you depend on each browser\'s default. Older ones send other sites the full address of your pages, with whatever the URL carries.',
    },
    {
      generic: {
        es: 'Mandá Referrer-Policy: strict-origin-when-cross-origin.',
        en: 'Send Referrer-Policy: strict-origin-when-cross-origin.',
      },
      nginx: 'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
      apache: 'Header always set Referrer-Policy "strict-origin-when-cross-origin"',
      caddy: 'header Referrer-Policy "strict-origin-when-cross-origin"',
    }, true),
  {
    id: 'cookie-flags',
    name: { es: 'Cookies', en: 'Cookies' },
    section: 'security',
    stacks: ['*'],
    severity: 'medium',
    probe: { kind: 'header' },
    match: { failWhen: 'match', header: { name: 'set-cookie', regex: BAD_COOKIE } },
    title: { es: 'Hay cookies sin Secure o cookies de sesión sin HttpOnly', en: 'Some cookies lack Secure or session cookies lack HttpOnly' },
    why: {
      es: 'Sin Secure la cookie puede viajar sin cifrar. Sin HttpOnly un script inyectado puede robarla y hacerse pasar por el usuario.',
      en: 'Without Secure the cookie can travel unencrypted. Without HttpOnly an injected script can steal it and impersonate the user.',
    },
    fix: {
      generic: {
        es: 'Configurá tu framework para que todas las cookies salgan con Secure, y las de sesión también con HttpOnly.',
        en: 'Set your framework so every cookie is sent with Secure, and session cookies with HttpOnly too.',
      },
    },
  },
  {
    id: 'version-leak',
    name: { es: 'Versión del servidor', en: 'Server version' },
    section: 'security',
    stacks: ['*'],
    severity: 'low',
    probe: { kind: 'header' },
    match: { failWhen: 'match', anyHeader: [{ name: 'server', regex: VERSION }, { name: 'x-powered-by', regex: VERSION }] },
    title: { es: 'El servidor dice qué versión usa', en: 'The server tells which version it runs' },
    why: {
      es: 'Con la versión exacta, alguien busca en un minuto las fallas conocidas de ese software.',
      en: 'With the exact version, anyone can look up that software\'s known flaws in a minute.',
    },
    fix: {
      generic: {
        es: 'Sacá la versión de los headers Server y X-Powered-By. En PHP, poné expose_php = Off.',
        en: 'Remove the version from the Server and X-Powered-By headers. In PHP, set expose_php = Off.',
      },
      nginx: 'server_tokens off;\nproxy_hide_header X-Powered-By;\nfastcgi_hide_header X-Powered-By;',
      apache: 'ServerTokens Prod\nHeader unset X-Powered-By',
      caddy: 'header -X-Powered-By',
    },
  },
  {
    id: 'cors-wildcard',
    name: { es: 'Política CORS', en: 'CORS policy' },
    section: 'security',
    stacks: ['*'],
    severity: 'medium',
    probe: { kind: 'http', path: '/', headers: { Origin: CORS_TEST_ORIGIN } },
    match: { failWhen: 'match', header: [
      { name: 'access-control-allow-origin', regex: `^${escapeRegex(CORS_TEST_ORIGIN)}$` },
      { name: 'access-control-allow-credentials', regex: '^true$' },
    ] },
    title: { es: 'Cualquier sitio puede leer datos con la sesión de tus usuarios', en: 'Any site can read data with your users\' session' },
    why: {
      es: 'Tu servidor acepta pedidos con cookies desde cualquier origen. Una página maliciosa puede leer los datos de quien tenga la sesión abierta.',
      en: 'Your server accepts requests with cookies from any origin. A malicious page can read the data of anyone who is logged in.',
    },
    fix: {
      generic: {
        es: 'No copies el Origin del pedido en Access-Control-Allow-Origin. Usá una lista fija de dominios tuyos.',
        en: 'Do not echo the request Origin in Access-Control-Allow-Origin. Use a fixed list of your own domains.',
      },
    },
  },
  {
    id: 'security-txt',
    name: { es: 'Archivo security.txt', en: 'security.txt file' },
    section: 'security',
    stacks: ['*'],
    severity: 'info',
    probe: { kind: 'http', path: '/.well-known/security.txt' },
    match: { failWhen: 'no-match', bodyRegex: '^[Cc][Oo][Nn][Tt][Aa][Cc][Tt]:', notHtml: true },
    title: { es: 'No hay security.txt', en: 'There is no security.txt' },
    why: {
      es: 'Si alguien encuentra una falla en tu sitio, no sabe a quién avisarle.',
      en: 'If someone finds a flaw on your site, they do not know whom to tell.',
    },
    fix: {
      generic: {
        es: 'Publicá /.well-known/security.txt con una línea Contact: y una fecha Expires:.',
        en: 'Publish /.well-known/security.txt with a Contact: line and an Expires: date.',
      },
    },
  },
];
