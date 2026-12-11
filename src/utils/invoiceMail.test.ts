import i18next, { TFunction } from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  invoiceMatchesSearch,
  invoiceMatchesStatus,
  lacksEmail,
  mailPayment,
  searchWords
} from '../components/invoices/invoiceHelper';
import { invoicesSv } from '../i18n.invoices';
import { IInvoice, IInvoiceMailField, mailTemplateFields, unknownMailFields } from '../models/invoiceModel';
import { invoicePrintObject } from './pdfInvoiceLetters';

const invoice = (values: Partial<IInvoice>): IInvoice => ({
  invoiceId: 12,
  batchId: 1,
  batchType: 'EVENT_FEES',
  title: 'Tävlingsavgifter 2026',
  message: 'Täv.avg 2026, Anna Svensson',
  recipientName: 'Anna Svensson',
  userId: 5,
  competitorId: 7,
  familyId: null,
  invoiceDate: '2026-11-30',
  dueDate: '2026-12-31',
  amount: 300,
  invoiceFee: 3,
  total: 303,
  status: 'UNPAID',
  paidAmount: 0,
  paidDate: null,
  reminders: 0,
  lastReminderDate: null,
  isOverdue: false,
  reminderEmails: 1,
  rows: [],
  ...values
});

const fields: IInvoiceMailField[] = [
  { sv: 'namn', en: 'name' },
  { sv: 'förfallodatum', en: 'duedate' },
  { sv: 'belopp', en: 'amount' }
];

describe('mail templates', () => {
  it('finds the fields of a template', () => {
    expect(mailTemplateFields('Hej {namn}!\nBelopp: {belopp} {} { x }')).toEqual(['namn', 'belopp']);
  });

  it('knows the Swedish and the English names in any case', () => {
    expect(unknownMailFields('{Namn} {DUEDATE} {förfallodatum} {amount}', fields)).toEqual([]);
  });

  it('tells the unknown fields once', () => {
    expect(unknownMailFields('{namn} {bankgiro} {bankgiro} {förfallodag}', fields)).toEqual([
      'bankgiro',
      'förfallodag'
    ]);
  });
});

describe('invoices without email', () => {
  it('is unpaid without any email address', () => {
    expect(lacksEmail(invoice({ reminderEmails: 0 }))).toBe(true);
    expect(lacksEmail(invoice({ reminderEmails: 2 }))).toBe(false);
    expect(lacksEmail(invoice({ reminderEmails: 0, status: 'PAID' }))).toBe(false);
  });

  it('is a filter of its own, not one of the shown statuses', () => {
    expect(invoiceMatchesStatus(invoice({ reminderEmails: 0 }), ['NO_EMAIL'])).toBe(true);
    expect(invoiceMatchesStatus(invoice({}), ['NO_EMAIL'])).toBe(false);
    expect(invoiceMatchesStatus(invoice({ reminderEmails: 0 }), ['UNPAID'])).toBe(true);
  });
});

describe('the account in the mails', () => {
  const club = {
    title: 'sportclub',
    clubInfo: { name: 'OK Orion', organisationNumber: '', address1: '', zip: '', city: '' },
    invoice: { breakMonthDay: '0701', daysToDueDate: 30 }
  };

  it('has no account type without an account', () => {
    expect(mailPayment(club)).toEqual({
      payee: 'OK Orion',
      accountType: '',
      account: '',
      iban: '',
      bic: '',
      bankName: '',
      swishNumber: ''
    });
  });

  it('is Bankgiro by default', () => {
    const payment = mailPayment({
      ...club,
      invoice: { ...club.invoice, account: '916-0219', swishNumber: '1231985837' }
    });
    expect(payment.accountType).toBe('Bankgiro');
    expect(payment.account).toBe('916-0219');
    expect(payment.swishNumber).toBe('1231985837');
  });

  it('uses the title without a club name', () => {
    expect(mailPayment({ ...club, clubInfo: { ...club.clubInfo, name: '' } }).payee).toBe('sportclub');
  });
});

describe('the printed invoice', () => {
  it('has the rows, the invoice fee and what is left', () => {
    const print = invoicePrintObject(
      invoice({
        paidAmount: 100,
        paidDate: '2026-12-02',
        rows: [{ description: 'Ältaloppet', numberOf: 1, totalFee: 250, amount: 300 }]
      }),
      'Fakturaavgift'
    );
    expect(print.details.map(d => [d.description, d.feeToClub])).toEqual([
      ['Ältaloppet', 300],
      ['Fakturaavgift', 3]
    ]);
    expect(print.invoiceNumber).toBe('12');
    expect(print.qrAmount).toBe(203);
    expect(print.payment?.leftToPay).toBe(203);
  });

  it('has the title as the row without rows, and no payment when nothing is paid', () => {
    const print = invoicePrintObject(invoice({ invoiceFee: 0 }), 'Fakturaavgift');
    expect(print.details.map(d => d.description)).toEqual(['Tävlingsavgifter 2026']);
    expect(print.payment).toBeUndefined();
  });
});

describe('the search of invoices', () => {
  let t: TFunction;
  beforeAll(async () => {
    const i18n = i18next.createInstance();
    await i18n.init({ lng: 'sv', resources: { sv: { translation: { invoices: invoicesSv } } } });
    t = i18n.t;
  });
  const batch = { title: 'Tävlingsavgifter för perioden 2025-11-01 till 2026-10-31', batchType: 'EVENT_FEES' as const };
  const overdue = invoice({ invoiceId: 7, recipientName: 'Leo Johansson', isOverdue: true, reminderEmails: 1 });
  const paid = invoice({ invoiceId: 8, status: 'PAID', paidAmount: 100, reminderEmails: 1 });
  const handled = invoice({ invoiceId: 9, memberHandledDate: '2026-11-20', reminderEmails: 1, familyId: 3 });
  const found = (search: string) =>
    [overdue, paid, handled].filter(i => invoiceMatchesSearch(i, batch, searchWords(search), t)).map(i => i.invoiceId);

  it('finds the type and parts of the title and the name', () => {
    expect(found('tävlingsavgifter')).toEqual([7, 8, 9]);
    expect(found('avgift')).toEqual([7, 8, 9]);
    expect(found('leo joh')).toEqual([7]);
  });

  it('finds the statuses as on the invoice and as in the summary of the batch, also a phrase or a part', () => {
    expect(found('förfallna')).toEqual([7]);
    expect(found('förfallen')).toEqual([7]);
    expect(found('betalda')).toEqual([8]);
    expect(found('markerat som hanterade')).toEqual([9]);
    expect(found('hanter')).toEqual([9]);
    expect(found('familj')).toEqual([9]);
    expect(found('förfallna johansson')).toEqual([7]);
    expect(found('förfallna betalda')).toEqual([]);
  });

  it('finds the invoice number', () => {
    expect(found('8')).toEqual([8]);
  });
});
