import { escapeHtml } from './escape-html';

describe('escapeHtml', () => {
  it('escapes the characters that can open a tag or an attribute', () => {
    expect(escapeHtml(`<img src=x onerror="a('b')">&`)).toBe(
      '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;',
    );
  });

  it('returns plain text unchanged', () => {
    expect(escapeHtml('Weekly sync, room 4')).toBe('Weekly sync, room 4');
  });
});
