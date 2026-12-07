import { UploadOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, Modal, Select, Space, Table, Typography, Upload } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CourseDifficulty, ICoursePrintLayout, IMapCourse, IMapLayout } from '../../models/mapExportModel';
import { errorText } from '../invoices/invoiceHelper';
import { autoLayouts } from './CourseLayoutModal';
import { difficultyOptions } from './Difficulty';
import { formatScale } from './mapExportHelper';
import { courseImageUrl, ILayoutOptions } from './ocad/courseLayout';
import { IOcadCourse, IOcadCoursePart, readOcadCourses } from './ocad/ocadCourses';
import { IRelayCourse, relayForkCount } from './ocad/relay';

export interface IOcadCourseToSave {
  name: string;
  difficulty: CourseDifficulty | null;
  length: number;
  climb: number;
  parts: IOcadCoursePart[];
  /** The pages and the control description in each scale and paper, as well as possible */
  layouts: ICoursePrintLayout[];
  /** A relay course (forks, leg variations), each map is drawn by the server */
  relay?: IRelayCourse;
  /** The OCAD course of the package it replaces: its pages and control descriptions stay (no layouts sent) */
  courseId?: number;
}

/** An OCAD course of the package that a course of the file can replace */
export type ReplaceableCourse = Pick<IMapCourse, 'courseId' | 'name' | 'difficulty' | 'parts'>;

interface IOcadRow extends IOcadCourse {
  key: number;
  selected: boolean;
  difficulty: CourseDifficulty | null;
  /** The course of the package it replaces, null = a new course */
  replaceId: number | null;
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** The course of the package with the same name and as many parts, which the course of the file replaces */
export const replacedCourse = (course: Pick<IOcadCourse, 'name' | 'parts'>, existing: ReplaceableCourse[]) =>
  existing.find(c => sameName(c.name, course.name) && (c.parts ?? 1) === course.parts.length) ?? null;

interface IOcadCourseModalProps {
  /** The scales the courses can be sold in, the base scale of the package is chosen from the start (not forced) */
  scales: number[];
  defaultScale: number;
  /** The map on the page in the frame of the club (missing from an older server: the server fits the pages) */
  frameLayouts?: IMapLayout[];
  options: ILayoutOptions;
  /** The OCAD courses of the package: a course of the file with the same name replaces it (its pages stay) */
  existing?: ReplaceableCourse[];
  /** The courses and the origin of their SVG (Google Mercator meters) */
  onSave: (courses: IOcadCourseToSave[], origin: [number, number]) => Promise<void>;
  onClose: () => void;
}

/** A part of a course as a small picture, as it is drawn on the map */
const partImage = (part: IOcadCoursePart, origin: [number, number]) => {
  const [left, bottom, right, top] = part.extent;
  const pad = Math.max(right - left, top - bottom) * 0.03;
  return courseImageUrl(part.svg, origin, [left - pad, bottom - pad, right + pad, top + pad], 280, true);
};

/** The courses of an OCAD course setting file, drawn in the browser as in OCAD: choose the courses, names, difficulty */
const OcadCourseModal = ({
  scales,
  defaultScale,
  frameLayouts,
  options,
  existing = [],
  onSave,
  onClose
}: IOcadCourseModalProps) => {
  const { t } = useTranslation();
  const [rows, setRows] = useState<IOcadRow[]>([]);
  const [origin, setOrigin] = useState<[number, number]>();
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [chosenScales, setChosenScales] = useState<number[]>([defaultScale]);

  const read = (file: File) => {
    setError(undefined);
    setRows([]);
    setWarnings([]);
    file
      .arrayBuffer()
      .then(buffer => {
        const result = readOcadCourses(buffer);
        setOrigin(result.origin);
        setWarnings(result.warnings);
        setRows(
          result.courses.map((course, index) => {
            const replaced = replacedCourse(course, existing);
            return {
              ...course,
              key: index,
              name: replaced?.name ?? course.name,
              difficulty: replaced?.difficulty || null,
              replaceId: replaced?.courseId ?? null,
              // A list for placing the controls has no start
              selected: course.hasStart || !!replaced
            };
          })
        );
      })
      .catch(e => setError(t('mapExport.OcadReadFailed', { error: errorText(e) })));
    return false;
  };

  const change = (key: number, values: Partial<IOcadRow>) =>
    setRows(old => old.map(row => (row.key === key ? { ...row, ...values } : row)));

  const selected = rows.filter(row => row.selected);
  // New courses get their pages in the chosen scales, the replaced ones keep theirs
  const anyNew = selected.some(row => !row.replaceId);
  const save = () => {
    if (!origin) return;
    setSaving(true);
    // The pages and the control descriptions as well as possible in the scales, for all papers
    Promise.all(
      selected.map(async ({ name, difficulty, length, climb, parts, relay, replaceId }) => ({
        name: name.trim(),
        difficulty,
        length,
        climb,
        parts,
        ...(relay ? { relay } : {}),
        ...(replaceId ? { courseId: replaceId } : {}),
        layouts: frameLayouts && !replaceId ? await autoLayouts(parts, origin, chosenScales, frameLayouts, options) : []
      }))
    )
      .then(courses => onSave(courses, origin))
      .then(onClose)
      .catch(e => setError(errorText(e)))
      .finally(() => setSaving(false));
  };

  return (
    <Modal
      open
      destroyOnHidden
      width="min(96vw, 1000px)"
      title={t('mapExport.AddOcadCourses')}
      okText={t('common.Save')}
      cancelText={t('mapExport.Cancel')}
      okButtonProps={{
        disabled:
          selected.length === 0 ||
          selected.some(row => !row.name.trim()) ||
          (!!frameLayouts && anyNew && chosenScales.length === 0) ||
          new Set(selected.filter(row => row.replaceId).map(row => row.replaceId)).size !==
            selected.filter(row => row.replaceId).length,
        loading: saving
      }}
      onCancel={onClose}
      onOk={save}
    >
      <Space vertical style={{ width: '100%' }}>
        <Typography.Paragraph style={{ marginBottom: 0 }}>{t('mapExport.OcadInfo')}</Typography.Paragraph>
        {existing.length > 0 ? (
          <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
            {t('mapExport.OcadReplaceInfo')}
          </Typography.Paragraph>
        ) : null}
        <Upload accept=".ocd" maxCount={1} beforeUpload={read} showUploadList={false}>
          <Button icon={<UploadOutlined />}>{t('mapExport.OcadFile')}</Button>
        </Upload>
        {error ? <Alert showIcon type="error" title={error} /> : null}
        {warnings.length > 0 ? (
          <Alert showIcon type="warning" title={t('mapExport.OcadWarnings', { warnings: warnings.join(', ') })} />
        ) : null}
        {rows.length > 0 && origin && frameLayouts && anyNew ? (
          <Space vertical size={2}>
            <Space wrap>
              <Typography.Text strong>{t('mapExport.OcadScales')}</Typography.Text>
              <Checkbox.Group
                value={chosenScales}
                options={[...new Set([...scales, defaultScale])]
                  .sort((a, b) => b - a)
                  .map(s => ({ value: s, label: formatScale(s) }))}
                onChange={values => setChosenScales(values as number[])}
              />
            </Space>
            {chosenScales.length === 0 ? (
              <Typography.Text type="danger">{t('mapExport.ChooseScale')}</Typography.Text>
            ) : null}
            <Typography.Text type="secondary">{t('mapExport.OcadScalesInfo')}</Typography.Text>
          </Space>
        ) : null}
        {saving ? <Alert showIcon type="info" title={t('mapExport.CalculatingLayouts')} /> : null}
        {rows.length > 0 && origin ? (
          <Table<IOcadRow>
            size="small"
            pagination={false}
            dataSource={rows}
            scroll={{ x: 'max-content' }}
            columns={[
              {
                key: 'selected',
                render: (_, row) => (
                  <Checkbox checked={row.selected} onChange={e => change(row.key, { selected: e.target.checked })} />
                )
              },
              {
                title: t('mapExport.CourseName'),
                key: 'name',
                render: (_, row) => (
                  <Space vertical size={0}>
                    <Input
                      value={row.name}
                      maxLength={128}
                      style={{ minWidth: 140 }}
                      onChange={e => change(row.key, { name: e.target.value })}
                    />
                    {!row.hasStart ? (
                      <Typography.Text type="secondary">{t('mapExport.OcadNoStart')}</Typography.Text>
                    ) : null}
                    {row.relay ? (
                      <Typography.Text type="secondary">
                        {t('mapExport.RelayCourse', {
                          legs: t('mapExport.RelayLegCount', { count: row.relay.legs }),
                          forks: t('mapExport.RelayForkCount', { count: relayForkCount(row.relay) })
                        })}
                      </Typography.Text>
                    ) : null}
                  </Space>
                )
              },
              ...(existing.length > 0
                ? [
                    {
                      title: t('mapExport.Replaces'),
                      key: 'replaces',
                      render: (_: unknown, row: IOcadRow) => (
                        <Select<number>
                          style={{ minWidth: 160 }}
                          value={row.replaceId ?? 0}
                          options={[
                            { value: 0, label: t('mapExport.NewCourse') },
                            ...existing.map(course => ({
                              value: course.courseId,
                              label:
                                (course.parts ?? 1) === row.parts.length
                                  ? course.name
                                  : `${course.name} (${t('mapExport.CourseParts', { count: course.parts ?? 1 })})`,
                              disabled: (course.parts ?? 1) !== row.parts.length
                            }))
                          ]}
                          onChange={value => {
                            const replaced = existing.find(course => course.courseId === value);
                            change(row.key, {
                              replaceId: replaced?.courseId ?? null,
                              ...(replaced ? { name: replaced.name, difficulty: replaced.difficulty || null } : {})
                            });
                          }}
                        />
                      )
                    }
                  ]
                : []),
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
                render: (_, row) => (
                  <span style={{ whiteSpace: 'nowrap' }}>
                    {row.length > 0 ? `${(row.length / 1000).toFixed(1)} km` : ''}
                    {row.climb > 0 ? `, ${row.climb} m` : ''}
                  </span>
                )
              },
              {
                title: t('mapExport.Controls'),
                key: 'controls',
                render: (_, row) => row.controls
              },
              {
                key: 'parts',
                render: (_, row) => (
                  <Space vertical size={2}>
                    <Typography.Text type="secondary">
                      {t('mapExport.CourseParts', { count: row.parts.length })}
                    </Typography.Text>
                    <Space size={4}>
                      {row.parts.map((part, index) => (
                        <img
                          key={index}
                          alt=""
                          src={partImage(part, origin)}
                          style={{ height: 90, maxWidth: 140, border: '1px solid #d9d9d9', objectFit: 'contain' }}
                        />
                      ))}
                    </Space>
                  </Space>
                )
              }
            ]}
          />
        ) : null}
      </Space>
    </Modal>
  );
};

export default OcadCourseModal;
