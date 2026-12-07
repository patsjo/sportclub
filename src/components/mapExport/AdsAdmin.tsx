import { DeleteOutlined, InboxOutlined } from '@ant-design/icons';
import { Alert, Button, Col, Popconfirm, Row, Space, Spin, Typography, Upload, message } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import { IMapAd } from '../../models/mapExportModel';
import { errorText } from '../invoices/invoiceHelper';
import { prepareAdSvg } from './adSvg';

/** The largest picture that is uploaded */
const MAX_AD_BYTES = 5 * 1024 * 1024;

const AdImage = styled.img`
  display: block;
  width: 100%;
  height: 100px;
  object-fit: contain;
  background: #ffffff;
  border: 1px solid #d9d9d9;
  border-radius: 6px;
`;

interface IAdsAdminProps {
  /** Undefined while they are loaded */
  ads: IMapAd[] | undefined;
  /** Why they couldn't be loaded */
  error?: string;
  imageUrl: (adId: number) => string;
  /** A picture (an SVG, PNG or JPEG data url) is saved in the library, its title the name of the file */
  onUpload: (title: string, image: string) => Promise<void>;
  onDelete: (adId: number) => Promise<void>;
}

/** What was changed in an SVG so the PDF can draw it */
const svgWarningKeys = {
  text: 'mapExport.AdSvgText',
  gradient: 'mapExport.AdSvgGradient',
  effects: 'mapExport.AdSvgEffects',
  image: 'mapExport.AdSvgImage'
} as const;

const isSvg = (file: File) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);

const readDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read'));
    reader.readAsDataURL(file);
  });

/** The advertisements of the club: pictures dropped here, then dragged to the pages of the OCAD courses */
const AdsAdmin = ({ ads, error, imageUrl, onUpload, onDelete }: IAdsAdminProps) => {
  const { t } = useTranslation();
  const [messageApi, contextHolder] = message.useMessage();
  const [uploading, setUploading] = useState(0);

  const upload = async (file: File) => {
    if ((!['image/png', 'image/jpeg'].includes(file.type) && !isSvg(file)) || file.size > MAX_AD_BYTES) {
      messageApi.error(t('mapExport.AdFileWrong', { file: file.name }));
      return;
    }
    let picture: Blob = file;
    if (isSvg(file)) {
      // Made so the PDF draws it as it is seen here
      try {
        const prepared = prepareAdSvg(await file.text());
        picture = new Blob([prepared.svg], { type: 'image/svg+xml' });
        if (picture.size > MAX_AD_BYTES) throw new Error('size');
        prepared.warnings.forEach(warning =>
          messageApi.warning({
            content: t(svgWarningKeys[warning], { file: file.name }),
            duration: 10
          })
        );
      } catch {
        messageApi.error(t('mapExport.AdFileWrong', { file: file.name }));
        return;
      }
    }
    setUploading(count => count + 1);
    try {
      await onUpload(file.name.replace(/\.[^.]+$/, ''), await readDataUrl(picture));
      messageApi.success(t('mapExport.AdSaved'));
    } catch (e) {
      messageApi.error(errorText(e));
    } finally {
      setUploading(count => count - 1);
    }
  };

  return (
    <Space vertical style={{ width: '100%' }}>
      {contextHolder}
      <Typography.Text type="secondary">{t('mapExport.AdLibraryInfo')}</Typography.Text>
      <Alert showIcon type="info" title={t('mapExport.AdSvgInfo')} />
      {error ? <Alert showIcon type="warning" title={error} /> : null}
      <Upload.Dragger
        multiple
        accept="image/svg+xml,.svg,image/png,image/jpeg"
        showUploadList={false}
        disabled={!!error}
        beforeUpload={file => {
          void upload(file);
          // Saved by onUpload, not sent by the upload
          return false;
        }}
      >
        <p className="ant-upload-drag-icon">
          <InboxOutlined />
        </p>
        <p className="ant-upload-text">{t('mapExport.UploadAds')}</p>
      </Upload.Dragger>
      {uploading > 0 || (!ads && !error) ? <Spin /> : null}
      <Row gutter={[12, 12]}>
        {(ads ?? []).map(ad => (
          <Col key={ad.adId} xs={12} sm={8} md={6} lg={4}>
            <AdImage src={imageUrl(ad.adId)} alt={ad.title} title={ad.title} />
            <Space size={4} style={{ width: '100%', justifyContent: 'space-between' }}>
              <Typography.Text ellipsis style={{ maxWidth: 120 }}>
                {ad.title}
              </Typography.Text>
              <Popconfirm
                title={t('mapExport.DeleteAdConfirm')}
                okText={t('common.Yes')}
                cancelText={t('common.No')}
                onConfirm={() => onDelete(ad.adId).catch(e => messageApi.error(errorText(e)))}
              >
                <Button danger size="small" type="text" icon={<DeleteOutlined />} aria-label={t('common.Delete')} />
              </Popconfirm>
            </Space>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {ad.mime === 'image/svg+xml'
                ? 'SVG'
                : `${ad.mime === 'image/jpeg' ? 'JPEG' : 'PNG'} ${ad.width} × ${ad.height} px`}
            </Typography.Text>
          </Col>
        ))}
      </Row>
    </Space>
  );
};

export default AdsAdmin;
