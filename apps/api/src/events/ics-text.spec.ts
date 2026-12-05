import { icsParam, icsText } from './ics-text';

describe('icsText', () => {
  it('escapes the characters that are special in iCalendar text values', () => {
    expect(icsText('a,b;c\\d')).toBe('a\\,b\\;c\\\\d');
  });

  it('turns line breaks into the escaped form so a value cannot start a new property', () => {
    expect(icsText('Room 4\r\nATTENDEE:mailto:evil@x.y')).toBe(
      'Room 4\\nATTENDEE:mailto:evil@x.y',
    );
    expect(icsText('one\ntwo')).toBe('one\\ntwo');
  });
});

describe('icsParam', () => {
  it('drops the characters that could end a parameter value or a line', () => {
    expect(icsParam('Tania "T" L; <x>:\r\n')).toBe('Tania T L x');
  });
});
