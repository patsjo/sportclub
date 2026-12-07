import { Dayjs } from 'dayjs';
import i18next from 'i18next';
import pdfMake from 'pdfmake/build/pdfmake';
import { Content } from 'pdfmake/interfaces';
import { IClubInfoProps, IInvoiceProps } from '../models/mobxClubModel';
import { getLogo, IPdfSettings } from './pdf';
import { getInvoiceDocDefinition } from './pdfInvoice';

/** A page of the preview (the SVG of PREVIEW, with the map in low resolution) */
export interface IMapInvoicePage {
  svg: string;
  landscape: boolean;
  label: string;
}

export interface IMapInvoice {
  /** The order code, e.g. K123: the invoice number and the message of the payment */
  orderCode: string;
  title: string;
  invoiceDate: Dayjs;
  dueDate: Dayjs;
  /** What is bought, each item with its amount */
  rows: { description: string; numberOf: number; amount: number }[];
  pages: IMapInvoicePage[];
}

const settings: IPdfSettings = { pageSize: 'A4', pageOrientation: 'portrait', pageMargins: [25, 20, 20, 20] };

/** The long side of a preview page in the PDF (pixels), enough to see the map, small enough to mail */
export const PREVIEW_LONG_SIDE = 1300;

/** Smaller with many pages (at least 800 pixels), so the mail with the PDF isn't too large to send (about 3 MB) */
export const previewLongSide = (pages: number) =>
  Math.round(Math.max(800, Math.min(PREVIEW_LONG_SIDE, PREVIEW_LONG_SIDE * Math.sqrt(6 / Math.max(1, pages)))));

/** The width and height in pixels of a page with its long side PREVIEW_LONG_SIDE */
export const previewPixels = (landscape: boolean, longSide = PREVIEW_LONG_SIDE) => {
  const shortSide = Math.round(longSide / Math.SQRT2);
  return landscape ? { width: longSide, height: shortSide } : { width: shortSide, height: longSide };
};

/** The page of the preview as a JPEG data url (white behind it), null when the browser can't draw it */
const pageJpeg = (page: IMapInvoicePage, longSide: number): Promise<string | null> =>
  new Promise(resolve => {
    const url = URL.createObjectURL(new Blob([page.svg], { type: 'image/svg+xml' }));
    const image = new Image();
    const done = (result: string | null) => {
      URL.revokeObjectURL(url);
      resolve(result);
    };
    image.onload = () => {
      try {
        const { width, height } = previewPixels(page.landscape, longSide);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) return done(null);
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        done(canvas.toDataURL('image/jpeg', 0.82));
      } catch {
        done(null);
      }
    };
    image.onerror = () => done(null);
    image.src = url;
  });

/**
 * The invoice of a map paid with an invoice: the same as the other invoices of the club (with the payment QR codes,
 * IBAN and BIC), then a page for each page of the preview. Returns the PDF as base64 and a function that downloads it.
 */
export const getMapInvoicePdf = async (
  corsProxy: string,
  logoUrl: string,
  clubInfo: IClubInfoProps,
  invoiceSettings: IInvoiceProps,
  invoice: IMapInvoice
): Promise<{ base64: string; download: () => void }> => {
  const logo = await getLogo(corsProxy, logoUrl).catch(() => null);
  const amount = invoice.rows.reduce((sum, row) => sum + row.amount, 0);
  const docDefinition = await getInvoiceDocDefinition(
    logo,
    clubInfo,
    {
      ...invoiceSettings,
      title: invoice.title,
      startDate: invoice.invoiceDate,
      endDate: invoice.invoiceDate,
      dueDate: invoice.dueDate
    },
    [
      {
        invoiceMessage: invoice.orderCode,
        invoiceNumber: invoice.orderCode,
        invoiceDate: invoice.invoiceDate,
        qrAmount: amount,
        details: invoice.rows.map(row => ({
          competitorId: 0,
          description: row.description,
          numberOf: row.numberOf,
          totalFee: row.amount,
          feeToClub: row.amount
        }))
      }
    ],
    settings
  );
  const content = docDefinition.content as Content[];
  const [left, top, right, bottom] = settings.pageMargins as [number, number, number, number];
  const longSide = previewLongSide(invoice.pages.length);
  for (const page of invoice.pages) {
    const jpeg = await pageJpeg(page, longSide);
    if (!jpeg) continue;
    // A4 in points, the page of the preview as large as it fits under its label
    const width = (page.landscape ? 841.89 : 595.28) - left - right;
    const height = (page.landscape ? 595.28 : 841.89) - top - bottom - 24;
    content.push(
      {
        text: `${i18next.t('invoice.mapPreview')}: ${page.label}`,
        style: 'bold',
        margin: [0, 0, 0, 6],
        pageBreak: 'before',
        pageOrientation: page.landscape ? 'landscape' : 'portrait'
      },
      { image: jpeg, fit: [width, height], alignment: 'center' }
    );
  }
  const pdf = pdfMake.createPdf(docDefinition);
  const base64 = await pdf.getBase64();
  return { base64, download: () => pdf.download(`Faktura_${invoice.orderCode}.pdf`) };
};
