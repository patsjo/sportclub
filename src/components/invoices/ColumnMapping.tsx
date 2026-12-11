import { Alert, Card, Col, Row, Select, Table, Tag, Typography } from 'antd';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccountingColumn,
  accountingColumns,
  AmountSign,
  CsvSeparator,
  csvSeparators,
  headerColumns,
  ITableMapping,
  TableMappingError
} from '../../utils/accountingImport';

/** The rows shown in the preview and used for the examples of the columns */
const PREVIEW_ROWS = 5;
/** The header row can be one of the first rows (a report often has a title above it) */
const HEADER_ROWS = 30;

const separatorNames: Record<CsvSeparator, string> = { '\t': 'Tab', ';': ';', ',': ',' };

/** "A", "B", ... "AA" */
const columnLetter = (index: number): string =>
  (index >= 26 ? columnLetter(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));

const short = (value: string, length = 28) => (value.length > length ? `${value.substring(0, length - 1)}…` : value);

interface IColumnMappingProps {
  rows: string[][];
  /** CSV/TSV/text, the separator can be changed (not Excel) */
  isText: boolean;
  separator: CsvSeparator;
  onSeparator: (separator: CsvSeparator) => void;
  mapping: ITableMapping;
  onMapping: (mapping: ITableMapping) => void;
  error?: TableMappingError;
  /** The transactions read with the mapping */
  transactions: number;
  /** The mapping is the one of the last import of the system */
  fromSaved: boolean;
  systemName: string;
}

/**
 * How a table from the accounting system is read: the separator, the header row (or none) and the column of each
 * field, with a preview. The exports of the systems differ and change, so every column can be chosen by hand. Saved
 * for the system when the file is used (the next file of the system gets the same mapping).
 */
const ColumnMapping = ({
  rows,
  isText,
  separator,
  onSeparator,
  mapping,
  onMapping,
  error,
  transactions,
  fromSaved,
  systemName
}: IColumnMappingProps) => {
  const { t } = useTranslation();
  const header = mapping.headerRow === null ? undefined : rows[mapping.headerRow];
  const dataRows = useMemo(
    () => rows.slice(mapping.headerRow === null ? 0 : mapping.headerRow + 1),
    [mapping.headerRow, rows]
  );
  const width = useMemo(
    () => Math.max(header?.length ?? 0, ...dataRows.slice(0, 50).map(row => row.length)),
    [dataRows, header]
  );
  const columnName = (index: number) =>
    header?.[index]?.trim() || t('invoices.ImportColumnNumber', { letter: columnLetter(index) });
  /** The first value of the column, as an example */
  const example = (index: number) =>
    dataRows
      .slice(0, 20)
      .find(row => row[index]?.trim())
      ?.[index]?.trim() ?? '';

  const columnOptions = Array.from({ length: width }, (_, index) => ({
    value: index,
    label: `${columnLetter(index)} · ${short(columnName(index), 24)}${example(index) ? ` (${short(example(index), 18)})` : ''}`
  }));

  const fieldOf = (index: number) =>
    accountingColumns
      .filter(column => mapping.columns[column] === index)
      .map(column => t(`invoices.ImportField${column}`));

  const setColumn = (column: AccountingColumn, index: number | undefined) => {
    const columns = { ...mapping.columns };
    // A column is one field, the field it had is cleared
    (Object.keys(columns) as AccountingColumn[]).forEach(c => {
      if (index !== undefined && columns[c] === index) delete columns[c];
    });
    if (index === undefined) delete columns[column];
    else columns[column] = index;
    onMapping({ ...mapping, columns });
  };

  const setHeaderRow = (headerRow: number | null) => {
    // The columns from the names of the new header row, when it has a date
    const named = headerRow === null ? undefined : headerColumns(rows[headerRow]);
    onMapping({ ...mapping, headerRow, columns: named?.date !== undefined ? named : mapping.columns });
  };

  const usesAmount = mapping.columns.debit === undefined || mapping.columns.credit === undefined;

  return (
    <Card
      size="small"
      style={{ marginTop: 12 }}
      title={t('invoices.ImportColumns')}
      extra={fromSaved ? <Tag color="blue">{t('invoices.ImportColumnsSaved', { system: systemName })}</Tag> : null}
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
        {t('invoices.ImportColumnsInfo', { system: systemName })}
      </Typography.Paragraph>
      <Row gutter={[12, 8]}>
        {isText ? (
          <Col xs={24} sm={8} md={6}>
            <Typography.Text strong>{t('invoices.ImportSeparator')}</Typography.Text>
            <Select<CsvSeparator>
              style={{ width: '100%' }}
              value={separator}
              options={csvSeparators.map(value => ({ value, label: separatorNames[value] }))}
              onChange={onSeparator}
            />
          </Col>
        ) : null}
        <Col xs={24} sm={16} md={isText ? 18 : 24}>
          <Typography.Text strong>{t('invoices.ImportHeaderRow')}</Typography.Text>
          <Select<number>
            style={{ width: '100%' }}
            value={mapping.headerRow ?? -1}
            options={[
              { value: -1, label: t('invoices.ImportNoHeaderRow') },
              ...rows.slice(0, HEADER_ROWS).map((row, index) => ({
                value: index,
                label: t('invoices.ImportHeaderRowN', {
                  row: index + 1,
                  values: short(row.filter(v => v.trim()).join(', '), 80),
                  interpolation: { escapeValue: false }
                })
              }))
            ]}
            onChange={value => setHeaderRow(value < 0 ? null : value)}
          />
        </Col>
        {accountingColumns.map(column => (
          <Col key={column} xs={24} sm={12} md={8}>
            <Typography.Text strong={column === 'date'}>
              {t(`invoices.ImportField${column}`)}
              {column === 'date' ? ' *' : ''}
            </Typography.Text>
            <Select<number>
              allowClear
              style={{ width: '100%' }}
              placeholder={t('invoices.ImportColumnNone')}
              value={mapping.columns[column]}
              options={columnOptions}
              status={
                (column === 'date' && error === 'NoDate') ||
                (error === 'NoAmount' && (column === 'amount' || column === 'debit' || column === 'credit'))
                  ? 'error'
                  : undefined
              }
              onChange={value => setColumn(column, value)}
            />
          </Col>
        ))}
        {usesAmount && mapping.columns.amount !== undefined ? (
          <Col xs={24} md={16}>
            <Typography.Text strong>{t('invoices.ImportAmountSign')}</Typography.Text>
            <Select<AmountSign>
              style={{ width: '100%' }}
              value={mapping.amountSign}
              options={(['DEBIT', 'PAID'] as AmountSign[]).map(value => ({
                value,
                label: t(`invoices.ImportAmountSign${value}`)
              }))}
              onChange={amountSign => onMapping({ ...mapping, amountSign })}
            />
          </Col>
        ) : null}
      </Row>
      {error ? (
        <Alert showIcon type="error" style={{ marginTop: 8 }} title={t(`invoices.ImportMapping${error}`)} />
      ) : transactions === 0 ? (
        <Alert showIcon type="warning" style={{ marginTop: 8 }} title={t('invoices.ImportMappingNoRows')} />
      ) : null}
      <Table<{ key: number; values: string[] }>
        size="small"
        style={{ marginTop: 8 }}
        pagination={false}
        scroll={{ x: true }}
        dataSource={dataRows.slice(0, PREVIEW_ROWS).map((values, key) => ({ key, values }))}
        columns={Array.from({ length: width }, (_, index) => ({
          key: index,
          className: 'table-cell-nowrap',
          // In a div, antd gives the title a ref (a warning for a fragment)
          title: (
            <div>
              <div style={{ fontWeight: 400, fontSize: 12 }}>{short(columnName(index), 20)}</div>
              {fieldOf(index).map(field => (
                <Tag key={field} color="blue" style={{ marginInlineEnd: 0 }}>
                  {field}
                </Tag>
              ))}
            </div>
          ),
          render: (_: unknown, row: { values: string[] }) => short(row.values[index] ?? '', 30)
        }))}
      />
    </Card>
  );
};

export default ColumnMapping;
