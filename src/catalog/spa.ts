import type { Check } from '../shared/types';
import { AT_START, httpCheck } from './shared';

// The whole body must be one build id (nanoid or commit hash); requiring a digit, _ or - keeps plain words like "Forbidden" out.
const BUILD_ID = `${AT_START}(?=[A-Za-z]*[0-9_-])[A-Za-z0-9_-]{6,64}(?:\\r?\\n)?(?![\\s\\S])`;

export const spaChecks: Check[] = [
  httpCheck('next-dir', { es: 'Carpeta .next', en: '.next folder' }, ['next'], 'high', '/.next/BUILD_ID', { failWhen: 'match', bodyRegex: BUILD_ID, notHtml: true },
    { es: 'La carpeta .next está publicada', en: 'The .next folder is published' },
    {
      es: 'En .next está el código del servidor de tu app Next.js, que puede traer rutas internas, lógica privada y variables de entorno.',
      en: 'The .next folder holds your Next.js server code, which can carry internal routes, private logic and environment variables.',
    },
    {
      generic: {
        es: 'No sirvas la carpeta del proyecto como sitio estático: corré next start detrás del proxy o publicá solo .next/static bajo /_next/static.',
        en: 'Do not serve the project folder as a static site: run next start behind the proxy or publish only .next/static under /_next/static.',
      },
      nginx: 'location ^~ /.next/ { deny all; }',
      apache: 'RedirectMatch 404 ^/\\.next/',
      caddy: 'respond /.next/* 404',
    }),
];
