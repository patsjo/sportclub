import { describe, expect, it, vi } from 'vitest';
import { foreignPaymentLines } from './pdfInvoice';
import { PREVIEW_LONG_SIDE, previewLongSide, previewPixels } from './pdfMapInvoice';

// The keys instead of the texts
vi.mock('i18next', () => ({ default: { t: (key: string) => key } }));

describe('previewPixels', () => {
  it('has the long side down on a portrait page and across on a landscape page (A-paper)', () => {
    expect(previewPixels(false)).toEqual({ width: 919, height: PREVIEW_LONG_SIDE });
    expect(previewPixels(true)).toEqual({ width: PREVIEW_LONG_SIDE, height: 919 });
    expect(previewPixels(false, 1000)).toEqual({ width: 707, height: 1000 });
  });
});

describe('previewLongSide', () => {
  it('is full size up to six pages, then smaller, never under 800 pixels', () => {
    expect(previewLongSide(1)).toBe(PREVIEW_LONG_SIDE);
    expect(previewLongSide(6)).toBe(PREVIEW_LONG_SIDE);
    expect(previewLongSide(12)).toBe(919);
    expect(previewLongSide(40)).toBe(800);
  });
});

describe('foreignPaymentLines', () => {
  it('is empty without IBAN and BIC', () => {
    expect(foreignPaymentLines({ bankName: 'Swedbank' }, 'OK Orion')).toEqual([]);
  });

  it('has the IBAN in groups of 4, the BIC, the bank and the account holder', () => {
    expect(
      foreignPaymentLines({ iban: ' se4550000000058398257466 ', bic: 'swed se ss', bankName: 'Swedbank' }, 'OK Orion')
    ).toEqual([
      'invoice.fromAbroad:',
      'IBAN: SE45 5000 0000 0583 9825 7466',
      'BIC/SWIFT: SWEDSESS',
      'invoice.bank: Swedbank',
      'invoice.accountHolder: OK Orion'
    ]);
  });

  it('has only the BIC when there is no IBAN', () => {
    expect(foreignPaymentLines({ bic: 'SWEDSESS' }, 'OK Orion')).toEqual([
      'invoice.fromAbroad:',
      'BIC/SWIFT: SWEDSESS',
      'invoice.accountHolder: OK Orion'
    ]);
  });
});
