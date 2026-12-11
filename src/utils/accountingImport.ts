import JSZip from 'jszip';

/**
 * Reads the bookkeeping exported from an accounting system, to register the payments of the invoices:
 * - SIE 4 (#VER/#TRANS, the SIE 4C standard 2025), exported by all of them: Fortnox (Företagsnamn → Export → SIE 4),
 *   Bokio (Inställningar → Exportera data → SIE 4), Spiris/Visma eEkonomi (Inställningar → Import och export → SIE, also
 *   in the zip of the company export), SpeedLedger (Bokföring → Fler rapporter → Export SIE) and Björn Lundén
 *   (Arkiv → Export → SIE (bokföring), SIE-typ 4, BL<id>.SE). The only transaction export of BL.
 * - A table: a report as CSV/TSV/text (Fortnox Report_*.csv: tab separated, Windows-1252, Vernr, Bokföringsdatum,
 *   Konto, Benämning, Verifikationstext, Transaktionsinfo, Debet, Kredit; Bokio Verifikationer .tsv; the reports of
 *   Spiris and SpeedLedger as CSV), Excel (.xlsx, or .xls saved as an HTML table) or a zip with one of them. The
 *   columns are found by their names when there is a header row, else they are mapped by hand (ITableMapping), and the
 *   mapping is saved for the next file of the same system (ISavedTableMapping).
 */

export type AccountingSystem = 'FORTNOX' | 'BOKIO' | 'SPIRIS' | 'SPEEDLEDGER' | 'BL' | 'OTHER';

export const accountingSystems: AccountingSystem[] = ['FORTNOX', 'BOKIO', 'SPIRIS', 'SPEEDLEDGER', 'BL', 'OTHER'];

/** The names of the systems (OTHER is translated) */
export const accountingSystemNames: Record<Exclude<AccountingSystem, 'OTHER'>, string> = {
  FORTNOX: 'Fortnox',
  BOKIO: 'Bokio',
  SPIRIS: 'Spiris (Visma eEkonomi)',
  SPEEDLEDGER: 'SpeedLedger',
  BL: 'Björn Lundén (BL Administration)'
};

export type AccountingFileFormat = 'SIE' | 'CSV';

export interface IAccountingTransaction {
  /** The row in the import, unique */
  id: number;
  /** YYYY-MM-DD, '' when unknown */
  date: string;
  /** e.g. A935 (series and number) */
  voucher: string;
  account: string;
  accountName: string;
  /** The text of the voucher, e.g. "Magnus Tilert / Täv.avg 2026, Fam. Ninni Tilert" or "Swish 261101-08" */
  text: string;
  /** The text of the row (Fortnox Transaktionsinfo): the payer of a Swish batch, or the member the bookkeeper wrote */
  info: string;
  /** The payer of a bank payment, the part before " / " of the text */
  payer: string;
  /** The message of the payment: after " / ", or the whole text when it is no batch (Swish, Bankgiro) */
  message: string;
  debit: number;
  credit: number;
  /**
   * Paid in: the credit of an income or liability account (e.g. 3013), the debit of an asset account (class 1, the
   * bank). Negative is paid out or a correction.
   */
  amount: number;
}

export interface IAccountingAccount {
  account: string;
  name: string;
  /** Rows paid in (amount > 0) */
  numberOf: number;
}

export interface IAccountingFile {
  format: AccountingFileFormat;
  transactions: IAccountingTransaction[];
  accounts: IAccountingAccount[];
}

/** Lower case without accents, only letters and digits separated by one space ("Täv.avg 2026," → "tav avg 2026") */
export const normalizeText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036F]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** CP437 (SIE "#FORMAT PC8"), the characters 128–255 */
const cp437High =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00A0';

export const decodeCp437 = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i++) {
    text += bytes[i] < 128 ? String.fromCharCode(bytes[i]) : cp437High[bytes[i] - 128];
  }
  return text;
};

const decodeUtf8 = (bytes: Uint8Array) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return undefined;
  }
};

const swedishLetters = /[åäöÅÄÖéÉüÜ]/g;
const countSwedish = (text: string) => text.match(swedishLetters)?.length ?? 0;

/**
 * UTF-8 when it is valid, otherwise Windows-1252 (Fortnox, Excel). SIE is CP437 by the standard, but some programs
 * write Windows-1252: the one with the most Swedish letters wins.
 */
export const decodeAccountingText = (bytes: Uint8Array, sie: boolean) => {
  const utf8 = decodeUtf8(bytes);
  if (utf8 !== undefined) return utf8;
  const windows = new TextDecoder('windows-1252').decode(bytes);
  if (!sie) return windows;
  const dos = decodeCp437(bytes);
  return countSwedish(dos) > countSwedish(windows) ? dos : windows;
};

/** "1 234,50", "1234.50", "-250", "(250)", "" → 0 */
export const parseAmount = (value: string | undefined) => {
  if (!value) return 0;
  let text = value.replace(/[\s\u00A0\u202F]/g, '').replace(/kr$/i, '');
  const negative = /^\(.*\)$/.test(text) || /^-/.test(text) || /-$/.test(text);
  text = text.replace(/[()]/g, '').replace(/^-|-$/g, '');
  if (text.includes(',') && text.includes('.')) {
    // The last one is the decimal separator
    text =
      text.lastIndexOf(',') > text.lastIndexOf('.')
        ? text.replace(/\./g, '').replace(',', '.')
        : text.replace(/,/g, '');
  } else {
    text = text.replace(',', '.');
  }
  const amount = Number(text);
  return Number.isFinite(amount) ? Math.round((negative ? -amount : amount) * 100) / 100 : 0;
};

/** YYYY-MM-DD from 2026-11-06, 20261106, 2026-11-06 12:00, 06.11.2026 or 06/11/2026, '' otherwise */
export const parseDate = (value: string | undefined) => {
  const text = (value ?? '').trim();
  let match = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(text);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(text);
  if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  return '';
};

/** A text without a message of the payer: a batch of Swish or Bankgiro, or only numbers */
const batchText = /^(swish|bg|bankgiro|pg|plusgiro|autogiro|insattning|inbetalning|bgmax|lb|kontant)\b/;
const onlyNumbers = /^[\d\s]*$/;

/** The payer and the message of the text: "PAYER / message", a batch has neither */
export const splitPayerMessage = (text: string) => {
  const index = text.indexOf(' / ');
  if (index > 0) {
    return { payer: text.substring(0, index).trim(), message: text.substring(index + 3).trim() };
  }
  const normalized = normalizeText(text);
  return { payer: '', message: batchText.test(normalized) || onlyNumbers.test(normalized) ? '' : text.trim() };
};

/** Paid in: the debit of an asset account (class 1), otherwise the credit */
const paidAmount = (account: string, debit: number, credit: number) =>
  Math.round((account.startsWith('1') ? debit - credit : credit - debit) * 100) / 100;

interface IRawTransaction {
  date: string;
  voucher: string;
  account: string;
  accountName?: string;
  text: string;
  info: string;
  debit: number;
  credit: number;
}

/** The transactions with the payer, the message and the amount */
const toTransactions = (rows: IRawTransaction[], accountNames: Map<string, string>): IAccountingTransaction[] =>
  rows.map((row, id) => {
    const { payer, message } = splitPayerMessage(row.text);
    return {
      id,
      date: row.date,
      voucher: row.voucher,
      account: row.account,
      accountName: row.accountName || accountNames.get(row.account) || '',
      text: row.text,
      info: row.info,
      payer,
      message,
      debit: row.debit,
      credit: row.credit,
      amount: paidAmount(row.account, row.debit, row.credit)
    };
  });

const accountsOf = (transactions: IAccountingTransaction[]): IAccountingAccount[] => {
  const accounts = new Map<string, IAccountingAccount>();
  transactions.forEach(tx => {
    const account = accounts.get(tx.account) ?? { account: tx.account, name: tx.accountName, numberOf: 0 };
    if (tx.amount > 0) account.numberOf++;
    accounts.set(tx.account, account);
  });
  return [...accounts.values()].sort((a, b) => a.account.localeCompare(b.account));
};

/** The fields of a SIE line: words, "quoted strings" (\" inside) and {object lists} */
export const sieFields = (line: string) => {
  const fields: string[] = [];
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === ' ' || c === '\t') {
      i++;
    } else if (c === '"') {
      let value = '';
      i++;
      while (i < line.length && line[i] !== '"') {
        if (line[i] === '\\' && i + 1 < line.length) i++;
        value += line[i];
        i++;
      }
      i++;
      fields.push(value);
    } else if (c === '{') {
      const end = line.indexOf('}', i);
      fields.push(line.substring(i, end < 0 ? line.length : end + 1));
      i = end < 0 ? line.length : end + 1;
    } else {
      let value = '';
      while (i < line.length && line[i] !== ' ' && line[i] !== '\t') {
        value += line[i];
        i++;
      }
      fields.push(value);
    }
  }
  return fields;
};

/** SIE 4: #KONTO for the names, #VER with its #TRANS (#RTRANS is followed by the same #TRANS, #BTRANS is removed) */
export const parseSie = (text: string): IAccountingFile => {
  const accountNames = new Map<string, string>();
  const rows: IRawTransaction[] = [];
  let voucher: { series: string; number: string; date: string; text: string } | undefined;
  text.split(/\r?\n/).forEach(line => {
    const fields = sieFields(line.trim());
    switch (fields[0]?.toUpperCase()) {
      case '#KONTO':
        if (fields[1]) accountNames.set(fields[1], fields[2] ?? '');
        break;
      case '#VER':
        voucher = {
          series: fields[1] ?? '',
          number: fields[2] ?? '',
          date: parseDate(fields[3]),
          text: fields[4] ?? ''
        };
        break;
      case '#TRANS': {
        if (!voucher || !fields[1]) break;
        // Debit is positive, credit negative
        const amount = parseAmount(fields[3]);
        rows.push({
          date: parseDate(fields[4]) || voucher.date,
          voucher: `${voucher.series}${voucher.number}`,
          account: fields[1],
          text: voucher.text,
          info: fields[5] ?? '',
          debit: amount > 0 ? amount : 0,
          credit: amount < 0 ? -amount : 0
        });
        break;
      }
      case '}':
        voucher = undefined;
        break;
    }
  });
  const transactions = toTransactions(rows, accountNames);
  return { format: 'SIE', transactions, accounts: accountsOf(transactions) };
};

export type CsvSeparator = '\t' | ';' | ',';
export const csvSeparators: CsvSeparator[] = ['\t', ';', ','];

/** The separator with the most fields in the first lines: tab, semicolon or comma */
export const csvSeparator = (text: string): CsvSeparator => {
  const lines = text.split(/\r?\n/).slice(0, 20);
  const count = (separator: string) => lines.reduce((sum, line) => sum + line.split(separator).length - 1, 0);
  return csvSeparators.reduce<CsvSeparator>(
    (best, separator) => (count(separator) > count(best) ? separator : best),
    '\t'
  );
};

/** The rows of a CSV, "quoted" fields can have the separator, "" and line breaks */
export const parseCsvRows = (text: string, separator = csvSeparator(text)) => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"' && field === '') {
      quoted = true;
    } else if (c === separator) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter(r => r.some(f => f.trim() !== ''));
};

/** The fields of a transaction that are read from a column of a table */
export type AccountingColumn =
  'voucher' | 'date' | 'account' | 'accountName' | 'text' | 'info' | 'debit' | 'credit' | 'amount';

export const accountingColumns: AccountingColumn[] = [
  'date',
  'voucher',
  'account',
  'accountName',
  'text',
  'info',
  'debit',
  'credit',
  'amount'
];

/**
 * The names of the columns in the reports of the systems (normalized, without spaces), the first that is found is
 * used. The exports aren't documented column by column, so the names are wide (Swedish and English).
 */
const csvColumnNames: Record<AccountingColumn, string[]> = {
  voucher: [
    'vernr',
    'verifikationsnummer',
    'verifikationsnr',
    'vernummer',
    'verifikatnummer',
    'verifikatnr',
    'verifikation',
    'verifikat',
    'ver',
    'vnr',
    'nr',
    'voucher',
    'vouchernumber',
    'journalentry',
    'number'
  ],
  date: [
    'bokforingsdatum',
    'verifikationsdatum',
    'verifikatdatum',
    'transaktionsdatum',
    'bokfdatum',
    'bokfortdatum',
    'datum',
    'date',
    'transactiondate',
    'registreringsdatum'
  ],
  account: ['konto', 'kontonr', 'kontonummer', 'kontoid', 'account', 'accountnumber', 'accountno'],
  accountName: ['benamning', 'kontonamn', 'kontobenamning', 'kontobeskrivning', 'accountname'],
  text: [
    'verifikationstext',
    'verifikationsbeskrivning',
    'verifikattext',
    'vertext',
    'beskrivning',
    'text',
    'titel',
    'rubrik',
    'description',
    'title'
  ],
  info: [
    'transaktionsinfo',
    'transaktionstext',
    'transaktionsbeskrivning',
    'radtext',
    'radbeskrivning',
    'specifikation',
    'kommentar',
    'info',
    'referens',
    'meddelande',
    'notering',
    'reference',
    'comment'
  ],
  debit: ['debet', 'debit'],
  credit: ['kredit', 'credit'],
  amount: ['belopp', 'summa', 'amount', 'beloppsek', 'beloppkr']
};

const normalizeHeader = (value: string) => normalizeText(value).replace(/ /g, '');

/** The columns found from the names of a header row */
export const headerColumns = (header: string[]) => {
  const names = header.map(normalizeHeader);
  const columns: Partial<Record<AccountingColumn, number>> = {};
  const used = new Set<number>();
  (Object.keys(csvColumnNames) as AccountingColumn[]).forEach(column => {
    for (const name of csvColumnNames[column]) {
      const index = names.findIndex((n, i) => n === name && !used.has(i));
      if (index >= 0) {
        columns[column] = index;
        used.add(index);
        return;
      }
    }
  });
  return columns;
};

/**
 * DEBIT: a signed amount as in SIE (debit positive, credit negative), the sign of the ledger. PAID: positive is paid in
 * (a list of the payments of one account, e.g. the bank).
 */
export type AmountSign = 'DEBIT' | 'PAID';

/** How the rows of a table are read: the header row and the column of each field */
export interface ITableMapping {
  /** The index of the header row (the data are the rows after it), null = no header (every row is data) */
  headerRow: number | null;
  columns: Partial<Record<AccountingColumn, number>>;
  amountSign: AmountSign;
}

/** A mapping that can't be read: no date, or neither debit and credit nor an amount */
export type TableMappingError = 'NoDate' | 'NoAmount';

export const tableMappingError = (mapping: ITableMapping): TableMappingError | undefined =>
  mapping.columns.date === undefined
    ? 'NoDate'
    : (mapping.columns.debit === undefined || mapping.columns.credit === undefined) &&
        mapping.columns.amount === undefined
      ? 'NoAmount'
      : undefined;

/** Debit and credit when both are mapped, else the signed amount */
const usesAmount = (mapping: ITableMapping) =>
  mapping.columns.debit === undefined || mapping.columns.credit === undefined;

/** The share of the values that are dates */
const dateShare = (rows: string[][], index: number) =>
  rows.length === 0 ? 0 : rows.filter(row => parseDate(row[index]) !== '').length / rows.length;

/**
 * The header row and the columns found from their names (in the first 30 rows), else no header and the date as the
 * first column where most values are dates (the rest is mapped by hand)
 */
export const guessTableMapping = (rows: string[][]): ITableMapping => {
  const headerRow = rows.slice(0, 30).findIndex(row => {
    const columns = headerColumns(row);
    return (
      columns.date !== undefined &&
      ((columns.debit !== undefined && columns.credit !== undefined) || columns.amount !== undefined)
    );
  });
  if (headerRow >= 0) {
    return { headerRow, columns: headerColumns(rows[headerRow]), amountSign: 'DEBIT' };
  }
  const sample = rows.slice(0, 50);
  const width = Math.max(0, ...sample.map(row => row.length));
  const date = Array.from({ length: width }, (_, i) => i).find(i => dateShare(sample, i) >= 0.5);
  return { headerRow: null, columns: date === undefined ? {} : { date }, amountSign: 'DEBIT' };
};

/** The mapping saved for the next file of the same system: the names of the columns with a header, else the indexes */
export interface ISavedTableMapping {
  separator?: CsvSeparator;
  hasHeader: boolean;
  columns: Partial<Record<AccountingColumn, string | number>>;
  amountSign: AmountSign;
}

export const saveTableMapping = (
  rows: string[][],
  mapping: ITableMapping,
  separator?: CsvSeparator
): ISavedTableMapping => {
  const header = mapping.headerRow === null ? undefined : rows[mapping.headerRow];
  const columns: ISavedTableMapping['columns'] = {};
  (Object.keys(mapping.columns) as AccountingColumn[]).forEach(column => {
    const index = mapping.columns[column];
    if (index === undefined) return;
    columns[column] = header ? normalizeHeader(header[index] ?? '') : index;
  });
  return { separator, hasHeader: !!header, columns, amountSign: mapping.amountSign };
};

/**
 * The saved mapping for the rows: with a header, the first of the first 30 rows that has all the saved names (the
 * columns may have moved); without, the same indexes when the rows are that wide. undefined when it doesn't fit.
 */
export const applySavedTableMapping = (rows: string[][], saved: ISavedTableMapping): ITableMapping | undefined => {
  const entries = Object.entries(saved.columns) as [AccountingColumn, string | number][];
  if (entries.length === 0) return undefined;
  let mapping: ITableMapping | undefined;
  if (saved.hasHeader) {
    const headerRow = rows.slice(0, 30).findIndex(row => {
      const names = row.map(normalizeHeader);
      return entries.every(([, name]) => typeof name === 'string' && name !== '' && names.includes(name));
    });
    if (headerRow < 0) return undefined;
    const names = rows[headerRow].map(normalizeHeader);
    const columns: ITableMapping['columns'] = {};
    entries.forEach(([column, name]) => (columns[column] = names.indexOf(name as string)));
    mapping = { headerRow, columns, amountSign: saved.amountSign };
  } else {
    const width = Math.max(0, ...rows.slice(0, 50).map(row => row.length));
    if (entries.some(([, index]) => typeof index !== 'number' || index >= width)) return undefined;
    mapping = { headerRow: null, columns: Object.fromEntries(entries), amountSign: saved.amountSign };
  }
  return tableMappingError(mapping) ? undefined : mapping;
};

/** The transactions of the rows after the header, a row without a valid date (a sum, a title) is skipped */
export const tableTransactions = (rows: string[][], mapping: ITableMapping): IAccountingFile => {
  const value = (row: string[], column: AccountingColumn) => {
    const index = mapping.columns[column];
    return index === undefined ? '' : (row[index] ?? '').trim();
  };
  const raw: IRawTransaction[] = [];
  const amountOnly = usesAmount(mapping);
  rows.slice(mapping.headerRow === null ? 0 : mapping.headerRow + 1).forEach(row => {
    const date = parseDate(value(row, 'date'));
    if (!date) return;
    // Without an account column: a report of one account (0000 is no class 1 account, paid in is the credit)
    const account = value(row, 'account') || '0000';
    let debit = parseAmount(value(row, 'debit'));
    let credit = parseAmount(value(row, 'credit'));
    if (amountOnly) {
      const amount = parseAmount(value(row, 'amount'));
      // Paid in is the debit of a class 1 account and the credit of the others
      const debitPositive = mapping.amountSign === 'DEBIT' ? amount : account.startsWith('1') ? amount : -amount;
      debit = debitPositive > 0 ? debitPositive : 0;
      credit = debitPositive < 0 ? -debitPositive : 0;
    } else if (debit < 0 || credit < 0) {
      // A negative debit is a credit (and the other way around)
      const net = debit - credit;
      debit = net > 0 ? net : 0;
      credit = net < 0 ? -net : 0;
    }
    if (debit === 0 && credit === 0) return;
    raw.push({
      date,
      voucher: value(row, 'voucher'),
      account,
      accountName: value(row, 'accountName'),
      text: value(row, 'text'),
      info: value(row, 'info'),
      debit,
      credit
    });
  });
  const transactions = toTransactions(raw, new Map());
  return { format: 'CSV', transactions, accounts: accountsOf(transactions) };
};

export type AccountingFileErrorReason = 'NoHeader' | 'NoTransactions' | 'OldExcel' | 'EmptyZip';

export class AccountingFileError extends Error {
  constructor(readonly reason: AccountingFileErrorReason) {
    super(reason);
  }
}

/** A report with a header row in the first 30 rows: a date and debit/credit or an amount */
export const parseCsv = (text: string): IAccountingFile => {
  const rows = parseCsvRows(text);
  const mapping = guessTableMapping(rows);
  if (mapping.headerRow === null || tableMappingError(mapping)) {
    throw new AccountingFileError('NoHeader');
  }
  return tableTransactions(rows, mapping);
};

/** A SIE file starts with #FLAGGA (or another # line), anything else is read as a CSV report */
export const isSie = (bytes: Uint8Array) => {
  const start = new TextDecoder('ascii').decode(bytes.subarray(0, 2000));
  return /^\uFEFF?\s*#[A-Z]+/.test(start) && /#(FLAGGA|SIETYP|VER|KONTO)\b/.test(start);
};

/** Throws AccountingFileError('NoHeader' or 'NoTransactions') when it can't be read */
export const parseAccountingFile = (bytes: Uint8Array): IAccountingFile => {
  const sie = isSie(bytes);
  const text = decodeAccountingText(bytes, sie);
  const file = sie ? parseSie(text) : parseCsv(text);
  if (file.transactions.length === 0) {
    throw new AccountingFileError('NoTransactions');
  }
  return file;
};

/** A table to map: the text of a CSV/TSV (split with the chosen separator) or the rows of an Excel sheet */
export interface IAccountingTable {
  kind: 'TEXT' | 'EXCEL';
  /** TEXT: the decoded text */
  text: string;
  /** TEXT: the separator found in the text */
  separator: CsvSeparator;
  /** EXCEL: the rows of the first sheet */
  rows: string[][];
}

/** A SIE file is read as it is, a table is mapped first (the header row and the columns) */
export type AccountingSource = { kind: 'SIE'; file: IAccountingFile } | { kind: 'TABLE'; table: IAccountingTable };

/** The rows of the table, a text split with the separator */
export const accountingTableRows = (table: IAccountingTable, separator: CsvSeparator = table.separator) =>
  table.kind === 'EXCEL' ? table.rows : parseCsvRows(table.text, separator);

const startsWith = (bytes: Uint8Array, start: number[]) => start.every((b, i) => bytes[i] === b);
const zipStart = [0x50, 0x4b, 0x03, 0x04];
/** An old Excel file (.xls, BIFF in an OLE container) */
const oleStart = [0xd0, 0xcf, 0x11, 0xe0];

const xmlDocument = (text: string) => new DOMParser().parseFromString(text, 'application/xml');
const elements = (parent: Document | Element, name: string) => Array.from(parent.getElementsByTagName(name));

/** The built in number formats of Excel that are dates */
const excelDateFormats = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** An Excel date (days since 1899-12-30) as YYYY-MM-DD */
export const excelDate = (serial: number) =>
  new Date(Math.round((serial - 25569) * 86400000)).toISOString().substring(0, 10);

/** The column of a cell reference, "C12" → 2 */
const cellColumn = (reference: string) => {
  const letters = /^[A-Z]+/.exec(reference)?.[0] ?? '';
  return letters.split('').reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
};

/** The first sheet of an .xlsx as text rows, the dates as YYYY-MM-DD */
export const readXlsx = async (zip: JSZip): Promise<string[][]> => {
  const read = async (path: string) => (await zip.file(path)?.async('string')) ?? '';
  const workbook = xmlDocument(await read('xl/workbook.xml'));
  const firstSheet = elements(workbook, 'sheet')[0];
  const relationId =
    firstSheet?.getAttribute('r:id') ??
    firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const relations = xmlDocument(await read('xl/_rels/workbook.xml.rels'));
  const target = elements(relations, 'Relationship')
    .find(r => r.getAttribute('Id') === relationId)
    ?.getAttribute('Target');
  const sheetPath = target
    ? target.startsWith('/')
      ? target.substring(1)
      : `xl/${target}`
    : 'xl/worksheets/sheet1.xml';
  const sharedStrings = elements(xmlDocument(await read('xl/sharedStrings.xml')), 'si').map(si =>
    elements(si, 't')
      .map(t => t.textContent ?? '')
      .join('')
  );
  // The styles that are dates: a built in date format or a custom format with d, m or y (not in quotes or [])
  const styles = xmlDocument(await read('xl/styles.xml'));
  const customDates = new Set(
    elements(styles, 'numFmt')
      .filter(f =>
        /[dmy]/i.test((f.getAttribute('formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]/g, '').replace(/[hs]/gi, ''))
      )
      .map(f => Number(f.getAttribute('numFmtId')))
  );
  const cellXfs = elements(styles, 'cellXfs')[0];
  const dateStyles = (cellXfs ? elements(cellXfs, 'xf') : []).map(xf => {
    const id = Number(xf.getAttribute('numFmtId') ?? 0);
    return excelDateFormats.has(id) || customDates.has(id);
  });
  const sheet = xmlDocument(await read(sheetPath));
  return elements(sheet, 'row').map(row => {
    const cells: string[] = [];
    elements(row, 'c').forEach((cell, i) => {
      const reference = cell.getAttribute('r');
      const index = reference ? cellColumn(reference) : i;
      const type = cell.getAttribute('t');
      const value = elements(cell, 'v')[0]?.textContent ?? '';
      let text: string;
      if (type === 's') text = sharedStrings[Number(value)] ?? '';
      else if (type === 'inlineStr')
        text = elements(cell, 't')
          .map(t => t.textContent ?? '')
          .join('');
      else if (type === 'b') text = value === '1' ? 'TRUE' : 'FALSE';
      else if (!type || type === 'n') {
        const number = Number(value);
        text = value !== '' && dateStyles[Number(cell.getAttribute('s') ?? 0)] ? excelDate(number) : value;
      } else text = value;
      while (cells.length < index) cells.push('');
      cells[index] = text;
    });
    return cells;
  });
};

/** An "Excel" file that is an HTML table (old web exports): the rows of the first table with rows */
export const readHtmlTable = (text: string): string[][] => {
  const document = new DOMParser().parseFromString(text, 'text/html');
  const table = Array.from(document.querySelectorAll('table')).find(t => t.querySelectorAll('tr').length > 1);
  return table
    ? Array.from(table.querySelectorAll('tr')).map(tr =>
        Array.from(tr.querySelectorAll('th,td')).map(cell => (cell.textContent ?? '').replace(/\s+/g, ' ').trim())
      )
    : [];
};

const sieSource = (bytes: Uint8Array): AccountingSource => {
  const file = parseSie(decodeAccountingText(bytes, true));
  if (file.transactions.length === 0) throw new AccountingFileError('NoTransactions');
  return { kind: 'SIE', file };
};

const textSource = (text: string): AccountingSource => {
  const trimmed = text.trimStart();
  if (/^<(!doctype html|html|table|\?xml)/i.test(trimmed) && /<table/i.test(trimmed)) {
    return { kind: 'TABLE', table: { kind: 'EXCEL', text: '', separator: '\t', rows: readHtmlTable(text) } };
  }
  return { kind: 'TABLE', table: { kind: 'TEXT', text, separator: csvSeparator(text), rows: [] } };
};

/**
 * The file from the accounting system: SIE, a text table (CSV, TSV, txt, an HTML table as .xls), .xlsx, or a zip with
 * one of them (the SIE file first, e.g. the company export of Spiris). Throws AccountingFileError.
 */
export const readAccountingFile = async (bytes: Uint8Array): Promise<AccountingSource> => {
  if (startsWith(bytes, oleStart)) throw new AccountingFileError('OldExcel');
  if (startsWith(bytes, zipStart)) {
    const zip = await JSZip.loadAsync(bytes);
    if (zip.file('xl/workbook.xml')) {
      return { kind: 'TABLE', table: { kind: 'EXCEL', text: '', separator: '\t', rows: await readXlsx(zip) } };
    }
    const files = Object.values(zip.files).filter(f => !f.dir);
    const sie = files.find(f => /\.(se|si|sie)$/i.test(f.name));
    if (sie) return sieSource(await sie.async('uint8array'));
    const table = files.find(f => /\.(csv|tsv|txt|skv|xlsx)$/i.test(f.name));
    if (table) return readAccountingFile(await table.async('uint8array'));
    throw new AccountingFileError('EmptyZip');
  }
  if (isSie(bytes)) return sieSource(bytes);
  return textSource(decodeAccountingText(bytes, false));
};
