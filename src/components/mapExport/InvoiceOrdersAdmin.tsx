import { DeleteOutlined, HistoryOutlined, MailOutlined } from '@ant-design/icons';
import { Alert, Button, Modal, Popconfirm, Select, Space, Table, Tag, Typography } from 'antd';
import dayjs from 'dayjs';
import { observer } from 'mobx-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IMapInvoiceOrder, MapPrintStatus, mapPrintStatuses } from '../../models/mapExportModel';
import { useMobxStore } from '../../utils/mobxStore';
import { errorText, formatMoney } from '../invoices/invoiceHelper';
import PrintHistoryModal from './PrintHistoryModal';
import PrintOrderTag from './PrintOrderTag';

/** The unpaid invoice orders and the first due date of them (YYYY-MM-DD), for the badge */
export const unpaidInvoiceCounts = (orders: IMapInvoiceOrder[]) => {
  const unpaid = orders.filter(o => o.status === 'UNPAID');
  const dueDates = unpaid
    .map(o => o.invoiceDueDate)
    .filter((date): date is string => !!date)
    .sort();
  return { count: unpaid.length, firstDueDate: dueDates[0] ?? null };
};

/** Unpaid and the due date has passed */
export const invoiceOverdue = (order: IMapInvoiceOrder, today = dayjs()) =>
  order.status === 'UNPAID' &&
  !!order.invoiceDueDate &&
  dayjs(order.invoiceDueDate).startOf('day').isBefore(today.startOf('day'));

interface IInvoiceOrdersAdminProps {
  post: <T>(values: Record<string, unknown>) => Promise<T | undefined>;
}

const dateText = (date: string | null) =>
  date ? <span style={{ whiteSpace: 'nowrap' }}>{date.substring(0, 10)}</span> : null;

/**
 * The maps ordered with an invoice: when the payment is seen on the account the order is paid and the buyer gets a
 * mail with the link to download the maps. An order made by mistake is deleted (only when it isn't paid). Also the
 * maps printed by the club (paid with Swish, an invoice or free), their status changed by the administrator (ordered,
 * paid, printed, delivered) with the history of when and by whom.
 */
const InvoiceOrdersAdmin = observer(({ post }: IInvoiceOrdersAdminProps) => {
  const { t } = useTranslation();
  const { sessionModel } = useMobxStore();
  const { setMapInvoiceCounts } = sessionModel;
  const [orders, setOrders] = useState<IMapInvoiceOrder[]>();
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<number>();
  const [error, setError] = useState<string>();
  // The status of the printed maps can be changed (undefined: an older server)
  const [canSetPrintStatus, setCanSetPrintStatus] = useState<boolean>();
  const [historyOrder, setHistoryOrder] = useState<IMapInvoiceOrder>();
  const [modal, modalContext] = Modal.useModal();

  const show = useCallback(
    (list: IMapInvoiceOrder[], printStatus?: boolean) => {
      setOrders(list);
      if (printStatus !== undefined) setCanSetPrintStatus(printStatus);
      const { count, firstDueDate } = unpaidInvoiceCounts(list);
      setMapInvoiceCounts(count, firstDueDate);
    },
    [setMapInvoiceCounts]
  );

  useEffect(() => {
    setLoading(true);
    post<{ orders: IMapInvoiceOrder[]; printStatus?: boolean }>({ iType: 'INVOICE_ORDERS' })
      .then(response => show(response?.orders ?? [], response?.printStatus))
      .catch(e => setError(t('mapExport.InvoiceOrdersFailed', { error: errorText(e) })))
      .finally(() => setLoading(false));
  }, [post, show, t]);

  const act = (order: IMapInvoiceOrder, values: Record<string, unknown>) => {
    setBusy(order.orderId);
    setError(undefined);
    post<{ orders: IMapInvoiceOrder[] }>({ ...values, orderId: order.orderId })
      .then(response => response && show(response.orders))
      .catch(e => setError(errorText(e)))
      .finally(() => setBusy(undefined));
  };
  // The page of the shop in this web site, the link of the mail opens the order there
  const shopUrl = `${window.location.origin}/shop`;
  const sendLink = (order: IMapInvoiceOrder) => act(order, { iType: 'INVOICE_LINK', shopUrl });
  // Paid of an unpaid invoice is also the receipt to the buyer, asked first
  const setPrintStatus = (order: IMapInvoiceOrder, printStatus: MapPrintStatus) => {
    const change = () => act(order, { iType: 'SET_PRINT_STATUS', printStatus, shopUrl });
    if (printStatus === 'PAID' && order.paymentMethod === 'INVOICE' && order.status === 'UNPAID')
      void modal.confirm({
        title: t('mapExport.PaidSendReceiptConfirm', {
          code: order.orderCode,
          amount: formatMoney(order.amount),
          email: order.invoiceEmail
        }),
        okText: t('mapExport.PaidSendReceipt'),
        cancelText: t('mapExport.Cancel'),
        onOk: change
      });
    else change();
  };
  const isInvoice = (order: IMapInvoiceOrder) => order.paymentMethod === 'INVOICE';

  return (
    <Space vertical style={{ width: '100%' }}>
      {modalContext}
      <Typography.Text type="secondary">{t('mapExport.InvoiceOrdersInfo')}</Typography.Text>
      {error ? <Alert showIcon closable type="error" title={error} onClose={() => setError(undefined)} /> : null}
      {canSetPrintStatus === false && orders?.some(o => o.delivery === 'PRINT') ? (
        <Alert showIcon type="warning" title={t('mapExport.PrintStatusMissing')} />
      ) : null}
      {historyOrder ? (
        <PrintHistoryModal order={historyOrder} post={post} onClose={() => setHistoryOrder(undefined)} />
      ) : null}
      <Table<IMapInvoiceOrder>
        size="small"
        rowKey="orderId"
        loading={loading}
        dataSource={orders ?? []}
        pagination={{ pageSize: 25, hideOnSinglePage: true }}
        // As wide as the content, it scrolls sideways on a phone (the invoice number stays)
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: t('mapExport.NoInvoiceOrders') }}
        columns={[
          { title: t('mapExport.InvoiceNumber'), dataIndex: 'orderCode', key: 'orderCode', fixed: 'start' },
          { title: t('mapExport.OrderDate'), key: 'date', render: (_, o) => dateText(o.creDate) },
          {
            title: t('mapExport.What'),
            key: 'title',
            render: (_, o) => (
              <Space vertical size={0} style={{ minWidth: 220 }}>
                <PrintOrderTag order={o} />
                {o.items.map((item, index) => (
                  <Typography.Text key={index}>{item.title}</Typography.Text>
                ))}
              </Space>
            )
          },
          {
            title: t('mapExport.Amount'),
            key: 'amount',
            render: (_, o) => (
              <Space vertical size={0}>
                <span style={{ whiteSpace: 'nowrap' }}>{formatMoney(o.amount)}</span>
                <Typography.Text type="secondary">
                  {t(isInvoice(o) ? 'mapExport.Invoice' : 'mapExport.Swish')}
                </Typography.Text>
              </Space>
            )
          },
          {
            title: t('mapExport.Buyer'),
            key: 'buyer',
            render: (_, o) => (
              <Space vertical size={0}>
                {o.buyerName ? <Typography.Text>{o.buyerName}</Typography.Text> : null}
                {o.invoiceEmail ? (
                  <Typography.Text copyable type="secondary">
                    {o.invoiceEmail}
                  </Typography.Text>
                ) : null}
              </Space>
            )
          },
          {
            title: t('mapExport.DueDate'),
            key: 'due',
            render: (_, o) =>
              !isInvoice(o) ? null : invoiceOverdue(o) ? (
                <Space size={4}>
                  <Typography.Text type="danger">{dateText(o.invoiceDueDate)}</Typography.Text>
                  <Tag color="red">{t('mapExport.Overdue')}</Tag>
                </Space>
              ) : (
                dateText(o.invoiceDueDate)
              )
          },
          {
            title: t('mapExport.InvoiceSentColumn'),
            key: 'invoiceSent',
            render: (_, o) =>
              !isInvoice(o) ? null : o.invoiceSentDate ? (
                dateText(o.invoiceSentDate)
              ) : (
                <Tag color="orange">{t('mapExport.NotSent')}</Tag>
              )
          },
          {
            title: t('mapExport.Status'),
            key: 'status',
            render: (_, o) =>
              o.status === 'UNPAID' ? (
                <Tag color="blue">{t('mapExport.StatusUNPAID')}</Tag>
              ) : (
                <Space size={4}>
                  <Tag color="green">{t(`mapExport.Status${o.status}`)}</Tag>
                  {dateText(o.paidDate)}
                </Space>
              )
          },
          {
            title: t('mapExport.PrintStatusColumn'),
            key: 'printStatus',
            render: (_, o) =>
              o.delivery !== 'PRINT' ? null : (
                <Space size={4}>
                  <Select<MapPrintStatus>
                    size="small"
                    style={{ width: 120 }}
                    // From an older server: as the server shows it
                    value={o.printStatus ?? (o.status === 'UNPAID' ? 'ORDERED' : 'PAID')}
                    disabled={!canSetPrintStatus || busy !== undefined}
                    options={mapPrintStatuses.map(status => ({
                      value: status,
                      label: t(`mapExport.PrintStatus${status}`)
                    }))}
                    aria-label={t('mapExport.PrintStatusColumn')}
                    onChange={status => setPrintStatus(o, status)}
                  />
                  {canSetPrintStatus ? (
                    <Button
                      size="small"
                      type="text"
                      icon={<HistoryOutlined />}
                      aria-label={t('mapExport.PrintHistory')}
                      title={t('mapExport.PrintHistory')}
                      onClick={() => setHistoryOrder(o)}
                    />
                  ) : null}
                </Space>
              )
          },
          {
            title: t('mapExport.LinkSent'),
            key: 'linkSent',
            render: (_, o) =>
              !isInvoice(o) ? null : o.linkSentDate ? (
                dateText(o.linkSentDate)
              ) : o.status === 'UNPAID' ? null : (
                <Tag color="orange">{t('mapExport.NotSent')}</Tag>
              )
          },
          {
            title: '',
            key: 'actions',
            render: (_, o) =>
              // Paid with Swish (a printed map): nothing to mail here
              !isInvoice(o) ? null : (
                <Space size={4}>
                  {o.status === 'UNPAID' ? (
                    <Popconfirm
                      title={t(
                        o.delivery === 'PRINT' ? 'mapExport.PaidSendReceiptConfirm' : 'mapExport.PaidSendLinkConfirm',
                        {
                          code: o.orderCode,
                          amount: formatMoney(o.amount),
                          email: o.invoiceEmail
                        }
                      )}
                      okText={t(o.delivery === 'PRINT' ? 'mapExport.PaidSendReceipt' : 'mapExport.PaidSendLink')}
                      onConfirm={() => sendLink(o)}
                    >
                      <Button
                        size="small"
                        type="primary"
                        icon={<MailOutlined />}
                        loading={busy === o.orderId}
                        disabled={busy !== undefined}
                      >
                        {t(o.delivery === 'PRINT' ? 'mapExport.PaidSendReceipt' : 'mapExport.PaidSendLink')}
                      </Button>
                    </Popconfirm>
                  ) : (
                    <Popconfirm
                      title={t(
                        o.delivery === 'PRINT' ? 'mapExport.SendReceiptAgainConfirm' : 'mapExport.SendLinkAgainConfirm',
                        {
                          code: o.orderCode,
                          email: o.invoiceEmail
                        }
                      )}
                      okText={t(o.delivery === 'PRINT' ? 'mapExport.SendReceiptAgain' : 'mapExport.SendLinkAgain')}
                      onConfirm={() => sendLink(o)}
                    >
                      <Button
                        size="small"
                        type={o.linkSentDate ? 'default' : 'primary'}
                        icon={<MailOutlined />}
                        loading={busy === o.orderId}
                        disabled={busy !== undefined}
                      >
                        {o.delivery === 'PRINT'
                          ? t(o.linkSentDate ? 'mapExport.SendReceiptAgain' : 'mapExport.PaidSendReceipt')
                          : t(o.linkSentDate ? 'mapExport.SendLinkAgain' : 'mapExport.PaidSendLink')}
                      </Button>
                    </Popconfirm>
                  )}
                  {o.status === 'UNPAID' ? (
                    <Popconfirm
                      title={t('mapExport.DeleteInvoiceOrderConfirm', { code: o.orderCode })}
                      okText={t('common.Delete')}
                      okButtonProps={{ danger: true }}
                      onConfirm={() => act(o, { iType: 'DELETE_INVOICE_ORDER' })}
                    >
                      <Button
                        danger
                        size="small"
                        type="text"
                        icon={<DeleteOutlined />}
                        disabled={busy !== undefined}
                        aria-label={t('common.Delete')}
                        title={t('common.Delete')}
                      />
                    </Popconfirm>
                  ) : null}
                </Space>
              )
          }
        ]}
      />
    </Space>
  );
});

export default InvoiceOrdersAdmin;
