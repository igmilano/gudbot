import type { Check, L10n, Severity } from '../shared/types';

// Reads the home page's HTML, already fetched, so it costs no request. The pattern's first group is the evidence.
function pageCheck(id: string, name: L10n, severity: Severity, bodyRegex: string, title: L10n, why: L10n, fix: Check['fix']): Check {
  return { id, name, section: 'security', stacks: ['*'], severity, probe: { kind: 'header', htmlOnly: true },
    match: { failWhen: 'match', bodyRegex, evidenceGroup: true }, title, why, fix };
}

export const pageChecks: Check[] = [
  pageCheck('vite-dev-server', { es: 'Servidor de desarrollo de Vite', en: 'Vite dev server' }, 'high',
    `["'][^"'\\s<>]{0,200}?(/@vite/client)["'?]`,
    { es: 'El sitio está publicado con el servidor de desarrollo de Vite', en: 'The site is served by the Vite dev server' },
    {
      es: 'Ese servidor es para tu computadora, no para internet: entrega tu código fuente tal cual y tuvo fallas que dejaban leer archivos del servidor.',
      en: 'That server is meant for your own computer, not the internet: it hands out your source code as is and has had flaws that let anyone read files on the server.',
    },
    {
      generic: {
        es: 'Generá la versión de producción con vite build y publicá la carpeta dist con un servidor web o un hosting estático. No publiques con vite, vite dev ni vite preview.',
        en: 'Build for production with vite build and publish the dist folder with a web server or static hosting. Do not publish with vite, vite dev or vite preview.',
      },
    }),
  pageCheck('form-over-http', { es: 'Formularios por http', en: 'Forms over http' }, 'medium',
    `<[Ff][Oo][Rr][Mm]\\b[^>]{0,500}?\\b[Aa][Cc][Tt][Ii][Oo][Nn]\\s*=\\s*["']?[Hh][Tt][Tt][Pp]://([^/"'\\s>?#:]{1,253})`,
    { es: 'Un formulario manda los datos por http, sin cifrar', en: 'A form sends its data over http, unencrypted' },
    {
      es: 'Lo que la gente escribe en ese formulario viaja sin cifrar. En un wifi público alguien puede leerlo o cambiarlo, contraseñas incluidas.',
      en: 'Whatever people type into that form travels unencrypted. On public wifi someone can read or change it, passwords included.',
    },
    {
      generic: {
        es: 'Cambiá el action del formulario a una dirección https://. Si ese destino no tiene https, no le mandes datos.',
        en: 'Point the form\'s action at an https:// address. If that destination has no https, do not send it data.',
      },
    }),
];
