import { UploadOutlined } from '@ant-design/icons';
import { Alert, Button, Form, Input, Modal, Progress, Select, Space, Typography, Upload } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CourseDifficulty } from '../../models/mapExportModel';
import { IExtentProps } from '../../models/mobxClubModel';
import { errorText } from '../invoices/invoiceHelper';
import { difficultyOptions } from './Difficulty';
import { imageExtent, parseWorldFile } from './mapExportHelper';
import { forEachPngChunk, IPngCourseImage, pngOverview, pngSize, readPng } from './pngCourseUpload';

interface IPngCourseModalProps {
  /** Where the map is, to warn when the image is somewhere else */
  mapExtent?: IExtentProps | null;
  /** Saves the course, returns its id */
  onCreate: (course: {
    name: string;
    difficulty: CourseDifficulty | null;
    left: number;
    top: number;
    pixelSize: number;
    width: number;
    height: number;
    overview: string;
  }) => Promise<number>;
  onChunk: (courseId: number, x: number, y: number, image: string) => Promise<void>;
  onComplete: (courseId: number, extent: IExtentProps) => Promise<void>;
  onClose: () => void;
}

/** A course from a georeferenced PNG (OCAD, Google Mercator), uploaded in pieces */
const PngCourseModal = ({ mapExtent, onCreate, onChunk, onComplete, onClose }: IPngCourseModalProps) => {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [difficulty, setDifficulty] = useState<CourseDifficulty | null>(null);
  const [pngFile, setPngFile] = useState<File>();
  const [image, setImage] = useState<IPngCourseImage>();
  const [world, setWorld] = useState<{ left: number; top: number; pixelSize: number }>();
  const [error, setError] = useState<string>();
  const [progress, setProgress] = useState<{ done: number; count: number }>();

  const readImage = (file: File) => {
    setError(undefined);
    setPngFile(file);
    setImage(undefined);
    if (!name) setName(file.name.replace(/\.png$/i, ''));
    readPng(file)
      .then(setImage)
      .catch(async e => {
        const size = await pngSize(file).catch(() => undefined);
        setError(
          size && size.width * size.height > 50000000
            ? t('mapExport.PngTooLarge', size)
            : t('mapExport.PngReadFailed', { error: errorText(e) })
        );
      });
    return false;
  };

  const readWorld = (file: File) => {
    setError(undefined);
    file
      .text()
      .then(text => setWorld(parseWorldFile(text)))
      .catch(e => setError(t('mapExport.PngReadFailed', { error: errorText(e) })));
    return false;
  };

  const extent = image && world ? imageExtent({ ...world, width: image.width, height: image.height }) : undefined;
  const outside =
    extent && mapExtent
      ? extent.xmax < mapExtent.xmin ||
        extent.xmin > mapExtent.xmax ||
        extent.ymax < mapExtent.ymin ||
        extent.ymin > mapExtent.ymax
      : false;

  const upload = async () => {
    if (!image || !world) return;
    setError(undefined);
    setProgress({ done: 0, count: 1 });
    try {
      const courseId = await onCreate({
        name: name.trim(),
        difficulty,
        ...world,
        width: image.width,
        height: image.height,
        overview: await pngOverview(image)
      });
      const drawn = await forEachPngChunk(image, world, async (chunk, done, count) => {
        if (chunk) await onChunk(courseId, chunk.x, chunk.y, chunk.image);
        setProgress({ done, count });
      });
      await onComplete(courseId, drawn);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setProgress(undefined);
    }
  };

  return (
    <Modal
      open
      destroyOnHidden
      width="min(96vw, 640px)"
      title={t('mapExport.AddPngCourse')}
      closable={!progress}
      maskClosable={false}
      footer={
        <Space>
          <Button disabled={!!progress} onClick={onClose}>
            {t('mapExport.Cancel')}
          </Button>
          <Button
            type="primary"
            disabled={!image || !world || !name.trim() || outside}
            loading={!!progress}
            onClick={upload}
          >
            {t('mapExport.Upload')}
          </Button>
        </Space>
      }
      onCancel={progress ? undefined : onClose}
    >
      <Space vertical style={{ width: '100%' }}>
        <Typography.Paragraph style={{ marginBottom: 0 }}>{t('mapExport.PngInfo')}</Typography.Paragraph>
        <Form layout="vertical">
          <Form.Item label={t('mapExport.PngFile')} style={{ marginBottom: 8 }}>
            <Upload accept=".png,image/png" maxCount={1} beforeUpload={readImage} showUploadList={false}>
              <Button icon={<UploadOutlined />}>{pngFile ? pngFile.name : t('mapExport.PngFile')}</Button>
            </Upload>
            {image ? (
              <Typography.Text type="secondary" style={{ marginLeft: 8 }}>
                {image.width} × {image.height}
              </Typography.Text>
            ) : null}
          </Form.Item>
          <Form.Item label={t('mapExport.PgwFile')} style={{ marginBottom: 8 }}>
            <Upload accept=".pgw,.pngw,.wld,text/plain" maxCount={1} beforeUpload={readWorld} showUploadList={false}>
              <Button icon={<UploadOutlined />}>{t('mapExport.PgwFile')}</Button>
            </Upload>
            {world ? (
              <Typography.Text type="secondary" style={{ marginLeft: 8 }}>
                {world.pixelSize.toLocaleString('sv-SE')} m/pixel
              </Typography.Text>
            ) : null}
          </Form.Item>
          <Form.Item label={t('mapExport.CourseName')} style={{ marginBottom: 8 }}>
            <Input value={name} maxLength={128} onChange={e => setName(e.target.value)} />
          </Form.Item>
          <Form.Item label={t('mapExport.Difficulty')} style={{ marginBottom: 8 }}>
            <Select
              allowClear
              value={difficulty ?? undefined}
              options={difficultyOptions}
              onChange={value => setDifficulty(value ?? null)}
            />
          </Form.Item>
        </Form>
        {outside ? <Alert showIcon type="error" title={t('mapExport.PngOutside')} /> : null}
        {error ? <Alert showIcon type="error" title={error} /> : null}
        {progress ? (
          <div>
            <Typography.Text>{t('mapExport.Uploading', progress)}</Typography.Text>
            <Progress percent={Math.round((progress.done / progress.count) * 100)} status="active" />
          </div>
        ) : null}
      </Space>
    </Modal>
  );
};

export default PngCourseModal;
