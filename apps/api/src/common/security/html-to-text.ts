const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&amp;': '&',
};

/**
 * Plain text from the rich text of an event description, for places that show
 * text only (email, .ics files). The result is text, not markup: escape it
 * again before putting it in HTML.
 */
export function htmlToText(html: string): string {
  // No pattern here may rescan the same characters: this runs on whole
  // calendars at once, on text that anybody may have written.
  return html
    .replace(/<li[^<>]*>/gi, '- ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[/!]?[a-z-][^<>]*>/gi, '')
    .replace(/&(nbsp|lt|gt|quot|#39|amp);/g, (m) => ENTITIES[m] ?? m)
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
