import { Alert, Button, DatePicker, Form, Input, Modal, Radio, Typography } from 'antd';
import dayjs, { Dayjs } from 'dayjs';
import { observer } from 'mobx-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IInvoice, IMarkHandledResponse } from '../../models/invoiceModel';
import { PostJsonData } from '../../utils/api';
import { dateFormat } from '../../utils/formHelper';
import { useMobxStore } from '../../utils/mobxStore';
import FormItem from '../formItems/FormItem';
import {
  errorText,
  formatMoney,
  invoiceLeft,
  isMemberHandled,
  MEMBER_HANDLED_DAYS_AFTER_DUE,
  memberHandledRange,
  memberHandledText
} from './invoiceHelper';

type HandledHow = 'PAID' | 'SCHEDULED';

interface IMarkHandledForm {
  how: HandledHow;
  date?: Dayjs;
  comment?: string;
}

interface IMarkHandledModalProps {
  invoice: IInvoice;
  url: string;
  /** Saved or the mark removed, with the invoice and the new counts of the badge */
  onDone: (response: IMarkHandledResponse) => void;
  onCancel: () => void;
}

/**
 * The member marks the invoice as handled, paid on a date or a payment registered in the bank for a date (at most 7
 * days after the due date), so the economy responsible sees it when checking the payments. The mark can be removed.
 */
const MarkHandledModal = observer(({ invoice, url, onDone, onCancel }: IMarkHandledModalProps) => {
  const { t } = useTranslation();
  const { sessionModel } = useMobxStore();
  const [form] = Form.useForm<IMarkHandledForm>();
  const how = Form.useWatch('how', form);
  const [saving, setSaving] = useState<'SAVE' | 'REMOVE'>();
  const [saveError, setSaveError] = useState<string>();

  const today = dayjs().format('YYYY-MM-DD');
  const { first, last } = memberHandledRange(invoice, today);
  const lastScheduled = dayjs(invoice.dueDate).add(MEMBER_HANDLED_DAYS_AFTER_DUE, 'day').format('YYYY-MM-DD');
  // A payment for the future can't be registered later than 7 days after the due date
  const canSchedule = lastScheduled > today;
  const handled = isMemberHandled(invoice);
  const initialHow: HandledHow = handled && invoice.memberHandledDate! > today ? 'SCHEDULED' : 'PAID';

  // Paid: from the invoice date to today. Registered in the bank: from tomorrow to 7 days after the due date.
  const disabledDate = (date: Dayjs) => {
    const value = date.format('YYYY-MM-DD');
    return (how ?? initialHow) === 'SCHEDULED' ? value <= today || value > last : value < first || value > today;
  };

  const post = (data: object, action: 'SAVE' | 'REMOVE') => {
    setSaving(action);
    setSaveError(undefined);
    PostJsonData<IMarkHandledResponse>(
      url,
      { iType: 'MARK_HANDLED', invoiceId: invoice.invoiceId, ...data },
      true,
      sessionModel.authorizationHeader
    )
      .then(response => {
        setSaving(undefined);
        if (response) onDone(response);
      })
      .catch(e => {
        setSaving(undefined);
        setSaveError(errorText(e));
      });
  };

  const onFinish = (values: IMarkHandledForm) => {
    if (!values.date) return;
    post({ handled: true, date: values.date.format(dateFormat), comment: values.comment ?? '' }, 'SAVE');
  };

  return (
    <Modal
      open
      destroyOnHidden
      title={t('invoices.MarkHandledTitle')}
      footer={[
        handled ? (
          <Button
            key="remove"
            danger
            loading={saving === 'REMOVE'}
            disabled={!!saving}
            style={{ float: 'left' }}
            onClick={() => post({ handled: false }, 'REMOVE')}
          >
            {t('invoices.MarkHandledRemove')}
          </Button>
        ) : null,
        <Button key="cancel" disabled={!!saving} onClick={onCancel}>
          {t('common.Cancel')}
        </Button>,
        <Button
          key="save"
          type="primary"
          loading={saving === 'SAVE'}
          disabled={!!saving}
          onClick={() => form.validateFields().then(onFinish)}
        >
          {t('common.Save')}
        </Button>
      ]}
      onCancel={onCancel}
    >
      <Typography.Paragraph>
        {invoice.invoiceId} · {invoice.title} · {invoice.message}
        <br />
        {t('invoices.DueDate')} {invoice.dueDate} · {t('invoices.Left')} {formatMoney(invoiceLeft(invoice))}
      </Typography.Paragraph>
      <Typography.Paragraph type="secondary">{t('invoices.MarkHandledInfo')}</Typography.Paragraph>
      {handled ? (
        <Alert
          showIcon
          type="info"
          style={{ marginBottom: 12 }}
          title={`${memberHandledText(invoice, t)}${invoice.memberHandledBy ? ` (${invoice.memberHandledBy})` : ''}`}
        />
      ) : null}
      <Form<IMarkHandledForm>
        form={form}
        layout="vertical"
        initialValues={{
          how: initialHow,
          date: handled ? dayjs(invoice.memberHandledDate) : dayjs(),
          comment: handled ? (invoice.memberHandledComment ?? '') : ''
        }}
        onValuesChange={(changed: Partial<IMarkHandledForm>) => {
          // A date that fits what is selected: today when paid, the due date (or tomorrow) when registered in the bank
          if (changed.how) {
            const tomorrow = dayjs().add(1, 'day');
            const due = dayjs(invoice.dueDate);
            form.setFieldValue(
              'date',
              changed.how === 'PAID' ? dayjs() : due.isAfter(tomorrow, 'day') ? due : tomorrow
            );
          }
        }}
      >
        <FormItem name="how" rules={[{ required: true }]}>
          <Radio.Group
            options={[
              { value: 'PAID', label: t('invoices.MarkHandledPaid') },
              {
                value: 'SCHEDULED',
                label: t('invoices.MarkHandledScheduled'),
                disabled: !canSchedule
              }
            ]}
            style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
          />
        </FormItem>
        <FormItem
          name="date"
          label={(how ?? initialHow) === 'SCHEDULED' ? t('invoices.MarkHandledScheduledDate') : t('invoices.PaidDate')}
          extra={
            (how ?? initialHow) === 'SCHEDULED'
              ? t('invoices.MarkHandledScheduledLimit', { date: lastScheduled })
              : undefined
          }
          rules={[
            { required: true },
            {
              validator: (_, value?: Dayjs) =>
                !value || !disabledDate(value)
                  ? Promise.resolve()
                  : Promise.reject(new Error(t('invoices.MarkHandledDateInvalid')))
            }
          ]}
        >
          <DatePicker format={dateFormat} allowClear={false} disabledDate={disabledDate} style={{ width: 200 }} />
        </FormItem>
        <FormItem name="comment" label={t('invoices.MarkHandledComment')}>
          <Input.TextArea maxLength={255} autoSize={{ minRows: 1, maxRows: 4 }} />
        </FormItem>
      </Form>
      {saveError ? (
        <Alert
          showIcon
          type="error"
          title={t('invoices.MarkHandledFailed', { error: saveError, interpolation: { escapeValue: false } })}
        />
      ) : null}
    </Modal>
  );
});

export default MarkHandledModal;
