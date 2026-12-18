import { describe, expect, it } from 'vitest';
import { NO_TITLE, titleForSave } from './title';

describe('titleForSave', () => {
  it('keeps a title as typed, apart from surrounding spaces', () => {
    expect(titleForSave('  Dentist ')).toBe('Dentist');
  });

  it('names an untitled event, as Google Calendar does', () => {
    expect(titleForSave('')).toBe(NO_TITLE);
    expect(titleForSave('   ')).toBe(NO_TITLE);
    expect(NO_TITLE).toBe('(No title)');
  });
});
