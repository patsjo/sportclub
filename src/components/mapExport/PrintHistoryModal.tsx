import { Alert, Modal, Table, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IMapInvoiceOrder, IMapPrintHistory, MapPrintStatus } from '../../models/mapExportModel';
import { errorText } from '../invoices/invoiceHelper';

interface IPrintHistoryModalProps {
  order: IMapInvoiceOrder;
  post: <T>(values: Record<string, unknown>) => Promise<T | undefined>;
  onClose: () => void;
}

/** Every change of the status of a map printed by the club: when, from what to what and by whom */
const PrintHistoryModal = ({ order, post, onClose }: IPrintHistoryModalProps) => {
  const { t } = useTranslation();
  const [history, setHistory] = useState<IMapPrintHistory[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    post<{ history: IMapPrintHistory[] }>({ iType: 'PRINT_HISTORY', orderId: order.orderId })
      .then(response => setHistory(response?.history ?? []))
      .catch(e => setError(t('mapExport.PrintHistoryFailed', { error: errorText(e) })));
  }, [order.orderId, post, t]);

  const statusText = (status: MapPrintStatus) => t(`mapExport.PrintStatus${status}`);

  return (
    <Modal
      open
      destroyOnHidden
      title={t('mapExport.PrintHistoryTitle', { code: order.orderCode })}
      footer={null}
      onCancel={onClose}
    >
      {error ? <Alert showIcon type="error" title={error} /> : null}
      <Table<IMapPrintHistory>
        size="small"
        rowKey={h => `${h.date}|${h.oldStatus}|${h.newStatus}`}
        loading={!history && !error}
        dataSource={history ?? []}
        pagination={false}
        locale={{ emptyText: t('mapExport.NoPrintHistory') }}
        columns={[
          {
            title: t('mapExport.PrintHistoryDate'),
            key: 'date',
            render: (_, h) => <span style={{ whiteSpace: 'nowrap' }}>{h.date.substring(0, 16)}</span>
          },
          {
            title: t('mapExport.PrintHistoryChange'),
            key: 'change',
            render: (_, h) =>
              h.oldStatus ? `${statusText(h.oldStatus)} → ${statusText(h.newStatus)}` : statusText(h.newStatus)
          },
          {
            title: t('mapExport.PrintHistoryBy'),
            key: 'by',
            render: (_, h) =>
              h.changedBy ?? (
                <Typography.Text type="secondary">
                  {t(h.oldStatus ? 'mapExport.PrintHistoryAutomatic' : 'mapExport.PrintHistoryBuyer')}
                </Typography.Text>
              )
          }
        ]}
      />
    </Modal>
  );
};

export default PrintHistoryModal;
