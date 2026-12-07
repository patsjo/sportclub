import { describe, expect, it } from 'vitest';
import { hasNameWithoutBraces, invoiceMessage } from './invoiceModel';

describe('invoiceMessage', () => {
  it('replaces {namn} and {name} with the name', () => {
    expect(invoiceMessage('Medlemsavgift 2027, {namn}', 'Anna Berg')).toBe('Medlemsavgift 2027, Anna Berg');
    expect(invoiceMessage('Fee {name}', 'Anna Berg')).toBe('Fee Anna Berg');
  });
});

describe('hasNameWithoutBraces', () => {
  it('warns for the name without braces, with one brace or with other brackets', () => {
    expect(hasNameWithoutBraces('Medlemsavgift 2027, namn')).toBe(true);
    expect(hasNameWithoutBraces('Medlemsavgift 2027 name')).toBe(true);
    expect(hasNameWithoutBraces('Medlemsavgift {namn')).toBe(true);
    expect(hasNameWithoutBraces('Medlemsavgift namn}')).toBe(true);
    expect(hasNameWithoutBraces('Medlemsavgift (namn)')).toBe(true);
    expect(hasNameWithoutBraces('Medlemsavgift [Namn]')).toBe(true);
    // Not replaced by the server, only lower or upper case
    expect(hasNameWithoutBraces('Medlemsavgift {Namn}')).toBe(true);
    expect(hasNameWithoutBraces('{namn} namn')).toBe(true);
  });

  it("doesn't warn for {namn}, {name} or other words", () => {
    expect(hasNameWithoutBraces('Medlemsavgift 2027, {namn}')).toBe(false);
    expect(hasNameWithoutBraces('Fee {name}')).toBe(false);
    expect(hasNameWithoutBraces('{NAMN} medlemsavgift')).toBe(false);
    expect(hasNameWithoutBraces('Medlemsavgift 2027')).toBe(false);
    expect(hasNameWithoutBraces('Efternamn saknas')).toBe(false);
    expect(hasNameWithoutBraces('Namnsdag')).toBe(false);
    expect(hasNameWithoutBraces('Rename')).toBe(false);
  });
});
