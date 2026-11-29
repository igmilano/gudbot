import type { HostTrait } from '../shared/types';

// Hosting platforms that give each site a subdomain whose DNS records only the platform can set.
const PLATFORM_SUFFIXES = [
  'pages.dev', 'workers.dev', 'vercel.app', 'netlify.app', 'github.io', 'gitlab.io', 'codeberg.page', 'bitbucket.io',
  'herokuapp.com', 'web.app', 'firebaseapp.com', 'appspot.com', 'onrender.com', 'fly.dev', 'railway.app', 'deno.dev',
  'replit.app', 'surge.sh', 'glitch.me', 'neocities.org', 'azurewebsites.net', 'azurestaticapps.net', 'cloudfront.net',
  'amplifyapp.com', 'webflow.io', 'framer.app', 'framer.website', 'wixsite.com', 'blogspot.com', 'wordpress.com',
  'myshopify.com', 'carrd.co',
];

// Top-level domains in the browsers' HSTS preload list as a whole, so browsers never reach their sites over http.
const HSTS_PRELOADED_TLDS = [
  'app', 'bank', 'boo', 'dad', 'day', 'dev', 'eat', 'esq', 'foo', 'how', 'ing', 'insurance', 'meme', 'mov', 'new',
  'nexus', 'page', 'phd', 'prof', 'rsvp', 'soy', 'zip',
];

const isUnder = (host: string, suffix: string) => host.endsWith(`.${suffix}`);

export function hostTraits(host: string): HostTrait[] {
  const name = host.toLowerCase();
  const traits: HostTrait[] = [];
  if (PLATFORM_SUFFIXES.some(suffix => isUnder(name, suffix))) traits.push('platform-subdomain');
  if (HSTS_PRELOADED_TLDS.some(tld => isUnder(name, tld))) traits.push('hsts-preloaded');
  return traits;
}
