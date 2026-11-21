import { describe, expect, it } from 'vitest';
import { getCheck } from '../../src/catalog';
import { aiChecks } from '../../src/catalog/ai';
import { hashText, type Fetched } from '../../src/engine/fetcher';
import { evaluate } from '../../src/engine/match';
import { runBatch } from '../../src/engine/run';
import { BODY_LIMIT } from '../../src/shared/config';
import { fakeNet } from '../helpers/net';

function res(status: number, body: string, headers: Record<string, string> = {}): Fetched {
  return { status, headers: new Headers(headers), body, hash: hashText(body) };
}

const ctx = { base: { status: 404, hash: hashText('not found') }, homeStatus: 200 };
const check = (id: string) => getCheck(id)!;
const ua = (id: string) => check(id).probe;

describe('status rule shared by robots.txt, llms.txt and sitemap.xml', () => {
  const ids = ['ai-robots', 'ai-llms-txt', 'ai-sitemap'];
  const missing: Record<string, string> = { 'ai-robots': 'no_robots', 'ai-llms-txt': 'absent', 'ai-sitemap': 'absent' };

  it.each([404, 410, 400])('a %i means the file is missing', status => {
    for (const id of ids) expect(evaluate(check(id), res(status, 'x'), ctx)).toEqual({ id, status: 'info', evidence: missing[id] });
  });

  it.each([401, 403, 429, 500, 503])('a %i is unknown because the request was blocked', status => {
    for (const id of ids) expect(evaluate(check(id), res(status, 'x'), ctx)).toEqual({ id, status: 'unknown', reason: 'blocked' });
  });

  it.each([301, 302, 307])('a %i redirect is unknown', status => {
    for (const id of ids) expect(evaluate(check(id), res(status, ''), ctx)).toEqual({ id, status: 'unknown', reason: 'ambiguous' });
  });
});

describe('AI catalog', () => {
  it('defines the six informative checks', () => {
    expect(aiChecks.map(c => c.id)).toEqual(
      ['ai-robots', 'ai-ua-gptbot', 'ai-ua-claudebot', 'ai-ua-perplexitybot', 'ai-llms-txt', 'ai-sitemap']);
    for (const c of aiChecks) expect(c).toMatchObject({ section: 'ai', severity: 'info', stacks: ['*'] });
  });

  it('sends the crawler user-agent only on the three ua checks, and only to /', () => {
    const withAgent = aiChecks.filter(c => c.probe.kind === 'http' && c.probe.userAgent);
    expect(withAgent.map(c => c.id)).toEqual(['ai-ua-gptbot', 'ai-ua-claudebot', 'ai-ua-perplexitybot']);
    for (const c of withAgent) expect(c.probe).toMatchObject({ kind: 'http', path: '/' });
    expect(ua('ai-ua-gptbot')).toMatchObject({ userAgent: expect.stringContaining('GPTBot/') });
    expect(ua('ai-ua-claudebot')).toMatchObject({ userAgent: expect.stringContaining('ClaudeBot/') });
    expect(ua('ai-ua-perplexitybot')).toMatchObject({ userAgent: expect.stringContaining('PerplexityBot/') });
  });
});

describe('ai-robots', () => {
  const robots = check('ai-robots');

  it('an empty file is no_robots', () => expect(evaluate(robots, res(200, '  \n'), ctx).evidence).toBe('no_robots'));

  it('an HTML catch-all page is no_robots', () =>
    expect(evaluate(robots, res(200, '<!doctype html><html>'), ctx).evidence).toBe('no_robots'));

  it('rules without AI bots are no_rules', () =>
    expect(evaluate(robots, res(200, 'User-agent: *\nDisallow: /admin'), ctx).evidence).toBe('no_rules'));

  it('lists blocked bots in AI_BOTS order', () =>
    expect(evaluate(robots, res(200, 'User-agent: ClaudeBot\nDisallow: /\nUser-agent: GPTBot\nDisallow: /'), ctx).evidence)
      .toBe('blocks:GPTBot,ClaudeBot'));

  it('a wildcard Disallow: / blocks all six', () =>
    expect(evaluate(robots, res(200, 'User-agent: *\nDisallow: /'), ctx).evidence)
      .toBe('blocks:GPTBot,ClaudeBot,CCBot,Google-Extended,PerplexityBot,Bytespider'));

  it('mentioned bots none of which are blocked is allows_all', () =>
    expect(evaluate(robots, res(200, 'User-agent: GPTBot\nAllow: /'), ctx).evidence).toBe('allows_all'));

  it('ignores a trailing group without rules in a truncated body', () => {
    const tail = 'User-agent: *\nDisallow: /\nUser-agent: GPTBot\n';
    const body = '#'.repeat(BODY_LIMIT - tail.length - 1) + '\n' + tail;
    expect(body.length).toBe(BODY_LIMIT);
    expect(evaluate(robots, res(200, body), ctx).evidence)
      .toBe('blocks:GPTBot,ClaudeBot,CCBot,Google-Extended,PerplexityBot,Bytespider');
  });

  it('equal to the baseline still reports', () => {
    const got = res(200, 'User-agent: GPTBot\nDisallow: /');
    expect(evaluate(robots, got, { base: { status: 200, hash: got.hash }, homeStatus: 200 }).evidence).toBe('blocks:GPTBot');
  });
});

describe('ai-ua checks', () => {
  const gptbot = check('ai-ua-gptbot');

  it('a 403 while the home gave 200 is blocked', () =>
    expect(evaluate(gptbot, res(403, 'denied'), ctx)).toEqual({ id: 'ai-ua-gptbot', status: 'info', evidence: 'blocked' }));

  it('401 and 429 are blocked too', () => {
    expect(evaluate(gptbot, res(401, ''), ctx).evidence).toBe('blocked');
    expect(evaluate(gptbot, res(429, ''), ctx).evidence).toBe('blocked');
  });

  it('a 200 is allowed', () => expect(evaluate(gptbot, res(200, '<html>'), ctx).evidence).toBe('allowed'));

  it('a 404 while the home gave 200 is allowed', () => expect(evaluate(gptbot, res(404, ''), ctx).evidence).toBe('allowed'));

  it('a 5xx while the home gave 200 is unknown because the request was blocked', () =>
    expect(evaluate(gptbot, res(503, ''), ctx)).toEqual({ id: 'ai-ua-gptbot', status: 'unknown', reason: 'blocked' }));

  it('is unknown when the home did not give 200', () => {
    for (const status of [403, 200])
      expect(evaluate(gptbot, res(status, ''), { ...ctx, homeStatus: 503 }))
        .toEqual({ id: 'ai-ua-gptbot', status: 'unknown', reason: 'ambiguous' });
  });

  it('a timeout is unknown with its reason', () =>
    expect(evaluate(gptbot, { error: 'timeout' }, ctx)).toEqual({ id: 'ai-ua-gptbot', status: 'unknown', reason: 'timeout' }));

  it('sends the bot user-agent to the home page', async () => {
    const agents: string[] = [];
    const net = fakeNet({
      'https://ejemplo.com/': (_url, init) => {
        agents.push(new Headers(init?.headers).get('user-agent') ?? '');
        return new Response('denied', { status: 403 });
      },
    });
    const [result] = await runBatch(['ai-ua-claudebot'], { origin: 'https://ejemplo.com', host: 'ejemplo.com', ...ctx }, net.fetch);
    expect(net.calls).toEqual(['https://ejemplo.com/']);
    expect(agents[0]).toContain('ClaudeBot/');
    expect(result).toEqual({ id: 'ai-ua-claudebot', status: 'info', evidence: 'blocked' });
  });
});

describe('ai-llms-txt', () => {
  const llms = check('ai-llms-txt');

  it('a non-empty text file is present', () =>
    expect(evaluate(llms, res(200, '# Ejemplo\n> A site', { 'content-type': 'text/plain' }), ctx))
      .toEqual({ id: 'ai-llms-txt', status: 'info', evidence: 'present' }));

  it('an HTML page is absent', () =>
    expect(evaluate(llms, res(200, 'hello', { 'content-type': 'text/html' }), ctx).evidence).toBe('absent'));

  it('an empty file is absent', () => expect(evaluate(llms, res(200, ''), ctx).evidence).toBe('absent'));
});

describe('ai-sitemap', () => {
  const sitemap = check('ai-sitemap');

  it('a urlset is present', () =>
    expect(evaluate(sitemap, res(200, '<?xml version="1.0"?><urlset xmlns="x">'), ctx))
      .toEqual({ id: 'ai-sitemap', status: 'info', evidence: 'present' }));

  it('a sitemap index is present', () =>
    expect(evaluate(sitemap, res(200, '<sitemapindex>'), ctx).evidence).toBe('present'));

  it('an HTML catch-all is absent', () =>
    expect(evaluate(sitemap, res(200, '<!doctype html><html>'), ctx).evidence).toBe('absent'));

  it('a 200 without sitemap markup is absent', () => expect(evaluate(sitemap, res(200, 'hello'), ctx).evidence).toBe('absent'));
});
