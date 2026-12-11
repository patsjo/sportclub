import {
  DeleteOutlined,
  EditOutlined,
  FileTextOutlined,
  HistoryOutlined,
  ImportOutlined,
  MailOutlined,
  PlusOutlined,
  PrinterOutlined,
  SendOutlined
} from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Dropdown,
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
  IMailSent,
  IMailTextsResponse,
  InvoiceBatchType,
  InvoiceMailType,
  IReminderResponse,
  ISendInvoicesResponse
} from '../../models/invoiceModel';
import { PostJsonData } from '../../utils/api';
import { useMobxStore } from '../../utils/mobxStore';
import { getInvoiceLettersPdf } from '../../utils/pdfInvoiceLetters';
import { useIsMobile } from '../../utils/useIsMobile';
import { SpinnerDiv } from '../styled/styled';
import CreateInvoiceModal from './CreateInvoiceModal';
import ImportPaymentsModal from './ImportPaymentsModal';
import InvoiceHistoryModal from './InvoiceHistoryModal';
import {
  errorText,
  formatMoney,
  InvoiceFilterStatus,
  invoiceLeft,
  invoiceMatchesSearch,
  invoiceMatchesStatus,
  isMemberHandled,
  InvoiceStatusTag,
  invoiceStatusOptions,
  isClosed,
  isPartlyPaid,
  searchWords,
  lacksEmail,
  mailPayment,
  NoEmailTag
} from './invoiceHelper';
import MailTemplatesModal from './MailTemplatesModal';
import SetAmountModal, { ISetAmountValues } from './SetAmountModal';
import SetStatusModal, { ISetStatusValues } from './SetStatusModal';

/**
 * The unpaid invoices the invoice or a reminder can be emailed for, with at least one email address. Not the invoices
 * the member has marked as handled (paid or a payment registered in the bank).
 */
const canRemind = (invoices: IInvoice[]) =>
  invoices.filter(i => i.status === 'UNPAID' && i.reminderEmails > 0 && !isMemberHandled(i));

/** The unpaid invoices without any email address (not handled by the member), they are printed instead */
const toPrint = (invoices: IInvoice[]) => invoices.filter(i => lacksEmail(i) && !isMemberHandled(i));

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
  const [showImport, setShowImport] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [printing, setPrinting] = useState(false);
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
    const words = searchWords(search);
    const filtered = words.length > 0 || statusFilter.length > 0;
    return (data?.batches ?? [])
      .filter(batch => !typeFilter || batch.batchType === typeFilter)
      .map(batch => ({
        ...batch,
        shownInvoices: batch.invoices.filter(
          invoice => invoiceMatchesStatus(invoice, statusFilter) && invoiceMatchesSearch(invoice, batch, words, t)
        )
      }))
      .filter(batch => !filtered || batch.shownInvoices.length > 0);
  }, [data, search, statusFilter, typeFilter, t]);

  const allInvoices = useMemo(() => data?.batches.flatMap(b => b.invoices) ?? [], [data]);
  const selectedInvoices = allInvoices.filter(i => selectedIds.includes(i.invoiceId));
  const selectedUnpaid = selectedInvoices.filter(i => i.status === 'UNPAID');
  const selectedRemindable = canRemind(selectedUnpaid);
  const filterActive = !!search.trim() || statusFilter.length > 0;
  // The account of the club in the mails, the server doesn't know it
  const payment = useMemo(() => mailPayment(clubModel), [clubModel]);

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

  /** One PDF with the letter (the text of the mail) and the invoice for each invoice, for those without email */
  const printLetters = useCallback(
    async (type: InvoiceMailType, invoices: IInvoice[]) => {
      if (invoices.length === 0) return;
      setPrinting(true);
      const response = await post<IMailTextsResponse>({
        iType: 'MAIL_TEXTS',
        type,
        invoiceIds: invoices.map(i => i.invoiceId),
        payment
      });
      if (response) {
        try {
          await getInvoiceLettersPdf(
            clubModel.corsProxy ?? '',
            clubModel.logo.url,
            clubModel.clubInfo.name || clubModel.title,
            clubModel.clubInfo,
            clubModel.invoice,
            t('invoices.InvoiceFee'),
            invoices,
            response.mails,
            t(`invoices.PrintFileName${type}`, { date: new Date().toISOString().substring(0, 10) })
          );
        } catch (e) {
          message.error(t('invoices.PdfFailed', { error: errorText(e), interpolation: { escapeValue: false } }));
        }
      }
      setPrinting(false);
    },
    [clubModel, payment, post, t]
  );

  /** Who got the mail, and the invoices without email address with a button that prints them */
  const showMailResult = useCallback(
    (type: InvoiceMailType, sent: IMailSent[], noEmail: IInvoice[]) => {
      const dialog = modal.info({
        title: t(`invoices.MailResult${type}`),
        width: 640,
        content: (
          <>
            <ul style={{ paddingInlineStart: 20 }}>
              {sent.map(r => (
                <li key={r.invoiceId}>
                  {r.sentTo.length > 0 ? (
                    t('invoices.ReminderSent', {
                      name: r.recipientName,
                      emails: r.sentTo.join(', '),
                      interpolation: { escapeValue: false }
                    })
                  ) : (
                    <Typography.Text type="warning">
                      {t('invoices.MailNotSent', { name: r.recipientName, interpolation: { escapeValue: false } })}
                    </Typography.Text>
                  )}
                </li>
              ))}
            </ul>
            {noEmail.length > 0 ? (
              <Alert
                showIcon
                type="warning"
                title={t('invoices.PrintNoEmail', {
                  count: noEmail.length,
                  names: noEmail.map(i => i.recipientName).join(', '),
                  interpolation: { escapeValue: false }
                })}
                action={
                  <Button
                    size="small"
                    icon={<PrinterOutlined />}
                    onClick={() => {
                      dialog.destroy();
                      printLetters(type, noEmail);
                    }}
                  >
                    {t('invoices.Print')}
                  </Button>
                }
              />
            ) : null}
          </>
        )
      });
    },
    [modal, printLetters, t]
  );

  const onMail = useCallback(
    async (type: InvoiceMailType, invoices: IInvoice[], noEmail: IInvoice[]) => {
      let sent: IMailSent[] = [];
      if (invoices.length > 0) {
        const invoiceIds = invoices.map(i => i.invoiceId);
        if (type === 'REMINDER') {
          const response = await post<IReminderResponse>({ iType: 'REMIND', invoiceIds, payment });
          if (!response) return;
          replaceInvoices(response.invoices);
          sent = response.reminders;
        } else {
          const response = await post<ISendInvoicesResponse>({ iType: 'SEND_INVOICES', invoiceIds, payment });
          if (!response) return;
          replaceInvoices(response.invoices);
          sent = response.sent;
        }
      }
      showMailResult(type, sent, noEmail);
    },
    [payment, post, replaceInvoices, showMailResult]
  );

  /**
   * Emails the invoice or a reminder for the unpaid invoices that have an email address, the ones without are printed
   * afterwards (a button in the result)
   */
  const confirmMail = useCallback(
    (type: InvoiceMailType, unpaid: IInvoice[]) => {
      const mailable = canRemind(unpaid);
      const noEmail = toPrint(unpaid);
      const skipped = unpaid.length - mailable.length - noEmail.length;
      // Nothing to email, only to print
      if (mailable.length === 0) {
        printLetters(type, noEmail);
        return;
      }
      modal.confirm({
        title:
          type === 'REMINDER'
            ? t('invoices.SendRemindersConfirm', { count: mailable.length })
            : t('invoices.SendInvoicesConfirm', { count: mailable.length }),
        content: (
          <>
            {type === 'INVOICE' && unpaid.some(i => i.emailSentDate) ? (
              <Typography.Paragraph type="warning">
                {t('invoices.SendInvoicesAgain', { count: unpaid.filter(i => i.emailSentDate).length })}
              </Typography.Paragraph>
            ) : null}
            {noEmail.length > 0 ? (
              <Typography.Paragraph>{t('invoices.MailNoEmailPrint', { count: noEmail.length })}</Typography.Paragraph>
            ) : null}
            {skipped > 0 ? (
              <Typography.Paragraph type="secondary">
                {t('invoices.MailSkippedHandled', { count: skipped })}
              </Typography.Paragraph>
            ) : null}
          </>
        ),
        onOk: () => onMail(type, mailable, noEmail)
      });
    },
    [modal, onMail, printLetters, t]
  );

  /** "Påminn (2)" or "Påminn (2 av 3)" when some of the unpaid have no email address */
  const remindText = (unpaid: IInvoice[]) =>
    canRemind(unpaid).length < unpaid.length
      ? t('invoices.SendRemindersOf', { count: canRemind(unpaid).length, total: unpaid.length })
      : t('invoices.SendReminders', { count: unpaid.length });

  const sendText = (unpaid: IInvoice[]) =>
    canRemind(unpaid).length < unpaid.length
      ? t('invoices.SendInvoicesOf', { count: canRemind(unpaid).length, total: unpaid.length })
      : t('invoices.SendInvoices', { count: unpaid.length });

  /** Prints the invoices or the reminders (the letter and the invoice) of the unpaid ones */
  const printMenu = (unpaid: IInvoice[]) => ({
    items: (['INVOICE', 'REMINDER'] as InvoiceMailType[]).map(type => ({
      key: type,
      label: t(`invoices.Print${type}`, { count: unpaid.length })
    })),
    onClick: ({ key }: { key: string }) => printLetters(key as InvoiceMailType, unpaid)
  });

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
        {canRemind(unpaid).length > 0 || toPrint(unpaid).length > 0 ? (
          <Tooltip title={sendText(unpaid)}>
            <Button
              size="small"
              type="primary"
              icon={<SendOutlined />}
              onClick={() => confirmMail('INVOICE', unpaid)}
            />
          </Tooltip>
        ) : (
          buttonSpacer
        )}
        {canRemind(unpaid).length > 0 || toPrint(unpaid).length > 0 ? (
          <Tooltip title={remindText(unpaid)}>
            <Button
              size="small"
              type="primary"
              icon={<MailOutlined />}
              onClick={() => confirmMail('REMINDER', unpaid)}
            />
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
            <>
              <Tooltip title={invoice.emailSentDate ? t('invoices.SendInvoiceAgain') : t('invoices.SendInvoice')}>
                <Button size="small" icon={<SendOutlined />} onClick={() => confirmMail('INVOICE', [invoice])} />
              </Tooltip>
              <Tooltip title={t('invoices.SendReminder')}>
                <Button size="small" icon={<MailOutlined />} onClick={() => confirmMail('REMINDER', [invoice])} />
              </Tooltip>
            </>
          ) : toPrint([invoice]).length > 0 ? (
            <>
              {buttonSpacer}
              <Dropdown menu={printMenu([invoice])} trigger={['click']}>
                <Tooltip title={t('invoices.PrintNoEmailOne')}>
                  <Button size="small" icon={<PrinterOutlined />} loading={printing} />
                </Tooltip>
              </Dropdown>
            </>
          ) : (
            <>
              {buttonSpacer}
              {buttonSpacer}
            </>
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

  /** When the invoice was emailed, the reminders, and without email address that it is printed */
  const mailsText = (invoice: IInvoice) => (
    <>
      {invoice.emailSentDate ? (
        <div>{t('invoices.EmailSentOn', { date: invoice.emailSentDate.substring(0, 10) })}</div>
      ) : null}
      {invoice.reminders > 0 ? <div>{`${t('invoices.Reminders')} ${reminderText(invoice)}`}</div> : null}
      {lacksEmail(invoice) ? <NoEmailTag t={t} /> : null}
    </>
  );
  const hasMails = (invoice: IInvoice) => !!invoice.emailSentDate || invoice.reminders > 0 || lacksEmail(invoice);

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
    ...(batch.shownInvoices.some(hasMails)
      ? [
          {
            title: t('invoices.Mails'),
            key: 'mails',
            className: 'table-cell-nowrap',
            render: (_: unknown, i: IInvoice) => mailsText(i)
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
                    {invoice.paidAmount > 0 || invoice.reminders > 0 || invoice.emailSentDate ? (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {[
                          invoice.paidAmount > 0
                            ? `${t('invoices.PaidAmount')} ${formatMoney(invoice.paidAmount)}${
                                invoice.paidDate ? ` (${invoice.paidDate.substring(0, 10)})` : ''
                              }`
                            : '',
                          invoice.emailSentDate
                            ? t('invoices.EmailSentOn', { date: invoice.emailSentDate.substring(0, 10) })
                            : '',
                          invoice.reminders > 0 ? `${t('invoices.Reminders')} ${reminderText(invoice)}` : ''
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Typography.Text>
                    ) : null}
                    {lacksEmail(invoice) ? (
                      <span>
                        <NoEmailTag t={t} />
                      </span>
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
        {canVerify ? (
          <>
            <Button icon={<ImportOutlined />} onClick={() => setShowImport(true)}>
              {t('invoices.ImportPaymentsButton')}
            </Button>
            <Button icon={<FileTextOutlined />} onClick={() => setShowTemplates(true)}>
              {t('invoices.MailTemplates')}
            </Button>
          </>
        ) : null}
        <Input.Search
          allowClear
          placeholder={t('invoices.Search')}
          style={{ width: 340 }}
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
            {selectedRemindable.length > 0 || toPrint(selectedUnpaid).length > 0 ? (
              <>
                <Button icon={<SendOutlined />} onClick={() => confirmMail('INVOICE', selectedUnpaid)}>
                  {sendText(selectedUnpaid)}
                </Button>
                <Button icon={<MailOutlined />} onClick={() => confirmMail('REMINDER', selectedUnpaid)}>
                  {remindText(selectedUnpaid)}
                </Button>
              </>
            ) : null}
            {selectedUnpaid.length > 0 ? (
              <Dropdown menu={printMenu(selectedUnpaid)} trigger={['click']}>
                <Button icon={<PrinterOutlined />} loading={printing}>
                  {t('invoices.Print')}
                </Button>
              </Dropdown>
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
      {showImport && invoicesUrl ? (
        <ImportPaymentsModal
          invoices={allInvoices}
          invoicesUrl={invoicesUrl}
          onSaved={replaceInvoices}
          onClose={() => setShowImport(false)}
        />
      ) : null}
      {showTemplates && invoicesUrl ? (
        <MailTemplatesModal
          invoicesUrl={invoicesUrl}
          invoices={allInvoices.filter(i => !isClosed(i))}
          onClose={() => setShowTemplates(false)}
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
