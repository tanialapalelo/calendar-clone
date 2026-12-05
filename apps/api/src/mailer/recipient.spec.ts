import { isSuppressedRecipient } from './recipient';

describe('isSuppressedRecipient', () => {
  it('suppresses demo and placeholder addresses', () => {
    expect(isSuppressedRecipient('demo-abc@demo.invalid')).toBe(true);
    expect(isSuppressedRecipient('google-123@no-email.local')).toBe(true);
    expect(isSuppressedRecipient('Someone@EXAMPLE.INVALID')).toBe(true);
  });

  it('lets real addresses through', () => {
    expect(isSuppressedRecipient('tania@madebytl.com')).toBe(false);
    expect(isSuppressedRecipient('a@invalid.example.com')).toBe(false);
  });

  it('suppresses things that are not an address at all', () => {
    expect(isSuppressedRecipient('')).toBe(true);
    expect(isSuppressedRecipient('no-at-sign')).toBe(true);
  });
});
