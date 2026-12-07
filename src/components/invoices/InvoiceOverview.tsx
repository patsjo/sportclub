import { DeleteOutlined, EditOutlined, HistoryOutlined, MailOutlined, PlusOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Grid,
  Input,
  message,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Table,
  TableProps,
  Tag,
  Tooltip,
  Typography
} from 'antd';
import { observer } from 'mobx-react';
import { Key, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import {
  IInvoice,
  IInvoiceBatch,
  IInvoiceOverviewResponse,
  InvoiceBatchType,
  IReminderResponse
} from '../../models/invoiceModel';
import { PostJsonData } from '../../utils/api';
import { useMobxStore } from '../../utils/mobxStore';
import { useIsMobile } from '../../utils/useIsMobile';
import { SpinnerDiv } from '../styled/styled';
import CreateInvoiceModal from './CreateInvoiceModal';
import InvoiceHistoryModal from './InvoiceHistoryModal';
import {
  errorText,
  formatMoney,
  InvoiceFilterStatus,
  invoiceLeft,
  invoiceMatchesStatus,
  isMemberHandled,
  InvoiceStatusTag,
  invoiceStatusOptions,
  isClosed,
  isPartlyPaid
} from './invoiceHelper';
import SetAmountModal, { ISetAmountValues } from './SetAmountModal';
import SetStatusModal, { ISetStatusValues } from './SetStatusModal';

/** The unpaid invoices a reminder can be sent for, with at least one email address */
// Not the invoices the member has marked as handled (paid or a payment registered in the bank)
const canRemind = (invoices: IInvoice[]) =>
  invoices.filter(i => i.status === 'UNPAID' && i.reminderEmails > 0 && !isMemberHandled(i));

const CardList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const CardRow = styled.div<{ $wrap?: boolean }>`
  display: flex;
  flex-wrap: ${({ $wrap }) => ($wrap ? 'wrap' : 'nowrap')};
  justify-content: space-between;
  align-items: center;
  gap: 4px 8px;
  margin-top: 4px;
`;

const InvoiceList = styled.div`
  margin-top: 8px;
  border-top: 1px solid #f0f0f0;
`;

const InvoiceItem = styled.div`
  display: flex;
  flex-direction: column;
  padding: 8px 0;
  border-bottom: 1px solid #f0f0f0;
`;

interface IBatchRow extends IInvoiceBatch {
  /** The invoices that match the filter */
  shownInvoices: IInvoice[];
}

/**
 * All invoices for the economy responsible and the administrators, grouped on the batches (the same invoice to
 * different recipients). Only the economy responsible verifies (paid, cancelled), reminds and deletes.
 */
const InvoiceOverview = observer(() => {
  const { t } = useTranslation();
  const { clubModel, sessionModel } = useMobxStore();
  const invoicesUrl = clubModel.invoice.url;
  const [data, setData] = useState<IInvoiceOverviewResponse>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<InvoiceFilterStatus[]>([]);
  const [typeFilter, setTypeFilter] = useState<InvoiceBatchType>();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [expandedKeys, setExpandedKeys] = useState<Key[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [historyInvoice, setHistoryInvoice] = useState<IInvoice>();
  const [statusInvoices, setStatusInvoices] = useState<IInvoice[]>();
  const [amountInvoices, setAmountInvoices] = useState<IInvoice[]>();
  const [saving, setSaving] = useState(false);
  const [modal, modalContextHolder] = Modal.useModal();
  const canVerify = !!data?.canVerify;
  const isMobile = useIsMobile();
  // The tables need a laptop, a tablet gets the cards as a phone (screens is empty before the first measure)
  const screens = Grid.useBreakpoint();
  const cards = isMobile || (Object.keys(screens).length > 0 && !screens.lg);

  const load = useCallback(() => {
    if (!invoicesUrl) return;
    setLoading(true);
    PostJsonData<IInvoiceOverviewResponse>(invoicesUrl, { iType: 'OVERVIEW' }, true, sessionModel.authorizationHeader)
      .then(response => {
        setData(response);
        setLoadError(undefined);
        setLoading(false);
      })
      .catch(e => {
        setLoadError(errorText(e));
        setLoading(false);
      });
  }, [invoicesUrl, sessionModel.authorizationHeader]);

  useEffect(load, [load]);

  /** The changed invoices from the server */
  const replaceInvoices = useCallback((invoices: IInvoice[]) => {
    setData(old =>
      old
        ? {
            ...old,
            batches: old.batches.map(batch => ({
              ...batch,
              invoices: batch.invoices.map(i => invoices.find(changed => changed.invoiceId === i.invoiceId) ?? i)
            }))
          }
        : old
    );
  }, []);

  const batches = useMemo((): IBatchRow[] => {
    const text = search.trim().toLowerCase();
    const filtered = !!text || statusFilter.length > 0;
    return (data?.batches ?? [])
      .filter(batch => !typeFilter || batch.batchType === typeFilter)
      .map(batch => ({
        ...batch,
        shownInvoices: batch.invoices.filter(
          invoice =>
            invoiceMatchesStatus(invoice, statusFilter) &&
            (!text ||
              batch.title.toLowerCase().includes(text) ||
              invoice.recipientName.toLowerCase().includes(text) ||
              invoice.message.toLowerCase().includes(text) ||
              String(invoice.invoiceId) === text)
        )
      }))
      .filter(batch => !filtered || batch.shownInvoices.length > 0);
  }, [data, search, statusFilter, typeFilter]);

  const allInvoices = useMemo(() => data?.batches.flatMap(b => b.invoices) ?? [], [data]);
  const selectedInvoices = allInvoices.filter(i => selectedIds.includes(i.invoiceId));
  const selectedUnpaid = selectedInvoices.filter(i => i.status === 'UNPAID');
  const selectedRemindable = canRemind(selectedUnpaid);
  const filterActive = !!search.trim() || statusFilter.length > 0;

  const post = useCallback(
    async <T,>(request: Record<string, unknown>) => {
      if (!invoicesUrl) return undefined;
      setSaving(true);
      try {
        return await PostJsonData<T>(invoicesUrl, request, true, sessionModel.authorizationHeader, 1);
      } catch (e) {
        message.error(errorText(e));
        return undefined;
      } finally {
        setSaving(false);
      }
    },
    [invoicesUrl, sessionModel.authorizationHeader]
  );

  const onSetStatus = useCallback(
    async (values: ISetStatusValues) => {
      if (!statusInvoices) return;
      const response = await post<{ invoices: IInvoice[] }>({
        iType: 'SET_STATUS',
        invoiceIds: statusInvoices.map(i => i.invoiceId),
        status: values.status,
        amount: values.amount,
        date: values.date,
        comment: values.comment ?? ''
      });
      if (response) {
        replaceInvoices(response.invoices);
        setStatusInvoices(undefined);
      }
    },
    [post, replaceInvoices, statusInvoices]
  );

  const onSetAmount = useCallback(
    async (values: ISetAmountValues) => {
      if (!amountInvoices) return;
      const response = await post<{ invoices: IInvoice[] }>({
        iType: 'SET_AMOUNT',
        invoiceIds: amountInvoices.filter(i => !isClosed(i)).map(i => i.invoiceId),
        amount: values.amount,
        comment: values.comment ?? ''
      });
      if (response) {
        replaceInvoices(response.invoices);
        setAmountInvoices(undefined);
      }
    },
    [amountInvoices, post, replaceInvoices]
  );

  const onRemind = useCallback(
    async (invoices: IInvoice[]) => {
      const response = await post<IReminderResponse>({
        iType: 'REMIND',
        invoiceIds: invoices.map(i => i.invoiceId)
      });
      if (!response) return;
      replaceInvoices(response.invoices);
      modal.info({
        title: t('invoices.RemindersResult'),
        width: 600,
        content: (
          <ul style={{ paddingInlineStart: 20 }}>
            {response.reminders.map(r => (
              <li key={r.invoiceId}>
                {r.sentTo.length > 0 ? (
                  t('invoices.ReminderSent', {
                    name: r.recipientName,
                    emails: r.sentTo.join(', '),
                    interpolation: { escapeValue: false }
                  })
                ) : (
                  <Typography.Text type="warning">
                    {t('invoices.ReminderNoEmail', { name: r.recipientName, interpolation: { escapeValue: false } })}
                  </Typography.Text>
                )}
              </li>
            ))}
          </ul>
        )
      });
    },
    [modal, post, replaceInvoices, t]
  );

  /** Reminds the unpaid invoices that have an email address, and tells when some of them have none */
  const confirmRemind = useCallback(
    (unpaid: IInvoice[]) => {
      const remindable = canRemind(unpaid);
      modal.confirm({
        title: t('invoices.SendRemindersConfirm', { count: remindable.length }),
        content:
          remindable.length < unpaid.length ? (
            <Typography.Text type="warning">
              {t('invoices.RemindersOnlySome', { count: remindable.length, total: unpaid.length })}
            </Typography.Text>
          ) : undefined,
        onOk: () => onRemind(remindable)
      });
    },
    [modal, onRemind, t]
  );

  /** "Påminn (2)" or "Påminn (2 av 3)" when some of the unpaid have no email address */
  const remindText = (unpaid: IInvoice[]) =>
    canRemind(unpaid).length < unpaid.length
      ? t('invoices.SendRemindersOf', { count: canRemind(unpaid).length, total: unpaid.length })
      : t('invoices.SendReminders', { count: unpaid.length });

  const onDeleteInvoices = useCallback(
    async (invoices: IInvoice[]) => {
      const invoiceIds = invoices.map(i => i.invoiceId);
      const response = await post<{ deleted: boolean }>({ iType: 'DELETE_INVOICE', invoiceIds });
      if (response?.deleted) {
        setSelectedIds(old => old.filter(id => !invoiceIds.includes(id)));
        setData(old =>
          old
            ? {
                ...old,
                batches: old.batches
                  .map(b => ({ ...b, invoices: b.invoices.filter(i => !invoiceIds.includes(i.invoiceId)) }))
                  .filter(b => b.invoices.length > 0)
              }
            : old
        );
      }
    },
    [post]
  );

  const hasPayments = (invoices: IInvoice[]) => invoices.some(i => i.paidAmount > 0);

  // "kr" is clearer than any money icon
  const amountIcon = <span style={{ fontSize: 11, fontWeight: 600 }}>kr</span>;

  // A button wide spacer, so the buttons are in line when one is missing
  const buttonSpacer = <span style={{ display: 'inline-block', width: 24 }} />;

  /** The actions on the selected invoices of the batch, in the header above the same buttons on the rows */
  const selectedActions = (batch: IBatchRow) => {
    const selected = batch.shownInvoices.filter(i => selectedIds.includes(i.invoiceId));
    if (!canVerify || selected.length === 0) return null;
    const unpaid = selected.filter(i => i.status === 'UNPAID');
    const paid = hasPayments(selected);
    return (
      <Space size={4}>
        {buttonSpacer}
        <Tooltip title={t('invoices.ChangeStatusFor', { count: selected.length })}>
          <Button size="small" type="primary" icon={<EditOutlined />} onClick={() => setStatusInvoices(selected)} />
        </Tooltip>
        {selected.some(i => !isClosed(i)) ? (
          <Tooltip title={t('invoices.ChangeAmountFor', { count: selected.filter(i => !isClosed(i)).length })}>
            <Button size="small" type="primary" icon={amountIcon} onClick={() => setAmountInvoices(selected)} />
          </Tooltip>
        ) : (
          buttonSpacer
        )}
        {canRemind(unpaid).length > 0 ? (
          <Tooltip title={remindText(unpaid)}>
            <Button size="small" type="primary" icon={<MailOutlined />} onClick={() => confirmRemind(unpaid)} />
          </Tooltip>
        ) : (
          buttonSpacer
        )}
        <Popconfirm
          title={t('invoices.DeleteSelectedConfirm', { count: selected.length })}
          disabled={paid}
          onConfirm={() => onDeleteInvoices(selected)}
        >
          <Tooltip
            title={paid ? t('invoices.DeleteNotPossible') : t('invoices.DeleteSelected', { count: selected.length })}
          >
            <Button danger size="small" type="primary" icon={<DeleteOutlined />} disabled={paid} />
          </Tooltip>
        </Popconfirm>
      </Space>
    );
  };

  /** History, change status, remind and delete of one invoice, in the table and on the card */
  const invoiceActions = (invoice: IInvoice) => (
    <Space size={4}>
      <Tooltip title={t('invoices.History')}>
        <Button size="small" icon={<HistoryOutlined />} onClick={() => setHistoryInvoice(invoice)} />
      </Tooltip>
      {canVerify ? (
        <>
          <Tooltip title={t('invoices.ChangeStatus')}>
            <Button size="small" icon={<EditOutlined />} onClick={() => setStatusInvoices([invoice])} />
          </Tooltip>
          {!isClosed(invoice) ? (
            <Tooltip title={t('invoices.ChangeAmount')}>
              <Button size="small" icon={amountIcon} onClick={() => setAmountInvoices([invoice])} />
            </Tooltip>
          ) : (
            buttonSpacer
          )}
          {canRemind([invoice]).length > 0 ? (
            <Tooltip title={t('invoices.SendReminder')}>
              <Button size="small" icon={<MailOutlined />} onClick={() => confirmRemind([invoice])} />
            </Tooltip>
          ) : (
            buttonSpacer
          )}
          <Popconfirm
            title={t('invoices.DeleteInvoiceConfirm', {
              name: invoice.recipientName,
              interpolation: { escapeValue: false }
            })}
            disabled={hasPayments([invoice])}
            onConfirm={() => onDeleteInvoices([invoice])}
          >
            <Tooltip title={hasPayments([invoice]) ? t('invoices.DeleteNotPossible') : t('invoices.DeleteInvoice')}>
              <Button danger size="small" icon={<DeleteOutlined />} disabled={hasPayments([invoice])} />
            </Tooltip>
          </Popconfirm>
        </>
      ) : null}
    </Space>
  );

  /** What is paid, with the date below */
  const paidText = (invoice: IInvoice) =>
    invoice.paidAmount > 0 ? (
      <>
        {formatMoney(invoice.paidAmount)}
        {invoice.paidDate ? (
          <>
            <br />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {invoice.paidDate.substring(0, 10)}
            </Typography.Text>
          </>
        ) : null}
      </>
    ) : null;

  const reminderText = (invoice: IInvoice) =>
    invoice.reminders > 0 ? `${invoice.reminders} (${invoice.lastReminderDate?.substring(0, 10)})` : null;

  const leftText = (invoice: IInvoice) =>
    invoiceLeft(invoice) > 0 ? (
      <Typography.Text strong type={isPartlyPaid(invoice) ? 'warning' : undefined}>
        {formatMoney(invoiceLeft(invoice))}
      </Typography.Text>
    ) : null;

  const familyTag = (invoice: IInvoice) =>
    invoice.familyId ? (
      <Tag color="purple" style={{ marginLeft: 6 }}>
        {t('invoices.Family')}
      </Tag>
    ) : null;

  // Paid and reminders only when some invoice of the batch has it, the table fits a laptop
  const invoiceColumns = (batch: IBatchRow): TableProps<IInvoice>['columns'] => [
    { title: t('invoices.InvoiceNumber'), dataIndex: 'invoiceId', key: 'invoiceId', width: 90 },
    {
      title: t('invoices.Recipient'),
      key: 'recipient',
      onCell: () => ({ style: { minWidth: 200 } }),
      render: (_, invoice) => (
        <>
          {invoice.recipientName}
          {familyTag(invoice)}
          <br />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {invoice.message}
          </Typography.Text>
        </>
      )
    },
    {
      title: t('invoices.Total'),
      key: 'total',
      align: 'right',
      className: 'table-cell-nowrap',
      render: (_, i) => formatMoney(i.total)
    },
    ...(batch.shownInvoices.some(i => i.paidAmount > 0)
      ? [
          {
            title: t('invoices.PaidAmount'),
            key: 'paid',
            align: 'right' as const,
            className: 'table-cell-nowrap',
            render: (_: unknown, i: IInvoice) => paidText(i)
          }
        ]
      : []),
    {
      title: t('invoices.Left'),
      key: 'left',
      align: 'right',
      className: 'table-cell-nowrap',
      render: (_, i) => leftText(i)
    },
    { title: t('invoices.Status'), key: 'status', render: (_, i) => <InvoiceStatusTag invoice={i} t={t} /> },
    ...(batch.shownInvoices.some(i => i.reminders > 0)
      ? [
          {
            title: t('invoices.Reminders'),
            key: 'reminders',
            className: 'table-cell-nowrap',
            render: (_: unknown, i: IInvoice) => reminderText(i)
          }
        ]
      : []),
    {
      key: 'actions',
      title: selectedActions(batch),
      className: 'table-cell-nowrap',
      render: (_, invoice) => invoiceActions(invoice)
    }
  ];

  const batchSummary = (batch: IBatchRow) => {
    const paid = batch.invoices.filter(i => i.status === 'PAID' || i.status === 'OVERPAID').length;
    const overdue = batch.invoices.filter(i => i.isOverdue).length;
    const partlyPaid = batch.invoices.filter(isPartlyPaid).length;
    // Marked by the member as paid or registered in the bank, to check against the bank
    const handled = batch.invoices.filter(isMemberHandled).length;
    const active = batch.invoices.filter(i => !isClosed(i)).length;
    return (
      <>
        <Tag color={paid === active ? 'green' : 'gold'}>{t('invoices.BatchSummary', { paid, count: active })}</Tag>
        {partlyPaid > 0 ? <Tag color="orange">{t('invoices.BatchPartlyPaid', { count: partlyPaid })}</Tag> : null}
        {overdue > 0 ? <Tag color="red">{t('invoices.BatchOverdue', { count: overdue })}</Tag> : null}
        {handled > 0 ? <Tag color="cyan">{t('invoices.BatchHandled', { count: handled })}</Tag> : null}
      </>
    );
  };

  // What is left of the whole batch, also the rest of the partly paid invoices. Each part on one line.
  const batchSum = (batch: IBatchRow) => (
    <>
      <span style={{ whiteSpace: 'nowrap' }}>
        {t('invoices.BatchSumPaid', {
          paid: formatMoney(batch.invoices.reduce((sum, i) => sum + i.paidAmount, 0)),
          total: formatMoney(batch.invoices.filter(i => !isClosed(i)).reduce((sum, i) => sum + i.total, 0))
        })}
      </span>
      <br />
      <span style={{ whiteSpace: 'nowrap' }}>
        {t('invoices.BatchSumLeft', { left: formatMoney(batch.invoices.reduce((sum, i) => sum + invoiceLeft(i), 0)) })}
      </span>
    </>
  );

  const batchTitle = (batch: IBatchRow) => (
    <>
      <Typography.Text strong>{batch.title}</Typography.Text>{' '}
      <Tag color={batch.batchType === 'EVENT_FEES' ? 'cyan' : 'default'}>{t(`invoices.Type${batch.batchType}`)}</Tag>
      <br />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {batch.periodFrom && batch.periodTo
          ? `${t('invoices.Period', { from: batch.periodFrom, to: batch.periodTo })} · `
          : ''}
        {t('invoices.CreatedBy', {
          date: batch.creDate.substring(0, 10),
          name: batch.createdBy,
          interpolation: { escapeValue: false }
        })}
      </Typography.Text>
    </>
  );

  const batchColumns: TableProps<IBatchRow>['columns'] = [
    {
      title: t('invoices.Title'),
      key: 'title',
      onCell: () => ({ style: { minWidth: 260 } }),
      render: (_, batch) => batchTitle(batch)
    },
    {
      title: t('invoices.InvoiceDate'),
      dataIndex: 'invoiceDate',
      key: 'invoiceDate',
      className: 'table-cell-nowrap',
      responsive: ['xl']
    },
    { title: t('invoices.DueDate'), dataIndex: 'dueDate', key: 'dueDate', className: 'table-cell-nowrap' },
    { title: t('invoices.Status'), key: 'summary', render: (_, batch) => batchSummary(batch) },
    {
      title: t('invoices.PaidAmount'),
      key: 'sum',
      align: 'right',
      render: (_, batch) => batchSum(batch)
    }
  ];

  const isExpanded = (batch: IBatchRow) => filterActive || expandedKeys.includes(batch.batchId);

  const selectShown = (batch: IBatchRow, ids: number[]) => {
    const shownIds = batch.shownInvoices.map(i => i.invoiceId);
    setSelectedIds(old => [...old.filter(id => !shownIds.includes(id)), ...ids]);
  };

  /** Below a laptop: a card per batch, the invoices as a list with the same actions as the table */
  const batchCards = () => (
    <CardList>
      {batches.map(batch => {
        const shownIds = batch.shownInvoices.map(i => i.invoiceId);
        const selectedShown = selectedIds.filter(id => shownIds.includes(id));
        return (
          <Card key={batch.batchId} size="small">
            {batchTitle(batch)}
            <CardRow>
              <Typography.Text type="secondary">
                {t('invoices.InvoiceDate')} {batch.invoiceDate}
              </Typography.Text>
              <Typography.Text type="secondary">
                {t('invoices.DueDate')} {batch.dueDate}
              </Typography.Text>
            </CardRow>
            <CardRow $wrap>
              <span>{batchSummary(batch)}</span>
              {/* Right also when it is on a row of its own */}
              <span style={{ textAlign: 'right', marginLeft: 'auto' }}>{batchSum(batch)}</span>
            </CardRow>
            {filterActive ? null : (
              <Button
                block
                size="small"
                style={{ marginTop: 8 }}
                onClick={() =>
                  setExpandedKeys(keys =>
                    keys.includes(batch.batchId) ? keys.filter(k => k !== batch.batchId) : [...keys, batch.batchId]
                  )
                }
              >
                {isExpanded(batch)
                  ? t('invoices.HideInvoices')
                  : t('invoices.ShowInvoices', { count: batch.shownInvoices.length })}
              </Button>
            )}
            {isExpanded(batch) ? (
              <InvoiceList>
                {canVerify ? (
                  <CardRow>
                    <Checkbox
                      checked={selectedShown.length > 0 && selectedShown.length === shownIds.length}
                      indeterminate={selectedShown.length > 0 && selectedShown.length < shownIds.length}
                      onChange={e => selectShown(batch, e.target.checked ? shownIds : [])}
                    >
                      {t('invoices.SelectAllShown')}
                    </Checkbox>
                    {selectedActions(batch)}
                  </CardRow>
                ) : null}
                {batch.shownInvoices.map(invoice => (
                  <InvoiceItem key={invoice.invoiceId}>
                    <CardRow>
                      <span>
                        {canVerify ? (
                          <Checkbox
                            checked={selectedIds.includes(invoice.invoiceId)}
                            style={{ marginRight: 8 }}
                            onChange={e =>
                              selectShown(
                                batch,
                                e.target.checked
                                  ? [...selectedShown, invoice.invoiceId]
                                  : selectedShown.filter(id => id !== invoice.invoiceId)
                              )
                            }
                          />
                        ) : null}
                        <Typography.Text strong>{invoice.recipientName}</Typography.Text>
                        {familyTag(invoice)}
                      </span>
                      <Typography.Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
                        #{invoice.invoiceId}
                      </Typography.Text>
                    </CardRow>
                    <CardRow $wrap>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {invoice.message}
                      </Typography.Text>
                      <span style={{ marginLeft: 'auto' }}>{invoiceActions(invoice)}</span>
                    </CardRow>
                    <CardRow $wrap>
                      <span>
                        <InvoiceStatusTag invoice={invoice} t={t} />
                      </span>
                      <span style={{ whiteSpace: 'nowrap' }}>
                        {invoiceLeft(invoice) > 0 ? leftText(invoice) : formatMoney(invoice.total)}
                      </span>
                    </CardRow>
                    {invoice.paidAmount > 0 || invoice.reminders > 0 ? (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {invoice.paidAmount > 0
                          ? `${t('invoices.PaidAmount')} ${formatMoney(invoice.paidAmount)}${
                              invoice.paidDate ? ` (${invoice.paidDate.substring(0, 10)})` : ''
                            }`
                          : ''}
                        {invoice.paidAmount > 0 && invoice.reminders > 0 ? ' · ' : ''}
                        {invoice.reminders > 0 ? `${t('invoices.Reminders')} ${reminderText(invoice)}` : ''}
                      </Typography.Text>
                    ) : null}
                  </InvoiceItem>
                ))}
              </InvoiceList>
            ) : null}
          </Card>
        );
      })}
    </CardList>
  );

  if (!invoicesUrl) return <Alert showIcon type="info" title={t('invoices.NotConfigured')} />;
  if (!sessionModel.isAdmin && !sessionModel.isEconomy)
    return <Alert showIcon type="info" title={t('invoices.OnlyAdminOrEconomy')} />;

  return (
    <>
      {modalContextHolder}
      <Typography.Title level={3}>{t('invoices.Overview')}</Typography.Title>
      {data && !canVerify ? (
        <Alert showIcon type="info" title={t('invoices.OnlyEconomy')} style={{ marginBottom: 12 }} />
      ) : null}
      {loadError ? (
        <Alert
          showIcon
          type="error"
          style={{ marginBottom: 12 }}
          title={t('invoices.LoadFailed', { error: loadError, interpolation: { escapeValue: false } })}
        />
      ) : null}
      <Space wrap style={{ marginBottom: 12 }}>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowCreate(true)}>
          {t('invoices.NewInvoice')}
        </Button>
        <Input.Search
          allowClear
          placeholder={t('invoices.Search')}
          style={{ width: 300 }}
          onChange={e => setSearch(e.target.value)}
        />
        <Select<InvoiceFilterStatus[]>
          allowClear
          mode="multiple"
          placeholder={t('invoices.Status')}
          style={{ minWidth: 200 }}
          options={invoiceStatusOptions(t)}
          value={statusFilter}
          onChange={setStatusFilter}
        />
        <Select<InvoiceBatchType>
          allowClear
          placeholder={t('invoices.FilterType')}
          style={{ minWidth: 150 }}
          options={(['GENERAL', 'EVENT_FEES'] as InvoiceBatchType[]).map(value => ({
            value,
            label: t(`invoices.Type${value}`)
          }))}
          value={typeFilter}
          onChange={setTypeFilter}
        />
        {canVerify && selectedIds.length > 0 ? (
          <>
            <Typography.Text>{t('invoices.Selected', { count: selectedIds.length })}</Typography.Text>
            <Button icon={<EditOutlined />} onClick={() => setStatusInvoices(selectedInvoices)}>
              {t('invoices.ChangeStatus')}
            </Button>
            {selectedInvoices.some(i => !isClosed(i)) ? (
              <Button icon={amountIcon} onClick={() => setAmountInvoices(selectedInvoices)}>
                {t('invoices.ChangeAmount')}
              </Button>
            ) : null}
            {selectedRemindable.length > 0 ? (
              <Button icon={<MailOutlined />} onClick={() => confirmRemind(selectedUnpaid)}>
                {remindText(selectedUnpaid)}
              </Button>
            ) : null}
            <Button onClick={() => setSelectedIds([])}>{t('invoices.SelectNone')}</Button>
          </>
        ) : null}
      </Space>
      {loading && !data ? (
        <SpinnerDiv>
          <Spin size="large" />
        </SpinnerDiv>
      ) : cards ? (
        batchCards()
      ) : (
        <Table<IBatchRow>
          rowKey="batchId"
          size="middle"
          loading={loading || saving}
          columns={batchColumns}
          dataSource={batches}
          pagination={false}
          scroll={{ x: true }}
          expandable={{
            // With a search or a status filter the matching invoices are shown
            expandedRowKeys: filterActive ? batches.map(b => b.batchId) : expandedKeys,
            onExpandedRowsChange: keys => setExpandedKeys([...keys]),
            expandedRowRender: batch => (
              <Table<IInvoice>
                rowKey="invoiceId"
                size="small"
                columns={invoiceColumns(batch)}
                dataSource={batch.shownInvoices}
                pagination={false}
                scroll={{ x: true }}
                rowSelection={
                  canVerify
                    ? {
                        selectedRowKeys: selectedIds.filter(id => batch.shownInvoices.some(i => i.invoiceId === id)),
                        onChange: keys =>
                          selectShown(
                            batch,
                            keys.map(key => Number(key))
                          )
                      }
                    : undefined
                }
              />
            )
          }}
        />
      )}
      {showCreate ? (
        <CreateInvoiceModal
          batchType="GENERAL"
          onClose={created => {
            setShowCreate(false);
            if (created) load();
          }}
        />
      ) : null}
      {historyInvoice ? (
        <InvoiceHistoryModal
          invoice={historyInvoice}
          invoicesUrl={invoicesUrl}
          onClose={() => setHistoryInvoice(undefined)}
        />
      ) : null}
      {statusInvoices ? (
        <SetStatusModal
          invoices={statusInvoices}
          saving={saving}
          onOk={onSetStatus}
          onCancel={() => setStatusInvoices(undefined)}
        />
      ) : null}
      {amountInvoices ? (
        <SetAmountModal
          invoices={amountInvoices.filter(i => !isClosed(i))}
          skipped={amountInvoices.filter(isClosed).length}
          saving={saving}
          onOk={onSetAmount}
          onCancel={() => setAmountInvoices(undefined)}
        />
      ) : null}
    </>
  );
});

export default InvoiceOverview;
