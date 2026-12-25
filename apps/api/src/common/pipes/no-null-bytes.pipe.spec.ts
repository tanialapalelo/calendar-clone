import { BadRequestException } from '@nestjs/common';
import { NoNullBytesPipe } from './no-null-bytes.pipe';

describe('NoNullBytesPipe', () => {
  const pipe = new NoNullBytesPipe();
  const body = { type: 'body' } as const;

  it('lets ordinary text through unchanged', () => {
    const value = {
      title: 'Lunch',
      tags: ['a', 'b'],
      nested: { n: 1, ok: true },
    };
    expect(pipe.transform(value, body)).toBe(value);
  });

  it('rejects a null character in a string, however deep', () => {
    expect(() => pipe.transform({ title: 'a\u0000b' }, body)).toThrow(
      BadRequestException,
    );
    expect(() => pipe.transform({ a: { b: ['x', 'y\u0000'] } }, body)).toThrow(
      BadRequestException,
    );
    expect(() => pipe.transform('q\u0000', { type: 'query' })).toThrow(
      BadRequestException,
    );
  });

  it('rejects a null character in an object key', () => {
    expect(() => pipe.transform({ 'a\u0000': 1 }, body)).toThrow(
      BadRequestException,
    );
  });

  it('ignores values that are not text, and custom decorators', () => {
    expect(pipe.transform(5, body)).toBe(5);
    expect(pipe.transform(null, body)).toBeNull();
    expect(pipe.transform(undefined, body)).toBeUndefined();
    expect(pipe.transform('a\u0000b', { type: 'custom' })).toBe('a\u0000b');
  });
});
