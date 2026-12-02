import { describe, expect, it } from 'vitest';
import { IInvoice } from '../../models/invoiceModel';
import { invoiceDisplayStatuses, invoiceMatchesStatus, isMemberHandled, memberHandledRange } from './invoiceHelper';

const invoice = (values: Partial<IInvoice> = {}): IInvoice => ({
  invoiceId: 1,
  batchId: 1,
  batchType: 'GENERAL',
  title: 'Medlemsavgift 2027',
  message: 'Medlemsavgift 2027',
  recipientName: 'Test',
  userId: 1,
  competitorId: null,
  familyId: null,
  invoiceDate: '2026-12-01',
  dueDate: '2026-12-31',
  amount: 300,
  invoiceFee: 0,
  total: 300,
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

describe('memberHandledRange', () => {
  it('is from the invoice date to 7 days after the due date', () => {
    expect(memberHandledRange(invoice(), '2026-12-10')).toEqual({ first: '2026-12-01', last: '2027-01-07' });
  });

  it('goes to today when the due date + 7 days has passed, a late payment can be entered', () => {
    expect(memberHandledRange(invoice(), '2027-02-01')).toEqual({ first: '2026-12-01', last: '2027-02-01' });
  });
});

describe('member handled status', () => {
  it('is shown and filtered only for an unpaid invoice', () => {
    const handled = invoice({ memberHandledDate: '2026-12-05', isOverdue: true });
    expect(isMemberHandled(handled)).toBe(true);
    expect(invoiceDisplayStatuses(handled)).toEqual(['OVERDUE', 'HANDLED']);
    expect(invoiceMatchesStatus(handled, ['HANDLED'])).toBe(true);
    expect(invoiceMatchesStatus(invoice(), ['HANDLED'])).toBe(false);

    const paid = invoice({ memberHandledDate: '2026-12-05', status: 'PAID', paidAmount: 300 });
    expect(isMemberHandled(paid)).toBe(false);
    expect(invoiceDisplayStatuses(paid)).toEqual(['PAID']);
  });

  it('is unpaid and handled when nothing else', () => {
    expect(invoiceDisplayStatuses(invoice({ memberHandledDate: '2027-01-02' }))).toEqual(['UNPAID', 'HANDLED']);
  });
});
