import { describe, expect, it } from 'vitest';
import { botSvg } from '../../src/shared/bot';

describe('botSvg', () => {
  it('returns the same sprite for the same index', () => {
    expect(botSvg(42)).toBe(botSvg(42));
    expect(botSvg(88, { ink: true })).toBe(botSvg(88, { ink: true }));
  });

  it('gives at least 60 distinct sprites across indices 0 to 299', () => {
    const sprites = new Set(Array.from({ length: 300 }, (_, i) => botSvg(i)));
    expect(sprites.size).toBeGreaterThanOrEqual(60);
  });

  it('draws on a 9x9 viewBox', () => {
    expect(botSvg(0)).toContain('viewBox="0 0 9 9"');
  });

  it('uses only ink and yellow when ink is set', () => {
    for (let i = 0; i < 300; i++) {
      const fills = new Set([...botSvg(i, { ink: true }).matchAll(/fill="([^"]+)"/g)].map((m) => m[1]));
      for (const fill of fills) expect(['#10143a', '#ffd23f']).toContain(fill);
    }
  });

  it('matches the mockup generator for every slot, coloured and ink', () => {
    for (let i = 0; i < 300; i++) {
      expect(botSvg(i), `bot ${i}`).toBe(mockupBot(i, false));
      expect(botSvg(i, { ink: true }), `ink bot ${i}`).toBe(mockupBot(i, true));
    }
  });
});

// Verbatim copy of the generator in docs/mockups/2026-11-21-bots.html, used as the reference.
function mockupBot(i: number, ink: boolean): string {
  const COLORS = ['#ff9ecf', '#ffd23f', '#7df0c1', '#fff6df', '#ff8a4c'];
  function rng(seed: number) { let t = seed + 0x6D2B79F5; return function () { t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function r(x: number, y: number, w: number, h: number, f: string) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + f + '"/>'; }
  const n = rng(i * 7919 + 13), c = ink ? '#10143a' : COLORS[Math.floor(n() * COLORS.length)], e = ink ? '#ffd23f' : '#10143a';
  const a = Math.floor(n() * 4), ey = Math.floor(n() * 4), m = Math.floor(n() * 3), l = Math.floor(n() * 4);
  let s = '';
  if (a === 0) s += r(4, 0, 1, 2, c); else if (a === 1) s += r(2, 1, 1, 1, c) + r(6, 1, 1, 1, c); else if (a === 2) s += r(4, 1, 1, 1, c) + r(3, 0, 3, 1, c); else s += r(0, 3, 1, 2, c) + r(8, 3, 1, 2, c);
  s += r(1, 2, 7, 5, c);
  if (ey === 0) s += r(3, 3, 1, 1, e) + r(5, 3, 1, 1, e); else if (ey === 1) s += r(2, 3, 1, 1, e) + r(6, 3, 1, 1, e); else if (ey === 2) s += r(2, 3, 5, 1, e); else s += r(3, 3, 1, 2, e) + r(5, 3, 1, 2, e);
  if (m === 1) s += r(3, 5, 3, 1, e); else if (m === 2) s += r(4, 5, 1, 1, e);
  if (l === 0) s += r(2, 7, 1, 2, c) + r(6, 7, 1, 2, c); else if (l === 1) s += r(2, 7, 1, 1, c) + r(4, 7, 1, 1, c) + r(6, 7, 1, 1, c); else if (l === 2) s += r(1, 7, 3, 1, c) + r(5, 7, 3, 1, c); else s += r(2, 7, 1, 1, c) + r(1, 8, 2, 1, c) + r(6, 7, 1, 1, c) + r(6, 8, 2, 1, c);
  return '<svg viewBox="0 0 9 9" xmlns="http://www.w3.org/2000/svg">' + s + '</svg>';
}
