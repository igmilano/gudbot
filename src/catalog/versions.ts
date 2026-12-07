import type { Check } from '../shared/types';

export const versionChecks: Check[] = [
  {
    id: 'next-cve', name: { es: 'Versión de Next.js', en: 'Next.js version' }, section: 'security', stacks: ['*'],
    severity: 'high', probe: { kind: 'version', package: 'next' },
    title: { es: 'Tu versión de Next.js tiene vulnerabilidades publicadas', en: 'Your Next.js version has published vulnerabilities' },
    why: {
      es: 'Los avisos de seguridad de esta versión son públicos: cualquiera puede leer cómo atacarla y los bots ya la buscan. Abajo van la versión que detecté, la primera que corrige todos los avisos y sus identificadores.',
      en: 'The security advisories for this version are public: anyone can read how to attack it and bots already look for it. Below are the version I detected, the first one that fixes every advisory and their ids.',
    },
    fix: {
      generic: {
        es: 'Actualizá next en package.json a la versión que aparece después de la flecha, o a una más nueva de esa misma versión mayor. Corré npm install, el build y los tests, y redeployá.',
        en: 'Update next in package.json to the version after the arrow, or a newer one in the same major version. Run npm install, the build and the tests, and redeploy.',
      },
    },
  },
];
