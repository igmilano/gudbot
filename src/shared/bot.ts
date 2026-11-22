const COLORS = ['#ff9ecf', '#ffd23f', '#7df0c1', '#fff6df', '#ff8a4c'];
const INK = '#10143a';
const YELLOW = '#ffd23f';

// mulberry32: the same seed must give the same bot everywhere the sprite appears.
export function rng(seed: number): () => number {
  let t = seed + 0x6d2b79f5;
  return () => {
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rect(x: number, y: number, w: number, h: number, fill: string): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
}

export function botSvg(index: number, opts: { ink?: boolean } = {}): string {
  const next = rng(index * 7919 + 13);
  // Ink bots skip the color draw, so their shape differs from the colored bot with the same index.
  const body = opts.ink ? INK : COLORS[Math.floor(next() * COLORS.length)];
  const eye = opts.ink ? YELLOW : INK;
  const antenna = Math.floor(next() * 4);
  const eyes = Math.floor(next() * 4);
  const mouth = Math.floor(next() * 3);
  const legs = Math.floor(next() * 4);

  let s = '';
  if (antenna === 0) s += rect(4, 0, 1, 2, body);
  else if (antenna === 1) s += rect(2, 1, 1, 1, body) + rect(6, 1, 1, 1, body);
  else if (antenna === 2) s += rect(4, 1, 1, 1, body) + rect(3, 0, 3, 1, body);
  else s += rect(0, 3, 1, 2, body) + rect(8, 3, 1, 2, body);

  s += rect(1, 2, 7, 5, body);

  if (eyes === 0) s += rect(3, 3, 1, 1, eye) + rect(5, 3, 1, 1, eye);
  else if (eyes === 1) s += rect(2, 3, 1, 1, eye) + rect(6, 3, 1, 1, eye);
  else if (eyes === 2) s += rect(2, 3, 5, 1, eye);
  else s += rect(3, 3, 1, 2, eye) + rect(5, 3, 1, 2, eye);

  if (mouth === 1) s += rect(3, 5, 3, 1, eye);
  else if (mouth === 2) s += rect(4, 5, 1, 1, eye);

  if (legs === 0) s += rect(2, 7, 1, 2, body) + rect(6, 7, 1, 2, body);
  else if (legs === 1) s += rect(2, 7, 1, 1, body) + rect(4, 7, 1, 1, body) + rect(6, 7, 1, 1, body);
  else if (legs === 2) s += rect(1, 7, 3, 1, body) + rect(5, 7, 3, 1, body);
  else s += rect(2, 7, 1, 1, body) + rect(1, 8, 2, 1, body) + rect(6, 7, 1, 1, body) + rect(6, 8, 2, 1, body);

  return `<svg viewBox="0 0 9 9" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;
}

// Body follows the 7x7 grid of Pixelify Sans' bold "o" (2-unit stroke, clipped corners) so it passes for the letter; row 0 is the antenna.
export function letterOBotSvg(): string {
  const body = 'currentColor';
  const s =
    rect(3, 0, 1, 1, body) +
    rect(1, 1, 5, 1, body) +
    rect(0, 2, 7, 1, body) +
    rect(0, 3, 2, 3, body) +
    rect(5, 3, 2, 3, body) +
    rect(0, 6, 7, 1, body) +
    rect(1, 7, 5, 1, body) +
    rect(2, 4, 1, 1, YELLOW) +
    rect(4, 4, 1, 1, YELLOW);
  return `<svg viewBox="0 0 7 8" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${s}</svg>`;
}
