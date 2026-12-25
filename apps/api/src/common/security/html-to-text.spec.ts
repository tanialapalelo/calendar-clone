import { htmlToText } from './html-to-text';

describe('htmlToText', () => {
  it('keeps the lines and drops the markup', () => {
    expect(
      htmlToText('<p>Hi <b>you</b></p><ul><li>one</li><li>two</li></ul>'),
    ).toBe('Hi you\n- one\n- two');
  });

  it('decodes once, so escaped markup stays text', () => {
    expect(htmlToText('&amp;lt;b&amp;gt; &lt;i&gt;')).toBe('&lt;b&gt; <i>');
  });

  it('leaves a comparison in plain text alone', () => {
    expect(htmlToText('a < b and c > d')).toBe('a < b and c > d');
  });

  it('is fast on hostile input', () => {
    const started = Date.now();
    htmlToText('<a'.repeat(4000));
    htmlToText(' \t'.repeat(4000));
    expect(Date.now() - started).toBeLessThan(500);
  });
});
