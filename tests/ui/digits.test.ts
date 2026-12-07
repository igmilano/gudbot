// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { pixelText } from '../../src/ui/render/digits';

const shape = (text: string) => pixelText(text).map(part => (typeof part === 'string' ? part : `[${part.textContent}]`)).join('');

describe('pixelText', () => {
  it('sets standalone numbers apart, thousands separators included', () => {
    expect(shape('Quedan 270 bots por hoy')).toBe('Quedan [270] bots por hoy');
    expect(shape('Tanda 2 de 6 en ejemplo.com')).toBe('Tanda [2] de [6] en ejemplo.com');
    expect(shape('1.234 sitios, 5,678 sites')).toBe('[1.234] sitios, [5,678] sites');
    expect(shape('Hay 3 cosas a la vista.')).toBe('Hay [3] cosas a la vista.');
  });

  it('leaves digits inside words and host names alone', () => {
    expect(shape('Tanda 1 de 6 en web3.com')).toBe('Tanda [1] de [6] en web3.com');
    expect(shape('Volví de 123.example y de a-2.io')).toBe('Volví de 123.example y de a-2.io');
    expect(shape('sin números')).toBe('sin números');
  });
});
