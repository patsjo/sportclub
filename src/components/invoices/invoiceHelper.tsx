import { Tag, Tooltip } from 'antd';
import dayjs from 'dayjs';
import { TFunction } from 'i18next';
import { IInvoice, IMailPayment, InvoiceBatchType, InvoiceStatus } from '../../models/invoiceModel';
import { IClubInfoProps, IInvoiceProps } from '../../models/mobxClubModel';

const moneyFormatter = new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'SEK' });
// The non-breaking spaces from Intl (U+00A0 and U+202F) as normal spaces
const nonBreakingSpaces = new RegExp('[\\u00A0\\u202F]', 'g');

/** e.g. "103,00 kr" */
export const formatMoney = (value: number) => moneyFormatter.format(value).replace(nonBreakingSpaces, ' ');

/** What is left to pay, 0 when paid or cancelled */
export const invoiceLeft = (invoice: IInvoice) =>
  invoice.status === 'UNPAID' ? Math.max(0, Math.round((invoice.total - invoice.paidAmount) * 100) / 100) : 0;

/** Unpaid, but a part is paid (the status is still UNPAID in the database) */
export const isPartlyPaid = (invoice: IInvoice) => invoice.status === 'UNPAID' && invoice.paidAmount > 0;

/** NO_EMAIL only in the filter of the overview: unpaid and nobody of the invoice has an email address (printed) */
export type InvoiceFilterStatus = InvoiceStatus | 'OVERDUE' | 'PARTLY_PAID' | 'HANDLED' | 'NO_EMAIL';

/** Unpaid and nobody of the invoice has an email address, the invoice and the reminders are printed */
export const lacksEmail = (invoice: IInvoice) => invoice.status === 'UNPAID' && invoice.reminderEmails === 0;

/** The account of the club in the mails of the invoices ({mottagare}, {konto}, ...), the server doesn't know it */
export const mailPayment = (club: {
  title: string;
  clubInfo: IClubInfoProps;
  invoice: IInvoiceProps;
}): IMailPayment => ({
  payee: club.clubInfo.name || club.title,
  accountType: club.invoice.account ? (club.invoice.accountType ?? 'Bankgiro') : '',
  account: club.invoice.account ?? '',
  iban: club.invoice.iban ?? '',
  bic: club.invoice.bic ?? '',
  bankName: club.invoice.bankName ?? '',
  swishNumber: club.invoice.swishNumber ?? ''
});

/**
 * A member can mark the invoice as handled with a payment registered in the bank at most this many days after the due
 * date, the same as $cMEMBER_HANDLED_DAYS_AFTER_DUE in php/invoices/invoices.php
 */
export const MEMBER_HANDLED_DAYS_AFTER_DUE = 7;

/** Unpaid, but the member has marked it as paid or a payment registered in the bank */
export const isMemberHandled = (invoice: IInvoice) => invoice.status === 'UNPAID' && !!invoice.memberHandledDate;

/**
 * The dates a member can mark the invoice as handled with (YYYY-MM-DD): from the invoice date, to today for a payment
 * already made (can be late) or at most 7 days after the due date for a payment registered for the future
 */
export const memberHandledRange = (invoice: IInvoice, today = dayjs().format('YYYY-MM-DD')) => {
  const lastFuture = dayjs(invoice.dueDate).add(MEMBER_HANDLED_DAYS_AFTER_DUE, 'day').format('YYYY-MM-DD');
  return { first: invoice.invoiceDate.substring(0, 10), last: today > lastFuture ? today : lastFuture };
};

const statusColors: Record<InvoiceFilterStatus, string> = {
  UNPAID: 'gold',
  PARTLY_PAID: 'orange',
  OVERDUE: 'red',
  PAID: 'green',
  OVERPAID: 'blue',
  HANDLED: 'cyan',
  NO_EMAIL: 'volcano',
  CANCELLED: 'default',
  REFUNDED: 'magenta'
};

/** The statuses shown, e.g. overdue and partly paid */
export const invoiceDisplayStatuses = (invoice: IInvoice): InvoiceFilterStatus[] => {
  if (invoice.status !== 'UNPAID') return [invoice.status];
  const statuses: InvoiceFilterStatus[] = [];
  if (invoice.isOverdue) statuses.push('OVERDUE');
  if (isPartlyPaid(invoice)) statuses.push('PARTLY_PAID');
  if (statuses.length === 0) statuses.push('UNPAID');
  if (isMemberHandled(invoice)) statuses.push('HANDLED');
  return statuses;
};

/** Unpaid matches all unpaid invoices, also the overdue and partly paid */
export const invoiceMatchesStatus = (invoice: IInvoice, filter: InvoiceFilterStatus[]) =>
  filter.length === 0 ||
  filter.some(status =>
    status === 'UNPAID'
      ? invoice.status === 'UNPAID'
      : status === 'NO_EMAIL'
        ? lacksEmail(invoice)
        : invoiceDisplayStatuses(invoice).includes(status)
  );

/** Paid on the date, or a payment registered in the bank for the date in the future */
export const memberHandledText = (invoice: IInvoice, t: TFunction) =>
  (invoice.memberHandledDate ?? '') > dayjs().format('YYYY-MM-DD')
    ? t('invoices.HandledScheduled', { date: invoice.memberHandledDate })
    : t('invoices.HandledPaid', { date: invoice.memberHandledDate });

/** Who marked it as handled and when, with the comment */
const MemberHandledTag = ({ invoice, t }: { invoice: IInvoice; t: TFunction }) => (
  <Tooltip
    title={
      <>
        {t('invoices.HandledBy', {
          name: invoice.memberHandledBy || '?',
          time: invoice.memberHandledTime?.substring(0, 16) ?? '',
          interpolation: { escapeValue: false }
        })}
        {invoice.memberHandledComment ? (
          <>
            <br />
            {invoice.memberHandledComment}
          </>
        ) : null}
      </>
    }
  >
    <Tag color={statusColors.HANDLED}>{memberHandledText(invoice, t)}</Tag>
  </Tooltip>
);

/** Unpaid without an email address, in the overview (the member doesn't need to see it) */
export const NoEmailTag = ({ t }: { t: TFunction }) => (
  <Tooltip title={t('invoices.NoEmailInfo')}>
    <Tag color={statusColors.NO_EMAIL}>{t('invoices.StatusNO_EMAIL')}</Tag>
  </Tooltip>
);

/** The status, and for a partly paid invoice what is paid and what is left */
export const InvoiceStatusTag = ({ invoice, t }: { invoice: IInvoice; t: TFunction }) => (
  <>
    {invoiceDisplayStatuses(invoice).map(status =>
      status === 'HANDLED' ? (
        <MemberHandledTag key={status} invoice={invoice} t={t} />
      ) : (
        <Tag key={status} color={statusColors[status]}>
          {t(`invoices.Status${status}`)}
        </Tag>
      )
    )}
    {isPartlyPaid(invoice) ? (
      <div style={{ fontSize: 12, marginTop: 2, whiteSpace: 'nowrap' }}>
        {t('invoices.PartlyPaidInfo', {
          paid: formatMoney(invoice.paidAmount),
          left: formatMoney(invoiceLeft(invoice))
        })}
      </div>
    ) : null}
  </>
);

/** The words of a search, each must be found (also a part of a word or of a phrase like "markerat som hanterad") */
export const searchWords = (search: string) => search.trim().toLowerCase().split(/\s+/).filter(Boolean);

/**
 * The texts an invoice is found by: the title and the type of the batch, the recipient, the message, the statuses
 * as on the invoice ("Förfallen") and as in the summary of the batch ("förfallna", "markerat som hanterade").
 */
export const invoiceSearchText = (
  invoice: IInvoice,
  batch: { title: string; batchType: InvoiceBatchType },
  t: TFunction
) => {
  // The summary texts of the batch without the numbers
  const plural = (
    key: 'invoices.BatchSummary' | 'invoices.BatchOverdue' | 'invoices.BatchPartlyPaid' | 'invoices.BatchHandled'
  ) => [1, 2].map(count => t(key, { count, paid: count }).replace(/\d+/g, '')).join(' ');
  const statuses = invoiceDisplayStatuses(invoice);
  return [
    batch.title,
    t(`invoices.Type${batch.batchType}`),
    invoice.recipientName,
    invoice.familyId ? t('invoices.Family') : '',
    invoice.message,
    ...statuses.map(status => t(`invoices.Status${status}`)),
    invoice.status === 'PAID' || invoice.status === 'OVERPAID' ? plural('invoices.BatchSummary') : '',
    statuses.includes('OVERDUE') ? plural('invoices.BatchOverdue') : '',
    statuses.includes('PARTLY_PAID') ? plural('invoices.BatchPartlyPaid') : '',
    statuses.includes('HANDLED') ? `${plural('invoices.BatchHandled')} ${memberHandledText(invoice, t)}` : '',
    lacksEmail(invoice) ? t('invoices.StatusNO_EMAIL') : ''
  ]
    .join(' \n ')
    .toLowerCase();
};

/** All the words of the search in the texts of the invoice, or the invoice number */
export const invoiceMatchesSearch = (
  invoice: IInvoice,
  batch: { title: string; batchType: InvoiceBatchType },
  words: string[],
  t: TFunction
) => {
  if (words.length === 0) return true;
  if (words.length === 1 && words[0] === String(invoice.invoiceId)) return true;
  const text = invoiceSearchText(invoice, batch, t);
  return words.every(word => text.includes(word));
};

export const invoiceStatusOptions = (t: TFunction): { value: InvoiceFilterStatus; label: string }[] =>
  (
    [
      'UNPAID',
      'PARTLY_PAID',
      'OVERDUE',
      'HANDLED',
      'NO_EMAIL',
      'PAID',
      'OVERPAID',
      'REFUNDED',
      'CANCELLED'
    ] as InvoiceFilterStatus[]
  ).map(status => ({
    value: status,
    label: t(`invoices.Status${status}`)
  }));

/** Cancelled and refunded invoices are owed nothing */
export const isClosed = (invoice: IInvoice) => invoice.status === 'CANCELLED' || invoice.status === 'REFUNDED';

/** A status the economy responsible changes to, partly paid is unpaid with a paid amount */
export type InvoiceChangeStatus = InvoiceStatus | 'PARTLY_PAID';

export const invoiceChangeStatuses: InvoiceChangeStatus[] = [
  'PAID',
  'PARTLY_PAID',
  'OVERPAID',
  'REFUNDED',
  'CANCELLED',
  'UNPAID'
];

/** The status now, partly paid instead of unpaid when something is paid */
export const invoiceCurrentStatus = (invoice: IInvoice): InvoiceChangeStatus =>
  isPartlyPaid(invoice) ? 'PARTLY_PAID' : invoice.status;

/**
 * The statuses the invoice can change to, the same as invoiceAllowedStatuses in php/invoices/invoices.php.
 * Not the same status again, except a new partial payment or refund. Cancelled only when nothing is paid,
 * otherwise it is refunded.
 */
export const allowedStatuses = (invoice: IInvoice): InvoiceChangeStatus[] => {
  switch (invoiceCurrentStatus(invoice)) {
    case 'UNPAID':
      return ['PAID', 'PARTLY_PAID', 'OVERPAID', 'CANCELLED'];
    case 'PARTLY_PAID':
      return ['PAID', 'PARTLY_PAID', 'OVERPAID', 'REFUNDED', 'UNPAID'];
    case 'PAID':
      return ['OVERPAID', 'REFUNDED', 'UNPAID'];
    case 'OVERPAID':
      return ['PAID', 'REFUNDED', 'UNPAID'];
    default:
      // Cancelled or refunded, something still paid can be refunded
      return invoice.paidAmount > 0 ? ['REFUNDED', 'UNPAID'] : ['UNPAID'];
  }
};

/** Rounded to öre */
export const roundMoney = (value: number) => Math.round(value * 100) / 100;

/** The text of an error from PostJsonData */
export const errorText = (e: unknown) =>
  (e as { message?: string } | undefined)?.message ?? (e != null ? String(e) : 'Unknown error');
