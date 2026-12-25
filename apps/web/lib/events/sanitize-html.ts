/** Tags a description may contain. Anything else is reduced to its text. */
const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'P', 'DIV', 'UL', 'OL', 'LI', 'A']);
/** Dropped together with everything inside them. */
const DROPPED = new Set([
  'SCRIPT',
  'STYLE',
  'TEMPLATE',
  'IFRAME',
  'OBJECT',
  'SVG',
  'MATH',
  'NOSCRIPT',
]);

function safeHref(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function copy(from: Node, to: Node, doc: Document) {
  from.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      to.appendChild(doc.createTextNode(node.textContent ?? ''));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (DROPPED.has(tag)) return;
    if (!ALLOWED.has(tag)) return copy(el, to, doc);
    const clean = doc.createElement(tag);
    if (tag === 'A') {
      const href = safeHref(el.getAttribute('href'));
      if (!href) return copy(el, to, doc);
      clean.setAttribute('href', href);
      clean.setAttribute('target', '_blank');
      clean.setAttribute('rel', 'noopener noreferrer');
    }
    copy(el, clean, doc);
    to.appendChild(clean);
  });
}

/**
 * Descriptions come from other people (invitations, shared calendars, .ics
 * files). They are parsed in a document that runs nothing, and rebuilt from
 * known tags without any attribute except a checked link address.
 */
export function sanitizeHtml(html: string): string {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const out = document.createElement('div');
  copy(parsed.body, out, document);
  return out.innerHTML;
}

/** The text alone, to tell an empty description ("<br>") from a real one. */
export function htmlText(html: string): string {
  return (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').trim();
}

const hasTags = (value: string) => /<\/?[a-z][^>]*>/i.test(value);

/**
 * Rich text the way it is stored: always inside a tag. "Q&amp;A" alone could
 * be rich text for "Q&A" or plain text that says "Q&amp;A".
 */
export function storedHtml(html: string): string {
  return hasTags(html) ? html : `<div>${html}</div>`;
}

/** A stored description, safe to show. Plain text (imports, older events) keeps its line breaks. */
export function descriptionHtml(value: string): string {
  return hasTags(value) ? sanitizeHtml(value) : textToHtml(value);
}

/** Text somebody typed, "<" and all, as rich text. */
export function textToHtml(text: string): string {
  const el = document.createElement('div');
  el.textContent = text;
  return el.innerHTML.replace(/\r?\n/g, '<br>');
}
