import type { Check, L10n } from '../shared/types';

// Every evidence code the AI checks report besides `blocks:<bots>`.
export const AI_CODES: ReadonlySet<string> = new Set(['no_robots', 'no_rules', 'allows_all', 'blocked', 'allowed', 'present', 'absent']);

const GPTBOT_UA = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.4; +https://openai.com/gptbot';
const CLAUDEBOT_UA = 'Mozilla/5.0 (compatible; ClaudeBot/1.0)';
const PERPLEXITYBOT_UA = 'Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)';

function aiCheck(id: string, name: L10n, path: string, title: L10n, why: L10n, fix: L10n, userAgent?: string): Check {
  return {
    id, name, section: 'ai', stacks: ['*'], severity: 'info',
    probe: { kind: 'http', path, ...(userAgent !== undefined && { userAgent }) },
    title, why, fix: { generic: fix },
  };
}

function crawlerCheck(id: string, bot: string, userAgent: string): Check {
  return aiCheck(id, { es: `Acceso de ${bot}`, en: `${bot} access` }, '/',
    { es: `Cómo responde el servidor a ${bot}`, en: `How the server answers ${bot}` },
    {
      es: `robots.txt solo expresa una preferencia. Acá se ve si el servidor además rechaza las visitas que llegan como ${bot}.`,
      en: `robots.txt only states a preference. This shows whether the server also turns away visits that arrive as ${bot}.`,
    },
    {
      es: `Si querés bloquear a ${bot} de verdad, rechazá su user-agent en el servidor o en tu CDN. Si querés que te lea, revisá que tu firewall no lo filtre.`,
      en: `To really block ${bot}, reject its user-agent at the server or your CDN. To let it read your site, check that your firewall does not filter it.`,
    },
    userAgent);
}

export const aiChecks: Check[] = [
  aiCheck('ai-robots', { es: 'robots.txt y bots de IA', en: 'robots.txt and AI bots' }, '/robots.txt',
    { es: 'Qué dice robots.txt sobre los bots de IA', en: 'What robots.txt says about AI bots' },
    {
      es: 'En robots.txt le indicás a cada crawler qué puede leer. Los bots de IA conocidos lo respetan, pero es un pedido, no un bloqueo.',
      en: 'robots.txt tells each crawler what it may read. Well-known AI bots honor it, but it is a request, not a block.',
    },
    {
      es: 'Si no querés que tu contenido se use para entrenar modelos, sumá un grupo por bot con Disallow: / (por ejemplo User-agent: GPTBot). Si querés que los agentes te lean, no los excluyas.',
      en: 'If you do not want your content used to train models, add a group per bot with Disallow: / (for example User-agent: GPTBot). If you want agents to read you, do not exclude them.',
    }),
  crawlerCheck('ai-ua-gptbot', 'GPTBot', GPTBOT_UA),
  crawlerCheck('ai-ua-claudebot', 'ClaudeBot', CLAUDEBOT_UA),
  crawlerCheck('ai-ua-perplexitybot', 'PerplexityBot', PERPLEXITYBOT_UA),
  aiCheck('ai-llms-txt', { es: 'llms.txt', en: 'llms.txt' }, '/llms.txt',
    { es: 'Archivo llms.txt', en: 'llms.txt file' },
    {
      es: 'llms.txt es una propuesta de resumen en Markdown para que los agentes de IA entiendan tu sitio rápido. Es opcional.',
      en: 'llms.txt is a proposed Markdown summary that helps AI agents understand your site quickly. It is optional.',
    },
    {
      es: 'Si querés que los agentes te lean mejor, publicá /llms.txt con una descripción corta y enlaces a tus páginas clave.',
      en: 'If you want agents to read you better, publish /llms.txt with a short description and links to your key pages.',
    }),
  aiCheck('ai-sitemap', { es: 'sitemap.xml', en: 'sitemap.xml' }, '/sitemap.xml',
    { es: 'Sitemap', en: 'Sitemap' },
    {
      es: 'El sitemap lista tus páginas para que buscadores y crawlers las encuentren sin adivinar.',
      en: 'The sitemap lists your pages so search engines and crawlers find them without guessing.',
    },
    {
      es: 'Si querés que te encuentren, publicá /sitemap.xml con tus URLs públicas y nombralo en robots.txt con una línea Sitemap:.',
      en: 'If you want to be found, publish /sitemap.xml with your public URLs and point to it from robots.txt with a Sitemap: line.',
    }),
];
