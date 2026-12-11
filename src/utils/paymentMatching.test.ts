import { describe, expect, it } from 'vitest';
import { IAccountingTransaction } from './accountingImport';
import {
  amountScore,
  findRegistered,
  IMatchInvoice,
  IMatchPeople,
  nameSimilarity,
  parseImportComment,
  PaymentMatcher
} from './paymentMatching';

let nextId = 0;
const tx = (values: Partial<IAccountingTransaction>): IAccountingTransaction => ({
  id: nextId++,
  date: '2026-11-06',
  voucher: 'A1',
  account: '3013',
  accountName: '',
  text: '',
  info: '',
  payer: '',
  message: '',
  debit: 0,
  credit: values.amount ?? 0,
  amount: 0,
  ...values
});

const invoice = (values: Partial<IMatchInvoice> & { invoiceId: number; recipientName: string }): IMatchInvoice => ({
  message: `Täv.avg 2026, ${values.familyId ? 'Fam. ' : ''}${values.recipientName}`,
  userId: null,
  competitorId: null,
  familyId: null,
  invoiceDate: '2026-10-31',
  total: 100,
  left: 100,
  paid: 0,
  ...values
});

const people: IMatchPeople = {
  users: [{ userId: 1, name: 'Leo Johansson', competitorId: 11, familyId: 5 }],
  families: [
    { familyId: 5, familyName: 'Sven Johansson' },
    { familyId: 6, familyName: 'Ninni Tilert' }
  ],
  familyCompetitors: [
    { competitorId: 11, name: 'Leo Johansson', familyId: 5 },
    { competitorId: 12, name: 'Sven Johansson', familyId: 5 },
    { competitorId: 13, name: 'Ninni Tilert', familyId: 6 },
    { competitorId: 14, name: 'Magnus Tilert', familyId: 6 }
  ],
  payers: [{ payerName: 'Louise Lundgren', userId: 2, competitorId: null, familyId: null }]
};

const invoices: IMatchInvoice[] = [
  invoice({ invoiceId: 1, recipientName: 'Leo Johansson', userId: 1, total: 140, left: 140 }),
  invoice({ invoiceId: 2, recipientName: 'Sven Johansson', familyId: 5, total: 5517, left: 5517 }),
  invoice({ invoiceId: 3, recipientName: 'Ninni Tilert', familyId: 6, total: 772.5, left: 772.5 }),
  invoice({ invoiceId: 4, recipientName: 'Pontus Petersson', userId: 2, total: 300, left: 300 }),
  invoice({ invoiceId: 5, recipientName: 'Ylvar Emanuelsson', userId: 3, total: 120, left: 120 })
];

describe('paymentMatching', () => {
  it('compares names', () => {
    expect(nameSimilarity('Sven Johansson', 'JOHANSSON SVEN')).toBe(1);
    expect(nameSimilarity('Irene Baitson', 'Iréne Baitson')).toBe(1);
    expect(nameSimilarity('EVA CHRISTEL OLSSON', 'Eva Olsson')).toBe(0.95);
    expect(nameSimilarity('Corsin Muller', 'Corsin Müller')).toBe(1);
    expect(nameSimilarity('Hannah Josefson', 'Hannah Josefsson')).toBe(0.95);
    expect(nameSimilarity('Anna Svensson', 'Erik Larsson')).toBe(0);
  });

  it('scores the amount', () => {
    expect(amountScore(100, 100, 100)).toBe(1);
    expect(amountScore(100, 50, 100)).toBe(0.9);
    expect(amountScore(95, 100, 100)).toBe(0.8);
    // Öresavrundning, at most 0,50 kr from what is left or the total
    expect(amountScore(99.5, 100, 100)).toBe(0.95);
    expect(amountScore(100.5, 100, 100)).toBe(0.95);
    expect(amountScore(99.49, 100, 100)).toBe(0.8);
    expect(amountScore(200.5, 100, 200)).toBe(0.85);
    expect(amountScore(50, 100, 100)).toBe(0.25);
    expect(amountScore(-100, 100, 100)).toBe(0);
  });

  const matcher = new PaymentMatcher(invoices, people);

  it('gives 100 % for the message, the amount and the name', () => {
    const best = matcher.best(
      tx({ amount: 5517, payer: 'SVEN JOHANSSON', info: 'Sven Johansson', message: 'tävl avg 2026 fam sven johansson' })
    );
    expect(best).toMatchObject({ invoiceId: 2, score: 100, nameMatch: 'RECIPIENT' });
  });

  it('matches a Swish payment without a message on the amount and the name', () => {
    expect(matcher.best(tx({ amount: 120, info: 'Ylvar Emanuelsson', text: 'Swish 261101-08' }))).toMatchObject({
      invoiceId: 5,
      // 5 % less without a message
      score: 95,
      message: null
    });
  });

  it('gives a little less for a payer in the family', () => {
    const best = matcher.best(
      tx({ amount: 772.5, payer: 'Magnus Tilert', message: 'Täv.avg 2026, Fam. Ninni Tilert' })
    );
    expect(best).toMatchObject({ invoiceId: 3, nameMatch: 'FAMILY' });
    expect(best?.score).toBe(97);
  });

  it('uses the saved payers', () => {
    expect(matcher.best(tx({ amount: 300, info: 'Louise Lundgren', text: 'Swish 261101-08' }))).toMatchObject({
      invoiceId: 4,
      score: 95,
      nameMatch: 'PAYER'
    });
  });

  it('weighs the message before the amount and the name', () => {
    // The right message but another amount and payer beats the right amount without the message
    const matches = matcher.matches(tx({ amount: 300, payer: 'Okänd Person', message: 'Täv.avg 2026, Leo Johansson' }));
    expect(matches[0].invoiceId).toBe(1);
  });

  it('finds the invoice number in the message', () => {
    expect(matcher.best(tx({ amount: 1, message: 'faktura 4' }))).toMatchObject({ invoiceId: 4, message: 1 });
  });

  it('gives less for a payment long before the invoice', () => {
    const early = matcher.best(tx({ amount: 120, info: 'Ylvar Emanuelsson', date: '2026-01-08' }));
    expect(early?.score).toBe(57);
  });

  it('maps two payments of the same payer to two invoices', () => {
    const family = new PaymentMatcher(
      [
        invoice({ invoiceId: 10, recipientName: 'Leo Johansson', userId: 1, total: 140, left: 140 }),
        invoice({ invoiceId: 11, recipientName: 'Sven Johansson', competitorId: 12, total: 140, left: 140 })
      ],
      people
    );
    const a = tx({ amount: 140, info: 'Sven Johansson' });
    const b = tx({ amount: 140, info: 'Sven Johansson' });
    const mapped = family.autoMap([a, b]);
    expect(new Set([mapped.get(a.id)?.invoiceId, mapped.get(b.id)?.invoiceId])).toEqual(new Set([10, 11]));
  });

  it('maps a correction to the invoice of the name with that much paid', () => {
    const tim = new PaymentMatcher(
      [invoice({ invoiceId: 20, recipientName: 'Tim Johansson', userId: 7, total: 1642.5, left: 1642.5 })],
      people
    );
    const payment = tx({ amount: 1892.5, info: 'TIM JOHANSSON', text: 'Swish 261101-08' });
    const correction = tx({ amount: -250, info: 'Tim Johansson', message: 'SM, medel fältmåltid avdrag' });
    const mapped = tim.autoMap([correction, payment]);
    expect(mapped.get(payment.id)?.invoiceId).toBe(20);
    expect(mapped.get(correction.id)).toMatchObject({ invoiceId: 20, score: 100 });
    // Nothing paid, nothing to correct
    expect(tim.autoMap([correction]).size).toBe(0);
  });

  it('never maps on the amount only', () => {
    expect(matcher.autoMap([tx({ amount: 300, info: 'Någon Annan', text: 'Swish 261101-08' })]).size).toBe(0);
  });

  it('finds the name of the payer for a message without a name', () => {
    const best = matcher.best(tx({ amount: 140, payer: 'LEO JOHANSSON', message: 'Tävlingsavgifter 2026' }));
    expect(best?.invoiceId).toBe(1);
    expect(best?.score).toBeGreaterThan(90);
  });

  it('maps nothing below 50 %', () => {
    expect(matcher.autoMap([tx({ amount: 33, info: 'Någon Annan', message: 'Bokning' })]).size).toBe(0);
  });

  it('finds the payments already in the history of the invoices', () => {
    expect(parseImportComment('Fortnox ver A935: Erik Oscarsson')).toEqual({
      voucher: 'A935',
      payer: 'Erik Oscarsson'
    });
    expect(parseImportComment('Betald i kassan')).toBeUndefined();
    const erik1 = tx({ voucher: 'A935', info: 'ERIK OSCARSSON', amount: 90 });
    const erik2 = tx({ voucher: 'A935', info: 'ERIK OSCARSSON', amount: 90 });
    const split = tx({ voucher: 'A940', payer: 'Sven Johansson', message: 'tävl avg', amount: 500 });
    const swish = tx({ voucher: 'A941', info: 'Leo Johansson', amount: 140, date: '2026-11-09' });
    const fresh = tx({ voucher: 'A942', info: 'Ylvar Emanuelsson', amount: 120 });
    const history = (invoiceId: number, amount: number, comment: string | null, date = '2026-11-06') => ({
      invoiceId,
      recipientName: '',
      date,
      amount,
      comment
    });
    const found = findRegistered(
      [erik1, erik2, split, swish, fresh],
      [
        // Only one of the two payments of Erik is registered
        history(9, 90, 'Fortnox ver A935: ERIK OSCARSSON'),
        history(2, 300, 'Fortnox ver A940: Sven Johansson'),
        history(1, 200, 'Fortnox ver A940: Sven Johansson'),
        // Swish on the web three days before it was booked
        history(1, 140, null)
      ],
      t => (t.id === swish.id ? 1 : undefined)
    );
    expect(found.get(erik1.id)?.registered).toHaveLength(1);
    expect(found.has(erik2.id)).toBe(false);
    expect(found.get(split.id)?.registered).toHaveLength(2);
    expect(found.get(swish.id)?.possible?.amount).toBe(140);
    expect(found.has(fresh.id)).toBe(false);
  });
});

describe('the marks of a payment', () => {
  const matcher = new PaymentMatcher(invoices, people);
  const marked = (parts: { text: string; mark?: string }[] | undefined) =>
    (parts ?? []).filter(p => p.mark).map(p => `${p.text}:${p.mark}`);

  it('marks the name of the recipient right and someone in the family partly', () => {
    const payment = tx({
      text: 'SVEN JOHANSSON / tävl avg 2026 Leo Johansson',
      payer: 'SVEN JOHANSSON',
      message: 'tävl avg 2026 Leo Johansson',
      amount: 140
    });
    const marks = matcher.marks(payment, 1);
    expect(marks?.amount).toBe('OK');
    expect(marked(marks?.names.get('SVEN JOHANSSON'))).toEqual(['SVEN:PARTLY', 'JOHANSSON:OK']);
    // The words next to each other with the same mark are one piece
    expect(marked(marks?.text)).toEqual(['SVEN:PARTLY', 'JOHANSSON:OK', 'tävl avg 2026 Leo Johansson:OK']);
  });

  it('marks öresavrundning of the amount orange, more red', () => {
    const payment = (amount: number) =>
      tx({ text: 'Leo Johansson / tävl avg 2026', payer: 'Leo Johansson', message: 'tävl avg 2026', amount });
    expect(matcher.marks(payment(139.5), 1)?.amount).toBe('PARTLY');
    expect(matcher.marks(payment(140.5), 1)?.amount).toBe('PARTLY');
    expect(matcher.marks(payment(139), 1)?.amount).toBe('WRONG');
    // A little less than the exact amount
    expect(matcher.matchWith(payment(139.5), 1)?.score).toBeLessThan(matcher.matchWith(payment(140), 1)?.score ?? 0);
  });

  it('marks the wrong words, the amount and a name of another family red', () => {
    const payment = tx({
      text: 'Magnus Tilert / Täv.avg 2025 Ninni',
      payer: 'Magnus Tilert',
      message: 'Täv.avg 2025 Ninni',
      amount: 100
    });
    const marks = matcher.marks(payment, 1);
    expect(marks?.amount).toBe('WRONG');
    expect(marked(marks?.names.get('Magnus Tilert'))).toEqual(['Magnus Tilert:WRONG']);
    expect(marked(marks?.text)).toContain('2025 Ninni:WRONG');
    expect(marked(marks?.text)).toContain('Täv.avg:OK');
  });

  it('marks "fam" right for an invoice to a family', () => {
    const payment = tx({
      text: 'Sven Johansson / Täv.avg 2026 Fam',
      payer: 'Sven Johansson',
      message: 'Täv.avg 2026 Fam',
      amount: 5517
    });
    expect(marked(matcher.marks(payment, 2)?.text)).toEqual(['Sven Johansson:OK', 'Täv.avg 2026 Fam:OK']);
    expect(marked(matcher.marks(payment, 1)?.text)).toContain('Fam:WRONG');
  });

  it("doesn't mark a batch text or the amount of a correction", () => {
    const batch = matcher.marks(tx({ text: 'Swish 261101-08', info: 'Ylvar Emanuelsson', amount: 120 }), 5);
    expect(batch?.text).toEqual([{ text: 'Swish 261101-08' }]);
    expect(marked(batch?.names.get('Ylvar Emanuelsson'))).toEqual(['Ylvar Emanuelsson:OK']);
    expect(matcher.marks(tx({ info: 'Leo Johansson', amount: -50, debit: 50, credit: 0 }), 1)?.amount).toBeUndefined();
  });
});
