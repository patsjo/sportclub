import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import { IMapInvoiceOrder } from '../../models/mapExportModel';
import { invoiceOverdue, unpaidInvoiceCounts } from './InvoiceOrdersAdmin';

const order = (orderId: number, status: IMapInvoiceOrder['status'], invoiceDueDate: string | null) =>
  ({ orderId, status, invoiceDueDate }) as IMapInvoiceOrder;

const today = dayjs('2026-12-06T15:30:00');

describe('unpaidInvoiceCounts', () => {
  it('counts the unpaid orders and finds their first due date', () => {
    expect(
      unpaidInvoiceCounts([
        order(1, 'UNPAID', '2027-01-05'),
        order(2, 'PAID', '2026-11-01'),
        order(3, 'UNPAID', '2026-12-20'),
        order(4, 'UNPAID', null)
      ])
    ).toEqual({ count: 3, firstDueDate: '2026-12-20' });
  });

  it('is zero without unpaid orders', () => {
    expect(unpaidInvoiceCounts([order(2, 'PAID', '2026-11-01')])).toEqual({ count: 0, firstDueDate: null });
  });
});

describe('invoiceOverdue', () => {
  it('is overdue the day after the due date, not on it', () => {
    expect(invoiceOverdue(order(1, 'UNPAID', '2026-12-05'), today)).toBe(true);
    expect(invoiceOverdue(order(1, 'UNPAID', '2026-12-06'), today)).toBe(false);
  });

  it('is never overdue when paid or without a due date', () => {
    expect(invoiceOverdue(order(1, 'PAID', '2026-11-01'), today)).toBe(false);
    expect(invoiceOverdue(order(1, 'UNPAID', null), today)).toBe(false);
  });
});
