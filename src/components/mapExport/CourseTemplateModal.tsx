import { Checkbox, Modal, Radio, Space, Typography } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IMapCourse } from '../../models/mapExportModel';

export type CourseTemplateMode = 'share' | 'copy';

interface ICourseTemplateModalProps {
  mode: CourseTemplateMode;
  /** The course whose template is shared or copied */
  course: IMapCourse;
  /** The courses of the package */
  courses: IMapCourse[];
  /** share: the courses that share the template (with the course), copy: the course it is copied to */
  onOk: (courseIds: number[]) => void;
  onCancel: () => void;
}

/** Why a course of the package can't be chosen, undefined when it can */
const notPossible = (mode: CourseTemplateMode, course: IMapCourse, other: IMapCourse) => {
  if (other.sourceType !== 'SVG' || !other.layouts?.length) return 'mapExport.TemplateNoLayouts';
  if ((other.parts ?? 1) !== (course.parts ?? 1)) return 'mapExport.TemplateOtherParts';
  if (mode === 'copy' && other.layoutTemplate) return 'mapExport.TemplateTargetShared';
  return undefined;
};

/**
 * The courses of the package that share the template of a course (the same pages, advertisements, control description
 * sizes, scales, papers and white areas, changed together), or the course the template is copied to once
 */
const CourseTemplateModal = ({ mode, course, courses, onOk, onCancel }: ICourseTemplateModalProps) => {
  const { t } = useTranslation();
  const others = courses.filter(c => c.courseId !== course.courseId && c.sourceType === 'SVG');
  const [shared, setShared] = useState<number[]>(() =>
    others.filter(c => course.layoutTemplate?.courseIds.includes(c.courseId)).map(c => c.courseId)
  );
  const [target, setTarget] = useState<number>();
  const label = (other: IMapCourse) => {
    const reason = notPossible(mode, course, other);
    return (
      <Space size={6}>
        {other.name}
        {reason ? <Typography.Text type="secondary">({t(reason)})</Typography.Text> : null}
        {!reason &&
        mode === 'share' &&
        other.layoutTemplate &&
        !course.layoutTemplate?.courseIds.includes(other.courseId) ? (
          <Typography.Text type="secondary">({t('mapExport.TemplateLeavesOther')})</Typography.Text>
        ) : null}
      </Space>
    );
  };

  return (
    <Modal
      open
      title={t(mode === 'share' ? 'mapExport.ShareTemplateTitle' : 'mapExport.CopyTemplateTitle', {
        name: course.name
      })}
      okText={t(mode === 'share' ? 'mapExport.ShareTemplateOk' : 'mapExport.CopyTemplateOk')}
      cancelText={t('mapExport.Cancel')}
      okButtonProps={{
        disabled: mode === 'copy' ? target === undefined : shared.length === 0 && !course.layoutTemplate
      }}
      onOk={() => onOk(mode === 'copy' ? (target !== undefined ? [target] : []) : shared)}
      onCancel={onCancel}
    >
      <Space vertical size={12} style={{ width: '100%' }}>
        <Typography.Text type="secondary">
          {t(mode === 'share' ? 'mapExport.ShareTemplateInfo' : 'mapExport.CopyTemplateInfo')}
        </Typography.Text>
        {others.length === 0 ? (
          <Typography.Text type="secondary">{t('mapExport.TemplateNoOtherCourses')}</Typography.Text>
        ) : mode === 'share' ? (
          <Checkbox.Group value={shared} onChange={values => setShared(values as number[])}>
            <Space vertical size={4}>
              {others.map(other => (
                <Checkbox key={other.courseId} value={other.courseId} disabled={!!notPossible(mode, course, other)}>
                  {label(other)}
                </Checkbox>
              ))}
            </Space>
          </Checkbox.Group>
        ) : (
          <Radio.Group value={target} onChange={e => setTarget(e.target.value)}>
            <Space vertical size={4}>
              {others.map(other => (
                <Radio key={other.courseId} value={other.courseId} disabled={!!notPossible(mode, course, other)}>
                  {label(other)}
                </Radio>
              ))}
            </Space>
          </Radio.Group>
        )}
      </Space>
    </Modal>
  );
};

export default CourseTemplateModal;
