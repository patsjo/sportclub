import { UndoOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Col,
  Input,
  message,
  Modal,
  Row,
  Select,
  Space,
  Spin,
  Tabs,
  Tag,
  Tooltip,
  Typography
} from 'antd';
import { InputRef } from 'antd/es/input';
import { TextAreaRef } from 'antd/es/input/TextArea';
import { observer } from 'mobx-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import {
  IInvoice,
  IInvoiceMailTemplate,
  IInvoiceMailText,
  IMailTemplatesResponse,
  IMailTextsResponse,
  InvoiceMailType,
  invoiceMailTypes,
  unknownMailFields
} from '../../models/invoiceModel';
import { PostJsonData } from '../../utils/api';
import { useMobxStore } from '../../utils/mobxStore';
import { ScrollBodyModal } from '../styled/ScrollBodyModal';
import { errorText, mailPayment } from './invoiceHelper';

/** The fields with a description (the server may know more, they are shown without one) */
const describedFields = [
  'name',
  'title',
  'message',
  'invoiceno',
  'invoicedate',
  'duedate',
  'period',
  'amount',
  'total',
  'paid',
  'payee',
  'accounttype',
  'account',
  'swish',
  'iban',
  'bic',
  'bank',
  'link',
  'specification',
  'sender',
  'email'
] as const;
type DescribedField = (typeof describedFields)[number];
const isDescribed = (en: string): en is DescribedField => (describedFields as readonly string[]).includes(en);

const PreviewBox = styled.div`
  border: 1px solid #d9d9d9;
  border-radius: 6px;
  padding: 8px 12px;
  background: #fafafa;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
  min-height: 200px;
`;

const FieldTags = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 8px 0;
  .ant-tag {
    cursor: pointer;
    margin: 0;
  }
`;

type Templates = Record<InvoiceMailType, IInvoiceMailTemplate>;

interface IMailTemplatesModalProps {
  invoicesUrl: string;
  /** The invoices of the preview, the unpaid first */
  invoices: IInvoice[];
  onClose: () => void;
}

/**
 * The templates of the mails of the invoice and the reminder, with {fields} that are replaced for each invoice. Saved
 * for the club (CLUB_SETTINGS), the defaults are the templates of the treasurer. The preview is made by the server,
 * the same text as the mail (and as the letter when it is printed).
 */
const MailTemplatesModal = observer(({ invoicesUrl, invoices, onClose }: IMailTemplatesModalProps) => {
  const { t, i18n } = useTranslation();
  const { clubModel, sessionModel } = useMobxStore();
  const [modal, modalContextHolder] = Modal.useModal();
  const [data, setData] = useState<IMailTemplatesResponse>();
  const [loadError, setLoadError] = useState<string>();
  const [templates, setTemplates] = useState<Templates>();
  const [saved, setSaved] = useState<Templates>();
  const [type, setType] = useState<InvoiceMailType>('INVOICE');
  const [saving, setSaving] = useState(false);
  const previewInvoices = useMemo(
    () =>
      [...invoices].sort(
        (a, b) =>
          Number(b.status === 'UNPAID') - Number(a.status === 'UNPAID') ||
          b.invoiceDate.localeCompare(a.invoiceDate) ||
          a.recipientName.localeCompare(b.recipientName)
      ),
    [invoices]
  );
  const [previewId, setPreviewId] = useState<number | undefined>(previewInvoices[0]?.invoiceId);
  const [preview, setPreview] = useState<IInvoiceMailText>();
  const [previewError, setPreviewError] = useState<string>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewRequest = useRef(0);
  const subjectRef = useRef<InputRef>(null);
  const bodyRef = useRef<TextAreaRef>(null);
  // Where a clicked field is inserted: the last focused input and its cursor
  const cursor = useRef<{ input: 'subject' | 'body'; position: number }>({ input: 'body', position: -1 });
  const payment = useMemo(() => mailPayment(clubModel), [clubModel]);
  const swedish = i18n.language.startsWith('sv');

  useEffect(() => {
    PostJsonData<IMailTemplatesResponse>(
      invoicesUrl,
      { iType: 'MAIL_TEMPLATES' },
      true,
      sessionModel.authorizationHeader
    )
      .then(response => {
        if (!response) return;
        const loaded: Templates = {
          INVOICE: { subject: response.templates.INVOICE.subject, body: response.templates.INVOICE.body },
          REMINDER: { subject: response.templates.REMINDER.subject, body: response.templates.REMINDER.body }
        };
        setData(response);
        setTemplates(loaded);
        setSaved(loaded);
      })
      .catch(e => setLoadError(errorText(e)));
  }, [invoicesUrl, sessionModel.authorizationHeader]);

  const template = templates?.[type];

  // The preview of the template being edited (not saved), when the typing has paused
  useEffect(() => {
    if (!template || !previewId) return;
    if (!template.subject.trim() || !template.body.trim()) {
      setPreview(undefined);
      return;
    }
    const request = ++previewRequest.current;
    const timer = setTimeout(() => {
      setPreviewLoading(true);
      PostJsonData<IMailTextsResponse>(
        invoicesUrl,
        { iType: 'MAIL_TEXTS', type, invoiceIds: [previewId], template, payment },
        true,
        sessionModel.authorizationHeader
      )
        .then(response => {
          if (request !== previewRequest.current) return;
          setPreview(response?.mails[0]);
          setPreviewError(undefined);
          setPreviewLoading(false);
        })
        .catch(e => {
          if (request !== previewRequest.current) return;
          setPreviewError(errorText(e));
          setPreviewLoading(false);
        });
    }, 500);
    return () => clearTimeout(timer);
  }, [invoicesUrl, payment, previewId, sessionModel.authorizationHeader, template, type]);

  const setTemplate = (changed: Partial<IInvoiceMailTemplate>) =>
    setTemplates(old => (old ? { ...old, [type]: { ...old[type], ...changed } } : old));

  const rememberCursor = (input: 'subject' | 'body', element: HTMLInputElement | HTMLTextAreaElement) => {
    cursor.current = { input, position: element.selectionStart ?? element.value.length };
  };

  /** The field at the cursor of the last focused input (the end of the text before any focus) */
  const insertField = (name: string) => {
    if (!template) return;
    const field = `{${name}}`;
    const input = cursor.current.input;
    const value = template[input];
    const position = cursor.current.position < 0 ? value.length : Math.min(cursor.current.position, value.length);
    setTemplate({ [input]: value.substring(0, position) + field + value.substring(position) });
    const next = position + field.length;
    cursor.current = { input, position: next };
    requestAnimationFrame(() => {
      const element = input === 'subject' ? subjectRef.current?.input : bodyRef.current?.resizableTextArea?.textArea;
      element?.focus();
      element?.setSelectionRange(next, next);
    });
  };

  const changed = (mailType: InvoiceMailType) =>
    !!templates &&
    !!saved &&
    (templates[mailType].subject !== saved[mailType].subject || templates[mailType].body !== saved[mailType].body);
  const dirty = invoiceMailTypes.some(changed);
  const isDefault =
    !!template &&
    !!data &&
    template.subject === data.defaults[type].subject &&
    template.body.trim() === data.defaults[type].body.trim();
  const unknown = template && data ? unknownMailFields(`${template.subject}\n${template.body}`, data.fields) : [];
  const emptyTemplate =
    !!templates && invoiceMailTypes.some(m => !templates[m].subject.trim() || !templates[m].body.trim());

  const onSave = useCallback(async () => {
    if (!templates) return;
    setSaving(true);
    try {
      const response = await PostJsonData<{ templates: IMailTemplatesResponse['templates'] }>(
        invoicesUrl,
        { iType: 'SAVE_MAIL_TEMPLATES', templates },
        true,
        sessionModel.authorizationHeader,
        1
      );
      if (response) {
        const savedTemplates: Templates = {
          INVOICE: { subject: response.templates.INVOICE.subject, body: response.templates.INVOICE.body },
          REMINDER: { subject: response.templates.REMINDER.subject, body: response.templates.REMINDER.body }
        };
        setTemplates(savedTemplates);
        setSaved(savedTemplates);
        message.success(t('invoices.MailTemplatesSaved'));
      }
    } catch (e) {
      message.error(errorText(e));
    } finally {
      setSaving(false);
    }
  }, [invoicesUrl, sessionModel.authorizationHeader, t, templates]);

  const onCancel = () => {
    if (!dirty) {
      onClose();
      return;
    }
    modal.confirm({
      title: t('invoices.MailTemplatesUnsaved'),
      okText: t('invoices.MailTemplatesDiscard'),
      okButtonProps: { danger: true },
      onOk: onClose
    });
  };

  const previewInvoice = previewInvoices.find(i => i.invoiceId === previewId);

  const editor = template ? (
    <>
      <Typography.Text strong>{t('invoices.MailSubject')}</Typography.Text>
      <Input
        ref={subjectRef}
        value={template.subject}
        maxLength={200}
        status={template.subject.trim() ? undefined : 'error'}
        onChange={e => {
          setTemplate({ subject: e.target.value });
          rememberCursor('subject', e.target);
        }}
        onSelect={e => rememberCursor('subject', e.currentTarget)}
        onFocus={e => rememberCursor('subject', e.currentTarget)}
      />
      <Typography.Text strong style={{ display: 'block', marginTop: 8 }}>
        {t('invoices.MailBody')}
      </Typography.Text>
      <Input.TextArea
        ref={bodyRef}
        value={template.body}
        maxLength={10000}
        autoSize={{ minRows: 14, maxRows: 28 }}
        status={template.body.trim() ? undefined : 'error'}
        style={{ fontFamily: 'monospace', fontSize: 13 }}
        onChange={e => {
          setTemplate({ body: e.target.value });
          rememberCursor('body', e.target);
        }}
        onSelect={e => rememberCursor('body', e.currentTarget)}
        onFocus={e => rememberCursor('body', e.currentTarget)}
      />
      <Typography.Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
        {t('invoices.MailFieldsHint')}
      </Typography.Text>
      <FieldTags>
        {data?.fields.map(field => {
          const name = swedish ? field.sv : field.en;
          return (
            <Tooltip key={field.en} title={isDescribed(field.en) ? t(`invoices.MailField${field.en}`) : undefined}>
              <Tag color="blue" onMouseDown={e => e.preventDefault()} onClick={() => insertField(name)}>
                {`{${name}}`}
              </Tag>
            </Tooltip>
          );
        })}
      </FieldTags>
      {unknown.length > 0 ? (
        <Alert
          showIcon
          type="warning"
          title={t('invoices.MailUnknownFields', {
            fields: unknown.map(f => `{${f}}`).join(', '),
            interpolation: { escapeValue: false }
          })}
        />
      ) : null}
    </>
  ) : null;

  const previewPane = (
    <>
      <Typography.Text strong>{t('invoices.MailPreview')}</Typography.Text>
      <Select<number>
        showSearch
        style={{ width: '100%', margin: '4px 0 8px' }}
        value={previewId}
        optionFilterProp="label"
        options={previewInvoices.map(i => ({
          value: i.invoiceId,
          label: `#${i.invoiceId} ${i.recipientName} – ${i.title}`
        }))}
        onChange={setPreviewId}
      />
      {previewError ? <Alert showIcon type="error" title={previewError} style={{ marginBottom: 8 }} /> : null}
      <Spin spinning={previewLoading}>
        <PreviewBox>
          {preview ? (
            <>
              <Typography.Text strong>{preview.subject}</Typography.Text>
              {'\n\n'}
              {preview.body}
            </>
          ) : (
            <Typography.Text type="secondary">
              {previewInvoice ? '' : t('invoices.MailPreviewNoInvoice')}
            </Typography.Text>
          )}
        </PreviewBox>
      </Spin>
      {preview ? (
        <Typography.Text type="secondary" style={{ display: 'block', marginTop: 4, fontSize: 12 }}>
          {preview.emails.length > 0
            ? t('invoices.MailPreviewTo', { emails: preview.emails.join(', '), interpolation: { escapeValue: false } })
            : t('invoices.MailPreviewNoEmail')}
        </Typography.Text>
      ) : null}
    </>
  );

  return (
    <ScrollBodyModal
      open
      width={1100}
      style={{ top: 40 }}
      title={t('invoices.MailTemplates')}
      footer={
        <Space wrap style={{ justifyContent: 'flex-end' }}>
          <Tooltip title={t('invoices.MailResetInfo')}>
            <Button
              icon={<UndoOutlined />}
              disabled={!data || isDefault}
              onClick={() => data && setTemplate({ ...data.defaults[type] })}
            >
              {t('invoices.MailReset')}
            </Button>
          </Tooltip>
          <Button onClick={onCancel}>{t('common.Cancel')}</Button>
          <Button type="primary" loading={saving} disabled={!data?.canSave || !dirty || emptyTemplate} onClick={onSave}>
            {t('common.Save')}
          </Button>
        </Space>
      }
      onCancel={onCancel}
    >
      {modalContextHolder}
      {loadError ? (
        <Alert
          showIcon
          type="error"
          title={t('invoices.LoadFailed', { error: loadError, interpolation: { escapeValue: false } })}
        />
      ) : !data || !templates ? (
        <Spin />
      ) : (
        <>
          <Alert showIcon type="info" title={t('invoices.MailTemplatesInfo')} style={{ marginBottom: 8 }} />
          {!data.canSave ? (
            <Alert showIcon type="warning" title={t('invoices.MailTemplatesCantSave')} style={{ marginBottom: 8 }} />
          ) : null}
          <Tabs
            activeKey={type}
            items={invoiceMailTypes.map(mailType => ({
              key: mailType,
              label: (
                <>
                  {t(`invoices.MailType${mailType}`)}
                  {changed(mailType) ? ' *' : ''}
                </>
              )
            }))}
            onChange={key => setType(key as InvoiceMailType)}
          />
          <Row gutter={[16, 16]}>
            <Col xs={24} md={13}>
              {editor}
            </Col>
            <Col xs={24} md={11}>
              {previewPane}
            </Col>
          </Row>
        </>
      )}
    </ScrollBodyModal>
  );
});

export default MailTemplatesModal;
