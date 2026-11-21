import type { Fetched } from './fetcher';

export function looksLikeHtml(got: Fetched): boolean {
  if ((got.headers.get('content-type') ?? '').toLowerCase().includes('text/html')) return true;
  return /^\s*<(!doctype|html)/i.test(got.body);
}
