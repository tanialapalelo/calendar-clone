import { describe, expect, it } from 'vitest';
import { descriptionHtml, sanitizeHtml, storedHtml, textToHtml } from './sanitize-html';

const shown = (html: string) => {
  const el = document.createElement('div');
  el.innerHTML = descriptionHtml(html);
  return el.textContent;
};

describe('descriptions', () => {
  it.each(['Q&A', 'a  b', 'Bob <bob@example.com>', '1 < 2', '&amp;'])(
    'shows %j the way it was typed, also after saving it again',
    (text) => {
      const once = storedHtml(sanitizeHtml(textToHtml(text)));
      const twice = storedHtml(sanitizeHtml(descriptionHtml(once)));
      expect(shown(once)).toBe(text);
      expect(twice).toBe(once);
    },
  );

  it('still removes what could run', () => {
    expect(descriptionHtml('<b onclick="x()">a</b><script>x()</script>')).toBe('<b>a</b>');
  });
});
