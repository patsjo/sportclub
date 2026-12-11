import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  accountingTableRows,
  applySavedTableMapping,
  decodeAccountingText,
  decodeCp437,
  excelDate,
  guessTableMapping,
  isSie,
  parseAccountingFile,
  parseAmount,
  parseCsv,
  parseCsvRows,
  parseDate,
  parseSie,
  readAccountingFile,
  readHtmlTable,
  saveTableMapping,
  sieFields,
  splitPayerMessage,
  tableMappingError,
  tableTransactions
} from './accountingImport';

/** Windows-1252 bytes of a text with only Latin-1 characters */
const latin1 = (text: string) => Uint8Array.from([...text].map(c => c.charCodeAt(0)));

const fortnoxReport = [
  'Vernr\tBokföringsdatum\tRegistreringsdatum\tKonto\tBenämning\tKs\tProjnr\tVerifikationstext\tTransaktionsinfo\tDebet\tKredit',
  'A935\t2026-11-06\t2026-11-07\t1931\tSparbanken Eken Företagskonto\t\t\tSwish 261101-08\t\t9655\t',
  'A935\t2026-11-06\t2026-11-07\t3013\tTävlingsavgifter Orions löpare\t18\t\tSwish 261101-08\tYlvar Emanuelsson\t\t120',
  'A935\t2026-11-06\t2026-11-07\t3013\tTävlingsavgifter Orions löpare\t18\t\tSwish 261101-08\tERIK OSCARSSON\t\t90',
  'A935\t2026-11-06\t2026-11-07\t3013\tTävlingsavgifter Orions löpare\t18\t\tSwish 261101-08\tERIK OSCARSSON\t\t90',
  'A926\t2026-11-03\t2026-11-04\t3013\tTävlingsavgifter Orions löpare\t18\t\tSVEN JOHANSSON / tävl avg 2026 fam sven johansson\tSven Johansson\t\t5517',
  'A936\t2026-11-09\t2026-11-10\t3013\tTävlingsavgifter Orions löpare\t18\t\tSM, medel fältmåltid avdrag\tEmma Emilsson\t250\t',
  'A100\t2026-11-12\t2026-11-12\t3013\tTävlingsavgifter Orions löpare\t18\t\tJimmie Bärtfors / Tävlingsavgifter\tJimmie Bärtfors\t\t1 893,50'
].join('\r\n');

describe('accountingImport', () => {
  it('parses amounts and dates', () => {
    expect(parseAmount('772,5')).toBe(772.5);
    expect(parseAmount('1 893,50')).toBe(1893.5);
    expect(parseAmount('1.234,50')).toBe(1234.5);
    expect(parseAmount('1,234.50')).toBe(1234.5);
    expect(parseAmount('-250')).toBe(-250);
    expect(parseAmount('(250)')).toBe(-250);
    expect(parseAmount('')).toBe(0);
    expect(parseDate('20261106')).toBe('2026-11-06');
    expect(parseDate('2026-11-06 12:00')).toBe('2026-11-06');
    expect(parseDate('6.11.2026')).toBe('2026-11-06');
    expect(parseDate('Summa')).toBe('');
  });

  it('splits the payer and the message', () => {
    expect(splitPayerMessage('Magnus Tilert / Täv.avg 2026, Fam. Ninni Tilert')).toEqual({
      payer: 'Magnus Tilert',
      message: 'Täv.avg 2026, Fam. Ninni Tilert'
    });
    expect(splitPayerMessage('Swish 261101-08')).toEqual({ payer: '', message: '' });
    expect(splitPayerMessage('9160219-9160219')).toEqual({ payer: '', message: '' });
    expect(splitPayerMessage('Tävlingsavgifter från skuldkonto')).toEqual({
      payer: '',
      message: 'Tävlingsavgifter från skuldkonto'
    });
  });

  it('reads the Fortnox report (Windows-1252, tab separated)', () => {
    const file = parseAccountingFile(latin1(fortnoxReport));
    expect(file.format).toBe('CSV');
    expect(file.transactions).toHaveLength(7);
    const [bank, swish, erik1, erik2, sven, correction, jimmie] = file.transactions;
    // The bank account: the debit is paid in
    expect(bank.amount).toBe(9655);
    expect(bank.accountName).toBe('Sparbanken Eken Företagskonto');
    expect(swish).toMatchObject({
      voucher: 'A935',
      account: '3013',
      info: 'Ylvar Emanuelsson',
      amount: 120,
      message: ''
    });
    expect(erik1.amount + erik2.amount).toBe(180);
    expect(sven).toMatchObject({ payer: 'SVEN JOHANSSON', message: 'tävl avg 2026 fam sven johansson', amount: 5517 });
    // A debit of the income account is negative
    expect(correction.amount).toBe(-250);
    expect(jimmie.amount).toBe(1893.5);
    expect(file.accounts.map(a => [a.account, a.numberOf])).toEqual([
      ['1931', 1],
      ['3013', 5]
    ]);
  });

  it('reads a semicolon CSV with a signed amount and no account', () => {
    const file = parseCsv(
      'Rapport\r\nDatum;Ver.nr;Beskrivning;Belopp\r\n2026-11-06;12;"Anna / Täv.avg; 2026";-450,00\r\nSumma;;;-450\r\n'
    );
    expect(file.transactions).toHaveLength(1);
    expect(file.transactions[0]).toMatchObject({ account: '0000', voucher: '12', payer: 'Anna', amount: 450 });
  });

  it('reads quoted CSV fields', () => {
    expect(parseCsvRows('a,"b,""c""",d\n"e\nf",g', ',')).toEqual([
      ['a', 'b,"c"', 'd'],
      ['e\nf', 'g']
    ]);
  });

  it('reads SIE 4', () => {
    const sie = [
      '#FLAGGA 0',
      '#FORMAT PC8',
      '#SIETYP 4',
      '#KONTO 3013 "Tävlingsavgifter"',
      '#KONTO 1930 "Bank"',
      '#VER A 935 20261106 "Swish 261101-08" 20261107',
      '{',
      '   #TRANS 1930 {} 210.00',
      '   #TRANS 3013 {"1" "18"} -120.00 "" "Ylvar Emanuelsson"',
      '   #TRANS 3013 {} -90.00 20261105 "ERIK \\"E\\" OSCARSSON"',
      '}',
      '#VER B 7 20261110 "Ninni Tilert / Täv.avg 2026, Fam. Ninni Tilert"',
      '{',
      '   #BTRANS 3013 {} -1.00',
      '   #RTRANS 3013 {} -500.00',
      '   #TRANS 3013 {} -500.00',
      '}'
    ].join('\r\n');
    expect(isSie(latin1(sie))).toBe(true);
    const file = parseSie(sie);
    expect(file.transactions.map(t => [t.voucher, t.account, t.date, t.info, t.amount])).toEqual([
      ['A935', '1930', '2026-11-06', '', 210],
      ['A935', '3013', '2026-11-06', 'Ylvar Emanuelsson', 120],
      ['A935', '3013', '2026-11-05', 'ERIK "E" OSCARSSON', 90],
      ['B7', '3013', '2026-11-10', '', 500]
    ]);
    expect(file.transactions[1].accountName).toBe('Tävlingsavgifter');
    expect(file.transactions[3]).toMatchObject({ payer: 'Ninni Tilert', message: 'Täv.avg 2026, Fam. Ninni Tilert' });
  });

  it('splits SIE fields', () => {
    expect(sieFields('#TRANS 3013 {1 "18"} -120.00 "" "A B"')).toEqual([
      '#TRANS',
      '3013',
      '{1 "18"}',
      '-120.00',
      '',
      'A B'
    ]);
  });

  it('decodes CP437 and Windows-1252 SIE files', () => {
    // "Tävling" in CP437 (ä = 0x84) and in Windows-1252 (ä = 0xE4)
    const dos = Uint8Array.from([0x54, 0x84, 0x76, 0x6c, 0x69, 0x6e, 0x67]);
    expect(decodeCp437(dos)).toBe('Tävling');
    expect(decodeCp437(Uint8Array.from({ length: 128 }, (_, i) => 128 + i))).toHaveLength(128);
    expect(decodeAccountingText(dos, true)).toBe('Tävling');
    expect(decodeAccountingText(latin1('Tävling'), true)).toBe('Tävling');
    expect(decodeAccountingText(new TextEncoder().encode('Tävling'), false)).toBe('Tävling');
  });

  it('tells when the file has no header', () => {
    expect(() => parseAccountingFile(latin1('a;b\n1;2'))).toThrow('NoHeader');
  });
});

describe('mapping the columns of a table', () => {
  // No header row: date, voucher, text, amount (paid in is positive)
  const rows = [
    ['2026-11-06', 'V12', 'Anna Svensson / Täv.avg 2026', '450,00'],
    ['2026-11-07', 'V13', 'Bo Ek', '-100'],
    ['Summa', '', '', '350']
  ];

  it('finds the date of a table without header, the rest is mapped by hand', () => {
    const mapping = guessTableMapping(rows);
    expect(mapping).toEqual({ headerRow: null, columns: { date: 0 }, amountSign: 'DEBIT' });
    expect(tableMappingError(mapping)).toBe('NoAmount');
  });

  it('reads the rows with the sign of the amount', () => {
    const mapping = {
      headerRow: null,
      columns: { date: 0, voucher: 1, text: 2, amount: 3 },
      amountSign: 'PAID' as const
    };
    const file = tableTransactions(rows, mapping);
    expect(file.transactions.map(tx => [tx.voucher, tx.amount, tx.payer])).toEqual([
      ['V12', 450, 'Anna Svensson'],
      ['V13', -100, '']
    ]);
    // As SIE: the credit (negative) is paid in on an income account
    expect(tableTransactions(rows, { ...mapping, amountSign: 'DEBIT' }).transactions[0].amount).toBe(-450);
  });

  it('remembers the indexes without a header', () => {
    const mapping = { headerRow: null, columns: { date: 0, amount: 3 }, amountSign: 'PAID' as const };
    const saved = saveTableMapping(rows, mapping, ';');
    expect(saved).toEqual({ separator: ';', hasHeader: false, columns: { date: 0, amount: 3 }, amountSign: 'PAID' });
    expect(applySavedTableMapping(rows, saved)).toEqual(mapping);
    expect(applySavedTableMapping([['2026-11-06', '1']], saved)).toBeUndefined();
  });

  it('remembers the names of the columns with a header, also when they have moved', () => {
    const first = [['Export'], ['Datum', 'Belopp', 'Betalare'], ['2026-11-06', '450', 'Anna']];
    const mapping = { headerRow: 1, columns: { date: 0, amount: 1, info: 2 }, amountSign: 'DEBIT' as const };
    const saved = saveTableMapping(first, mapping);
    expect(saved.columns).toEqual({ date: 'datum', amount: 'belopp', info: 'betalare' });
    const next = [
      ['Betalare', 'Datum', 'Belopp'],
      ['Bo', '2026-11-07', '100']
    ];
    expect(applySavedTableMapping(next, saved)).toEqual({
      headerRow: 0,
      columns: { info: 0, date: 1, amount: 2 },
      amountSign: 'DEBIT'
    });
    expect(applySavedTableMapping([['Datum', 'Summa']], saved)).toBeUndefined();
  });

  it('moves a negative debit to the credit and skips empty rows', () => {
    const table = [
      ['Datum', 'Konto', 'Debet', 'Kredit'],
      ['2026-11-06', '3013', '-120', ''],
      ['2026-11-06', '3013', '', ''],
      ['2026-11-06', '1930', '120', '']
    ];
    const file = tableTransactions(table, guessTableMapping(table));
    expect(file.transactions.map(tx => [tx.account, tx.debit, tx.credit, tx.amount])).toEqual([
      ['3013', 0, 120, 120],
      ['1930', 120, 0, 120]
    ]);
  });
});

describe('reading the files of the systems', () => {
  const xlsx = async () => {
    const zip = new JSZip();
    zip.file(
      'xl/workbook.xml',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Huvudbok" sheetId="1" r:id="rId1"/></sheets></workbook>'
    );
    zip.file(
      'xl/_rels/workbook.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet7.xml"/></Relationships>'
    );
    zip.file(
      'xl/sharedStrings.xml',
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Datum</t></si><si><t>Ver</t></si><si><t>Belopp</t></si><si><r><t>Anna / </t></r><r><t>Täv.avg</t></r></si></sst>'
    );
    zip.file(
      'xl/styles.xml',
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>'
    );
    zip.file(
      'xl/worksheets/sheet7.xml',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c></row>' +
        '<row r="2"><c r="A2" s="1"><v>46332</v></c><c r="B2" t="inlineStr"><is><t>A12</t></is></c><c r="C2" t="s"><v>3</v></c><c r="D2"><v>-450.5</v></c></row>' +
        '</sheetData></worksheet>'
    );
    return zip.generateAsync({ type: 'uint8array' });
  };

  it('converts Excel dates', () => {
    expect(excelDate(46332)).toBe('2026-11-06');
  });

  it('reads the first sheet of an xlsx with dates, shared and inline strings', async () => {
    const source = await readAccountingFile(await xlsx());
    expect(source.kind).toBe('TABLE');
    if (source.kind !== 'TABLE') return;
    const rows = accountingTableRows(source.table);
    expect(rows).toEqual([
      ['Datum', 'Ver', '', 'Belopp'],
      ['2026-11-06', 'A12', 'Anna / Täv.avg', '-450.5']
    ]);
    const file = tableTransactions(rows, guessTableMapping(rows));
    expect(file.transactions[0]).toMatchObject({ voucher: 'A12', amount: 450.5 });
  });

  it('reads an HTML table saved as .xls', async () => {
    const html =
      '<html><body><table><tr><th>Datum</th><th>Belopp</th></tr><tr><td>2026-11-06</td><td>1 200,00</td></tr></table></body></html>';
    expect(readHtmlTable(html)).toEqual([
      ['Datum', 'Belopp'],
      ['2026-11-06', '1 200,00']
    ]);
    const source = await readAccountingFile(new TextEncoder().encode(html));
    expect(source.kind === 'TABLE' && source.table.kind).toBe('EXCEL');
  });

  it('reads the SIE file of a zip (the company export of Spiris)', async () => {
    const zip = new JSZip();
    zip.file('Rapporter/Huvudbok.pdf', 'pdf');
    zip.file(
      'SIE/Foretag.se',
      '#FLAGGA 0\r\n#SIETYP 4\r\n#VER A 5 20261106 "Anna / Täv.avg"\r\n{\r\n#TRANS 1930 {} 300\r\n#TRANS 3013 {} -300\r\n}\r\n'
    );
    const source = await readAccountingFile(await zip.generateAsync({ type: 'uint8array' }));
    expect(source.kind).toBe('SIE');
    if (source.kind === 'SIE') expect(source.file.transactions).toHaveLength(2);
  });

  it('reads a TSV (Bokio) as a table with tab as the separator', async () => {
    const source = await readAccountingFile(
      new TextEncoder().encode('Datum\tTitel\tKonto\tDebet\tKredit\n2026-11-06\tAnna\t3013\t\t300\n')
    );
    expect(source.kind === 'TABLE' && source.table.separator).toBe('\t');
  });

  it('tells about the old Excel format and a zip without a file to read', async () => {
    await expect(readAccountingFile(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).rejects.toThrow('OldExcel');
    const zip = new JSZip();
    zip.file('a.pdf', 'pdf');
    await expect(readAccountingFile(await zip.generateAsync({ type: 'uint8array' }))).rejects.toThrow('EmptyZip');
  });
});
