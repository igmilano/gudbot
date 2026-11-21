import { describe, expect, it } from 'vitest';
import { AI_BOTS, parseRobotsAi } from '../../src/engine/robots';

describe('parseRobotsAi', () => {
  it('blocks a bot with its own Disallow: / group', () =>
    expect(parseRobotsAi('User-agent: GPTBot\nDisallow: /')).toEqual({ blocked: ['GPTBot'], mentioned: ['GPTBot'] }));

  it('a wildcard Disallow: / blocks all six bots', () =>
    expect(parseRobotsAi('User-agent: *\nDisallow: /')).toEqual({ blocked: [...AI_BOTS], mentioned: [] }));

  it('applies the rules of a group to every consecutive User-agent line', () =>
    expect(parseRobotsAi('User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: ClaudeBot\nAllow: /'))
      .toEqual({ blocked: ['GPTBot', 'CCBot'], mentioned: ['GPTBot', 'ClaudeBot', 'CCBot'] }));

  it('an empty Disallow does not block', () =>
    expect(parseRobotsAi('User-agent: GPTBot\nDisallow:')).toEqual({ blocked: [], mentioned: ['GPTBot'] }));

  it('a Disallow on a subpath does not block', () =>
    expect(parseRobotsAi('User-agent: GPTBot\nDisallow: /private')).toEqual({ blocked: [], mentioned: ['GPTBot'] }));

  it('ignores case and comments', () =>
    expect(parseRobotsAi('# AI bots\nuser-AGENT: gptbot # training\r\nDISALLOW: / # all\r\n'))
      .toEqual({ blocked: ['GPTBot'], mentioned: ['GPTBot'] }));

  it('a bot with its own group ignores the wildcard group', () =>
    expect(parseRobotsAi('User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /'))
      .toEqual({ blocked: AI_BOTS.filter(bot => bot !== 'GPTBot'), mentioned: ['GPTBot'] }));

  it('an Allow: / in the same group overrides Disallow: /', () =>
    expect(parseRobotsAi('User-agent: GPTBot\nDisallow: /\nAllow: /')).toEqual({ blocked: [], mentioned: ['GPTBot'] }));

  it('a longer Disallow: /* wins over Allow: /', () =>
    expect(parseRobotsAi('User-agent: GPTBot\nDisallow: /*\nAllow: /')).toEqual({ blocked: ['GPTBot'], mentioned: ['GPTBot'] }));

  it('a longer Allow: /* wins over Disallow: /', () =>
    expect(parseRobotsAi('User-agent: GPTBot\nDisallow: /\nAllow: /*')).toEqual({ blocked: [], mentioned: ['GPTBot'] }));

  it('ends lines on a bare carriage return', () =>
    expect(parseRobotsAi('User-agent: GPTBot\rDisallow: /\r')).toEqual({ blocked: ['GPTBot'], mentioned: ['GPTBot'] }));

  it('a trailing group without rules counts when the body is complete', () =>
    expect(parseRobotsAi('User-agent: *\nDisallow: /\nUser-agent: GPTBot\n'))
      .toEqual({ blocked: AI_BOTS.filter(bot => bot !== 'GPTBot'), mentioned: ['GPTBot'] }));

  it('ignores a trailing group without rules when the body is truncated', () =>
    expect(parseRobotsAi('User-agent: *\nDisallow: /\nUser-agent: GPTBot\n', true))
      .toEqual({ blocked: [...AI_BOTS], mentioned: [] }));

  it('ignores the cut last line when the body is truncated', () =>
    expect(parseRobotsAi('User-agent: CCBot\nDisallow: /\nUser-agent: GPTBot\nDisallow: /', true))
      .toEqual({ blocked: ['CCBot'], mentioned: ['CCBot'] }));

  it('merges groups that name the same bot', () =>
    expect(parseRobotsAi('User-agent: GPTBot\nAllow: /docs\n\nUser-agent: GPTBot\nDisallow: /'))
      .toEqual({ blocked: ['GPTBot'], mentioned: ['GPTBot'] }));

  it('returns both lists empty for empty text', () => expect(parseRobotsAi('')).toEqual({ blocked: [], mentioned: [] }));

  it('parses a body truncated in the middle of a line', () =>
    expect(parseRobotsAi('User-agent: GPTBot\nDisallow: /\nUser-agent: Cla')).toEqual({ blocked: ['GPTBot'], mentioned: ['GPTBot'] }));

  it('runs in linear-looking time on adversarial input', () => {
    const units = ['a', ' ', '\n', '\r', ':', '#', 'User-agent: GPTBot\n', 'Disallow: /\n', 'User-agent:' + ' '.repeat(50)];
    for (const unit of units) {
      const input = unit.repeat(Math.ceil(4096 / unit.length)).slice(0, 4096);
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        const start = performance.now();
        parseRobotsAi(input);
        parseRobotsAi(input, true);
        best = Math.min(best, performance.now() - start);
      }
      expect(best, JSON.stringify(unit)).toBeLessThan(5);
    }
  });
});
