// Pixelify Sans draws a 2 that reads as an 8, so standalone numbers in pixel text are set in Tiny5. Digits inside a
// word or a host name, such as web3.com, stay in the surrounding font.
const NUMBER = /(?<![\w.-])(\d+(?:[.,]\d{3})*)(?![\w-]|\.\w)/;

export function pixelText(text: string): (Node | string)[] {
  // split with a capture group puts every number at an odd index.
  return text.split(NUMBER).flatMap((part, i): (Node | string)[] => {
    if (i % 2 === 0) return part === '' ? [] : [part];
    const span = document.createElement('span');
    span.className = 'n';
    span.textContent = part;
    return [span];
  });
}

export function setPixelText(el: Element, text: string): void {
  el.replaceChildren(...pixelText(text));
}
