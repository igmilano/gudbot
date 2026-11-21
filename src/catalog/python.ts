import type { Check } from '../shared/types';
import { httpCheck } from './shared';

// Django's technical 404 template: the explanation sits below the URL pattern list, often past the body limit,
// so the head (title, optional color-scheme meta, robots meta) is what identifies it.
const DJANGO_DEBUG_404 = '<title>Page not found at /[^<\\n]{0,300}</title>[ \\t\\r\\n]*'
  + '(?:<meta name="color-scheme" content="light dark" ?/?>[ \\t\\r\\n]*)?<meta name="robots" content="NONE,NOARCHIVE">'
  + '|You(?:\'|’|&#x27;)re seeing this error because you have <code>DEBUG = True</code>';

// render_panel answers an unknown id with JsonResponse({"content": "<p>...</p>", "scripts": []}); the message is translated.
const TOOLBAR_PANEL_JSON = '"content"[ \\t]*:[ \\t]*"(?:[^"\\\\\\n]|\\\\.){0,1000}"[ \\t]*,[ \\t]*"scripts"[ \\t]*:[ \\t]*\\[';

// The stylesheet link sits in the head and keeps its name in every language; manifest storage adds a 12-hex hash.
const DJANGO_ADMIN_LOGIN = 'admin/css/login\\.(?:[0-9a-f]{12}\\.)?css';

const SWAGGER_UI = 'id="swagger-ui"|swagger-ui-bundle\\.js|swagger-ui\\.css';

const FASTAPI_DOCS_FIX: Check['fix'] = {
  generic: {
    es: 'En producción creá la app con FastAPI(docs_url=None, redoc_url=None, openapi_url=None), o poné la documentación detrás de un login.',
    en: 'In production create the app with FastAPI(docs_url=None, redoc_url=None, openapi_url=None), or put the docs behind a login.',
  },
};

export const pythonChecks: Check[] = [
  httpCheck('django-debug', { es: 'Modo DEBUG de Django', en: 'Django DEBUG mode' }, ['django'], 'high', '/__gudbot_404__', { failWhen: 'match', status: [404], bodyRegex: DJANGO_DEBUG_404 },
    { es: 'Django corre con DEBUG = True', en: 'Django runs with DEBUG = True' },
    {
      es: 'Con DEBUG prendido, cada error muestra la lista de rutas de tu app, partes del código y la configuración.',
      en: 'With DEBUG on, every error shows your app\'s route list, pieces of code and the configuration.',
    },
    {
      generic: {
        es: 'Poné DEBUG = False en el settings.py de producción y completá ALLOWED_HOSTS con tus dominios.',
        en: 'Set DEBUG = False in the production settings.py and fill ALLOWED_HOSTS with your domains.',
      },
    }),
  httpCheck('django-debug-toolbar', { es: 'Django Debug Toolbar', en: 'Django Debug Toolbar' }, ['django'], 'high', { kind: 'http', path: '/__debug__/render_panel/', query: 'request_id=0&store_id=0&panel_id=0' },
    { failWhen: 'match', bodyRegex: TOOLBAR_PANEL_JSON, notHtml: true },
    { es: 'Django Debug Toolbar se muestra a cualquiera', en: 'Django Debug Toolbar is shown to anyone' },
    {
      es: 'La barra muestra las consultas a la base, la configuración, los headers y los datos de sesión de cada pedido.',
      en: 'The toolbar shows database queries, settings, headers and session data of every request.',
    },
    {
      generic: {
        es: 'Poné DEBUG = False en producción y dejá que SHOW_TOOLBAR_CALLBACK use INTERNAL_IPS en vez de mostrarla siempre. Mejor todavía: no la instales en producción.',
        en: 'Set DEBUG = False in production and let SHOW_TOOLBAR_CALLBACK use INTERNAL_IPS instead of always showing it. Better still: do not install it in production.',
      },
    }),
  httpCheck('django-admin', { es: 'Admin de Django', en: 'Django admin' }, ['django'], 'info', '/admin/login/', { failWhen: 'match', bodyRegex: DJANGO_ADMIN_LOGIN },
    { es: 'El admin de Django está en la ruta de siempre', en: 'The Django admin is at its default path' },
    {
      es: 'Cualquiera que pruebe /admin/ encuentra el login y puede intentar adivinar contraseñas.',
      en: 'Anyone who tries /admin/ finds the login page and can try to guess passwords.',
    },
    {
      generic: {
        es: 'Mové el admin a una ruta propia, usá contraseñas fuertes con segundo factor y, si podés, limitá el acceso a tu IP o a una VPN.',
        en: 'Move the admin to a path of your own, use strong passwords with a second factor and, if you can, limit access to your IP or a VPN.',
      },
    }),
  httpCheck('fastapi-docs', { es: 'Documentación interactiva de FastAPI', en: 'FastAPI interactive docs' }, ['fastapi'], 'medium', '/docs', { failWhen: 'match', bodyRegex: SWAGGER_UI },
    { es: 'La documentación interactiva de la API es pública', en: 'The interactive API docs are public' },
    {
      es: 'Swagger UI muestra todas las rutas de tu API con sus parámetros y deja probarlas desde el navegador.',
      en: 'Swagger UI shows every route of your API with its parameters and lets anyone try them from the browser.',
    },
    FASTAPI_DOCS_FIX),
  httpCheck('fastapi-openapi', { es: 'Esquema OpenAPI de FastAPI', en: 'FastAPI OpenAPI schema' }, ['fastapi'], 'medium', '/openapi.json', { failWhen: 'match', bodyRegex: '"openapi"[ \\t]*:[ \\t]*"3\\.', notHtml: true },
    { es: 'El esquema OpenAPI de la API es público', en: 'The API OpenAPI schema is public' },
    {
      es: 'El esquema describe cada ruta de tu API, incluso las que no enlazaste, con sus parámetros y modelos de datos.',
      en: 'The schema describes every route of your API, even unlinked ones, with their parameters and data models.',
    },
    FASTAPI_DOCS_FIX),
];
