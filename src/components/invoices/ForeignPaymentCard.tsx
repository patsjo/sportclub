import { Card, Typography } from 'antd';
import { observer } from 'mobx-react';
import { useTranslation } from 'react-i18next';
import { useMobxStore } from '../../utils/mobxStore';

/**
 * The details for a payment from abroad (IBAN, BIC/SWIFT, the bank and the account holder), the same as on the PDF
 * invoice (foreignPaymentLines). Nothing without IBAN and BIC in the club config. IBAN and BIC can be copied.
 */
const ForeignPaymentCard = observer(() => {
  const { t } = useTranslation();
  const { clubModel } = useMobxStore();
  const iban = clubModel.invoice.iban?.replace(/\s/g, '').toUpperCase();
  const bic = clubModel.invoice.bic?.replace(/\s/g, '').toUpperCase();
  const bankName = clubModel.invoice.bankName?.trim();
  if (!iban && !bic) return null;

  const line = (label: string, value: string, copy?: string) => (
    <div>
      <Typography.Text type="secondary">{label}: </Typography.Text>
      <Typography.Text strong copyable={copy ? { text: copy } : false}>
        {value}
      </Typography.Text>
    </div>
  );

  return (
    <Card size="small" title={t('invoice.fromAbroad')} style={{ marginTop: 12 }}>
      {iban ? line('IBAN', iban.replace(/(.{4})(?=.)/g, '$1 '), iban) : null}
      {bic ? line('BIC/SWIFT', bic, bic) : null}
      {bankName ? line(t('invoice.bank'), bankName) : null}
      {line(t('invoice.accountHolder'), clubModel.clubInfo.name)}
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {t('invoices.FromAbroadHint')}
      </Typography.Text>
    </Card>
  );
});

export default ForeignPaymentCard;
