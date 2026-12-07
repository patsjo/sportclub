import { Alert, Form, Input, InputNumber, Modal, Typography } from 'antd';
import { useTranslation } from 'react-i18next';
import { IInvoice } from '../../models/invoiceModel';
import FormItem from '../formItems/FormItem';
import { formatMoney, roundMoney } from './invoiceHelper';

export interface ISetAmountValues {
  /** The new amount, without the invoice fee */
  amount: number;
  comment?: string;
}

interface ISetAmountForm {
  amount?: number | null;
  comment?: string;
}

interface ISetAmountModalProps {
  /** Not cancelled or refunded */
  invoices: IInvoice[];
  /** The selected cancelled or refunded invoices, they are not changed */
  skipped: number;
  saving: boolean;
  onOk: (values: ISetAmountValues) => void;
  onCancel: () => void;
}

/**
 * The new amount (without the invoice fee) of one or several invoices, saved in the history. The status follows what
 * is paid, e.g. a paid invoice with a higher amount is unpaid with a part paid.
 */
const SetAmountModal = ({ invoices, skipped, saving, onOk, onCancel }: ISetAmountModalProps) => {
  const { t } = useTranslation();
  const [form] = Form.useForm<ISetAmountForm>();
  const amount = Form.useWatch('amount', form);
  const single = invoices.length === 1 ? invoices[0] : undefined;
  // The same amount on all of them is shown as the start value
  const sameAmount = invoices.every(i => i.amount === invoices[0]?.amount) ? invoices[0]?.amount : undefined;

  /** What is left after the change, negative when overpaid */
  const leftAfter = (invoice: IInvoice, newAmount: number) =>
    roundMoney(newAmount + invoice.invoiceFee - invoice.paidAmount);

  const afterText = () => {
    if (amount == null) return null;
    if (single) {
      const left = leftAfter(single, amount);
      return left < 0
        ? t('invoices.AmountAfterOverpaid', {
            total: formatMoney(roundMoney(amount + single.invoiceFee)),
            over: formatMoney(-left)
          })
        : t('invoices.AmountAfter', {
            total: formatMoney(roundMoney(amount + single.invoiceFee)),
            left: formatMoney(left)
          });
    }
    const changed = invoices.filter(i => i.amount !== amount);
    return t('invoices.AmountAfterSeveral', {
      count: changed.length,
      total: formatMoney(roundMoney(invoices.reduce((sum, i) => sum + amount + i.invoiceFee, 0)))
    });
  };

  return (
    <Modal
      open
      destroyOnHidden
      title={t('invoices.ChangeAmountFor', { count: invoices.length })}
      okButtonProps={{ loading: saving, disabled: invoices.length === 0 }}
      onOk={() =>
        form
          .validateFields()
          .then(values => values.amount != null && onOk({ amount: values.amount, comment: values.comment }))
      }
      onCancel={onCancel}
    >
      {single ? (
        <Typography.Paragraph>
          {single.invoiceId} · {single.recipientName} · {single.message}
          <br />
          {t('invoices.Amount')} {formatMoney(single.amount)}
          {single.invoiceFee > 0 ? ` + ${t('invoices.InvoiceFee')} ${formatMoney(single.invoiceFee)}` : ''} ·{' '}
          {t('invoices.PaidAmount')} {formatMoney(single.paidAmount)}
        </Typography.Paragraph>
      ) : null}
      {skipped > 0 ? (
        <Alert
          showIcon
          type="warning"
          style={{ marginBottom: 12 }}
          title={t('invoices.AmountSkipped', { count: skipped })}
        />
      ) : null}
      <Form<ISetAmountForm> form={form} layout="vertical" initialValues={{ amount: sameAmount ?? null }}>
        <FormItem
          name="amount"
          label={t('invoices.NewAmount')}
          extra={t('invoices.NewAmountHint')}
          rules={[{ required: true }]}
        >
          <InputNumber min={0} precision={2} decimalSeparator="," suffix="kr" style={{ width: 200 }} />
        </FormItem>
        {afterText() ? <Typography.Paragraph type="secondary">{afterText()}</Typography.Paragraph> : null}
        <FormItem name="comment" label={t('invoices.Comment')} extra={t('invoices.AmountCommentHint')}>
          <Input maxLength={255} />
        </FormItem>
      </Form>
    </Modal>
  );
};

export default SetAmountModal;
