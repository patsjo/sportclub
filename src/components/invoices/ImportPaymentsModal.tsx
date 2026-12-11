import { DeleteOutlined, InboxOutlined, MinusCircleOutlined, ScissorOutlined, SearchOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Checkbox,
  Collapse,
  DatePicker,
  Descriptions,
  Input,
  InputNumber,
  message,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Spin,
  Steps,
  Table,
  TableProps,
  Tag,
  Tooltip,
  Typography,
  Upload
} from 'antd';
import type { FilterDropdownProps, FilterValue, SortOrder } from 'antd/es/table/interface';
import dayjs from 'dayjs';
import { TFunction } from 'i18next';
import { observer } from 'mobx-react';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import {
  IInvoice,
  IInvoicePayer,
  IInvoiceRecipientsResponse,
  IPaymentImportInfoResponse,
  IRegisteredPayment,
  IRegisterPayment,
  IRegisterPaymentsRequest,
  IRegisterPaymentsResponse
} from '../../models/invoiceModel';
import {
  AccountingFileError,
  AccountingSource,
  accountingSystemNames,
  AccountingSystem,
  accountingSystems,
  accountingTableRows,
  applySavedTableMapping,
  CsvSeparator,
  guessTableMapping,
  IAccountingTransaction,
  ISavedTableMapping,
  ITableMapping,
  normalizeText,
  readAccountingFile,
  saveTableMapping,
  tableMappingError,
  tableTransactions
} from '../../utils/accountingImport';
import { PostJsonData } from '../../utils/api';
import { useMobxStore } from '../../utils/mobxStore';
import { useIsMobile } from '../../utils/useIsMobile';
import { useTableRowsThatFit } from '../../utils/useTableRowsThatFit';
import {
  findRegistered,
  IInvoiceMatch,
  IMarkedText,
  IMatchMarks,
  IMatchInvoice,
  matchLevel,
  MatchLevel,
  payerToSave,
  PaymentMatcher,
  recipientKey,
  WordMark
} from '../../utils/paymentMatching';
import { ScrollBodyModal } from '../styled/ScrollBodyModal';
import ColumnMapping from './ColumnMapping';
import { errorText, formatMoney, invoiceLeft, isClosed, roundMoney } from './invoiceHelper';

const systemStorageKey = 'invoicePaymentImportSystem';
/** The column mapping of the last table of each system (ISavedTableMapping), used for the next file */
const mappingStorageKey = 'invoicePaymentImportMappings';

const savedMappings = (): Partial<Record<AccountingSystem, ISavedTableMapping>> => {
  try {
    const saved = JSON.parse(localStorage.getItem(mappingStorageKey) ?? '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
};
/** The limit of the match to choose the payments in step 2 and whether it is used, as in the last import */
const limitStorageKey = 'invoicePaymentImportLimit';
/** Over the automatic mapping in step 3 (50 %), the orange ones below are chosen by hand */
const DEFAULT_LIMIT = 70;
interface ISavedLimit {
  limit: number;
  on: boolean;
}
const savedLimit = (): ISavedLimit => {
  try {
    const saved = JSON.parse(localStorage.getItem(limitStorageKey) ?? 'null');
    if (saved && typeof saved.limit === 'number' && saved.limit >= 0 && saved.limit <= 100)
      return { limit: saved.limit, on: saved.on !== false };
  } catch {
    // Not saved as it should, the default
  }
  return { limit: DEFAULT_LIMIT, on: true };
};
const saveLimit = (saved: ISavedLimit) => localStorage.setItem(limitStorageKey, JSON.stringify(saved));

/** The payments from this many days before the oldest unpaid invoice are shown from the start */
const DAYS_BEFORE_INVOICES = 45;

const levelColors: Record<MatchLevel, string> = { GREEN: '#52c41a', ORANGE: '#fa8c16', RED: '#f5222d' };

const BarTrack = styled.span`
  display: inline-block;
  width: 64px;
  height: 8px;
  border-radius: 4px;
  background: #f0f0f0;
  overflow: hidden;
  flex: none;
`;

const BarFill = styled.span<{ $percent: number; $color: string }>`
  display: block;
  height: 100%;
  width: ${({ $percent }) => $percent}%;
  background: ${({ $color }) => $color};
  border-radius: 4px;
`;

/** What of the payment is right for the invoice: green right, orange only for the family, red wrong */
const markColors: Record<WordMark, string> = { OK: '#d9f7be', PARTLY: '#ffe7ba', WRONG: '#ffccc7' };

const MarkSpan = styled.span<{ $mark: WordMark }>`
  background: ${({ $mark }) => markColors[$mark]};
  border-radius: 3px;
  padding: 0 2px;
  box-decoration-break: clone;
`;

/** The words of a text of the payment with their marks */
const Marked = ({ parts }: { parts: IMarkedText[] }) => (
  <>
    {parts.map((part, index) =>
      part.mark ? (
        <MarkSpan key={index} $mark={part.mark}>
          {part.text}
        </MarkSpan>
      ) : (
        <Fragment key={index}>{part.text}</Fragment>
      )
    )}
  </>
);

/** A name of the payment, marked when the marks have it */
const markedName = (name: string, marks: IMatchMarks | undefined) => {
  const parts = marks?.names.get(name.trim());
  return parts ? <Marked parts={parts} /> : name;
};

/** The steps and the search stay when the dialog body scrolls */
const StickyTop = styled.div`
  position: sticky;
  top: 0;
  z-index: 3;
  background: #fff;
`;

/**
 * The height of every row of the tables in step 2 and 3: two lines (a name and the message of the invoice) in a small
 * table with the marks (61 px measured). Rows of one line as high, so the rows that fit a page are the same on every page.
 */
const ROW_HEIGHT = 61;

/** The rows of the mapping in step 3: the payment (two lines) and the invoice and the amount to change */
const MAP_ROW_HEIGHT = 83;

// flow-root: the margin of the pagination stays inside, the height of the dialog is measured from it
const EvenRows = styled.div<{ $rowHeight: number }>`
  display: flow-root;
  .ant-table-tbody > tr.ant-table-row {
    height: ${({ $rowHeight }) => $rowHeight}px;
  }
`;

// antd gives the drop area height 100 %, the whole body of the dialog when its height is fixed
const UploadArea = styled.div`
  &&& .ant-upload-drag {
    height: auto;
  }
`;

const SmallText = styled(Typography.Text)`
  font-size: 12px;
`;

/** Why the name matched, in the tooltip of the match */
const nameMatchText = (match: IInvoiceMatch, t: TFunction) =>
  t(`invoices.ImportName${match.nameMatch}`, {
    name: match.matchedName ?? '',
    interpolation: { escapeValue: false }
  });

/** The match as a bar with the exact percent, the parts in the tooltip */
const MatchBar = ({ match, t }: { match: IInvoiceMatch | undefined; t: TFunction }) => {
  if (!match) return <Typography.Text type="secondary">–</Typography.Text>;
  const color = levelColors[matchLevel(match.score)];
  const percent = (value: number) => `${Math.round(value * 100)} %`;
  return (
    <Tooltip
      title={
        <>
          {match.message === null && match.amount === 0
            ? t('invoices.ImportMatchCorrection')
            : match.message === null
              ? t('invoices.ImportMatchNoMessage')
              : `${t('invoices.Message')} ${percent(match.message)}`}
          {match.message !== null || match.amount > 0 ? (
            <>
              <br />
              {t('invoices.ImportAmount')} {percent(match.amount)}
            </>
          ) : null}
          <br />
          {t('invoices.ImportNameMatch')} {percent(match.name)} ({nameMatchText(match, t)})
        </>
      }
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
        <BarTrack>
          <BarFill $percent={match.score} $color={color} />
        </BarTrack>
        <span style={{ minWidth: 40, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color, fontWeight: 600 }}>
          {match.score} %
        </span>
      </span>
    </Tooltip>
  );
};

/** A row of the bookkeeping, with the best invoice and the payments of the history when it is already registered */
interface ITxRow extends IAccountingTransaction {
  best?: IInvoiceMatch;
  /** Registered from the bookkeeping before (the voucher in the history) */
  registered?: IRegisteredPayment[];
  /** Maybe registered by hand or paid with Swish on the web */
  possible?: IRegisteredPayment;
}

type RowStatus = 'NEW' | 'POSSIBLE' | 'REGISTERED';
const rowStatus = (row: ITxRow): RowStatus => (row.registered ? 'REGISTERED' : row.possible ? 'POSSIBLE' : 'NEW');

/** A payment (or a part of a split one) mapped to an invoice in the third step */
interface IMapRow {
  rowKey: string;
  tx: IAccountingTransaction;
  /** 0 the payment, 1… the parts split from it */
  part: number;
  invoiceId?: number;
  amount: number | null;
  /** undefined = the default, a payer outside the family is saved */
  savePayer?: boolean;
}

type ColumnKey = 'score' | 'date' | 'voucher' | 'account' | 'text' | 'name' | 'amount' | 'invoice' | 'status';
type Filters = Partial<Record<ColumnKey, FilterValue | null>>;
interface ISort {
  key: ColumnKey;
  order: Exclude<SortOrder, null>;
}

/** The status after the payments of the import, NEGATIVE when more is corrected than paid */
type StatusAfter = 'UNPAID' | 'PARTLY_PAID' | 'PAID' | 'OVERPAID' | 'NEGATIVE';
const statusAfterColors: Record<StatusAfter, string> = {
  UNPAID: 'gold',
  PARTLY_PAID: 'orange',
  PAID: 'green',
  OVERPAID: 'blue',
  NEGATIVE: 'red'
};

/** Öresavrundning: at most this much left or paid too much is paid, as invoiceRounding() in php/include/invoices.php */
const INVOICE_ROUNDING = 0.5;

/** The same as invoiceStatusFromPaid in php/include/invoices.php */
const statusAfter = (invoice: IInvoice, paid: number): StatusAfter => {
  if (paid < -0.005) return 'NEGATIVE';
  const rounding = paid > 0.005 ? INVOICE_ROUNDING : 0;
  if (paid > invoice.total + rounding + 0.005) return 'OVERPAID';
  if (paid >= invoice.total - rounding - 0.005) return 'PAID';
  return paid > 0.005 ? 'PARTLY_PAID' : 'UNPAID';
};

/** The best invoice of a payment, chosen for one payment only (not for a correction) */
const invoiceKey = (row: ITxRow) => (row.best && row.amount > 0 ? row.best.invoiceId : undefined);

/** The name of the payment: the row text (Swish payer, the member) or the payer of the bank */
const txName = (tx: IAccountingTransaction) => tx.info || tx.payer;

/** A text filter in the column header */
const TextFilterDropdown = ({
  setSelectedKeys,
  selectedKeys,
  confirm,
  clearFilters,
  placeholder
}: FilterDropdownProps & { placeholder: string }) => (
  <div style={{ padding: 8 }}>
    <Input
      allowClear
      placeholder={placeholder}
      value={String(selectedKeys[0] ?? '')}
      style={{ width: 200, display: 'block' }}
      onChange={e => setSelectedKeys(e.target.value ? [e.target.value] : [])}
      onPressEnter={() => confirm()}
    />
    <Space style={{ marginTop: 8 }}>
      <Button size="small" type="primary" icon={<SearchOutlined />} onClick={() => confirm()}>
        OK
      </Button>
      <Button
        size="small"
        onClick={() => {
          clearFilters?.();
          confirm();
        }}
      >
        Reset
      </Button>
    </Space>
  </div>
);

const textFilterDropdown = (placeholder: string) => {
  const Dropdown = (props: FilterDropdownProps) => <TextFilterDropdown {...props} placeholder={placeholder} />;
  return Dropdown;
};

const textFilterIcon = (filtered: boolean) => <SearchOutlined style={{ color: filtered ? '#1677ff' : undefined }} />;

/** Each word must be found: a text, an amount, or a comparison (>500, <=90%, the match with %) */
const searchMatches = (row: ITxRow, words: string[], invoiceText: string) =>
  words.every(word => {
    const compare = /^([<>]=?)(\d+(?:[.,]\d+)?)(%?)$/.exec(word);
    if (compare) {
      const limit = Number(compare[2].replace(',', '.'));
      const value = compare[3] ? (row.best?.score ?? 0) : Math.abs(row.amount);
      switch (compare[1]) {
        case '>':
          return value > limit;
        case '>=':
          return value >= limit;
        case '<':
          return value < limit;
        default:
          return value <= limit;
      }
    }
    const text = normalizeText(word);
    if (!text) return true;
    return (
      normalizeText(
        [row.date, row.voucher, row.account, row.accountName, row.text, row.info, invoiceText].join(' ')
      ).includes(text) ||
      String(Math.abs(row.amount)).includes(text) ||
      Math.abs(row.amount).toFixed(2).replace('.', ',').includes(word)
    );
  });

interface IImportPaymentsModalProps {
  /** All invoices of the overview, the ones not cancelled or refunded can get payments */
  invoices: IInvoice[];
  invoicesUrl: string;
  /** The invoices changed by the payments */
  onSaved: (invoices: IInvoice[]) => void;
  onClose: () => void;
}

/**
 * Registers the payments of the invoices from an export of the accounting system, in four steps: the file, the
 * payments with the match of the best invoice (filtered and sorted), the invoice of each payment (filled in from the
 * match), and the summary that is saved.
 */
const ImportPaymentsModal = observer(({ invoices, invoicesUrl, onSaved, onClose }: IImportPaymentsModalProps) => {
  const { t } = useTranslation();
  const { sessionModel } = useMobxStore();
  const [step, setStep] = useState(0);
  const [system, setSystem] = useState<AccountingSystem>(() => {
    const saved = localStorage.getItem(systemStorageKey) as AccountingSystem | null;
    return saved && accountingSystems.includes(saved) ? saved : 'FORTNOX';
  });
  const [fileName, setFileName] = useState<string>();
  const [source, setSource] = useState<AccountingSource>();
  const [separator, setSeparator] = useState<CsvSeparator>('\t');
  const [mapping, setMapping] = useState<ITableMapping>();
  /** The mapping came from the last import of the system */
  const [mappingSaved, setMappingSaved] = useState(false);
  const [fileError, setFileError] = useState<string>();
  const [info, setInfo] = useState<IPaymentImportInfoResponse>();
  const [infoError, setInfoError] = useState<string>();
  const [people, setPeople] = useState<IInvoiceRecipientsResponse>();
  const [peopleError, setPeopleError] = useState<string>();
  const [bests, setBests] = useState<Map<number, IInvoiceMatch | undefined>>();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const [sort, setSort] = useState<ISort>({ key: 'score', order: 'descend' });
  /** The new payments shown with at least this match are chosen for step 3 (when limitOn) */
  const [modal, modalContextHolder] = Modal.useModal();
  const [limit, setLimit] = useState(() => savedLimit().limit);
  const [limitOn, setLimitOn] = useState(() => savedLimit().on);
  /** Chosen by hand: below the limit, or hidden by the filters */
  const [included, setIncluded] = useState<Set<number>>(new Set());
  /** Taken away by hand, also above the limit */
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [mapRows, setMapRows] = useState<IMapRow[]>([]);
  const [mapFilter, setMapFilter] = useState<'ALL' | 'MAPPED' | 'UNMAPPED'>('ALL');
  const [mapSearch, setMapSearch] = useState('');
  const [openRowKey, setOpenRowKey] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<IRegisterPaymentsResponse>();
  const [topElement, setTopElement] = useState<HTMLDivElement | null>(null);
  const [topHeight, setTopHeight] = useState(0);
  // As many rows as fit in the dialog (ScrollBodyModal: 40px above and below, 16px on a phone)
  const isMobile = useIsMobile();
  const { pageSize, tableRef } = useTableRowsThatFit({
    margin: isMobile ? 16 : 40,
    fallbackRowHeight: ROW_HEIGHT,
    // The rows of the mapping are high (three lines), a low window fits only a few
    minRows: 3,
    // The dialog keeps its height, only the screen changes it
    fixedDialog: true
  });

  useLayoutEffect(() => {
    const element = topElement;
    if (!element) return;
    setTopHeight(element.offsetHeight);
    const observer = new ResizeObserver(() => setTopHeight(element.offsetHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [topElement]);

  const loadInfo = useCallback(
    () =>
      PostJsonData<IPaymentImportInfoResponse>(
        invoicesUrl,
        { iType: 'PAYMENT_IMPORT_INFO' },
        true,
        sessionModel.authorizationHeader
      )
        .then(response => {
          setInfo(response);
          setInfoError(undefined);
        })
        .catch(e => setInfoError(errorText(e))),
    [invoicesUrl, sessionModel.authorizationHeader]
  );

  useEffect(() => {
    loadInfo();
    PostJsonData<IInvoiceRecipientsResponse>(
      invoicesUrl,
      { iType: 'RECIPIENTS' },
      true,
      sessionModel.authorizationHeader
    )
      .then(response => {
        setPeople(response);
        setPeopleError(undefined);
      })
      .catch(e => setPeopleError(errorText(e)));
  }, [invoicesUrl, loadInfo, sessionModel.authorizationHeader]);

  // A table is read with its mapping (the header row and the columns), a SIE file as it is
  const tableRows = useMemo(
    () => (source?.kind === 'TABLE' ? accountingTableRows(source.table, separator) : []),
    [separator, source]
  );
  const mappingError = mapping ? tableMappingError(mapping) : undefined;
  const file = useMemo(() => {
    if (source?.kind === 'SIE') return source.file;
    if (source?.kind !== 'TABLE' || !mapping || mappingError) return undefined;
    const table = tableTransactions(tableRows, mapping);
    return table.transactions.length > 0 ? table : undefined;
  }, [mapping, mappingError, source, tableRows]);

  /** The saved mapping of the system when it fits the rows, else the one found from the names of the columns */
  const mappingFor = (rows: string[][], forSystem: AccountingSystem) => {
    const saved = savedMappings()[forSystem];
    const fromSaved = saved ? applySavedTableMapping(rows, saved) : undefined;
    setMappingSaved(!!fromSaved);
    return fromSaved ?? guessTableMapping(rows);
  };

  const onSeparator = (value: CsvSeparator) => {
    if (source?.kind !== 'TABLE') return;
    setSeparator(value);
    setMapping(mappingFor(accountingTableRows(source.table, value), system));
  };

  const invoiceById = useMemo(() => new Map(invoices.map(i => [i.invoiceId, i])), [invoices]);

  // Ready when both are loaded or failed (the matching works without them, see the warnings)
  const loaded = (!!info || !!infoError) && (!!people || !!peopleError);
  const matcher = useMemo(() => {
    if (!loaded) return undefined;
    const matchInvoices: IMatchInvoice[] = invoices
      .filter(i => !isClosed(i))
      .map(i => ({
        invoiceId: i.invoiceId,
        recipientName: i.recipientName,
        message: i.message,
        userId: i.userId,
        competitorId: i.competitorId,
        familyId: i.familyId,
        invoiceDate: i.invoiceDate,
        total: i.total,
        left: invoiceLeft(i),
        paid: i.paidAmount
      }));
    return new PaymentMatcher(matchInvoices, {
      users: people?.users ?? [],
      families: people?.families ?? [],
      familyCompetitors: people?.familyCompetitors ?? [],
      payers: info?.payers ?? []
    });
  }, [info?.payers, invoices, loaded, people]);

  // The best invoice of every payment, after a moment so the spinner shows (a large file takes a second)
  useEffect(() => {
    setBests(undefined);
    if (!file || !matcher) return;
    // Longer for a table, the mapping may be changed again right away
    const timer = setTimeout(
      () => {
        setBests(new Map(file.transactions.map(tx => [tx.id, tx.amount !== 0 ? matcher.best(tx) : undefined])));
      },
      source?.kind === 'TABLE' ? 400 : 30
    );
    return () => clearTimeout(timer);
  }, [file, matcher, source?.kind]);

  // Already registered: found in the history of the invoices (nothing of an earlier export is saved)
  const registeredMatches = useMemo(
    () =>
      file && bests
        ? findRegistered(file.transactions, info?.registered ?? [], tx => bests.get(tx.id)?.invoiceId)
        : undefined,
    [bests, file, info?.registered]
  );

  const rows = useMemo(
    (): ITxRow[] =>
      (file?.transactions ?? [])
        .filter(tx => tx.amount !== 0)
        .map(tx => ({ ...tx, best: bests?.get(tx.id), ...registeredMatches?.get(tx.id) })),
    [bests, file, registeredMatches]
  );

  // From the start: the accounts with the most green matches (e.g. 3013) and the payments from a little before the
  // oldest unpaid invoice, not the ones already registered
  useEffect(() => {
    if (!bests || !file) return;
    const greens = new Map<string, number>();
    file.transactions.forEach(tx => {
      if ((bests.get(tx.id)?.score ?? 0) > 90) greens.set(tx.account, (greens.get(tx.account) ?? 0) + 1);
    });
    const most = Math.max(0, ...greens.values());
    const accounts = [...greens.entries()].filter(([, count]) => count >= most / 3).map(([account]) => account);
    const oldest = invoices
      .filter(i => i.status === 'UNPAID')
      .map(i => i.invoiceDate.substring(0, 10))
      .sort()[0];
    setFilters({
      account: accounts.length > 0 ? accounts : null,
      date: oldest ? [dayjs(oldest).subtract(DAYS_BEFORE_INVOICES, 'day').format('YYYY-MM-DD'), ''] : null,
      status: ['NEW', 'POSSIBLE']
    });
    setSort({ key: 'score', order: 'descend' });
  }, [bests, file, invoices]);

  const invoiceText = useCallback(
    (invoiceId: number | undefined) => {
      const invoice = invoiceId ? invoiceById.get(invoiceId) : undefined;
      // The tag "Familj" can be searched too
      return invoice
        ? `${invoice.recipientName} ${invoice.message}${invoice.familyId ? ` ${t('invoices.Family')}` : ''}`
        : '';
    },
    [invoiceById, t]
  );

  const filteredRows = useMemo(() => {
    const words = search
      .trim()
      .split(/\s+/)
      .filter(w => w.length > 0);
    const textFilter = (key: ColumnKey) => normalizeText(String(filters[key]?.[0] ?? ''));
    const voucherText = textFilter('voucher');
    const textText = textFilter('text');
    const nameText = textFilter('name');
    const invoiceTextFilter = textFilter('invoice');
    const [dateFrom, dateTo] = (filters.date ?? []).map(String);
    const filtered = rows.filter(
      row =>
        (!filters.account?.length || filters.account.includes(row.account)) &&
        (!dateFrom || row.date >= dateFrom) &&
        (!dateTo || row.date <= dateTo) &&
        (!filters.score?.length || filters.score.includes(matchLevel(row.best?.score ?? 0))) &&
        (!filters.amount?.length || filters.amount.includes(row.amount > 0 ? 'IN' : 'CORRECTION')) &&
        (!filters.status?.length || filters.status.includes(rowStatus(row))) &&
        (!voucherText || normalizeText(row.voucher).includes(voucherText)) &&
        (!textText || normalizeText(row.text).includes(textText)) &&
        (!nameText || normalizeText(`${row.info} ${row.payer}`).includes(nameText)) &&
        (!invoiceTextFilter || normalizeText(invoiceText(row.best?.invoiceId)).includes(invoiceTextFilter)) &&
        searchMatches(row, words, invoiceText(row.best?.invoiceId))
    );
    const compare = (a: ITxRow, b: ITxRow): number => {
      switch (sort.key) {
        case 'score':
          return (a.best?.score ?? -1) - (b.best?.score ?? -1);
        case 'date':
          return a.date.localeCompare(b.date);
        case 'voucher':
          return a.voucher.localeCompare(b.voucher, undefined, { numeric: true });
        case 'account':
          return a.account.localeCompare(b.account);
        case 'text':
          return a.text.localeCompare(b.text);
        case 'name':
          return txName(a).localeCompare(txName(b));
        case 'amount':
          return a.amount - b.amount;
        case 'invoice':
          return invoiceText(a.best?.invoiceId).localeCompare(invoiceText(b.best?.invoiceId));
        default:
          return rowStatus(a).localeCompare(rowStatus(b));
      }
    };
    return filtered.sort((a, b) => (sort.order === 'ascend' ? 1 : -1) * compare(a, b) || a.id - b.id);
  }, [filters, invoiceText, rows, search, sort]);

  const newRows = filteredRows.filter(row => !row.registered);

  // The payments for step 3: the new ones shown with a match from the limit (not the maybe registered), and the ones
  // chosen by hand, but not those taken away by hand
  const shownIds = useMemo(() => new Set(filteredRows.map(row => row.id)), [filteredRows]);
  const byLimit = useCallback(
    (row: ITxRow) =>
      limitOn && shownIds.has(row.id) && !row.registered && !row.possible && (row.best?.score ?? 0) >= limit,
    [limit, limitOn, shownIds]
  );
  // Each invoice is chosen for one payment only: the one chosen by hand, else the best match (the first on a tie).
  // Not a correction, it goes with a payment of the same invoice.
  const chosenIds = useMemo(() => {
    const better = (a: ITxRow, b: ITxRow) =>
      Number(included.has(a.id)) - Number(included.has(b.id)) ||
      (a.best?.score ?? 0) - (b.best?.score ?? 0) ||
      b.id - a.id;
    const ids = new Set<number>();
    const byInvoice = new Map<number, ITxRow>();
    rows
      .filter(row => !row.registered && !excluded.has(row.id) && (included.has(row.id) || byLimit(row)))
      .forEach(row => {
        const invoiceId = invoiceKey(row);
        if (invoiceId === undefined) {
          ids.add(row.id);
          return;
        }
        const other = byInvoice.get(invoiceId);
        if (!other || better(row, other) > 0) byInvoice.set(invoiceId, row);
      });
    byInvoice.forEach(row => ids.add(row.id));
    return ids;
  }, [byLimit, excluded, included, rows]);
  const isChosen = useCallback((row: ITxRow) => chosenIds.has(row.id), [chosenIds]);
  const chosenRows = useMemo(
    () => [...filteredRows.filter(isChosen), ...rows.filter(row => !shownIds.has(row.id) && isChosen(row))],
    [filteredRows, isChosen, rows, shownIds]
  );
  const addedByHand = chosenRows.filter(row => included.has(row.id)).length;
  const removedByHand = rows.filter(row => excluded.has(row.id) && byLimit(row)).length;
  const hiddenChosen = chosenRows.filter(row => !shownIds.has(row.id)).length;
  // Over the limit, but the invoice is chosen for a better payment
  const sameInvoice = rows.filter(row => byLimit(row) && !excluded.has(row.id) && !isChosen(row)).length;

  /** A payment chosen or taken away by hand */
  const choose = (row: ITxRow, chosen: boolean) => {
    setIncluded(old => {
      const next = new Set(old);
      if (chosen) next.add(row.id);
      else next.delete(row.id);
      return next;
    });
    setExcluded(old => {
      const next = new Set(old);
      if (!chosen && byLimit(row)) next.add(row.id);
      else next.delete(row.id);
      return next;
    });
  };

  /**
   * One payment chosen by hand: when its invoice is chosen for another payment, it replaces that one after a question
   * with the other payment and its match
   */
  const chooseOne = (row: ITxRow) => {
    const invoiceId = invoiceKey(row);
    const other =
      invoiceId === undefined
        ? undefined
        : rows.find(r => r.id !== row.id && isChosen(r) && invoiceKey(r) === invoiceId);
    if (!other) {
      choose(row, true);
      return;
    }
    const invoice = invoiceById.get(invoiceId as number);
    modal.confirm({
      title: t('invoices.ImportReplaceTitle', {
        name: invoice?.recipientName ?? '',
        interpolation: { escapeValue: false }
      }),
      width: 560,
      content: (
        <>
          <Typography.Paragraph>
            {t('invoices.ImportReplaceInfo', { score: row.best?.score ?? 0 })}
          </Typography.Paragraph>
          <Descriptions
            bordered
            size="small"
            column={1}
            items={[
              { key: 'score', label: t('invoices.ImportMatch'), children: <MatchBar match={other.best} t={t} /> },
              { key: 'date', label: t('invoices.ImportDate'), children: other.date },
              { key: 'voucher', label: t('invoices.ImportVoucher'), children: other.voucher },
              { key: 'name', label: t('invoices.ImportName'), children: txName(other) },
              { key: 'text', label: t('invoices.ImportText'), children: other.text },
              { key: 'amount', label: t('invoices.ImportBooked'), children: formatMoney(other.amount) },
              {
                key: 'invoice',
                label: t('invoices.ImportInvoice'),
                children: invoice ? `${invoice.recipientName}, ${invoice.message}` : ''
              }
            ]}
          />
        </>
      ),
      okText: t('invoices.ImportReplaceOk'),
      cancelText: t('common.Cancel'),
      onOk: () => {
        choose(row, true);
        // The other one by hand is taken away, one over the limit loses to the one chosen by hand
        if (included.has(other.id)) choose(other, false);
      }
    });
  };

  const resetChoices = () => {
    setIncluded(new Set());
    setExcluded(new Set());
  };

  const onLimit = (value: number | null) => {
    if (value === null) return;
    setLimit(value);
    saveLimit({ limit: value, on: limitOn });
  };

  const onLimitOn = (on: boolean) => {
    setLimitOn(on);
    saveLimit({ limit, on });
  };

  const onFile = async (upload: File) => {
    setFileName(upload.name);
    setSource(undefined);
    setMapping(undefined);
    setFileError(undefined);
    setMapRows([]);
    resetChoices();
    setResult(undefined);
    try {
      const read = await readAccountingFile(new Uint8Array(await upload.arrayBuffer()));
      if (read.kind === 'TABLE') {
        const saved = savedMappings()[system];
        const value = read.table.kind === 'TEXT' ? (saved?.separator ?? read.table.separator) : '\t';
        const rows = accountingTableRows(read.table, value);
        if (rows.length === 0) throw new AccountingFileError('NoTransactions');
        setSeparator(value);
        setMapping(mappingFor(rows, system));
      }
      setSource(read);
    } catch (e) {
      setFileError(
        e instanceof AccountingFileError ? t(`invoices.ImportFile${e.reason}`) : t('invoices.ImportFileUnreadable')
      );
    }
    // Not uploaded, read in the browser
    return false;
  };

  /** The mapping of the table is remembered for the next file of the system */
  const onFileDone = () => {
    if (source?.kind === 'TABLE' && mapping) {
      const saved = savedMappings();
      saved[system] = saveTableMapping(tableRows, mapping, source.table.kind === 'TEXT' ? separator : undefined);
      localStorage.setItem(mappingStorageKey, JSON.stringify(saved));
    }
    setStep(1);
  };

  /** The payments chosen in step 2, each with its invoice from the match */
  const goToMapping = () => {
    if (!matcher) return;
    // Not the ones that may be registered by hand or paid with Swish, they are mapped by hand
    const auto = matcher.autoMap(chosenRows.filter(row => !row.possible));
    setMapRows(old =>
      chosenRows.flatMap(tx => {
        const kept = old.filter(r => r.tx.id === tx.id);
        if (kept.length > 0) return kept;
        return [{ rowKey: String(tx.id), tx, part: 0, invoiceId: auto.get(tx.id)?.invoiceId, amount: tx.amount }];
      })
    );
    setMapFilter('ALL');
    setMapSearch('');
    setStep(2);
  };

  const updateRow = (rowKey: string, change: Partial<IMapRow>) =>
    setMapRows(old => old.map(r => (r.rowKey === rowKey ? { ...r, ...change } : r)));

  /** A part of the payment for another invoice, with what is left of the booked amount */
  const splitRow = (row: IMapRow) =>
    setMapRows(old => {
      const parts = old.filter(r => r.tx.id === row.tx.id);
      const part = Math.max(...parts.map(r => r.part)) + 1;
      const rest = roundMoney(row.tx.amount - parts.reduce((sum, r) => sum + (r.amount ?? 0), 0));
      const index = old.findIndex(r => r.rowKey === parts[parts.length - 1].rowKey);
      return [
        ...old.slice(0, index + 1),
        { rowKey: `${row.tx.id}-${part}`, tx: row.tx, part, amount: rest },
        ...old.slice(index + 1)
      ];
    });

  const matchOf = useCallback(
    (row: IMapRow) => (row.invoiceId && matcher ? matcher.matchWith(row.tx, row.invoiceId) : undefined),
    [matcher]
  );

  const mapped = mapRows.filter(r => r.invoiceId && r.amount);

  /** What is paid of each invoice after the payments mapped to it */
  const paidAfter = useMemo(() => {
    const paid = new Map<number, number>();
    mapped.forEach(r => {
      const invoice = invoiceById.get(r.invoiceId as number);
      if (!invoice) return;
      paid.set(invoice.invoiceId, roundMoney((paid.get(invoice.invoiceId) ?? invoice.paidAmount) + (r.amount ?? 0)));
    });
    return paid;
  }, [invoiceById, mapped]);

  /** The parts of a payment are more than the booked amount, or of the other sign */
  const partsError = useCallback(
    (tx: IAccountingTransaction) => {
      const parts = mapRows.filter(r => r.tx.id === tx.id);
      const sum = parts.reduce((s, r) => s + (r.amount ?? 0), 0);
      return (
        parts.some(r => r.amount !== null && r.amount !== 0 && Math.sign(r.amount) !== Math.sign(tx.amount)) ||
        Math.abs(sum) > Math.abs(tx.amount) + 0.005
      );
    },
    [mapRows]
  );

  const negativeInvoices = [...paidAfter.entries()].filter(([, paid]) => paid < -0.005).map(([id]) => id);
  const partsErrors = [...new Set(mapRows.filter(r => partsError(r.tx)).map(r => r.tx.id))];

  /** The payers outside the family to save, one per name and recipient */
  const payersToSave = useMemo(() => {
    const payers = new Map<string, IInvoicePayer & { invoiceId: number }>();
    mapped.forEach(r => {
      const invoice = invoiceById.get(r.invoiceId as number);
      const name = payerToSave(r.tx, matchOf(r));
      if (!invoice || !name || r.savePayer === false || info?.payersMissing) return;
      const payer = {
        payerName: name,
        userId: invoice.userId,
        competitorId: invoice.userId ? null : invoice.competitorId,
        familyId: invoice.userId || invoice.competitorId ? null : invoice.familyId,
        invoiceId: invoice.invoiceId
      };
      payers.set(`${normalizeText(name)}|${recipientKey(payer)}`, payer);
    });
    return [...payers.values()];
  }, [info?.payersMissing, invoiceById, mapped, matchOf]);

  const onSave = async () => {
    const payments: IRegisterPayment[] = mapped.map(r => ({
      invoiceId: r.invoiceId as number,
      amount: r.amount as number,
      date: r.tx.date,
      voucher: r.tx.voucher,
      payer: txName(r.tx)
    }));
    const request: IRegisterPaymentsRequest = {
      iType: 'REGISTER_PAYMENTS',
      source: system,
      payments,
      payers: payersToSave.map(({ payerName, userId, competitorId, familyId }) => ({
        payerName,
        userId,
        competitorId,
        familyId
      }))
    };
    setSaving(true);
    try {
      const response = await PostJsonData<IRegisterPaymentsResponse>(
        invoicesUrl,
        request,
        true,
        sessionModel.authorizationHeader,
        1
      );
      if (!response) return;
      setResult(response);
      onSaved(response.invoices);
      loadInfo();
    } catch (e) {
      message.error(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const deletePayer = async (payerId: number) => {
    try {
      await PostJsonData(invoicesUrl, { iType: 'DELETE_PAYER', payerId }, true, sessionModel.authorizationHeader, 1);
      loadInfo();
    } catch (e) {
      message.error(errorText(e));
    }
  };

  /** The recipient and the message of an invoice, what is left below */
  const invoiceCell = (invoiceId: number | undefined) => {
    const invoice = invoiceId ? invoiceById.get(invoiceId) : undefined;
    if (!invoice) return null;
    return (
      <>
        {invoice.recipientName}
        {invoice.familyId ? (
          <Tag color="purple" style={{ marginLeft: 6 }}>
            {t('invoices.Family')}
          </Tag>
        ) : null}
        <br />
        <SmallText type="secondary">
          {invoice.message} · {t('invoices.ImportLeft', { left: formatMoney(invoiceLeft(invoice)) })}
        </SmallText>
      </>
    );
  };

  /** Date, voucher and account, the name and the text of the payment */
  /** The marks of the payment for the invoice (what is right and wrong), none without an invoice */
  const marksFor = (tx: IAccountingTransaction, invoiceId: number | undefined) =>
    invoiceId === undefined ? undefined : matcher?.marks(tx, invoiceId);

  /** The payment in the third step, its name and text marked for the chosen invoice */
  const paymentCell = (tx: IAccountingTransaction, invoiceId: number | undefined) => {
    const marks = marksFor(tx, invoiceId);
    return (
      <>
        <span style={{ whiteSpace: 'nowrap' }}>
          {tx.date} · {tx.voucher || '–'} · {tx.account}
        </span>
        <br />
        <Typography.Text strong>{markedName(txName(tx), marks)}</Typography.Text>
        {tx.info && tx.payer && normalizeText(tx.info) !== normalizeText(tx.payer) ? (
          <SmallText type="secondary"> ({markedName(tx.payer, marks)})</SmallText>
        ) : null}
        <br />
        <SmallText type="secondary">{marks ? <Marked parts={marks.text} /> : tx.text}</SmallText>
      </>
    );
  };

  /** The booked amount, green when it is what is left of the invoice (or the total), orange öresavrundning, else red */
  const amountText = (amount: number, mark?: WordMark) => {
    const text = (
      <Typography.Text type={amount < 0 ? 'danger' : undefined} style={{ whiteSpace: 'nowrap' }}>
        {formatMoney(amount)}
      </Typography.Text>
    );
    return mark ? <MarkSpan $mark={mark}>{text}</MarkSpan> : text;
  };

  /** The filters of the columns as tags above the table, each can be removed */
  const filterTag = (key: ColumnKey, values: FilterValue) => {
    const texts = values.map(String);
    switch (key) {
      case 'score':
        return texts.map(level => t(`invoices.ImportLevel${level as MatchLevel}`)).join(', ');
      case 'date':
        return texts[0] && texts[1]
          ? `${texts[0]} – ${texts[1]}`
          : texts[0]
            ? t('invoices.ImportFilterFrom', { date: texts[0] })
            : t('invoices.ImportFilterTo', { date: texts[1] ?? '' });
      case 'account':
        return texts
          .map(account => {
            const name = file?.accounts.find(a => a.account === account)?.name;
            return name ? `${account} ${name}` : account;
          })
          .join(', ');
      case 'amount':
        return texts.map(kind => t(`invoices.ImportKind${kind as 'IN' | 'CORRECTION'}`)).join(', ');
      case 'status':
        return texts.map(status => t(`invoices.ImportStatus${status as RowStatus}`)).join(', ');
      default:
        return `"${texts[0] ?? ''}"`;
    }
  };
  const filterTitles: Record<ColumnKey, string> = {
    score: t('invoices.ImportMatch'),
    date: t('invoices.ImportDate'),
    voucher: t('invoices.ImportVoucher'),
    account: t('invoices.ImportAccount'),
    name: t('invoices.ImportName'),
    text: t('invoices.ImportText'),
    amount: t('invoices.ImportBooked'),
    invoice: t('invoices.ImportBestInvoice'),
    status: t('invoices.Status')
  };
  const filterTags = (Object.keys(filterTitles) as ColumnKey[])
    .filter(key => (filters[key]?.length ?? 0) > 0 && filters[key]?.some(value => String(value) !== ''))
    .map(key => (
      <Tag
        key={key}
        closable
        color="blue"
        style={{ marginInlineEnd: 0 }}
        onClose={e => {
          e.preventDefault();
          setFilters(old => ({ ...old, [key]: null }));
        }}
      >
        {filterTitles[key]}: {filterTag(key, filters[key] as FilterValue)}
      </Tag>
    ));

  const sortOrder = (key: ColumnKey): SortOrder => (sort.key === key ? sort.order : null);

  const step2Columns: TableProps<ITxRow>['columns'] = [
    {
      title: t('invoices.ImportMatch'),
      key: 'score',
      width: 130,
      sorter: true,
      sortOrder: sortOrder('score'),
      filters: (['GREEN', 'ORANGE', 'RED'] as MatchLevel[]).map(level => ({
        text: t(`invoices.ImportLevel${level}`),
        value: level
      })),
      filteredValue: filters.score ?? null,
      render: (_, row) => <MatchBar match={row.best} t={t} />
    },
    {
      title: t('invoices.ImportDate'),
      dataIndex: 'date',
      key: 'date',
      className: 'table-cell-nowrap',
      sorter: true,
      sortOrder: sortOrder('date'),
      filteredValue: filters.date ?? null,
      filterDropdown: ({ selectedKeys, setSelectedKeys, confirm }) => (
        <div style={{ padding: 8 }}>
          <DatePicker.RangePicker
            allowEmpty={[true, true]}
            value={[
              selectedKeys[0] ? dayjs(String(selectedKeys[0])) : null,
              selectedKeys[1] ? dayjs(String(selectedKeys[1])) : null
            ]}
            onChange={values => {
              const keys = [values?.[0]?.format('YYYY-MM-DD') ?? '', values?.[1]?.format('YYYY-MM-DD') ?? ''];
              setSelectedKeys(keys.some(k => k) ? keys : []);
            }}
          />
          <div style={{ marginTop: 8 }}>
            <Button size="small" type="primary" onClick={() => confirm()}>
              OK
            </Button>
          </div>
        </div>
      )
    },
    {
      title: t('invoices.ImportVoucher'),
      dataIndex: 'voucher',
      key: 'voucher',
      sorter: true,
      sortOrder: sortOrder('voucher'),
      filteredValue: filters.voucher ?? null,
      filterDropdown: textFilterDropdown(t('invoices.ImportVoucher')),
      filterIcon: textFilterIcon
    },
    {
      title: t('invoices.ImportAccount'),
      key: 'account',
      sorter: true,
      sortOrder: sortOrder('account'),
      filters: (file?.accounts ?? []).map(a => ({
        text: `${a.account} ${a.name} (${a.numberOf})`,
        value: a.account
      })),
      filterSearch: true,
      filteredValue: filters.account ?? null,
      render: (_, row) => (
        <Tooltip title={row.accountName}>
          <span>{row.account}</span>
        </Tooltip>
      )
    },
    {
      title: t('invoices.ImportName'),
      key: 'name',
      sorter: true,
      sortOrder: sortOrder('name'),
      filteredValue: filters.name ?? null,
      filterDropdown: textFilterDropdown(t('invoices.ImportName')),
      filterIcon: textFilterIcon,
      onCell: () => ({ style: { minWidth: 140 } }),
      render: (_, row) => {
        const marks = marksFor(row, row.best?.invoiceId);
        return (
          <>
            {markedName(txName(row), marks)}
            {row.info && row.payer && normalizeText(row.info) !== normalizeText(row.payer) ? (
              <>
                <br />
                <SmallText type="secondary">{markedName(row.payer, marks)}</SmallText>
              </>
            ) : null}
          </>
        );
      }
    },
    {
      title: t('invoices.ImportText'),
      dataIndex: 'text',
      key: 'text',
      sorter: true,
      sortOrder: sortOrder('text'),
      filteredValue: filters.text ?? null,
      filterDropdown: textFilterDropdown(t('invoices.ImportText')),
      filterIcon: textFilterIcon,
      onCell: () => ({ style: { minWidth: 180 } }),
      render: (_, row) => {
        const marks = marksFor(row, row.best?.invoiceId);
        return marks ? <Marked parts={marks.text} /> : row.text;
      }
    },
    {
      title: t('invoices.ImportBooked'),
      key: 'amount',
      align: 'right',
      sorter: true,
      sortOrder: sortOrder('amount'),
      filters: [
        { text: t('invoices.ImportKindIN'), value: 'IN' },
        { text: t('invoices.ImportKindCORRECTION'), value: 'CORRECTION' }
      ],
      filteredValue: filters.amount ?? null,
      render: (_, row) => amountText(row.amount, marksFor(row, row.best?.invoiceId)?.amount)
    },
    {
      title: t('invoices.ImportBestInvoice'),
      key: 'invoice',
      sorter: true,
      sortOrder: sortOrder('invoice'),
      filteredValue: filters.invoice ?? null,
      filterDropdown: textFilterDropdown(t('invoices.ImportBestInvoice')),
      filterIcon: textFilterIcon,
      onCell: () => ({ style: { minWidth: 200 } }),
      render: (_, row) => invoiceCell(row.best?.invoiceId)
    },
    {
      title: t('invoices.Status'),
      key: 'status',
      sorter: true,
      sortOrder: sortOrder('status'),
      filters: (['NEW', 'POSSIBLE', 'REGISTERED'] as RowStatus[]).map(value => ({
        text: t(`invoices.ImportStatus${value}`),
        value
      })),
      filteredValue: filters.status ?? null,
      render: (_, row) =>
        row.registered ? (
          <Tooltip
            title={row.registered.map(r => (
              <div key={`${r.invoiceId}-${r.amount}`}>
                {t('invoices.ImportRegisteredOn', {
                  name: r.recipientName,
                  id: r.invoiceId,
                  amount: formatMoney(r.amount),
                  interpolation: { escapeValue: false }
                })}
              </div>
            ))}
          >
            <Tag color="default">{t('invoices.ImportStatusREGISTERED')}</Tag>
          </Tooltip>
        ) : row.possible ? (
          <Tooltip
            title={t('invoices.ImportPossibleOn', {
              name: row.possible.recipientName,
              id: row.possible.invoiceId,
              date: row.possible.date,
              comment: row.possible.comment ?? '',
              interpolation: { escapeValue: false }
            })}
          >
            <Tag color="orange">{t('invoices.ImportStatusPOSSIBLE')}</Tag>
          </Tooltip>
        ) : (
          <Tag color="blue">{t('invoices.ImportStatusNEW')}</Tag>
        )
    }
  ];

  const onStep2Change: TableProps<ITxRow>['onChange'] = (_, tableFilters, sorter) => {
    setFilters(tableFilters as Filters);
    const s = Array.isArray(sorter) ? sorter[0] : sorter;
    setSort(
      s?.columnKey && s.order ? { key: s.columnKey as ColumnKey, order: s.order } : { key: 'score', order: 'descend' }
    );
  };

  /** The invoices to choose: the best first when the list is open, otherwise only the chosen one */
  const invoiceOptions = (row: IMapRow) => {
    const choices =
      openRowKey === row.rowKey && matcher
        ? matcher.allMatches(row.tx)
        : row.invoiceId
          ? [matchOf(row)].filter((m): m is IInvoiceMatch => !!m)
          : [];
    return choices.map(m => {
      const invoice = invoiceById.get(m.invoiceId);
      return {
        value: m.invoiceId,
        label: invoice
          ? `${invoice.recipientName} – ${invoice.message} (${t('invoices.ImportLeft', { left: formatMoney(invoiceLeft(invoice)) })}, ${m.score} %)`
          : String(m.invoiceId)
      };
    });
  };

  const shownMapRows = useMemo(() => {
    const text = normalizeText(mapSearch);
    return mapRows.filter(
      r =>
        (mapFilter === 'ALL' || (mapFilter === 'MAPPED') === !!r.invoiceId) &&
        (!text ||
          normalizeText(
            [r.tx.date, r.tx.voucher, r.tx.text, r.tx.info, r.tx.payer, r.tx.amount, invoiceText(r.invoiceId)].join(' ')
          ).includes(text))
    );
  }, [invoiceText, mapFilter, mapRows, mapSearch]);

  const step3Columns: TableProps<IMapRow>['columns'] = [
    {
      title: t('invoices.ImportMatch'),
      key: 'score',
      width: 130,
      render: (_, row) => <MatchBar match={matchOf(row)} t={t} />
    },
    {
      title: t('invoices.ImportPayment'),
      key: 'payment',
      onCell: () => ({ style: { minWidth: 200 } }),
      render: (_, row) =>
        row.part > 0 ? (
          <SmallText type="secondary">{t('invoices.ImportPart', { part: row.part })}</SmallText>
        ) : (
          paymentCell(row.tx, row.invoiceId)
        )
    },
    {
      title: t('invoices.ImportBooked'),
      key: 'booked',
      align: 'right',
      render: (_, row) => (row.part > 0 ? null : amountText(row.tx.amount))
    },
    {
      title: t('invoices.ImportInvoice'),
      key: 'invoice',
      onCell: () => ({ style: { minWidth: 280 } }),
      render: (_, row) => (
        <Select<number>
          allowClear
          showSearch={{ optionFilterProp: 'label' }}
          placeholder={t('invoices.ImportChooseInvoice')}
          style={{ width: '100%', minWidth: 260 }}
          popupMatchSelectWidth={false}
          value={row.invoiceId}
          options={invoiceOptions(row)}
          onOpenChange={open => setOpenRowKey(open ? row.rowKey : undefined)}
          onChange={invoiceId => updateRow(row.rowKey, { invoiceId, savePayer: undefined })}
        />
      )
    },
    {
      title: t('invoices.ImportPaid'),
      key: 'amount',
      render: (_, row) => (
        <Space size={4}>
          <InputNumber<number>
            value={row.amount}
            precision={2}
            decimalSeparator=","
            style={{ width: 120 }}
            status={partsError(row.tx) ? 'error' : undefined}
            onChange={amount => updateRow(row.rowKey, { amount })}
          />
          {row.part === 0 ? (
            <Tooltip title={t('invoices.ImportSplit')}>
              <Button size="small" icon={<ScissorOutlined />} onClick={() => splitRow(row)} />
            </Tooltip>
          ) : (
            <Tooltip title={t('invoices.ImportRemovePart')}>
              <Button
                size="small"
                icon={<MinusCircleOutlined />}
                onClick={() => setMapRows(old => old.filter(r => r.rowKey !== row.rowKey))}
              />
            </Tooltip>
          )}
        </Space>
      )
    },
    {
      title: t('invoices.Status'),
      key: 'status',
      render: (_, row) => {
        const invoice = row.invoiceId ? invoiceById.get(row.invoiceId) : undefined;
        if (!invoice || !row.amount) return <Tag>{t('invoices.ImportNotRegistered')}</Tag>;
        const paid = paidAfter.get(invoice.invoiceId) ?? invoice.paidAmount;
        const status = statusAfter(invoice, paid);
        return (
          <>
            <Tag color={statusAfterColors[status]}>{t(`invoices.ImportAfter${status}`)}</Tag>
            {status === 'PARTLY_PAID' || status === 'OVERPAID' ? (
              <div style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                {status === 'PARTLY_PAID'
                  ? t('invoices.ImportLeft', { left: formatMoney(roundMoney(invoice.total - paid)) })
                  : t('invoices.ImportOver', { over: formatMoney(roundMoney(paid - invoice.total)) })}
              </div>
            ) : status === 'PAID' && Math.abs(paid - invoice.total) >= 0.005 ? (
              // Paid with öresavrundning
              <div style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                {t('invoices.ImportRounding', { diff: formatMoney(roundMoney(paid - invoice.total)) })}
              </div>
            ) : null}
          </>
        );
      }
    },
    {
      title: t('invoices.ImportPayer'),
      key: 'payer',
      render: (_, row) => {
        const name =
          row.invoiceId && row.amount && !info?.payersMissing ? payerToSave(row.tx, matchOf(row)) : undefined;
        return name ? (
          <Tooltip title={t('invoices.ImportSavePayerHint')}>
            <Checkbox
              checked={row.savePayer !== false}
              onChange={e => updateRow(row.rowKey, { savePayer: e.target.checked })}
            >
              {t('invoices.ImportSavePayer', { name, interpolation: { escapeValue: false } })}
            </Checkbox>
          </Tooltip>
        ) : null;
      }
    }
  ];

  /** The invoices that get payments, with the payments and the status before and after */
  const summary = useMemo(
    () =>
      [...new Set(mapped.map(r => r.invoiceId as number))]
        .map(invoiceId => ({
          invoice: invoiceById.get(invoiceId) as IInvoice,
          payments: mapped.filter(r => r.invoiceId === invoiceId)
        }))
        .filter(s => !!s.invoice)
        .sort((a, b) => a.invoice.recipientName.localeCompare(b.invoice.recipientName)),
    [invoiceById, mapped]
  );

  const summaryColumns: TableProps<(typeof summary)[number]>['columns'] = [
    {
      title: t('invoices.ImportInvoice'),
      key: 'invoice',
      onCell: () => ({ style: { minWidth: 220 } }),
      render: (_, s) => invoiceCell(s.invoice.invoiceId)
    },
    {
      title: t('invoices.ImportPaymentsColumn'),
      key: 'payments',
      render: (_, s) =>
        s.payments.map(r => (
          <div key={r.rowKey} style={{ whiteSpace: 'nowrap' }}>
            {r.tx.date} · {r.tx.voucher} · {txName(r.tx)}: {amountText(r.amount as number)}
          </div>
        ))
    },
    {
      title: t('invoices.ImportBefore'),
      key: 'before',
      align: 'right',
      render: (_, s) => formatMoney(s.invoice.paidAmount)
    },
    {
      title: t('invoices.ImportAfter'),
      key: 'after',
      render: (_, s) => {
        const paid = paidAfter.get(s.invoice.invoiceId) ?? s.invoice.paidAmount;
        const status = statusAfter(s.invoice, paid);
        return (
          <span style={{ whiteSpace: 'nowrap' }}>
            {formatMoney(paid)} <Tag color={statusAfterColors[status]}>{t(`invoices.ImportAfter${status}`)}</Tag>
          </span>
        );
      }
    }
  ];

  const canSave = mapped.length > 0 && negativeInvoices.length === 0 && partsErrors.length === 0 && !result;

  const loadWarnings = (
    <>
      {info?.payersMissing ? (
        <Alert showIcon type="warning" style={{ marginBottom: 8 }} title={t('invoices.ImportPayersMissing')} />
      ) : null}
      {infoError ? (
        <Alert
          showIcon
          type="warning"
          style={{ marginBottom: 8 }}
          title={t('invoices.ImportInfoFailed', { error: infoError, interpolation: { escapeValue: false } })}
        />
      ) : null}
      {peopleError ? (
        <Alert
          showIcon
          type="warning"
          style={{ marginBottom: 8 }}
          title={t('invoices.ImportPeopleFailed', { error: peopleError, interpolation: { escapeValue: false } })}
        />
      ) : null}
    </>
  );

  const fileStep = (
    <>
      <Alert showIcon type="info" style={{ marginBottom: 12 }} title={t('invoices.ImportNothingSaved')} />
      <Typography.Paragraph>
        <Typography.Text strong>{t('invoices.ImportSystem')} </Typography.Text>
        <Select<AccountingSystem>
          style={{ minWidth: 260 }}
          value={system}
          options={accountingSystems.map(value => ({
            value,
            label: value === 'OTHER' ? t('invoices.ImportSystemOther') : accountingSystemNames[value]
          }))}
          onChange={value => {
            setSystem(value);
            localStorage.setItem(systemStorageKey, value);
          }}
        />
      </Typography.Paragraph>
      <Typography.Paragraph type="secondary">
        {t(`invoices.ImportFileHint${system}`)} {t('invoices.ImportFileHintBrowser')}
      </Typography.Paragraph>
      <UploadArea>
        <Upload.Dragger
          accept=".se,.si,.sie,.csv,.txt,.skv,.tsv,.xlsx,.xls,.zip"
          multiple={false}
          showUploadList={false}
          beforeUpload={onFile}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">{t('invoices.ImportDropFile')}</p>
        </Upload.Dragger>
      </UploadArea>
      {fileError ? (
        <Alert
          showIcon
          type="error"
          style={{ marginTop: 8 }}
          title={t('invoices.ImportFileFailed', {
            name: fileName,
            error: fileError,
            interpolation: { escapeValue: false }
          })}
        />
      ) : null}
      {source?.kind === 'TABLE' && mapping ? (
        <ColumnMapping
          rows={tableRows}
          isText={source.table.kind === 'TEXT'}
          separator={separator}
          mapping={mapping}
          error={mappingError}
          transactions={file?.transactions.length ?? 0}
          fromSaved={mappingSaved}
          systemName={system === 'OTHER' ? t('invoices.ImportSystemOther') : accountingSystemNames[system]}
          onSeparator={onSeparator}
          onMapping={value => {
            setMapping(value);
            setMappingSaved(false);
          }}
        />
      ) : null}
      {file && source ? (
        <Alert
          showIcon
          type="success"
          style={{ marginTop: 8 }}
          title={t('invoices.ImportFileRead', {
            name: fileName,
            format: source.kind === 'SIE' ? 'SIE 4' : source.table.kind === 'EXCEL' ? 'Excel' : 'CSV',
            rows: file.transactions.length,
            accounts: file.accounts.length,
            interpolation: { escapeValue: false }
          })}
        />
      ) : null}
      {file && !bests ? (
        <div style={{ marginTop: 8 }}>
          <Spin size="small" /> {t('invoices.ImportMatching')}
        </div>
      ) : null}
      {info && info.payers.length > 0 ? (
        <Collapse
          size="small"
          style={{ marginTop: 12 }}
          items={[
            {
              key: 'payers',
              label: t('invoices.ImportSavedPayers', { count: info.payers.length }),
              children: (
                <Table
                  rowKey="payerId"
                  size="small"
                  pagination={false}
                  dataSource={info.payers}
                  columns={[
                    { title: t('invoices.ImportPayer'), dataIndex: 'payerName', key: 'payerName' },
                    { title: t('invoices.ImportPaysFor'), dataIndex: 'recipientName', key: 'recipientName' },
                    {
                      key: 'delete',
                      width: 40,
                      render: (_, payer) => (
                        <Popconfirm
                          title={t('invoices.ImportDeletePayerConfirm', {
                            name: payer.payerName,
                            interpolation: { escapeValue: false }
                          })}
                          onConfirm={() => deletePayer(payer.payerId)}
                        >
                          <Button danger size="small" icon={<DeleteOutlined />} />
                        </Popconfirm>
                      )
                    }
                  ]}
                />
              )
            }
          ]}
        />
      ) : null}
    </>
  );

  /** What the colours of the names, the text and the amount mean */
  const markLegend = (
    <Tooltip title={t('invoices.ImportMarksInfo')}>
      <SmallText type="secondary">
        {(['OK', 'PARTLY', 'WRONG'] as WordMark[]).map(mark => (
          <Fragment key={mark}>
            {' '}
            <MarkSpan $mark={mark}>{t(`invoices.ImportMark${mark}`)}</MarkSpan>
          </Fragment>
        ))}
      </SmallText>
    </Tooltip>
  );

  const filterControls = (
    <Space wrap style={{ marginBottom: 8 }}>
      <Tooltip title={t('invoices.ImportSearchHint')}>
        <Input.Search
          allowClear
          placeholder={t('invoices.ImportSearch')}
          style={{ width: 320, maxWidth: '100%' }}
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </Tooltip>
      <Button
        onClick={() => {
          setFilters({});
          setSearch('');
        }}
      >
        {t('invoices.ImportClearFilters')}
      </Button>
      {filterTags}
      <Typography.Text type="secondary">
        {t('invoices.ImportShown', { count: filteredRows.length, total: rows.length, new: newRows.length })}
      </Typography.Text>
      {markLegend}
    </Space>
  );

  // On a line of its own, under the search and the filters
  const chooseControls = (
    <Space wrap style={{ display: 'flex', marginBottom: 8 }}>
      <Tooltip title={t('invoices.ImportChooseHint')}>
        <Checkbox checked={limitOn} onChange={e => onLimitOn(e.target.checked)}>
          {t('invoices.ImportChooseFrom')}
        </Checkbox>
      </Tooltip>
      <InputNumber<number>
        min={0}
        max={100}
        step={5}
        precision={0}
        suffix="%"
        style={{ width: 90 }}
        disabled={!limitOn}
        value={limit}
        onChange={onLimit}
      />
      <Typography.Text strong>{t('invoices.ImportChosen', { count: chosenRows.length })}</Typography.Text>
      {sameInvoice > 0 ? (
        <Tooltip title={t('invoices.ImportSameInvoiceHint')}>
          <Typography.Text type="secondary">{t('invoices.ImportSameInvoice', { count: sameInvoice })}</Typography.Text>
        </Tooltip>
      ) : null}
      {addedByHand + removedByHand > 0 ? (
        <>
          <Typography.Text type="secondary">
            {t('invoices.ImportChosenByHand', { added: addedByHand, removed: removedByHand })}
            {hiddenChosen > 0 ? `, ${t('invoices.ImportChosenHidden', { count: hiddenChosen })}` : ''}
          </Typography.Text>
          <Button size="small" onClick={resetChoices}>
            {t('invoices.ImportResetChoices')}
          </Button>
        </>
      ) : null}
    </Space>
  );

  const mapControls = (
    <Space wrap style={{ marginBottom: 8 }}>
      <Segmented<'ALL' | 'MAPPED' | 'UNMAPPED'>
        value={mapFilter}
        options={[
          { value: 'ALL', label: t('invoices.ImportShowAll', { count: mapRows.length }) },
          {
            value: 'MAPPED',
            label: t('invoices.ImportShowMapped', { count: mapRows.filter(r => r.invoiceId).length })
          },
          {
            value: 'UNMAPPED',
            label: t('invoices.ImportShowUnmapped', { count: mapRows.filter(r => !r.invoiceId).length })
          }
        ]}
        onChange={setMapFilter}
      />
      <Input.Search
        allowClear
        placeholder={t('invoices.Search')}
        style={{ width: 240, maxWidth: '100%' }}
        value={mapSearch}
        onChange={e => setMapSearch(e.target.value)}
      />
    </Space>
  );

  const errors = (
    <>
      {negativeInvoices.length > 0 ? (
        <Alert
          showIcon
          type="error"
          style={{ marginTop: 8 }}
          title={t('invoices.ImportNegative', {
            names: negativeInvoices.map(id => invoiceById.get(id)?.recipientName).join(', '),
            interpolation: { escapeValue: false }
          })}
        />
      ) : null}
      {partsErrors.length > 0 ? (
        <Alert
          showIcon
          type="error"
          style={{ marginTop: 8 }}
          title={t('invoices.ImportPartsError', { count: partsErrors.length })}
        />
      ) : null}
    </>
  );

  const resultView = result ? (
    <Alert
      showIcon
      type="success"
      style={{ marginBottom: 8 }}
      title={t('invoices.ImportSaved', { count: result.registered, invoices: result.invoices.length })}
      description={
        <>
          {result.skipped > 0 ? <div>{t('invoices.ImportSkipped', { count: result.skipped })}</div> : null}
          {result.savedPayers > 0 ? <div>{t('invoices.ImportPayersSaved', { count: result.savedPayers })}</div> : null}
        </>
      }
    />
  ) : null;

  return (
    <ScrollBodyModal
      open
      destroyOnHidden
      // The same height in every step, only the screen changes it (the rows of a page fill it)
      $fixedHeight
      // The wide tables get the width of the screen (24px on each side) instead of a horizontal scroll
      width="min(calc(100% - 48px), 2200px)"
      style={{ top: 40 }}
      title={t('invoices.ImportPayments')}
      mask={{ closable: false }}
      footer={
        <Space wrap style={{ justifyContent: 'flex-end' }}>
          <Button disabled={saving} onClick={onClose}>
            {result ? t('common.Close') : t('common.Cancel')}
          </Button>
          {step > 0 && !result ? (
            <Button disabled={saving} onClick={() => setStep(old => old - 1)}>
              {t('invoices.StepBack')}
            </Button>
          ) : null}
          {step === 0 ? (
            <Button type="primary" disabled={!file || !bests} onClick={onFileDone}>
              {t('invoices.StepNext')}
            </Button>
          ) : null}
          {step === 1 ? (
            <Button type="primary" disabled={chosenRows.length === 0} onClick={goToMapping}>
              {t('invoices.StepNext')}
            </Button>
          ) : null}
          {step === 2 ? (
            <Button
              type="primary"
              disabled={mapped.length === 0 || negativeInvoices.length > 0 || partsErrors.length > 0}
              onClick={() => setStep(3)}
            >
              {t('invoices.StepNext')}
            </Button>
          ) : null}
          {step === 3 && !result ? (
            <Button type="primary" loading={saving} disabled={!canSave} onClick={onSave}>
              {t('invoices.ImportSave', { count: mapped.length })}
            </Button>
          ) : null}
        </Space>
      }
      onCancel={() => !saving && onClose()}
    >
      {modalContextHolder}
      <StickyTop ref={setTopElement}>
        <Steps
          responsive={false}
          titlePlacement="vertical"
          size="small"
          current={step}
          items={[
            { title: t('invoices.ImportStepFile') },
            { title: t('invoices.ImportStepFilter') },
            { title: t('invoices.ImportStepMap') },
            { title: t('invoices.ImportStepSave') }
          ]}
          style={{ marginBottom: 16 }}
          onChange={value => value < step && !saving && !result && setStep(value)}
        />
        {step === 1 ? (
          <>
            {filterControls}
            {chooseControls}
          </>
        ) : null}
        {step === 2 ? mapControls : null}
      </StickyTop>
      {loadWarnings}
      {step === 0 ? loaded ? fileStep : <Spin /> : null}
      {step === 1 ? (
        <EvenRows ref={tableRef} $rowHeight={ROW_HEIGHT}>
          <Table<ITxRow>
            rowKey="id"
            size="small"
            columns={step2Columns}
            dataSource={filteredRows}
            scroll={{ x: 'max-content' }}
            sticky={{ offsetHeader: topHeight }}
            pagination={{ pageSize, showSizeChanger: false, hideOnSinglePage: true }}
            rowSelection={{
              selectedRowKeys: filteredRows.filter(isChosen).map(row => row.id),
              // The chosen rows hidden by the filters stay chosen
              preserveSelectedRowKeys: true,
              getCheckboxProps: row => ({ disabled: !!row.registered }),
              // One row (with a question when its invoice is chosen for another payment), a page (the checkbox in the
              // header) or a range with shift, each compared with what it was
              onChange: (keys, _, info) => {
                const wanted = new Set(keys);
                const changed = filteredRows.filter(row => !row.registered && isChosen(row) !== wanted.has(row.id));
                if (info.type === 'single' && changed.length === 1 && wanted.has(changed[0].id)) {
                  chooseOne(changed[0]);
                  return;
                }
                changed.forEach(row => choose(row, wanted.has(row.id)));
              }
            }}
            // Already registered, shown when the status filter has them
            onRow={row => ({ style: row.registered ? { opacity: 0.55 } : undefined })}
            onChange={onStep2Change}
          />
        </EvenRows>
      ) : null}
      {step === 2 ? (
        <>
          <Typography.Paragraph type="secondary">{t('invoices.ImportMapHint')}</Typography.Paragraph>
          <EvenRows ref={tableRef} $rowHeight={MAP_ROW_HEIGHT}>
            <Table<IMapRow>
              rowKey="rowKey"
              size="small"
              columns={step3Columns}
              dataSource={shownMapRows}
              scroll={{ x: 'max-content' }}
              sticky={{ offsetHeader: topHeight }}
              pagination={{ pageSize, showSizeChanger: false, hideOnSinglePage: true }}
            />
          </EvenRows>
          {errors}
        </>
      ) : null}
      {step === 3 ? (
        <>
          {resultView}
          {result ? null : (
            <Alert showIcon type="info" style={{ marginBottom: 8 }} title={t('invoices.ImportSaveNote')} />
          )}
          <Typography.Paragraph>
            {t('invoices.ImportSummary', {
              count: mapped.length,
              invoices: summary.length,
              sum: formatMoney(mapped.reduce((sum, r) => sum + (r.amount ?? 0), 0))
            })}
          </Typography.Paragraph>
          <Table
            rowKey={s => s.invoice.invoiceId}
            size="small"
            columns={summaryColumns}
            dataSource={summary}
            scroll={{ x: 'max-content' }}
            pagination={false}
          />
          {payersToSave.length > 0 ? (
            <>
              <Typography.Title level={5} style={{ marginTop: 12 }}>
                {t('invoices.ImportPayersToSave', { count: payersToSave.length })}
              </Typography.Title>
              <ul style={{ paddingInlineStart: 20 }}>
                {payersToSave.map(p => (
                  <li key={`${p.payerName}|${recipientKey(p)}`}>
                    {t('invoices.ImportPayerFor', {
                      name: p.payerName,
                      recipient: invoiceById.get(p.invoiceId)?.recipientName ?? '',
                      interpolation: { escapeValue: false }
                    })}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {errors}
        </>
      ) : null}
    </ScrollBodyModal>
  );
});

export default ImportPaymentsModal;
