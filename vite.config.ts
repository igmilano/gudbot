/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const DEFAULT_SITE_URL = 'https://nxo-gudbot.pages.dev';
const PLACEHOLDER = /%SITE_URL%/g;

// Fills the public origin into index.html and llms.txt, which need absolute URLs for canonical, Open Graph and links.
function siteUrl(origin: string): Plugin {
  return {
    name: 'site-url',
    // 'pre', so Vite sees absolute URLs and does not bundle the root llms.txt as an asset.
    transformIndexHtml: { order: 'pre', handler: html => html.replace(PLACEHOLDER, origin) },
    generateBundle() {
      const source = readFileSync(new URL('./llms.txt', import.meta.url), 'utf8').replace(PLACEHOLDER, origin);
      this.emitFile({ type: 'asset', fileName: 'llms.txt', source });
    },
  };
}

export default defineConfig(({ mode }) => {
  const origin = (loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');
  return {
    build: { outDir: 'dist' },
    plugins: [siteUrl(origin)],
  };
});
