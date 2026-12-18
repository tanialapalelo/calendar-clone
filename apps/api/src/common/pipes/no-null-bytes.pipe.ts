import {
  BadRequestException,
  Injectable,
  PipeTransform,
  ArgumentMetadata,
} from '@nestjs/common';

const MESSAGE = 'Text must not contain null characters';

/**
 * Postgres cannot store a null character (U+0000) in text, so Prisma fails with
 * a 500 for any string that has one. Reject it up front, for every endpoint, as
 * the client error it is.
 */
@Injectable()
export class NoNullBytesPipe implements PipeTransform {
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    if (metadata.type === 'custom') return value;
    if (hasNullByte(value, 0)) throw new BadRequestException(MESSAGE);
    return value;
  }
}

function hasNullByte(value: unknown, depth: number): boolean {
  // A request body is plain JSON; the depth cap only guards against abuse.
  if (depth > 32) return false;
  if (typeof value === 'string') return value.includes('\u0000');
  if (Array.isArray(value)) return value.some((v) => hasNullByte(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.entries(value).some(
      ([k, v]) => k.includes('\u0000') || hasNullByte(v, depth + 1),
    );
  }
  return false;
}
