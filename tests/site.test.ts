import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COOLDOWN_S, DAILY_LIMIT, IP_LIMITS, REPORT_TTL_S } from '../src/shared/config';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('static texts for crawlers and agents', () => {
  it('state the current limits', () => {
    const llms = read('llms.txt');
    expect(llms).toContain(`at most ${IP_LIMITS[0].max} scans in 10 minutes, ${IP_LIMITS[1].max} in 30 minutes and ${IP_LIMITS[2].max} in an hour`);
    expect(llms).toContain(`every ${COOLDOWN_S} seconds`);
    expect(llms).toContain(`${DAILY_LIMIT} scans per day`);
    expect(llms).toContain(`lasts ${REPORT_TTL_S / 86400} days`);
    const html = read('index.html');
    expect(html).toContain(`up to ${IP_LIMITS[0].max} bots every 10 minutes, ${IP_LIMITS[1].max} every 30 minutes and ${IP_LIMITS[2].max} per hour`);
    expect(html).toContain(`once every ${COOLDOWN_S} seconds`);
    expect(html).toContain(`${DAILY_LIMIT} bots per day`);
  });

  it('keep the API out of crawlers and search results but leave shared reports readable', () => {
    expect(read('public/robots.txt')).toMatch(/Allow: \/api\/report\/\nDisallow: \/api\/\n/);
    expect(read('public/_headers')).toMatch(/\/r\/\*\n {2}X-Robots-Tag: noindex/);
  });
});
