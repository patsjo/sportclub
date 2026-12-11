import dayjs from 'dayjs';
import pdfMake from 'pdfmake/build/pdfmake';
import { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import { invoiceLeft, isClosed } from '../components/invoices/invoiceHelper';
import { IInvoice, IInvoiceMailText } from '../models/invoiceModel';
import { IClubInfoProps, IInvoiceProps } from '../models/mobxClubModel';
import { getLogo, IPdfSettings } from './pdf';
import { getInvoiceDocDefinition, IFeesRecord, IInvoiceMetadata, IInvoicePrintObject } from './pdfInvoice';

/** The same as the default of the event fees PDF in ResultsFees */
export const invoicePdfSettings: IPdfSettings = {
  pageSize: 'A4',
  pageOrientation: 'portrait',
  pageMargins: [25, 20, 20, 20]
};

/** The invoice as on the PDF of Mina fakturor: the rows (or the title), the invoice fee and what is paid */
export const invoicePrintObject = (invoice: IInvoice, invoiceFeeText: string): IInvoicePrintObject => {
  const competitorId = invoice.competitorId ?? 0;
  const details: IFeesRecord[] =
    invoice.rows.length > 0
      ? invoice.rows.map(row => ({
          competitorId,
          description: row.description,
          numberOf: row.numberOf,
          totalFee: row.totalFee,
          feeToClub: row.amount
        }))
      : [
          { competitorId, description: invoice.title, numberOf: 1, totalFee: invoice.amount, feeToClub: invoice.amount }
        ];
  if (invoice.invoiceFee > 0) {
    details.push({
      competitorId,
      description: invoiceFeeText,
      numberOf: 1,
      totalFee: invoice.invoiceFee,
      feeToClub: invoice.invoiceFee
    });
  }
  return {
    invoiceMessage: invoice.message,
    details,
    invoiceNumber: String(invoice.invoiceId),
    invoiceDate: dayjs(invoice.invoiceDate),
    qrAmount: invoiceLeft(invoice),
    // Paid fully or partly, a cancelled invoice isn't shown as paid
    payment:
      !isClosed(invoice) && invoice.paidAmount > 0
        ? {
            paidAmount: invoice.paidAmount,
            paidDate: invoice.paidDate ? dayjs(invoice.paidDate) : null,
            leftToPay: invoiceLeft(invoice)
          }
        : undefined
  };
};

/** The metadata of the invoice PDF: the title, the dates and the account of the club */
export const invoiceMetadata = (invoice: IInvoice, invoiceSettings: IInvoiceProps): IInvoiceMetadata => ({
  ...invoiceSettings,
  title: invoice.title,
  startDate: dayjs(invoice.invoiceDate),
  endDate: dayjs(invoice.invoiceDate),
  dueDate: dayjs(invoice.dueDate)
});

/** The letter (the text of the mail) on a page of its own, the logo and the club to the right */
const letterPage = (
  logo: string | null,
  clubName: string,
  recipientName: string,
  mail: IInvoiceMailText
): Content[] => [
  {
    columns: [
      {
        width: '*',
        stack: [
          { text: clubName, bold: true, fontSize: 12 },
          { text: dayjs().format('YYYY-MM-DD'), fontSize: 9, margin: [0, 2, 0, 0] }
        ]
      },
      ...(logo ? [{ width: 'auto', stack: [{ image: logo, fit: [60, 60] as [number, number] }] }] : [])
    ]
  },
  // Where the address of a window envelope is, the name is written by hand on the envelope otherwise
  { text: recipientName, fontSize: 12, margin: [270, 30, 0, 40] },
  { text: mail.subject, bold: true, fontSize: 13, margin: [0, 0, 0, 12] },
  { text: mail.body, fontSize: 10.5, lineHeight: 1.2 }
];

/**
 * One PDF to print, for the invoices without email address: for each invoice the letter (the mail of the invoice or
 * the reminder) and then the invoice with the payment QR codes. The mails in the order given.
 */
export const getInvoiceLettersPdf = async (
  corsProxy: string,
  logoUrl: string,
  clubName: string,
  clubInfo: IClubInfoProps,
  invoiceSettings: IInvoiceProps,
  invoiceFeeText: string,
  invoices: IInvoice[],
  mails: IInvoiceMailText[],
  fileName: string
): Promise<void> => {
  const logo = await getLogo(corsProxy, logoUrl).catch(() => null);
  let document: TDocumentDefinitions | undefined;
  const content: Content[] = [];
  for (const mail of mails) {
    const invoice = invoices.find(i => i.invoiceId === mail.invoiceId);
    if (!invoice) continue;
    const invoiceDocument = await getInvoiceDocDefinition(
      logo,
      clubInfo,
      invoiceMetadata(invoice, invoiceSettings),
      [invoicePrintObject(invoice, invoiceFeeText)],
      invoicePdfSettings
    );
    // The styles and the page settings are the same for all invoices
    document = document ?? invoiceDocument;
    const letter = letterPage(logo, clubName, invoice.recipientName, mail);
    if (content.length > 0) (letter[0] as { pageBreak?: string }).pageBreak = 'before';
    const invoiceContent = (invoiceDocument.content as Content[]).slice();
    if (invoiceContent.length > 0)
      invoiceContent[0] = { ...(invoiceContent[0] as object), pageBreak: 'before' } as Content;
    content.push(...letter, ...invoiceContent);
  }
  if (!document) throw new Error('No invoices');
  await pdfMake
    .createPdf({ ...document, info: { ...document.info, title: fileName }, content })
    .download(`${fileName}.pdf`);
};
