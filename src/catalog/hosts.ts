import type { HostTrait } from '../shared/types';

// Hosting platforms that give each site a subdomain whose DNS records only the platform can set.
const PLATFORM_SUFFIXES = [
  'pages.dev', 'workers.dev', 'vercel.app', 'netlify.app', 'github.io', 'gitlab.io', 'codeberg.page', 'bitbucket.io',
  'herokuapp.com', 'web.app', 'firebaseapp.com', 'appspot.com', 'onrender.com', 'fly.dev', 'railway.app', 'deno.dev',
  'replit.app', 'surge.sh', 'glitch.me', 'neocities.org', 'azurewebsites.net', 'azurestaticapps.net', 'cloudfront.net',
  'amplifyapp.com', 'webflow.io', 'framer.app', 'framer.website', 'wixsite.com', 'blogspot.com', 'wordpress.com',
  'myshopify.com', 'carrd.co',
];

const isUnder = (host: string, suffix: string) => host.endsWith(`.${suffix}`);

export function hostTraits(host: string): HostTrait[] {
  const name = host.toLowerCase();
  const traits: HostTrait[] = [];
  if (PLATFORM_SUFFIXES.some(suffix => isUnder(name, suffix))) traits.push('platform-subdomain');
  return traits;
}
