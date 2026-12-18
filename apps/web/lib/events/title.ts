/** The API accepts titles of up to this many characters. */
export const MAX_TITLE_LENGTH = 200;

export const NO_TITLE = '(No title)';

/** The title to save: what was typed, or "(No title)" when nothing was. The API rejects an empty title. */
export function titleForSave(raw: string): string {
  const trimmed = raw.trim();
  return trimmed || NO_TITLE;
}
