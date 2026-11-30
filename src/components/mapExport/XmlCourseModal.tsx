import { UploadOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, Modal, Select, Space, Table, Typography, Upload } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CourseDifficulty, ICourseControl } from '../../models/mapExportModel';
import { errorText } from '../invoices/invoiceHelper';
import { difficultyOptions } from './Difficulty';
import { formatScale, parseIofCourseData } from './mapExportHelper';

export interface IXmlCourse {
  name: string;
  difficulty: CourseDifficulty | null;
  length: number;
  climb: number;
  controls: ICourseControl[];
}

interface IXmlRow extends IXmlCourse {
  key: number;
  selected: boolean;
  missingPositions: number;
}

interface IXmlCourseModalProps {
  onSave: (courses: IXmlCourse[], scale?: number) => Promise<void>;
  onClose: () => void;
}

/** Courses from an IOF XML 3.0 file: choose the courses, their names and difficulty */
const XmlCourseModal = ({ onSave, onClose }: IXmlCourseModalProps) => {
  const { t } = useTranslation();
  const [rows, setRows] = useState<IXmlRow[]>([]);
  const [scale, setScale] = useState<number>();
  const [useScale, setUseScale] = useState(false);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const read = (file: File) => {
    setError(undefined);
    file
      .text()
      .then(text => {
        const data = parseIofCourseData(text);
        if (data.courses.length === 0) throw new Error(t('mapExport.XmlNoCourses'));
        setScale(data.scale);
        setRows(
          data.courses.map((course, index) => ({
            ...course,
            key: index,
            difficulty: null,
            selected: course.missingPositions === 0 && course.controls.length >= 2
          }))
        );
      })
      .catch(e => setError(t('mapExport.XmlReadFailed', { error: errorText(e) })));
    return false;
  };

  const change = (key: number, values: Partial<IXmlRow>) =>
    setRows(old => old.map(row => (row.key === key ? { ...row, ...values } : row)));

  const selected = rows.filter(row => row.selected);
  const save = () => {
    setSaving(true);
    onSave(
      selected.map(({ name, difficulty, length, climb, controls }) => ({ name, difficulty, length, climb, controls })),
      useScale ? scale : undefined
    )
      .then(onClose)
      .catch(e => setError(errorText(e)))
      .finally(() => setSaving(false));
  };

  return (
    <Modal
      open
      destroyOnHidden
      width="min(96vw, 900px)"
      title={t('mapExport.AddXmlCourses')}
      okText={t('common.Save')}
      cancelText={t('mapExport.Cancel')}
      okButtonProps={{ disabled: selected.length === 0 || selected.some(row => !row.name.trim()), loading: saving }}
      onCancel={onClose}
      onOk={save}
    >
      <Space vertical style={{ width: '100%' }}>
        <Typography.Paragraph style={{ marginBottom: 0 }}>{t('mapExport.XmlInfo')}</Typography.Paragraph>
        <Alert showIcon type="warning" title={t('mapExport.XmlLimitations')} />
        <Upload accept=".xml,text/xml,application/xml" maxCount={1} beforeUpload={read} showUploadList={false}>
          <Button icon={<UploadOutlined />}>{t('mapExport.XmlFile')}</Button>
        </Upload>
        {error ? <Alert showIcon type="error" title={error} /> : null}
        {scale ? (
          <Checkbox checked={useScale} onChange={e => setUseScale(e.target.checked)}>
            {t('mapExport.XmlScale', { scale: formatScale(scale) })} {t('mapExport.UseXmlScale')}
          </Checkbox>
        ) : null}
        {rows.length > 0 ? (
          <Table<IXmlRow>
            size="small"
            pagination={false}
            dataSource={rows}
            scroll={{ x: true }}
            columns={[
              {
                key: 'selected',
                render: (_, row) => (
                  <Checkbox
                    checked={row.selected}
                    disabled={row.missingPositions > 0 || row.controls.length < 2}
                    onChange={e => change(row.key, { selected: e.target.checked })}
                  />
                )
              },
              {
                title: t('mapExport.CourseName'),
                key: 'name',
                render: (_, row) => (
                  <Space vertical size={0}>
                    <Input value={row.name} maxLength={128} onChange={e => change(row.key, { name: e.target.value })} />
                    {row.missingPositions > 0 ? (
                      <Typography.Text type="danger">
                        {t('mapExport.XmlMissingPositions', { count: row.missingPositions })}
                      </Typography.Text>
                    ) : null}
                  </Space>
                )
              },
              {
                title: t('mapExport.Difficulty'),
                key: 'difficulty',
                render: (_, row) => (
                  <Select
                    allowClear
                    style={{ minWidth: 140 }}
                    value={row.difficulty ?? undefined}
                    options={difficultyOptions}
                    onChange={difficulty => change(row.key, { difficulty: difficulty ?? null })}
                  />
                )
              },
              {
                title: t('mapExport.Length'),
                key: 'length',
                render: (_, row) => (row.length > 0 ? `${row.length} m` : '')
              },
              {
                title: t('mapExport.Controls'),
                key: 'controls',
                render: (_, row) => row.controls.filter(control => control.type === 'CONTROL').length
              }
            ]}
          />
        ) : null}
      </Space>
    </Modal>
  );
};

export default XmlCourseModal;
