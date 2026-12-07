import { CheckCircleTwoTone, DownloadOutlined } from '@ant-design/icons';
import { Alert, Button, Descriptions, Progress, Result, Space, Typography } from 'antd';
import { observer } from 'mobx-react';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import { IMapOrderStatus } from '../../models/mapExportModel';
import { PostJsonDataWithProgress } from '../../utils/api';
import { useMobxStore } from '../../utils/mobxStore';
import { errorText, formatMoney } from '../invoices/invoiceHelper';

const ItemRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  & + & {
    border-top: 1px solid #f0f0f0;
  }
`;

/** The link to the PDF of an item, the browser downloads it itself (a large file is never in memory) */
export const downloadUrl = (url: string, orderId: number, token: string, item: number, admin = false) =>
  `${url}${url.includes('?') ? '&' : '?'}iType=DOWNLOAD&orderId=${orderId}&token=${encodeURIComponent(token)}&item=${item}${admin ? '&admin=1' : ''}`;

const startDownload = (href: string) => {
  const link = document.createElement('a');
  link.href = href;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export interface IDownloadProgress {
  item: number;
  /** The page being made (1-) of count */
  page: number;
  count: number;
  /** How much of the page is made (0-1, the strips of the map), or the PDF is written */
  part: number;
  writing: boolean;
}

/** Makes the pages of an item one by one (the server makes one page per request), then downloads its PDF */
export const useDownloadOrder = (url: string) => {
  const { sessionModel } = useMobxStore();
  const [progress, setProgress] = useState<IDownloadProgress>();
  const [error, setError] = useState<string>();

  const download = useCallback(
    async (order: { orderId: number; token: string }, item: number, pages: number, ready: boolean, admin = false) => {
      setError(undefined);
      try {
        if (!ready) {
          for (let page = 0; page < pages; page++) {
            setProgress({ item, page: page + 1, count: pages, part: 0, writing: false });
            // The server tells how far it has come with the strips of the map
            await PostJsonDataWithProgress<IMapOrderStatus>(
              url,
              { iType: 'RENDER', orderId: order.orderId, token: order.token, item, page, stream: true },
              true,
              sessionModel.authorizationHeader,
              fetchProgress => {
                const server = fetchProgress.server;
                if (fetchProgress.phase !== 'server' || !server) return;
                setProgress({
                  item,
                  page: page + 1,
                  count: pages,
                  part: server.step === 'map' && server.total ? (server.index ?? 0) / server.total : 1,
                  writing: server.step === 'pdf'
                });
              },
              2
            );
          }
        }
        startDownload(downloadUrl(url, order.orderId, order.token, item, admin));
        return true;
      } catch (e) {
        setError(errorText(e));
        return false;
      } finally {
        setProgress(undefined);
      }
    },
    [sessionModel.authorizationHeader, url]
  );
  return { download, progress, error };
};

export const ProgressText = ({ progress }: { progress: IDownloadProgress }) => {
  const { t } = useTranslation();
  return (
    <div>
      <Typography.Text>
        {progress.writing
          ? t('mapExport.PreparingPdf')
          : progress.count > 1
            ? t('mapExport.Preparing', { page: progress.page, count: progress.count })
            : t('mapExport.PreparingOne')}
      </Typography.Text>
      <Progress
        percent={Math.min(99, Math.round(((progress.page - 1 + progress.part) / progress.count) * 100))}
        status="active"
      />
    </div>
  );
};

interface IDownloadOrderProps {
  url: string;
  order: IMapOrderStatus;
  onNew: () => void;
}

/** The last step: paid, the payment id and a PDF of each item */
const DownloadOrder = observer(({ url, order, onNew }: IDownloadOrderProps) => {
  const { t } = useTranslation();
  const { download, progress, error } = useDownloadOrder(url);
  const [downloaded, setDownloaded] = useState<number[]>([]);

  return (
    <Result
      style={{ padding: '16px 0' }}
      icon={<CheckCircleTwoTone twoToneColor="#52c41a" />}
      title={
        // The responsible prints the maps (the link of the mail)
        order.delivery === 'PRINT'
          ? t('mapExport.PrintDownloadTitle', { date: order.printDate })
          : order.status === 'ADMIN'
            ? t('mapExport.AdminOrder')
            : order.status === 'FREE'
              ? t('mapExport.FreeOrder')
              : t('mapExport.Paid')
      }
      extra={
        <Space vertical size="middle" style={{ width: '100%', maxWidth: 620, textAlign: 'left' }}>
          <Descriptions
            bordered
            size="small"
            column={1}
            items={[
              {
                key: 'id',
                label: t('mapExport.PaymentId'),
                children: (
                  <Typography.Text strong copyable style={{ fontSize: 16 }}>
                    {order.orderCode}
                  </Typography.Text>
                )
              },
              ...(order.paymentReference
                ? [{ key: 'ref', label: t('mapExport.SwishReference'), children: order.paymentReference }]
                : []),
              { key: 'amount', label: t('mapExport.Amount'), children: formatMoney(order.amount) }
            ]}
          />
          <Typography.Text type="secondary">{t('mapExport.PaymentIdInfo')}</Typography.Text>
          {order.items.length > 1 ? (
            <Typography.Text>{t('mapExport.OnePdfEach', { count: order.items.length })}</Typography.Text>
          ) : null}
          <div style={{ border: '1px solid #f0f0f0', borderRadius: 8 }}>
            {order.items.map((item, index) => (
              <ItemRow key={index}>
                <Typography.Text style={{ flex: '1 1 240px' }}>{item.title}</Typography.Text>
                <Button
                  type={downloaded.includes(index) ? 'default' : 'primary'}
                  icon={<DownloadOutlined />}
                  loading={progress?.item === index}
                  disabled={!!progress && progress.item !== index}
                  onClick={() =>
                    download(order, index, item.pages, item.ready).then(
                      ok => ok && setDownloaded(old => [...old.filter(i => i !== index), index])
                    )
                  }
                >
                  {downloaded.includes(index) ? t('mapExport.DownloadAgain') : t('mapExport.Download')}
                </Button>
              </ItemRow>
            ))}
          </div>
          {error ? <Alert showIcon type="error" title={t('mapExport.DownloadFailed', { error })} /> : null}
          {progress ? <ProgressText progress={progress} /> : null}
          <Button onClick={onNew}>{t('mapExport.NewPurchase')}</Button>
        </Space>
      }
    />
  );
});

export default DownloadOrder;
