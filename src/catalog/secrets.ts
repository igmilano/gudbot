import type { Check, L10n, Severity } from '../shared/types';

const ROTATE_FIX: Check['fix'] = {
  generic: {
    es: 'Revocá esa clave ya mismo y generá una nueva. Después sacala del código del navegador: las claves privadas van solo en el servidor, en variables de entorno.',
    en: 'Revoke that key right now and issue a new one. Then remove it from the browser code: private keys belong only on the server, in environment variables.',
  },
};

function bundleCheck(id: string, name: L10n, severity: Severity, title: L10n, why: L10n, fix: Check['fix'] = ROTATE_FIX): Check {
  return { id, name, section: 'security', stacks: ['*'], severity, probe: { kind: 'bundle' }, title, why, fix };
}

export const secretsChecks: Check[] = [
  bundleCheck('secret-aws', { es: 'Clave de AWS en el código', en: 'AWS key in the code' }, 'critical',
    { es: 'Hay una clave de AWS en el frontend', en: 'An AWS key is in the frontend' },
    {
      es: 'Con una clave de acceso de AWS alguien puede usar tu cuenta: leer tus archivos, levantar servidores a tu nombre o borrar cosas.',
      en: 'With an AWS access key someone can use your account: read your files, spin up servers on your bill or delete things.',
    }),
  bundleCheck('secret-stripe-live', { es: 'Clave secreta de Stripe en el código', en: 'Stripe secret key in the code' }, 'critical',
    { es: 'Hay una clave secreta de Stripe en el frontend', en: 'A Stripe secret key is in the frontend' },
    {
      es: 'La clave secreta de Stripe en modo real permite cobrar, devolver plata y ver los datos de tus clientes.',
      en: 'A live Stripe secret key can create charges, issue refunds and read your customers\' data.',
    }),
  bundleCheck('secret-llm-key', { es: 'Clave de API de IA en el código', en: 'AI API key in the code' }, 'critical',
    { es: 'Hay una clave de un proveedor de IA en el frontend', en: 'An LLM provider API key is in the frontend' },
    {
      es: 'Cualquiera puede usar esa clave para hacer pedidos a la API a tu cuenta. Te pueden vaciar el saldo en horas.',
      en: 'Anyone can use that key to call the API on your account. Your balance can be drained in hours.',
    }),
  bundleCheck('secret-google-oauth', { es: 'Secreto OAuth de Google en el código', en: 'Google OAuth secret in the code' }, 'critical',
    { es: 'Hay un secreto de OAuth de Google en el frontend', en: 'A Google OAuth client secret is in the frontend' },
    {
      es: 'Con el secreto del cliente OAuth alguien puede hacerse pasar por tu app ante Google y pedir acceso a cuentas de usuarios.',
      en: 'With the OAuth client secret someone can impersonate your app to Google and request access to user accounts.',
    }),
  bundleCheck('secret-private-key', { es: 'Clave privada en el código', en: 'Private key in the code' }, 'critical',
    { es: 'Hay una clave privada en el frontend', en: 'A private key is in the frontend' },
    {
      es: 'Una clave privada sirve para firmar, descifrar o entrar a servidores. Si está en el navegador, la tiene cualquiera.',
      en: 'A private key is used to sign, decrypt or log into servers. If it is in the browser, anyone has it.',
    }),
  bundleCheck('secret-supabase-service', { es: 'Clave secreta de Supabase en el código', en: 'Supabase secret key in the code' }, 'critical',
    { es: 'Hay una clave de servicio de Supabase en el frontend', en: 'A Supabase service key is in the frontend' },
    {
      es: 'La clave service_role o sb_secret_ se saltea todas las reglas de seguridad de la base: con ella se lee, se cambia y se borra todo.',
      en: 'The service_role or sb_secret_ key bypasses every security rule in the database: with it anyone can read, change and delete everything.',
    },
    {
      generic: {
        es: 'Generá una clave nueva en el panel de Supabase y desactivá la vieja. En el navegador usá solo la clave pública (anon o sb_publishable_).',
        en: 'Issue a new key in the Supabase dashboard and disable the old one. Use only the public key (anon or sb_publishable_) in the browser.',
      },
    }),
  bundleCheck('secret-database-url', { es: 'URL de base de datos en el código', en: 'Database URL in the code' }, 'critical',
    { es: 'Hay una URL de base de datos con su contraseña en el frontend', en: 'A database URL with its password is in the frontend' },
    {
      es: 'Con esa dirección cualquiera puede conectarse a tu base de datos y leer, cambiar o borrar todo lo que tiene.',
      en: 'With that address anyone can connect to your database and read, change or delete everything in it.',
    },
    {
      generic: {
        es: 'Cambiá la contraseña de esa base ya mismo. Después sacá la URL del código del navegador: el navegador habla con tu servidor, y solo el servidor con la base.',
        en: 'Change that database password right now. Then remove the URL from the browser code: the browser talks to your server, and only the server talks to the database.',
      },
    }),
  bundleCheck('secret-github', { es: 'Token de GitHub en el código', en: 'GitHub token in the code' }, 'critical',
    { es: 'Hay un token de GitHub en el frontend', en: 'A GitHub token is in the frontend' },
    {
      es: 'Con ese token alguien puede entrar a tus repositorios: leer código privado, subir cambios o tocar tus GitHub Actions.',
      en: 'With that token anyone can get into your repositories: read private code, push changes or tamper with your GitHub Actions.',
    }),
  bundleCheck('secret-slack', { es: 'Token de Slack en el código', en: 'Slack token in the code' }, 'critical',
    { es: 'Hay un token de Slack en el frontend', en: 'A Slack token is in the frontend' },
    {
      es: 'Con ese token alguien puede leer los mensajes de tu Slack y escribir en tu nombre, por ejemplo para pedir contraseñas.',
      en: 'With that token anyone can read your Slack messages and post as you, for example to ask people for passwords.',
    }),
  bundleCheck('secret-sendgrid', { es: 'Clave de SendGrid en el código', en: 'SendGrid key in the code' }, 'critical',
    { es: 'Hay una clave de SendGrid en el frontend', en: 'A SendGrid key is in the frontend' },
    {
      es: 'Con esa clave alguien puede mandar mails desde tu cuenta y con tu dominio: spam o phishing que parece tuyo.',
      en: 'With that key anyone can send email from your account and your domain: spam or phishing that looks like yours.',
    }),
  bundleCheck('secret-webhook', { es: 'Webhook de chat en el código', en: 'Chat webhook in the code' }, 'critical',
    { es: 'Hay una URL de webhook de Slack o Discord en el frontend', en: 'A Slack or Discord webhook URL is in the frontend' },
    {
      es: 'Con esa URL cualquiera puede publicar en tu canal haciéndose pasar por tu sistema, por ejemplo con avisos falsos o links maliciosos.',
      en: 'With that URL anyone can post to your channel posing as your system, for example with fake alerts or malicious links.',
    },
    {
      generic: {
        es: 'Borrá ese webhook y creá uno nuevo. Mandá los mensajes desde tu servidor, nunca desde el navegador.',
        en: 'Delete that webhook and create a new one. Send the messages from your server, never from the browser.',
      },
    }),
  bundleCheck('sourcemap', { es: 'Source maps del frontend', en: 'Frontend source maps' }, 'medium',
    { es: 'Los source maps del frontend son públicos', en: 'The frontend source maps are public' },
    {
      es: 'El archivo .map deja ver el código original, con comentarios y nombres. Facilita encontrar fallas y a veces trae claves olvidadas.',
      en: 'The .map file reveals the original code, with comments and names. It makes flaws easier to find and sometimes carries forgotten keys.',
    },
    {
      generic: {
        es: 'Desactivá los source maps en el build de producción o no los subas al servidor. Si los necesitás para errores, subilos directo a tu servicio de monitoreo.',
        en: 'Turn off source maps in the production build or do not upload them. If you need them for error tracking, upload them straight to your monitoring service.',
      },
      nginx: 'location ~* \\.map$ { return 404; }',
      apache: '<FilesMatch "\\.map$">\n\tRequire all denied\n</FilesMatch>',
      caddy: '@maps path *.map\nrespond @maps 404',
    }),
  bundleCheck('next-data-env', { es: 'Secretos en __NEXT_DATA__', en: 'Secrets in __NEXT_DATA__' }, 'high',
    { es: 'Next.js manda variables secretas al navegador', en: 'Next.js sends secret variables to the browser' },
    {
      es: 'El bloque __NEXT_DATA__ de la página trae valores con nombres de secreto o contraseña. Todo lo que está ahí lo puede leer cualquiera.',
      en: 'The page\'s __NEXT_DATA__ block carries values named like secrets or passwords. Anyone can read everything in it.',
    },
    {
      generic: {
        es: 'No pases secretos en las props de la página ni en variables NEXT_PUBLIC_. Usalos solo en código de servidor y cambiá los que ya se publicaron.',
        en: 'Do not pass secrets through page props or NEXT_PUBLIC_ variables. Use them only in server code and rotate the ones already published.',
      },
    }),
];
